/**
 * Shared Firebase RTDB & Security Helpers for Vercel Serverless Routes
 */

const crypto = require('crypto');

const DEFAULT_FIREBASE_URL = 'https://vault0-6bc43-default-rtdb.firebaseio.com';
const VALID_STATUSES = new Set(['ACTIVE', 'ESCAPED', 'FAILED', 'SURRENDERED', 'CLOSED']);
const VALID_GAME_STATES = new Set(['WAITING', 'LIVE', 'ENDED']);

function getFirebaseBaseUrl() {
  const raw = (process.env.FIREBASE_DATABASE_URL || DEFAULT_FIREBASE_URL).trim();
  return raw ? raw.replace(/\/+$/, '') : '';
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

function generateRandomSafeCode() {
  const evens = ['0', '2', '4', '6', '8'];
  const allDigits = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  const lastDigit = evens[crypto.randomInt(evens.length)];
  const pool = allDigits.filter((d) => d !== lastDigit);
  const picked = [];
  for (let i = 0; i < 3; i++) {
    const idx = crypto.randomInt(pool.length);
    picked.push(pool[idx]);
    pool.splice(idx, 1);
  }
  picked.push(lastDigit);
  return picked.join('');
}

function normalizeSafeCode(val) {
  const raw = Array.isArray(val) && val.length === 4 ? val.join('') : val;
  const str = String(raw || '').trim();
  if (/^\d{4}$/.test(str) && new Set(str.split('')).size === 4) {
    return str;
  }
  return '';
}

function normalizeGameState(rawState, rawEventEnded) {
  let status = rawState && VALID_GAME_STATES.has(rawState.status) ? rawState.status : 'WAITING';
  if ((!rawState || !rawState.status) && (rawEventEnded === true || rawEventEnded === 'true')) {
    status = 'ENDED';
  }
  return {
    status,
    startedAt: rawState && typeof rawState.startedAt === 'number' ? rawState.startedAt : null,
    endedAt: rawState && typeof rawState.endedAt === 'number' ? rawState.endedAt : null,
    proctorStrict: rawState && typeof rawState.proctorStrict === 'boolean' ? rawState.proctorStrict : true,
    announcement: rawState && typeof rawState.announcement === 'string' ? rawState.announcement.slice(0, 200) : '',
    updatedAt: rawState && typeof rawState.updatedAt === 'number' ? rawState.updatedAt : 0
  };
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
    safeCode: normalizeSafeCode(existing.safeCode) || normalizeSafeCode(body.safeCode) || generateRandomSafeCode(),
    attemptsLeft: clampInt(body.attemptsLeft ?? existing.attemptsLeft, 0, 5, 5),
    riddleAttemptsLeft: clampInt(body.riddleAttemptsLeft ?? existing.riddleAttemptsLeft, 0, 2, 2),
    weighsRemaining: clampInt(body.weighsRemaining ?? existing.weighsRemaining, 0, 2, 2),
    cellDeclareAttemptsLeft: clampInt(body.cellDeclareAttemptsLeft ?? existing.cellDeclareAttemptsLeft, 0, 2, 2),
    fuseLatchAttemptsLeft: clampInt(body.fuseLatchAttemptsLeft ?? existing.fuseLatchAttemptsLeft, 0, 2, 2),
    fuseStage1Countdown: clampInt(body.fuseStage1Countdown ?? existing.fuseStage1Countdown, 0, 180, 180),
    fuseBoxOpen: Boolean(body.fuseBoxOpen ?? existing.fuseBoxOpen ?? false),
    fuseCountdown: clampInt(body.fuseCountdown ?? existing.fuseCountdown, 0, 60, 60),
    wireCutAttemptsLeft: clampInt(body.wireCutAttemptsLeft ?? existing.wireCutAttemptsLeft, 0, 2, 2),
    tabWarnings: clampInt(body.tabWarnings ?? existing.tabWarnings, 0, 10, 0),
    updatedAt: Date.now()
  };
}

function buildRevivedTeamPayload(team, now = Date.now()) {
  const cleared = clampInt(team.sealsCleared, 0, 4, 0);
  const maxLvl = clampInt(team.maxUnlockedLevel, 1, 4, Math.min(4, cleared + 1));
  const fuseBoxOpen = Boolean(team.fuseBoxOpen);
  const curSafeAtt = clampInt(team.attemptsLeft, 0, 5, 5);
  const curRidAtt = clampInt(team.riddleAttemptsLeft, 0, 2, 2);
  const curCellAtt = clampInt(team.cellDeclareAttemptsLeft, 0, 2, 2);
  const curWeighs = clampInt(team.weighsRemaining, 0, 2, 2);
  const curLatchAtt = clampInt(team.fuseLatchAttemptsLeft, 0, 2, 2);
  const curStage1Secs = clampInt(team.fuseStage1Countdown, 0, 180, 180);
  const curCutAtt = clampInt(team.wireCutAttemptsLeft, 0, 2, 2);
  const curFuseSecs = clampInt(team.fuseCountdown, 0, 60, 60);

  return {
    ...team,
    status: 'ACTIVE',
    reason: `Given another chance by Admin (Level ${maxLvl})`,
    sealsCleared: cleared,
    maxUnlockedLevel: maxLvl,
    attemptsLeft: cleared < 1 && curSafeAtt <= 0 ? 5 : curSafeAtt,
    riddleAttemptsLeft: cleared < 2 && curRidAtt <= 0 ? 2 : curRidAtt,
    cellDeclareAttemptsLeft: cleared < 3 && curCellAtt <= 0 ? 2 : curCellAtt,
    weighsRemaining: cleared < 3 && curCellAtt <= 0 ? 2 : curWeighs,
    fuseLatchAttemptsLeft: cleared < 4 && !fuseBoxOpen && (curLatchAtt <= 0 || curStage1Secs <= 0) ? 2 : curLatchAtt,
    fuseStage1Countdown: cleared < 4 && !fuseBoxOpen && (curLatchAtt <= 0 || curStage1Secs <= 0) ? 180 : curStage1Secs,
    wireCutAttemptsLeft: cleared < 4 && fuseBoxOpen && (curCutAtt <= 0 || curFuseSecs <= 0) ? 2 : curCutAtt,
    fuseCountdown: cleared < 4 && fuseBoxOpen && (curCutAtt <= 0 || curFuseSecs <= 0) ? 60 : curFuseSecs,
    tabWarnings: 0,
    updatedAt: now
  };
}

function sortRecords(list) {
  return list.sort((a, b) => {
    if ((b.sealsCleared || 0) !== (a.sealsCleared || 0)) return (b.sealsCleared || 0) - (a.sealsCleared || 0);
    if ((b.points || 0) !== (a.points || 0)) return (b.points || 0) - (a.points || 0);
    return (a.elapsedSeconds || 0) - (b.elapsedSeconds || 0);
  });
}

function signAdminToken(adminRecord) {
  const exp = Date.now() + 12 * 60 * 60 * 1000;
  const key = `${adminRecord.salt}:${adminRecord.passwordHash}`;
  const sig = sha256Hex(`${adminRecord.username}|${exp}|${key}`);
  return `${encodeURIComponent(adminRecord.username)}.${exp}.${sig}`;
}

function verifyAdminToken(token, adminRecord) {
  if (!token || typeof token !== 'string' || !adminRecord || !adminRecord.passwordHash) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const username = decodeURIComponent(parts[0]);
  const exp = Number(parts[1]);
  const sig = parts[2];
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  if (username.toLowerCase() !== String(adminRecord.username || '').toLowerCase()) return false;
  const key = `${adminRecord.salt}:${adminRecord.passwordHash}`;
  const expected = sha256Hex(`${adminRecord.username}|${exp}|${key}`);
  return timingSafeHexEqual(sig, expected);
}

async function loadAdminRecord(baseUrl) {
  const envUser = (process.env.ADMIN_USERNAME || '').trim();
  const envPass = (process.env.ADMIN_PASSWORD || '').trim();
  if (envPass) {
    const salt = 'env_vault_zero_salt';
    return {
      username: envUser || 'admin',
      salt,
      passwordHash: sha256Hex(`${salt}:${envPass}`),
      fromEnv: true
    };
  }

  const res = await fetch(withAuth(`${baseUrl}/vaultZero/adminAuth.json`));
  if (!res.ok) throw new Error(`Failed reading adminAuth (${res.status})`);
  const data = await res.json();
  return data && data.passwordHash ? data : null;
}

module.exports = {
  crypto,
  VALID_STATUSES,
  VALID_GAME_STATES,
  getFirebaseBaseUrl,
  withAuth,
  makeCanonicalTeamId,
  sanitizeId,
  clampInt,
  sha256Hex,
  timingSafeHexEqual,
  normalizeGameState,
  generateRandomSafeCode,
  normalizeSafeCode,
  buildTeamPayload,
  buildRevivedTeamPayload,
  sortRecords,
  loadAdminRecord,
  signAdminToken,
  verifyAdminToken
};
