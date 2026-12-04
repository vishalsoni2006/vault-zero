/**
 * Vercel Serverless Endpoint: /api/leaderboard
 * Bridges Vault Zero with Firebase Realtime Database REST API.
 * - Uses per-team PUT writes (/vaultZero/teams/:teamId.json) for lock-free 500+ concurrency.
 * - Uses Vercel Edge caching (s-maxage=2, stale-while-revalidate=5) on GET to absorb read spikes.
 */

const VALID_STATUSES = new Set(['ACTIVE', 'ESCAPED', 'FAILED', 'SURRENDERED']);

const DEFAULT_FIREBASE_URL = 'https://vault0-6bc43-default-rtdb.firebaseio.com';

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

function sanitizeId(raw) {
  return String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 64);
}

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function sortRecords(list) {
  return list.sort((a, b) => {
    if (b.sealsCleared !== a.sealsCleared) return b.sealsCleared - a.sealsCleared;
    if (b.points !== a.points) return b.points - a.points;
    return a.elapsedSeconds - b.elapsedSeconds;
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
        ? Object.values(teamsObj).filter((item) => item && typeof item === 'object' && item.teamId)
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
      const teamId = sanitizeId(body.teamId);
      const teamName = String(body.teamName || '').trim().slice(0, 40);

      if (!teamId || teamName.length < 2) {
        return res.status(400).json({ ok: false, error: 'Invalid teamId or teamName' });
      }

      const status = VALID_STATUSES.has(body.status) ? body.status : 'ACTIVE';
      const payload = {
        teamId,
        teamName,
        members: String(body.members || '').trim().slice(0, 120),
        teamCode: String(body.teamCode || 'TEAM').trim().slice(0, 16),
        gameNumber: 3,
        gameName: 'Vault Zero',
        status,
        reason: String(body.reason || '').trim().slice(0, 140),
        sealsCleared: clampInt(body.sealsCleared, 0, 4, 0),
        points: clampInt(body.points, 0, 5000, 500),
        hintsUsed: clampInt(body.hintsUsed, 0, 20, 0),
        elapsedSeconds: clampInt(body.elapsedSeconds, 0, 86400, 0),
        updatedAt: Date.now()
      };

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
