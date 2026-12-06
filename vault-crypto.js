/**
 * Vault Zero — Shared Client SHA-256, Salt & Record Sorting Helpers
 */

(function (globalScope) {
  'use strict';

  function sha256Fallback(ascii) {
    function rightRotate(value, amount) { return (value >>> amount) | (value << (32 - amount)); }
    const maxWord = Math.pow(2, 32);
    const words = [];
    const asciiBitLength = ascii.length * 8;
    const hash = [];
    const k = [];
    let primeCounter = 0;
    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += '\x80';
    while (ascii.length % 64 - 56) ascii += '\x00';
    for (let i = 0; i < ascii.length; i++) {
      const j = ascii.charCodeAt(i);
      words[i >> 2] |= j << ((3 - i) % 4) * 8;
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;
    for (let j = 0; j < words.length;) {
      const w = words.slice(j, j += 16);
      const oldHash = hash.slice(0);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15], w2 = w[i - 2];
        const a = hash[0], e = hash[4];
        const temp1 = hash[7] + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) + ((e & hash[5]) ^ ((~e) & hash[6])) + k[i]
          + (w[i] = i < 16 ? w[i] : (w[i - 16] + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) + w[i - 7] + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) | 0);
        const temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash.unshift((temp1 + temp2) | 0);
        hash.pop();
        hash[4] = (hash[4] + temp1) | 0;
      }
      for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    let result = '';
    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? '0' : '') + b.toString(16);
      }
    }
    return result;
  }

  async function sha256Hex(str) {
    try {
      if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
        const data = new TextEncoder().encode(String(str));
        const digest = await crypto.subtle.digest('SHA-256', data);
        return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
      }
    } catch (_) {}
    const utf8 = unescape(encodeURIComponent(String(str)));
    return sha256Fallback(utf8);
  }

  function randomSaltHex() {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(8);
      crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }
    return `${Math.random().toString(16).slice(2, 10)}${Math.random().toString(16).slice(2, 10)}`.slice(0, 16);
  }

  function randomInt(max) {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return buf[0] % max;
    }
    return Math.floor(Math.random() * max);
  }

  function generateRandomSafeCode() {
    const evens = ['0', '2', '4', '6', '8'];
    const allDigits = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
    const lastDigit = evens[randomInt(evens.length)];
    const pool = allDigits.filter((d) => d !== lastDigit);
    const picked = [];
    for (let i = 0; i < 3; i++) {
      const idx = randomInt(pool.length);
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

  function sortRecords(records) {
    return (records || []).slice().sort((a, b) => {
      if ((b.sealsCleared || 0) !== (a.sealsCleared || 0)) return (b.sealsCleared || 0) - (a.sealsCleared || 0);
      if ((b.points || 0) !== (a.points || 0)) return (b.points || 0) - (a.points || 0);
      return (a.elapsedSeconds || 0) - (b.elapsedSeconds || 0);
    });
  }

  function buildRevivedTeamPayload(team, now = Date.now()) {
    const clamp = (v, min, max, fb) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fb;
    };
    const cleared = clamp(team.sealsCleared, 0, 4, 0);
    const maxLvl = clamp(team.maxUnlockedLevel, 1, 4, Math.min(4, cleared + 1));
    const fuseBoxOpen = Boolean(team.fuseBoxOpen);
    const curSafeAtt = clamp(team.attemptsLeft, 0, 5, 5);
    const curRidAtt = clamp(team.riddleAttemptsLeft, 0, 2, 2);
    const curCellAtt = clamp(team.cellDeclareAttemptsLeft, 0, 2, 2);
    const curWeighs = clamp(team.weighsRemaining, 0, 2, 2);
    const curLatchAtt = clamp(team.fuseLatchAttemptsLeft, 0, 2, 2);
    const curStage1Secs = clamp(team.fuseStage1Countdown, 0, 180, 180);
    const curCutAtt = clamp(team.wireCutAttemptsLeft, 0, 2, 2);
    const curFuseSecs = clamp(team.fuseCountdown, 0, 60, 60);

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

  globalScope.VaultCrypto = {
    sha256Hex,
    randomSaltHex,
    generateRandomSafeCode,
    normalizeSafeCode,
    sortRecords,
    buildRevivedTeamPayload
  };
})(typeof window !== 'undefined' ? window : globalThis);
