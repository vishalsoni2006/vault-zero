/**
 * Vercel Serverless Endpoint: /api/leaderboard
 * Handles Team Registration (password creation), Team Login (refresh resume),
 * per-team progress updates to Firebase RTDB, and Edge-cached leaderboard reads.
 */

const crypto = require('crypto');

const DEFAULT_FIREBASE_URL = 'https://vault0-6bc43-default-rtdb.firebaseio.com';
const VALID_STATUSES = new Set(['ACTIVE', 'ESCAPED', 'FAILED', 'SURRENDERED']);

function getFirebaseBaseUrl() {
  const raw = (process.env.FIREBASE_DATABASE_URL || DEFAULT_FIREBASE_URL).trim();
  if (!raw) return '';
  return raw.replace(/\/+$/, '');
}

function withAuth(url) {
  const secret = (process.env.FIREBASE_DB_AUTH || '').trim();
  if (!secret) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}auth=${encodeURIComponent(secret)}`;
}

function normalizeTeamNameKey(name) {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function fnv1aHex(str) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0').slice(0, 6);
}

function makeCanonicalTeamId(teamName) {
  const normalized = normalizeTeamNameKey(teamName);
  const slug = normalized.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 28) || 'team';
  return `team_${slug}_${fnv1aHex(normalized)}`;
}

function sanitizeId(raw) {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
}

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function sha256Hex(str) {
  return crypto.createHash('sha256').update(String(str)).digest('hex');
}

function timingSafeHexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function normalizePurchasedHints(val) {
  if (!Array.isArray(val)) return [];
  const allowed = new Set(['1_1', '1_2', '2_1', '2_2', '3_1', '3_2', '4_1', '4_2']);
  return val.filter((item) => typeof item === 'string' && allowed.has(item));
}

function buildTeamPayload(body, existing = {}) {
  const teamId = sanitizeId(body.teamId || existing.teamId);
  const teamName = String(body.teamName || existing.teamName || '').trim().slice(0, 40);
  const status = VALID_STATUSES.has(body.status) ? body.status : (existing.status || 'ACTIVE');

  return {
    teamId,
    teamName,
    members: String(body.members ?? existing.members ?? '').trim().slice(0, 120),
    teamCode: String(body.teamCode || existing.teamCode || 'TEAM').trim().slice(0, 16),
    gameNumber: 3,
    gameName: 'Vault Zero',
    status,
    reason: String(body.reason ?? existing.reason ?? '').trim().slice(0, 140),
    sealsCleared: clampInt(body.sealsCleared ?? existing.sealsCleared, 0, 4, 0),
    points: clampInt(body.points ?? existing.points, 0, 5000, 500),
    hintsUsed: clampInt(body.hintsUsed ?? existing.hintsUsed, 0, 20, 0),
    elapsedSeconds: clampInt(body.elapsedSeconds ?? existing.elapsedSeconds, 0, 86400, 0),
    maxUnlockedLevel: clampInt(body.maxUnlockedLevel ?? existing.maxUnlockedLevel, 1, 4, 1),
    purchasedHints: normalizePurchasedHints(body.purchasedHints ?? existing.purchasedHints),
    attemptsLeft: clampInt(body.attemptsLeft ?? existing.attemptsLeft, 0, 6, 6),
    riddleAttemptsLeft: clampInt(body.riddleAttemptsLeft ?? existing.riddleAttemptsLeft, 0, 4, 4),
    weighsRemaining: clampInt(body.weighsRemaining ?? existing.weighsRemaining, 0, 2, 2),
    cellDeclareAttemptsLeft: clampInt(body.cellDeclareAttemptsLeft ?? existing.cellDeclareAttemptsLeft, 0, 2, 2),
    fuseLatchAttemptsLeft: clampInt(body.fuseLatchAttemptsLeft ?? existing.fuseLatchAttemptsLeft, 0, 3, 3),
    fuseBoxOpen: Boolean(body.fuseBoxOpen ?? existing.fuseBoxOpen ?? false),
    fuseCountdown: clampInt(body.fuseCountdown ?? existing.fuseCountdown, 0, 60, 60),
    wireCutAttemptsLeft: clampInt(body.wireCutAttemptsLeft ?? existing.wireCutAttemptsLeft, 0, 2, 2),
    updatedAt: Date.now()
  };
}

function sortRecords(list) {
  return list.sort((a, b) => {
    if ((b.sealsCleared || 0) !== (a.sealsCleared || 0)) return (b.sealsCleared || 0) - (a.sealsCleared || 0);
    if ((b.points || 0) !== (a.points || 0)) return (b.points || 0) - (a.points || 0);
    return (a.elapsedSeconds || 0) - (b.elapsedSeconds || 0);
  });
}

module.exports = async function handler(req, res) {
  const baseUrl = getFirebaseBaseUrl();
  if (!baseUrl) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({
      ok: false,
      mode: 'unconfigured',
      teams: [],
      eventEnded: false
    });
  }

  if (req.method === 'GET') {
    try {
      const teamsUrl = withAuth(`${baseUrl}/vaultZero/teams.json`);
      const eventUrl = withAuth(`${baseUrl}/vaultZero/eventEnded.json`);

      const [teamsRes, eventRes] = await Promise.all([fetch(teamsUrl), fetch(eventUrl)]);
      if (!teamsRes.ok) {
        throw new Error(`Firebase read failed (${teamsRes.status})`);
      }

      const teamsObj = await teamsRes.json();
      const eventEndedVal = eventRes.ok ? await eventRes.json() : false;

      const list = teamsObj && typeof teamsObj === 'object'
        ? Object.values(teamsObj).filter((item) => item && typeof item === 'object' && item.teamId && item.teamName)
        : [];

      res.setHeader('Cache-Control', 'public, s-maxage=2, stale-while-revalidate=5');
      return res.status(200).json({
        ok: true,
        mode: 'firebase-rtdb',
        eventEnded: eventEndedVal === true || eventEndedVal === 'true',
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
        if (teamName.length < 2) {
          return res.status(400).json({ ok: false, error: 'Team name must be at least 2 characters.' });
        }
        if (password.length < 4 || password.length > 64) {
          return res.status(400).json({ ok: false, error: 'Password must be 4 to 64 characters.' });
        }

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
          reason: 'Registered & entered Station I',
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

        return res.status(200).json({ ok: true, mode: 'firebase-rtdb', payload: initialTeam });
      }

      if (action === 'login') {
        const teamName = String(body.teamName || '').trim().slice(0, 40);
        const password = String(body.password || '');
        if (teamName.length < 2 || !password) {
          return res.status(400).json({ ok: false, error: 'Enter both your team name and password.' });
        }

        const teamId = makeCanonicalTeamId(teamName);
        const authUrl = withAuth(`${baseUrl}/vaultZero/auth/${encodeURIComponent(teamId)}.json`);
        const teamUrl = withAuth(`${baseUrl}/vaultZero/teams/${encodeURIComponent(teamId)}.json`);

        const [authRes, teamRes] = await Promise.all([fetch(authUrl), fetch(teamUrl)]);
        if (!authRes.ok) {
          throw new Error(`Firebase auth read failed (${authRes.status})`);
        }
        const authData = await authRes.json();
        if (!authData || !authData.salt || !authData.passwordHash) {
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

        return res.status(200).json({ ok: true, mode: 'firebase-rtdb', payload });
      }

      // Default: 'upsert' team progress only if team is registered in /vaultZero/auth
      const teamName = String(body.teamName || '').trim().slice(0, 40);
      const teamId = sanitizeId(body.teamId || makeCanonicalTeamId(teamName));
      if (!teamId || teamName.length < 2) {
        return res.status(400).json({ ok: false, error: 'Invalid teamId or teamName' });
      }

      const authCheckUrl = withAuth(`${baseUrl}/vaultZero/auth/${encodeURIComponent(teamId)}.json`);
      const authCheckRes = await fetch(authCheckUrl);
      const authExists = authCheckRes.ok ? await authCheckRes.json() : null;
      if (!authExists) {
        return res.status(403).json({ ok: false, error: 'Only registered teams can record progress.' });
      }

      const payload = buildTeamPayload({ ...body, teamId, teamName });
      const targetUrl = withAuth(`${baseUrl}/vaultZero/teams/${encodeURIComponent(teamId)}.json`);
      const fbRes = await fetch(targetUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!fbRes.ok) {
        throw new Error(`Firebase write failed (${fbRes.status})`);
      }

      return res.status(200).json({ ok: true, mode: 'firebase-rtdb', payload });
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
