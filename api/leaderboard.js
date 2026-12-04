/**
 * Vercel Serverless Endpoint: /api/leaderboard
 * Handles Team Registration, Team Login (refresh resume), per-team progress writes
 * gated by global gameState (WAITING / LIVE / ENDED), and Edge-cached leaderboard reads.
 */

const {
  crypto,
  getFirebaseBaseUrl,
  withAuth,
  makeCanonicalTeamId,
  sanitizeId,
  sha256Hex,
  timingSafeHexEqual,
  normalizeGameState,
  buildTeamPayload,
  sortRecords,
  loadAdminRecord,
  signAdminToken
} = require('./_vault-db');

const TERMINAL_STATUSES = new Set(['ESCAPED', 'FAILED', 'SURRENDERED', 'CLOSED']);

async function fetchGameState(baseUrl) {
  const [gsRes, evRes] = await Promise.all([
    fetch(withAuth(`${baseUrl}/vaultZero/gameState.json`)),
    fetch(withAuth(`${baseUrl}/vaultZero/eventEnded.json`))
  ]);
  const gsRaw = gsRes.ok ? await gsRes.json() : null;
  const evRaw = evRes.ok ? await evRes.json() : false;
  return normalizeGameState(gsRaw, evRaw);
}

module.exports = async function handler(req, res) {
  const baseUrl = getFirebaseBaseUrl();
  if (!baseUrl) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: false,
      mode: 'unconfigured',
      teams: [],
      gameState: { status: 'WAITING', startedAt: null, endedAt: null, updatedAt: 0 },
      eventEnded: false
    });
  }

  if (req.method === 'GET') {
    try {
      const [teamsRes, gsRes, eventRes] = await Promise.all([
        fetch(withAuth(`${baseUrl}/vaultZero/teams.json`)),
        fetch(withAuth(`${baseUrl}/vaultZero/gameState.json`)),
        fetch(withAuth(`${baseUrl}/vaultZero/eventEnded.json`))
      ]);

      if (!teamsRes.ok) {
        throw new Error(`Firebase read failed (${teamsRes.status})`);
      }

      const teamsObj = await teamsRes.json();
      const gsRaw = gsRes.ok ? await gsRes.json() : null;
      const eventEndedVal = eventRes.ok ? await eventRes.json() : false;
      const gameState = normalizeGameState(gsRaw, eventEndedVal);

      const list = teamsObj && typeof teamsObj === 'object'
        ? Object.values(teamsObj).filter((item) => item && typeof item === 'object' && item.teamId && item.teamName)
        : [];

      res.setHeader('Cache-Control', 'public, s-maxage=2, stale-while-revalidate=5');
      return res.status(200).json({
        ok: true,
        mode: 'firebase-rtdb',
        gameState,
        eventEnded: gameState.status === 'ENDED',
        teams: sortRecords(list)
      });
    } catch (err) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(502).json({
        ok: false,
        mode: 'firebase-error',
        error: err.message
      });
    }
  }

  if (req.method === 'POST') {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const action = String(body.action || 'upsert');

      if (action === 'register') {
        const teamName = String(body.teamName || '').trim().slice(0, 40);
        const password = String(body.password || '');
        const members = String(body.members || '').trim().slice(0, 120);
        if (teamName.length < 2) {
          return res.status(400).json({ ok: false, error: 'Team name must be at least 2 characters.' });
        }
        if (members.length < 2) {
          return res.status(400).json({ ok: false, error: 'Please enter team member names.' });
        }
        if (password.length < 4 || password.length > 64) {
          return res.status(400).json({ ok: false, error: 'Password must be 4 to 64 characters.' });
        }

        const gameState = await fetchGameState(baseUrl);
        if (gameState.status === 'ENDED') {
          return res.status(403).json({
            ok: false,
            error: 'This round has already been ended by the Admin.'
          });
        }

        // Prevent teams from registering the reserved Admin username
        try {
          const admRes = await fetch(withAuth(`${baseUrl}/vaultZero/adminAuth.json`));
          const admData = admRes.ok ? await admRes.json() : null;
          const reserved = (admData && admData.username ? admData.username : 'vaultadmin').toLowerCase();
          if (teamName.toLowerCase() === reserved || teamName.toLowerCase() === 'admin') {
            return res.status(403).json({
              ok: false,
              error: 'That name is reserved for Admin access. Use Team / Admin Login or pick another team name.'
            });
          }
        } catch (_) {}

        const teamId = makeCanonicalTeamId(teamName);
        const authUrl = withAuth(`${baseUrl}/vaultZero/auth/${encodeURIComponent(teamId)}.json`);
        const existingAuthRes = await fetch(authUrl);
        if (existingAuthRes.ok) {
          const existingAuth = await existingAuthRes.json();
          if (existingAuth !== null) {
            return res.status(409).json({
              ok: false,
              error: 'This team name is already registered. Switch to Team Login and enter your password.'
            });
          }
        }

        const salt = crypto.randomBytes(8).toString('hex');
        const passwordHash = sha256Hex(`${salt}:${password}`);
        const authPayload = {
          teamId,
          teamName,
          salt,
          passwordHash,
          createdAt: Date.now()
        };

        const putAuthRes = await fetch(authUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(authPayload)
        });
        if (putAuthRes.status === 401 || putAuthRes.status === 403) {
          return res.status(409).json({
            ok: false,
            error: 'Team name already exists. Use Team Login to resume.'
          });
        }
        if (!putAuthRes.ok) {
          throw new Error(`Firebase auth write failed (${putAuthRes.status})`);
        }

        const initialTeam = buildTeamPayload({
          teamId,
          teamName,
          members: body.members || '',
          teamCode: body.teamCode || 'TEAM',
          status: 'ACTIVE',
          reason: gameState.status === 'LIVE' ? 'Registered & entered Station I' : 'Registered — Waiting for Host Start',
          points: body.points ?? 500,
          sealsCleared: 0,
          hintsUsed: 0,
          elapsedSeconds: 0,
          maxUnlockedLevel: 1,
          purchasedHints: []
        });

        const teamUrl = withAuth(`${baseUrl}/vaultZero/teams/${encodeURIComponent(teamId)}.json`);
        const putTeamRes = await fetch(teamUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(initialTeam)
        });
        if (!putTeamRes.ok) {
          throw new Error(`Firebase team write failed (${putTeamRes.status})`);
        }

        return res.status(200).json({ ok: true, mode: 'firebase-rtdb', gameState, payload: initialTeam });
      }

      if (action === 'login') {
        const teamName = String(body.teamName || '').trim().slice(0, 40);
        const password = String(body.password || '');
        if (teamName.length < 2 || !password) {
          return res.status(400).json({ ok: false, error: 'Enter both your team name and password.' });
        }

        const teamId = makeCanonicalTeamId(teamName);
        const [authRes, teamRes, gameState] = await Promise.all([
          fetch(withAuth(`${baseUrl}/vaultZero/auth/${encodeURIComponent(teamId)}.json`)),
          fetch(withAuth(`${baseUrl}/vaultZero/teams/${encodeURIComponent(teamId)}.json`)),
          fetchGameState(baseUrl)
        ]);

        if (!authRes.ok) {
          throw new Error(`Firebase auth read failed (${authRes.status})`);
        }
        const authData = await authRes.json();
        if (!authData || !authData.salt || !authData.passwordHash) {
          // Check Admin credentials transparently on login if not a registered team
          try {
            const adminRecord = await loadAdminRecord(baseUrl);
            if (adminRecord && teamName.toLowerCase() === String(adminRecord.username || '').toLowerCase()) {
              const adminHash = sha256Hex(`${adminRecord.salt}:${password}`);
              if (!timingSafeHexEqual(adminHash, adminRecord.passwordHash)) {
                return res.status(401).json({ ok: false, error: 'Incorrect password for Admin.' });
              }
              return res.status(200).json({
                ok: true,
                mode: 'firebase-rtdb',
                isAdmin: true,
                token: signAdminToken(adminRecord),
                username: adminRecord.username,
                gameState
              });
            }
          } catch (_) {}

          return res.status(404).json({
            ok: false,
            error: 'Team not found. Check spelling or register as a new team.'
          });
        }

        const candidateHash = sha256Hex(`${authData.salt}:${password}`);
        if (!timingSafeHexEqual(candidateHash, authData.passwordHash)) {
          return res.status(401).json({
            ok: false,
            error: 'Incorrect password for this team.'
          });
        }

        const rawTeam = teamRes.ok ? await teamRes.json() : null;
        const payload = buildTeamPayload(rawTeam || {
          teamId,
          teamName: authData.teamName || teamName,
          status: 'ACTIVE',
          points: 500
        });

        return res.status(200).json({ ok: true, mode: 'firebase-rtdb', gameState, payload });
      }

      // Progress upsert
      const teamName = String(body.teamName || '').trim().slice(0, 40);
      const teamId = sanitizeId(body.teamId || makeCanonicalTeamId(teamName));
      if (!teamId || teamName.length < 2) {
        return res.status(400).json({ ok: false, error: 'Invalid teamId or teamName' });
      }

      const [authRes, teamRes, gameState] = await Promise.all([
        fetch(withAuth(`${baseUrl}/vaultZero/auth/${encodeURIComponent(teamId)}.json`)),
        fetch(withAuth(`${baseUrl}/vaultZero/teams/${encodeURIComponent(teamId)}.json`)),
        fetchGameState(baseUrl)
      ]);

      const authExists = authRes.ok ? await authRes.json() : null;
      if (!authExists) {
        return res.status(403).json({ ok: false, error: 'Only registered teams can record progress.' });
      }

      const existingTeam = teamRes.ok ? await teamRes.json() : null;
      if (gameState.status === 'WAITING') {
        return res.status(403).json({ ok: false, error: 'Game has not been started by Admin yet.' });
      }
      if (gameState.status === 'ENDED') {
        if (existingTeam && TERMINAL_STATUSES.has(existingTeam.status)) {
          return res.status(200).json({ ok: true, mode: 'firebase-rtdb', gameState, payload: existingTeam });
        }
        body.status = 'CLOSED';
        body.reason = body.reason || 'Event ended by Admin';
      }

      const payload = buildTeamPayload({ ...body, teamId, teamName }, existingTeam || {});
      const targetUrl = withAuth(`${baseUrl}/vaultZero/teams/${encodeURIComponent(teamId)}.json`);
      const fbRes = await fetch(targetUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!fbRes.ok) {
        throw new Error(`Firebase write failed (${fbRes.status})`);
      }

      return res.status(200).json({ ok: true, mode: 'firebase-rtdb', gameState, payload });
    } catch (err) {
      return res.status(502).json({
        ok: false,
        mode: 'firebase-error',
        error: err.message
      });
    }
  }

  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ ok: false, error: 'Method not allowed' });
};
