/**
 * Vercel Serverless Endpoint: /api/admin
 * Authenticates the Event Coordinator against /vaultZero/adminAuth (or Vercel env vars)
 * and controls global game lifecycle (WAITING -> LIVE -> ENDED), team deletion, and resets.
 */

const {
  crypto,
  getFirebaseBaseUrl,
  withAuth,
  sanitizeId,
  clampInt,
  sha256Hex,
  timingSafeHexEqual,
  normalizeGameState,
  buildRevivedTeamPayload,
  sortRecords,
  loadAdminRecord,
  signAdminToken,
  verifyAdminToken
} = require('./_vault-db');

async function fetchFullSnapshot(baseUrl) {
  const [teamsRes, gsRes, evRes] = await Promise.all([
    fetch(withAuth(`${baseUrl}/vaultZero/teams.json`)),
    fetch(withAuth(`${baseUrl}/vaultZero/gameState.json`)),
    fetch(withAuth(`${baseUrl}/vaultZero/eventEnded.json`))
  ]);

  const teamsObj = teamsRes.ok ? await teamsRes.json() : {};
  const gsRaw = gsRes.ok ? await gsRes.json() : null;
  const evRaw = evRes.ok ? await evRes.json() : false;
  const gameState = normalizeGameState(gsRaw, evRaw);

  const list = teamsObj && typeof teamsObj === 'object'
    ? Object.values(teamsObj).filter((item) => item && typeof item === 'object' && item.teamId && item.teamName)
    : [];

  return {
    gameState,
    eventEnded: gameState.status === 'ENDED',
    teams: sortRecords(list)
  };
}

async function writeGameState(baseUrl, nextState) {
  const endedBool = nextState.status === 'ENDED';
  const [gsRes, evRes] = await Promise.all([
    fetch(withAuth(`${baseUrl}/vaultZero/gameState.json`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(nextState)
    }),
    fetch(withAuth(`${baseUrl}/vaultZero/eventEnded.json`), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(endedBool)
    })
  ]);
  if (!gsRes.ok || !evRes.ok) {
    throw new Error('Failed writing gameState to Firebase');
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const baseUrl = getFirebaseBaseUrl();
  if (!baseUrl) {
    return res.status(500).json({ ok: false, error: 'Firebase Database URL not configured.' });
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const action = String(body.action || 'status');
    const adminRecord = await loadAdminRecord(baseUrl);

    if (!adminRecord) {
      return res.status(503).json({
        ok: false,
        error: 'Admin credentials have not been initialized in database yet.'
      });
    }

    if (action === 'login') {
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      if (!username || !password) {
        return res.status(400).json({ ok: false, error: 'Enter both admin username and password.' });
      }
      if (username.toLowerCase() !== String(adminRecord.username).toLowerCase()) {
        return res.status(401).json({ ok: false, error: 'Invalid admin username or password.' });
      }
      const candidateHash = sha256Hex(`${adminRecord.salt}:${password}`);
      if (!timingSafeHexEqual(candidateHash, adminRecord.passwordHash)) {
        return res.status(401).json({ ok: false, error: 'Invalid admin username or password.' });
      }

      const token = signAdminToken(adminRecord);
      const snapshot = await fetchFullSnapshot(baseUrl);
      return res.status(200).json({
        ok: true,
        token,
        username: adminRecord.username,
        ...snapshot
      });
    }

    const authHeader = req.headers && (req.headers.authorization || req.headers.Authorization)
      ? String(req.headers.authorization || req.headers.Authorization)
      : '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const token = bearerToken || String(body.token || '');

    if (!verifyAdminToken(token, adminRecord)) {
      return res.status(401).json({ ok: false, error: 'Unauthorized or expired admin session. Please log in again.' });
    }

    if (action === 'status') {
      const snapshot = await fetchFullSnapshot(baseUrl);
      return res.status(200).json({ ok: true, ...snapshot });
    }

    if (action === 'start') {
      const now = Date.now();
      const current = await fetchFullSnapshot(baseUrl);
      await writeGameState(baseUrl, {
        ...current.gameState,
        status: 'LIVE',
        startedAt: now,
        endedAt: null,
        updatedAt: now
      });
      const snapshot = await fetchFullSnapshot(baseUrl);
      return res.status(200).json({ ok: true, message: 'Game started for all teams.', ...snapshot });
    }

    if (action === 'wait') {
      const now = Date.now();
      const current = await fetchFullSnapshot(baseUrl);
      await writeGameState(baseUrl, {
        ...current.gameState,
        status: 'WAITING',
        startedAt: null,
        endedAt: null,
        updatedAt: now
      });
      const snapshot = await fetchFullSnapshot(baseUrl);
      return res.status(200).json({ ok: true, message: 'Game returned to Standby mode.', ...snapshot });
    }

    if (action === 'end') {
      const now = Date.now();
      const current = await fetchFullSnapshot(baseUrl);
      const nextState = {
        ...current.gameState,
        status: 'ENDED',
        startedAt: current.gameState.startedAt || now,
        endedAt: now,
        updatedAt: now
      };
      await writeGameState(baseUrl, nextState);

      // Lock any still-ACTIVE teams cleanly as CLOSED so official standings are complete
      const activeTeams = current.teams.filter((t) => t.status === 'ACTIVE');
      await Promise.all(
        activeTeams.map((t) =>
          fetch(withAuth(`${baseUrl}/vaultZero/teams/${encodeURIComponent(t.teamId)}.json`), {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...t,
              status: 'CLOSED',
              reason: 'Event ended by Admin',
              updatedAt: now
            })
          })
        )
      );

      const snapshot = await fetchFullSnapshot(baseUrl);
      return res.status(200).json({ ok: true, message: 'Event ended. Final leaderboard unlocked for all teams.', ...snapshot });
    }

    if (action === 'setProctor') {
      const now = Date.now();
      const current = await fetchFullSnapshot(baseUrl);
      const strict = Boolean(body.proctorStrict);
      await writeGameState(baseUrl, {
        ...current.gameState,
        proctorStrict: strict,
        updatedAt: now
      });
      const snapshot = await fetchFullSnapshot(baseUrl);
      return res.status(200).json({
        ok: true,
        message: strict ? 'Fullscreen & tab-switch guard enabled.' : 'Fullscreen & tab-switch guard relaxed.',
        ...snapshot
      });
    }

    if (action === 'broadcast') {
      const now = Date.now();
      const current = await fetchFullSnapshot(baseUrl);
      const announcement = String(body.announcement || '').trim().slice(0, 200);
      await writeGameState(baseUrl, {
        ...current.gameState,
        announcement,
        updatedAt: now
      });
      const snapshot = await fetchFullSnapshot(baseUrl);
      return res.status(200).json({
        ok: true,
        message: announcement ? 'Broadcast announcement sent to all teams.' : 'Announcement banner cleared.',
        ...snapshot
      });
    }

    if (action === 'adjustPoints') {
      const teamId = sanitizeId(body.teamId);
      const delta = clampInt(body.delta, -500, 500, 0);
      if (!teamId || !delta) {
        return res.status(400).json({ ok: false, error: 'Invalid teamId or points delta.' });
      }
      const teamUrl = withAuth(`${baseUrl}/vaultZero/teams/${encodeURIComponent(teamId)}.json`);
      const tRes = await fetch(teamUrl);
      const team = tRes.ok ? await tRes.json() : null;
      if (!team) return res.status(404).json({ ok: false, error: 'Team not found.' });

      const updatedPts = clampInt((team.points ?? 500) + delta, 0, 5000, 500);
      await fetch(teamUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...team,
          points: updatedPts,
          reason: `Admin points adjustment (${delta > 0 ? '+' : ''}${delta} PTS)`,
          updatedAt: Date.now()
        })
      });
      const snapshot = await fetchFullSnapshot(baseUrl);
      return res.status(200).json({ ok: true, message: `Adjusted ${team.teamName} by ${delta > 0 ? '+' : ''}${delta} PTS.`, ...snapshot });
    }

    if (action === 'closeTeam') {
      const teamId = sanitizeId(body.teamId);
      if (!teamId) return res.status(400).json({ ok: false, error: 'Missing teamId.' });
      const teamUrl = withAuth(`${baseUrl}/vaultZero/teams/${encodeURIComponent(teamId)}.json`);
      const tRes = await fetch(teamUrl);
      const team = tRes.ok ? await tRes.json() : null;
      if (!team) return res.status(404).json({ ok: false, error: 'Team not found.' });

      await fetch(teamUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...team,
          status: 'CLOSED',
          reason: 'Force-submitted by Admin',
          updatedAt: Date.now()
        })
      });
      const snapshot = await fetchFullSnapshot(baseUrl);
      return res.status(200).json({ ok: true, message: `Team ${team.teamName} force-submitted.`, ...snapshot });
    }

    if (action === 'reviveTeam') {
      const teamId = sanitizeId(body.teamId);
      if (!teamId) return res.status(400).json({ ok: false, error: 'Missing teamId.' });
      const teamUrl = withAuth(`${baseUrl}/vaultZero/teams/${encodeURIComponent(teamId)}.json`);
      const tRes = await fetch(teamUrl);
      const team = tRes.ok ? await tRes.json() : null;
      if (!team) return res.status(404).json({ ok: false, error: 'Team not found.' });

      if (team.status === 'ACTIVE' || team.status === 'ESCAPED') {
        return res.status(400).json({ ok: false, error: 'Only Failed, Surrendered, or Closed teams can be revived.' });
      }

      const revived = buildRevivedTeamPayload(team, Date.now());
      await fetch(teamUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(revived)
      });
      const snapshot = await fetchFullSnapshot(baseUrl);
      return res.status(200).json({
        ok: true,
        message: `Gave ${team.teamName} another chance from Level ${revived.maxUnlockedLevel}.`,
        ...snapshot
      });
    }

    if (action === 'deleteTeam') {
      const teamId = sanitizeId(body.teamId);
      if (!teamId) {
        return res.status(400).json({ ok: false, error: 'Missing teamId.' });
      }
      await Promise.all([
        fetch(withAuth(`${baseUrl}/vaultZero/teams/${encodeURIComponent(teamId)}.json`), { method: 'DELETE' }),
        fetch(withAuth(`${baseUrl}/vaultZero/auth/${encodeURIComponent(teamId)}.json`), { method: 'DELETE' })
      ]);
      const snapshot = await fetchFullSnapshot(baseUrl);
      return res.status(200).json({ ok: true, message: 'Team removed.', ...snapshot });
    }

    if (action === 'reset') {
      const [tRes, aRes] = await Promise.all([
        fetch(withAuth(`${baseUrl}/vaultZero/teams.json?shallow=true`)),
        fetch(withAuth(`${baseUrl}/vaultZero/auth.json?shallow=true`))
      ]);
      const tKeys = tRes.ok ? Object.keys((await tRes.json()) || {}) : [];
      const aKeys = aRes.ok ? Object.keys((await aRes.json()) || {}) : [];

      await Promise.all([
        ...tKeys.map((k) => fetch(withAuth(`${baseUrl}/vaultZero/teams/${encodeURIComponent(k)}.json`), { method: 'DELETE' })),
        ...aKeys.map((k) => fetch(withAuth(`${baseUrl}/vaultZero/auth/${encodeURIComponent(k)}.json`), { method: 'DELETE' }))
      ]);

      await writeGameState(baseUrl, {
        status: 'WAITING',
        startedAt: null,
        endedAt: null,
        updatedAt: Date.now()
      });

      const snapshot = await fetchFullSnapshot(baseUrl);
      return res.status(200).json({ ok: true, message: 'All teams cleared and game reset to Standby.', ...snapshot });
    }

    if (action === 'changePassword') {
      if (adminRecord.fromEnv) {
        return res.status(400).json({
          ok: false,
          error: 'Admin password is controlled by Vercel ADMIN_PASSWORD environment variable.'
        });
      }
      const currentPw = String(body.currentPassword || '');
      const nextPw = String(body.newPassword || '');
      if (nextPw.length < 6 || nextPw.length > 64) {
        return res.status(400).json({ ok: false, error: 'New password must be 6 to 64 characters.' });
      }
      const curHash = sha256Hex(`${adminRecord.salt}:${currentPw}`);
      if (!timingSafeHexEqual(curHash, adminRecord.passwordHash)) {
        return res.status(401).json({ ok: false, error: 'Current password is incorrect.' });
      }
      const nextSalt = crypto.randomBytes(8).toString('hex');
      const updatedRecord = {
        username: adminRecord.username,
        salt: nextSalt,
        passwordHash: sha256Hex(`${nextSalt}:${nextPw}`),
        updatedAt: Date.now()
      };
      const putRes = await fetch(withAuth(`${baseUrl}/vaultZero/adminAuth.json`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedRecord)
      });
      if (!putRes.ok) throw new Error('Failed saving new admin password.');

      const nextToken = signAdminToken(updatedRecord);
      return res.status(200).json({ ok: true, token: nextToken, message: 'Admin password updated.' });
    }

    return res.status(400).json({ ok: false, error: 'Unknown admin action.' });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err.message });
  }
};
