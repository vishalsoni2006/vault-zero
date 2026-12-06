/**
 * VAULT ZERO — GAME 03 ESCAPE ENGINE
 * Mandatory Team Entry, Firebase RTDB / Vercel Edge Sync (500+ Scale), Sequential Locks & Wait Hall
 */

(function () {
  'use strict';

  const ACTIVE_TEAM_KEY = 'p0_active_team';
  const ACTIVE_GAME_KEY = 'p0_active_game';
  const LEGACY_LEADERBOARD_KEY = 'p0_vault_zero_leaderboard';
  const LAST_TEAM_NAME_KEY = 'p0_vault_zero_last_team';
  const EVENT_ENDED_KEY = 'p0_vault_zero_event_ended';

  const HINT_COSTS = { 1: 50, 2: 100 };
  const STARTING_POINTS = 500;
  const LEVEL_REWARD_POINTS = 100;
  const PAGE_SIZE = 50;

  function generateSafeCodeArray() {
    if (window.VaultCrypto && typeof window.VaultCrypto.generateRandomSafeCode === 'function') {
      return window.VaultCrypto.generateRandomSafeCode().split('');
    }
    const evens = ['0', '2', '4', '6', '8'];
    const allDigits = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
    const lastDigit = evens[Math.floor(Math.random() * evens.length)];
    const pool = allDigits.filter((d) => d !== lastDigit);
    const picked = [];
    for (let i = 0; i < 3; i++) {
      const idx = Math.floor(Math.random() * pool.length);
      picked.push(pool[idx]);
      pool.splice(idx, 1);
    }
    picked.push(lastDigit);
    return picked;
  }

  function parseSafeCodeArray(raw) {
    if (window.VaultCrypto && typeof window.VaultCrypto.normalizeSafeCode === 'function') {
      const normalized = window.VaultCrypto.normalizeSafeCode(raw);
      return normalized ? normalized.split('') : null;
    }
    const candidate = Array.isArray(raw) && raw.length === 4 ? raw.join('') : String(raw || '').trim();
    return /^\d{4}$/.test(candidate) && new Set(candidate.split('')).size === 4 ? candidate.split('') : null;
  }

  const SEAL_SCHEMATICS = {
    seal1: {
      level: 1,
      title: '4-Digit Code Lock',
      badge: 'LEVEL 01 GUIDE',
      role: 'Guess the 4-digit secret code',
      status: 'ACTIVE',
      unlocked: false,
      svg: '<svg viewBox="0 0 40 40" width="56" height="56" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="20" cy="20" r="14"/><circle cx="20" cy="20" r="5"/><path d="M20 6v4M20 30v4M6 20h4M30 20h4M10.1 10.1l2.8 2.8M27.1 27.1l2.8 2.8M29.9 10.1l-2.8 2.8M12.9 27.1l-2.8 2.8"/></svg>',
      background: 'You need to find a secret 4-digit code with no repeated numbers. You only get 5 tries.',
      override: 'Enter 4 digits and press ENT. Green = right number & spot, Yellow = right number in wrong spot, Red = not in the code.',
      clue: 'Try two guesses with different numbers first (like 1234 and 5678) to quickly find which numbers are used.'
    },
    seal2: {
      level: 2,
      title: '3-Ring Riddle Gate',
      badge: 'LEVEL 02 GUIDE',
      role: 'Solve the 3 riddles',
      status: 'LOCKED',
      unlocked: false,
      svg: '<svg viewBox="0 0 40 40" width="56" height="56" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="8" y="6" width="24" height="28" rx="2"/><circle cx="20" cy="16" r="5"/><path d="M13 26h14M15 30h10"/></svg>',
      background: 'Three riddles block the door. You have 2 tries to pick the right answer for each ring.',
      override: 'Read Riddles I, II, and III, use the up/down arrows to pick the answers for Ring I, II, and III, and click Check Answer.',
      clue: 'None of the answers are physical objects — think of things tied to sound, walking, and quiet.'
    },
    seal3: {
      level: 3,
      title: 'Balance Scale — Find Heavy Cell',
      badge: 'LEVEL 03 GUIDE',
      role: 'Find the 1 heavy cell (120 g)',
      status: 'LOCKED',
      unlocked: false,
      svg: '<svg viewBox="0 0 40 40" width="56" height="56" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M20 7v26M14 33h12M8 14h24"/><path d="M8 14l-4 10h8l-4-10zM32 14l-4 10h8l-4-10z"/></svg>',
      background: 'Out of 8 cells (A–H), seven weigh 100 g and one heavier cell weighs 120 g. Find the heavy one.',
      override: 'Click cells to put them on the Left or Right pan and click Weigh Pans (2 weighs max). Then choose the heavy cell below (2 tries max).',
      clue: 'Weigh 3 cells vs 3 cells first and keep 2 aside so one weigh eliminates most cells right away.'
    },
    seal4: {
      level: 4,
      title: 'Wire Box — Color & Wire Cut',
      badge: 'LEVEL 04 GUIDE',
      role: 'Match the 4 colors and cut the safe wire',
      status: 'LOCKED',
      unlocked: false,
      svg: '<svg viewBox="0 0 40 40" width="56" height="56" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="9" y="6" width="22" height="28" rx="2"/><path d="M21 11l-5 9h6l-3 9"/></svg>',
      background: 'Final challenge with two parts: Part A gives 3 minutes & 2 tries to match the 4 wire colors; Part B gives 60 seconds & 2 cuts to cut the safe wire.',
      override: 'Part A: Match Riddles I–IV to Terminals 01–04 from Left to Right. Part B: Use the wavelength rule/hint to cut the safe wire.',
      clue: 'Solve Riddles I–IV from Left to Right first, then compare light wavelengths in Part B.'
    }
  };

  const State = {
    teamId: `t_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
    teamName: 'Pending Check-In',
    teamMembers: '',
    teamCode: 'TEAM',
    returnUrl: '',
    hostLocked: false,
    teamEntered: false,
    isAdminPreview: false,
    authMode: 'register',
    authSubmitting: false,

    firebaseUrl: '',
    leaderboardPath: 'vaultZero/teams',
    authPath: 'vaultZero/auth',
    gameStatePath: 'vaultZero/gameState',
    eventStatePath: 'vaultZero/eventEnded',
    storageMode: 'Firebase Synced',
    remoteGameStatus: 'WAITING',
    proctorStrict: true,
    remoteAnnouncement: '',
    tabSwitchWarnings: 0,
    lastTabEventAt: 0,
    fullscreenTransitionAt: 0,
    proctorAckPending: false,
    eventEndedRemote: false,
    lastSubmittedEntry: null,
    soundEnabled: true,
    introActive: false,
    introAutoCloseTimer: null,
    audioCtx: null,
    introAudioNodes: [],
    introTimers: [],
    cachedTeams: [],
    lbPage: 1,
    waitPage: 1,
    pollTimeout: null,
    syncTimer: null,

    currentLevel: 1,
    maxUnlockedLevel: 1,
    sealsCleared: 0,
    points: STARTING_POINTS,
    purchasedHints: new Set(),
    hintsPaidCount: 0,
    startTime: Date.now(),
    elapsedSeconds: 0,
    timerInterval: null,
    gameEndedForTeam: false,
    endedAtMs: 0,

    // Level 1: Airlock Safe (5 attempts)
    safeCode: generateSafeCodeArray(),
    currentDigits: [],
    attemptsLeft: 5,
    safeCracked: false,

    // Level 2: Ephemera Riddle Dials (4 attempts)
    tumbler1Options: ['SHADOW', 'ECHO', 'WIND', 'MIRROR', 'THUNDER'],
    tumbler2Options: ['TIME', 'FOOTSTEPS', 'BREATH', 'MEMORY', 'HORIZON'],
    tumbler3Options: ['GLASS', 'ICE', 'SILENCE', 'DARKNESS', 'SECRET'],
    tumblerIndices: [0, 0, 0],
    riddleAttemptsLeft: 2,
    riddleSolved: false,

    // Level 3: Balance Scale Fuel Cells (2 weighings, 2 engagement tries)
    heavyCell: 'C',
    cellPositions: {
      A: 'table', B: 'table', C: 'table', D: 'table',
      E: 'table', F: 'table', G: 'table', H: 'table'
    },
    weighsRemaining: 2,
    weighLogs: [],
    cellDeclareAttemptsLeft: 2,
    cellFound: false,

    // Level 4: Fuse Box Defusal (Part A: 3 mins / 2 tries; Part B: 60s / 2 wire cuts)
    assignedColors: { 1: '', 2: '', 3: '', 4: '' },
    correctColors: ['YELLOW', 'RED', 'GREEN', 'BLUE'],
    fuseLatchAttemptsLeft: 2,
    fuseStage1Countdown: 180,
    fuseStage1TimerInterval: null,
    fuseBoxOpen: false,
    fuseCountdown: 60,
    fuseTimerInterval: null,
    fuseBoxOpenTimer: null,
    wireCutAttemptsLeft: 2,
    wireCut: false,
    wireCutFinishTimer: null
  };

  // ==========================================
  // STORAGE, FIREBASE & SCALABLE SYNC HELPERS
  // ==========================================
  let syncChannel = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      syncChannel = new BroadcastChannel('vault_zero_sync');
    }
  } catch (_) {}

  function sanitizeTeamId(raw) {
    return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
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

  function makeCanonicalTeamId(name) {
    const normalized = normalizeTeamNameKey(name);
    const slug = normalized.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 28) || 'team';
    return `team_${slug}_${fnv1aHex(normalized)}`;
  }

  function randomSaltHex() {
    return window.VaultCrypto.randomSaltHex();
  }

  async function sha256HexClient(str) {
    return window.VaultCrypto.sha256Hex(str);
  }

  function isEventEnded() {
    if (State.eventEndedRemote) return true;
    try {
      return localStorage.getItem(EVENT_ENDED_KEY) === 'true';
    } catch (_) {
      return false;
    }
  }

  function setEventEndedFlag(ended) {
    State.eventEndedRemote = Boolean(ended);
    try {
      localStorage.setItem(EVENT_ENDED_KEY, ended ? 'true' : 'false');
    } catch (_) {}
  }

  function sortRecords(records) {
    return window.VaultCrypto.sortRecords(records);
  }

  function mergeTeamList(remoteList) {
    const map = new Map();
    (remoteList || []).forEach((r) => {
      if (!r || !r.teamId || !r.teamName) return;
      const existing = map.get(r.teamId);
      const rTime = r.updatedAtMs || r.updatedAt || 0;
      const eTime = existing ? (existing.updatedAtMs || existing.updatedAt || 0) : -1;
      if (!existing || rTime >= eTime) {
        map.set(r.teamId, r);
      }
    });
    if (State.teamEntered && State.lastSubmittedEntry && State.lastSubmittedEntry.teamId) {
      const cur = State.lastSubmittedEntry;
      const existing = map.get(cur.teamId);
      const curTime = cur.updatedAtMs || cur.updatedAt || 0;
      const exTime = existing ? (existing.updatedAtMs || existing.updatedAt || 0) : -1;
      if (!existing || curTime >= exTime) {
        map.set(cur.teamId, cur);
      }
    }
    return sortRecords(Array.from(map.values()));
  }

  function buildCurrentEntry(statusLabel, reason) {
    return {
      action: 'upsert',
      teamId: State.teamId,
      teamName: State.teamName,
      members: State.teamMembers,
      teamCode: State.teamCode || 'TEAM',
      gameNumber: 3,
      gameName: 'Vault Zero',
      status: statusLabel,
      reason: reason || '',
      sealsCleared: State.sealsCleared,
      points: State.points,
      hintsUsed: State.hintsPaidCount,
      elapsedSeconds: State.elapsedSeconds,
      maxUnlockedLevel: State.maxUnlockedLevel,
      purchasedHints: Array.from(State.purchasedHints),
      safeCode: Array.isArray(State.safeCode) ? State.safeCode.join('') : '',
      attemptsLeft: State.attemptsLeft,
      riddleAttemptsLeft: State.riddleAttemptsLeft,
      weighsRemaining: State.weighsRemaining,
      cellDeclareAttemptsLeft: State.cellDeclareAttemptsLeft,
      fuseLatchAttemptsLeft: State.fuseLatchAttemptsLeft,
      fuseStage1Countdown: State.fuseStage1Countdown,
      fuseBoxOpen: State.fuseBoxOpen,
      fuseCountdown: State.fuseCountdown,
      wireCutAttemptsLeft: State.wireCutAttemptsLeft,
      tabWarnings: State.tabSwitchWarnings,
      updatedAtMs: Date.now()
    };
  }

  async function pushTeamToFirebase(entry, retryCount = 0) {
    if (State.isAdminPreview || !State.teamEntered || !entry || !entry.teamName) return;
    if (typeof fetch !== 'function') return;

    // 1. Prefer Vercel serverless /api/leaderboard (scales cleanly via Edge + Firebase RTDB)
    try {
      const apiRes = await fetch('/api/leaderboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entry)
      });
      if (apiRes.ok) {
        const data = await apiRes.json();
        if (data && data.mode === 'firebase-rtdb') {
          State.storageMode = 'Firebase Synced';
          updateSyncIndicators();
          return;
        }
      }
    } catch (_) {}

    // 2. Direct Firebase Realtime Database REST fallback if databaseURL configured client-side
    if (State.firebaseUrl) {
      const safeId = sanitizeTeamId(entry.teamId);
      const targetUrl = `${State.firebaseUrl}/${State.leaderboardPath}/${encodeURIComponent(safeId)}.json`;
      try {
        const fbRes = await fetch(targetUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(entry)
        });
        if (fbRes.ok) {
          State.storageMode = 'Firebase Direct';
          updateSyncIndicators();
          return;
        }
      } catch (_) {}
    }

    if (retryCount < 1 && entry.status !== 'ACTIVE') {
      setTimeout(() => pushTeamToFirebase(entry, retryCount + 1), 1200);
    }
  }

  function upsertTeamRecord(statusLabel, reason, immediate = false) {
    if (State.isAdminPreview || !State.teamEntered) return;
    const entry = buildCurrentEntry(statusLabel, reason);
    State.lastSubmittedEntry = entry;
    State.cachedTeams = mergeTeamList(State.cachedTeams);

    if (syncChannel) {
      try { syncChannel.postMessage({ type: 'TEAM_UPDATE', entry }); } catch (_) {}
    }

    notifyHostPortal(statusLabel === 'ACTIVE' ? 'VAULT_PROGRESS' : 'VAULT_FINISHED', entry);

    clearTimeout(State.syncTimer);
    if (immediate) {
      pushTeamToFirebase(entry);
    } else {
      State.syncTimer = setTimeout(() => pushTeamToFirebase(entry), 600);
    }
  }

  function isFullscreenSupported() {
    if (typeof document === 'undefined' || !document.documentElement) return false;
    const el = document.documentElement;
    const apiPresent = Boolean(
      typeof el.requestFullscreen === 'function' ||
      typeof el.webkitRequestFullscreen === 'function' ||
      typeof el.mozRequestFullScreen === 'function' ||
      typeof el.msRequestFullscreen === 'function'
    );
    const enabledFlag =
      document.fullscreenEnabled !== false &&
      document.webkitFullscreenEnabled !== false &&
      document.mozFullScreenEnabled !== false &&
      document.msFullscreenEnabled !== false;
    return apiPresent && enabledFlag;
  }

  function isDocumentFullscreen() {
    if (typeof document === 'undefined') return false;
    return Boolean(
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.mozFullScreenElement ||
      document.msFullscreenElement
    );
  }

  function isConsolePlayable() {
    if (!State.teamEntered || State.gameEndedForTeam || State.hostLocked) return false;
    if (State.proctorStrict) {
      if (State.proctorAckPending) return false;
      if (isFullscreenSupported() && !isDocumentFullscreen()) return false;
    }
    return true;
  }

  async function requestGameFullscreen() {
    if (!isFullscreenSupported()) return;
    const el = document.documentElement;
    State.fullscreenTransitionAt = Date.now();
    try {
      if (typeof el.requestFullscreen === 'function') await el.requestFullscreen();
      else if (typeof el.webkitRequestFullscreen === 'function') await el.webkitRequestFullscreen();
      else if (typeof el.mozRequestFullScreen === 'function') await el.mozRequestFullScreen();
      else if (typeof el.msRequestFullscreen === 'function') await el.msRequestFullscreen();
    } catch (_) {}
  }

  function syncProctorOverlays() {
    const fsGate = document.getElementById('fullscreenGateOverlay');
    const warnGate = document.getElementById('proctorWarningOverlay');
    const needsFullscreen = Boolean(
      !State.isAdminPreview &&
      State.teamEntered &&
      !State.gameEndedForTeam &&
      !State.hostLocked &&
      State.proctorStrict &&
      isFullscreenSupported() &&
      !isDocumentFullscreen() &&
      !State.proctorAckPending
    );

    if (fsGate) fsGate.style.display = needsFullscreen ? 'flex' : 'none';
    if (warnGate) {
      const showWarn = Boolean(!State.isAdminPreview && State.teamEntered && !State.gameEndedForTeam && !State.hostLocked && State.proctorAckPending);
      warnGate.style.display = showWarn ? 'flex' : 'none';
    }
  }

  window.enterGameFullscreen = async function () {
    await requestGameFullscreen();
    syncProctorOverlays();
  };

  window.acknowledgeTabWarning = async function () {
    State.proctorAckPending = false;
    await requestGameFullscreen();
    syncProctorOverlays();
  };

  function handleTabSwitchViolation() {
    if (State.isAdminPreview || !State.teamEntered || State.gameEndedForTeam || State.hostLocked || !State.proctorStrict) return;
    const now = Date.now();
    if (now - State.fullscreenTransitionAt < 1200) return;
    if (now - State.lastTabEventAt < 1500) return;
    State.lastTabEventAt = now;

    if (State.tabSwitchWarnings <= 0) {
      State.tabSwitchWarnings = 1;
      State.proctorAckPending = true;
      upsertTeamRecord('ACTIVE', 'Proctor Warning 1/1: Tab switch detected', true);
      syncProctorOverlays();
    } else {
      State.tabSwitchWarnings++;
      State.proctorAckPending = false;
      syncProctorOverlays();
      finishTeamRun('FAILED', 'Auto-submitted: repeated tab switching after final warning');
    }
  }

  function applyRemoteGameState(gameState, fallbackEnded) {
    let nextStatus = gameState && (gameState.status === 'WAITING' || gameState.status === 'LIVE' || gameState.status === 'ENDED')
      ? gameState.status
      : State.remoteGameStatus;

    if ((!gameState || !gameState.status) && fallbackEnded === true) {
      nextStatus = 'ENDED';
    }

    if (!State.isAdminPreview && gameState && typeof gameState.proctorStrict === 'boolean') {
      State.proctorStrict = gameState.proctorStrict;
    }
    if (gameState && typeof gameState.announcement === 'string') {
      State.remoteAnnouncement = gameState.announcement;
      const bar = document.getElementById('adminAnnouncementBar');
      const txt = document.getElementById('adminAnnouncementText');
      if (bar && txt) {
        if (State.remoteAnnouncement.trim()) {
          txt.textContent = State.remoteAnnouncement.trim();
          bar.style.display = 'flex';
        } else {
          bar.style.display = 'none';
        }
      }
    }

    State.remoteGameStatus = nextStatus;
    State.eventEndedRemote = nextStatus === 'ENDED';
    evaluateHostLock();
    syncProctorOverlays();

    if (nextStatus === 'ENDED' && State.teamEntered && !State.gameEndedForTeam && !State.isAdminPreview) {
      finishTeamRun('CLOSED', 'Event ended by Admin');
    }
  }

  window.refreshLeaderboardFromServer = async function () {
    let remoteTeams = null;

    if (typeof fetch === 'function') {
      try {
        const apiRes = await fetch('/api/leaderboard');
        if (apiRes.ok) {
          const data = await apiRes.json();
          if (data && data.mode === 'firebase-rtdb' && Array.isArray(data.teams)) {
            remoteTeams = data.teams;
            applyRemoteGameState(data.gameState, Boolean(data.eventEnded));
            State.storageMode = 'Firebase Synced';
          }
        }
      } catch (_) {}

      if (!remoteTeams && State.firebaseUrl) {
        try {
          const [tRes, gRes, eRes] = await Promise.all([
            fetch(`${State.firebaseUrl}/${State.leaderboardPath}.json`),
            fetch(`${State.firebaseUrl}/${State.gameStatePath}.json`),
            fetch(`${State.firebaseUrl}/${State.eventStatePath}.json`)
          ]);
          if (tRes.ok) {
            const obj = await tRes.json();
            remoteTeams = obj && typeof obj === 'object'
              ? Object.values(obj).filter((v) => v && v.teamId && v.teamName)
              : [];
            const gsVal = gRes.ok ? await gRes.json() : null;
            const eVal = eRes.ok ? await eRes.json() : false;
            applyRemoteGameState(gsVal, eVal === true || eVal === 'true');
            State.storageMode = 'Firebase Direct';
          }
        } catch (_) {}
      }
    }

    State.cachedTeams = mergeTeamList(remoteTeams);
    updateSyncIndicators();

    // Auto-resume if Admin granted this team another chance while on Waiting Hall
    if (State.teamEntered && State.gameEndedForTeam && !State.isAdminPreview && Array.isArray(remoteTeams)) {
      const myRemote = remoteTeams.find((r) => r && r.teamId === State.teamId);
      if (
        myRemote &&
        myRemote.status === 'ACTIVE' &&
        Number(myRemote.updatedAt || 0) > Number(State.endedAtMs || 0) &&
        State.remoteGameStatus !== 'ENDED'
      ) {
        activateAuthenticatedTeam(myRemote);
        return;
      }
    }

    if (document.getElementById('liveLeaderboardModalOverlay').style.display === 'flex') {
      renderLiveLeaderboard();
    }
    if (document.getElementById('endGameWaitOverlay').style.display === 'flex') {
      renderWaitingHall();
    }
  };

  function scheduleJitteredPoll() {
    clearTimeout(State.pollTimeout);
    const standbyOpen = document.getElementById('hostStandbyOverlay').style.display === 'flex';
    const lbOpen = document.getElementById('liveLeaderboardModalOverlay').style.display === 'flex';
    const waitOpen = document.getElementById('endGameWaitOverlay').style.display === 'flex';
    const activePlay = State.teamEntered && !State.gameEndedForTeam && !State.hostLocked;

    if (!standbyOpen && !lbOpen && !waitOpen && !activePlay) return;

    // Standby polls faster (5-8s) so Start unlocks swiftly; active play/wait polls gently (12-20s)
    const delayMs = standbyOpen
      ? (5000 + Math.floor(Math.random() * 3000))
      : (waitOpen
          ? (6000 + Math.floor(Math.random() * 4000))
          : (lbOpen ? (10000 + Math.floor(Math.random() * 5000)) : (18000 + Math.floor(Math.random() * 7000))));

    State.pollTimeout = setTimeout(async () => {
      await window.refreshLeaderboardFromServer();
      scheduleJitteredPoll();
    }, delayMs);
  }

  function updateSyncIndicators() {
    const syncBadge = document.getElementById('lbSyncBadge');
    if (syncBadge) {
      syncBadge.textContent = 'VAULT ZERO \u00B7 LIVE STANDINGS';
    }
  }

  function notifyHostPortal(eventType, entry) {
    const msg = { source: 'vault-zero', gameNumber: 3, type: eventType, payload: entry };
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(msg, '*');
      }
    } catch (_) {}
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(msg, '*');
      }
    } catch (_) {}
  }

  function formatDuration(totalSecs) {
    const m = String(Math.floor(totalSecs / 60)).padStart(2, '0');
    const s = String(totalSecs % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ==========================================
  // HUD & PROGRESS UPDATES
  // ==========================================
  function setInlineMessage(id, text, tone) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = text;
    if (tone === 'ok') el.style.color = '#6bc481';
    else if (tone === 'err') el.style.color = '#e3776e';
    else if (tone === 'warn') el.style.color = '#e6a23c';
    else el.style.color = '#9b9384';
  }

  function updateAccountHud() {
    const ptsText = `${State.points} PTS`;
    const topPts = document.getElementById('accountPointsDisplay');
    const headerBadge = document.getElementById('headerTeamBadge');
    const standbyName = document.getElementById('standbyTeamName');
    const standbyPts = document.getElementById('standbyTeamPoints');

    if (topPts) topPts.textContent = ptsText;
    if (standbyName) standbyName.textContent = State.teamName;
    if (standbyPts) standbyPts.textContent = ptsText;
    if (headerBadge) {
      headerBadge.textContent = `TEAM: ${State.teamName.toUpperCase()}`;
    }
  }

  function unlockStationTab(lvl) {
    if (lvl > State.maxUnlockedLevel) State.maxUnlockedLevel = lvl;
    const tab = document.getElementById(`tabLvl${lvl}`);
    if (tab) {
      tab.disabled = false;
      tab.classList.remove('locked');
      tab.title = '';
      const lockSvg = tab.querySelector('.tab-lock-icon');
      if (lockSvg) lockSvg.style.display = 'none';
    }

    const folio = document.getElementById(`cardSeal${lvl}`);
    const badge = document.getElementById(`badgeSeal${lvl}`);
    const key = `seal${lvl}`;
    if (folio) folio.classList.remove('locked-folio');
    if (badge && SEAL_SCHEMATICS[key] && !SEAL_SCHEMATICS[key].unlocked) {
      badge.textContent = 'ACTIVE';
      SEAL_SCHEMATICS[key].status = 'ACTIVE';
    }
  }

  const SEAL_LEDGER_LABELS = {
    1: '01. 4-Digit Lock',
    2: '02. Riddle Gate',
    3: '03. Heavy Cell',
    4: '04. Wire Cut'
  };

  function applySealClearedUI(sealNum, ledgerLabel) {
    const card = document.getElementById(`cardSeal${sealNum}`);
    const badge = document.getElementById(`badgeSeal${sealNum}`);
    const tab = document.getElementById(`tabLvl${sealNum}`);
    const note = document.getElementById(`noteSeal${sealNum}`);
    const key = `seal${sealNum}`;

    if (SEAL_SCHEMATICS[key]) {
      SEAL_SCHEMATICS[key].unlocked = true;
      SEAL_SCHEMATICS[key].status = 'CLEARED';
    }
    if (card) {
      card.classList.remove('locked-folio');
      card.classList.add('unlocked-seal');
    }
    if (badge) badge.textContent = 'CLEARED';
    if (tab) tab.classList.add('completed');
    if (note) {
      note.classList.add('done');
      note.innerHTML = `<span class="box-mark"></span> ${ledgerLabel || SEAL_LEDGER_LABELS[sealNum] || `0${sealNum}. Cleared`}`;
    }
    if (sealNum < 4) {
      unlockStationTab(sealNum + 1);
    }
  }

  function markSealCleared(sealNum, ledgerLabel) {
    const key = `seal${sealNum}`;

    if (SEAL_SCHEMATICS[key] && !SEAL_SCHEMATICS[key].unlocked) {
      State.sealsCleared++;
      State.points += LEVEL_REWARD_POINTS;
      document.getElementById('sealsCountDisplay').textContent = `${State.sealsCleared} / 4`;
      // Proctor listeners: fullscreen enforcement & tab-switch detection
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange'].forEach((ev) => {
      document.addEventListener(ev, syncProctorOverlays);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) handleTabSwitchViolation();
    });
  }
  window.addEventListener('blur', handleTabSwitchViolation);

  updateAccountHud();
    }

    applySealClearedUI(sealNum, ledgerLabel);
    upsertTeamRecord('ACTIVE', `Cleared Station ${sealNum}`, true);
  }

  // ==========================================
  // TEAM AUTHENTICATION (REGISTER & REFRESH LOGIN)
  // ==========================================
  function normalizeMembers(raw) {
    if (Array.isArray(raw)) return raw.filter(Boolean).join(', ');
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
    return '';
  }

  function sanitizeReturnUrl(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (/^(https?:\/\/|\/|\.\/|\.\.\/)/i.test(trimmed)) return trimmed;
    return '';
  }

  window.setTeamAuthMode = function (mode) {
    State.authMode = mode === 'login' ? 'login' : 'register';
    const isLogin = State.authMode === 'login';

    const tabReg = document.getElementById('tabAuthRegister');
    const tabLogin = document.getElementById('tabAuthLogin');
    const heading = document.getElementById('teamAuthHeading');
    const pwLabel = document.getElementById('teamPasswordLabel');
    const pwInput = document.getElementById('teamPasswordInput');
    const submitBtn = document.getElementById('teamAuthSubmitBtn');

    if (tabReg) tabReg.classList.toggle('active', !isLogin);
    if (tabLogin) tabLogin.classList.toggle('active', isLogin);
    if (heading) heading.textContent = isLogin ? 'Team Login' : 'Register Team';
    if (pwLabel) pwLabel.textContent = isLogin ? 'PASSWORD *' : 'CREATE PASSWORD *';
    if (pwInput) {
      pwInput.placeholder = isLogin ? 'Enter your team password' : 'Minimum 4 characters';
      pwInput.value = '';
    }
    if (submitBtn) submitBtn.textContent = isLogin ? 'Login & Resume' : 'Create Team & Begin';
    setInlineMessage('teamEntryFeedback', '', '');
  };

  function setActiveStationTab(lvl) {
    State.currentLevel = lvl;
    for (let i = 1; i <= 4; i++) {
      const tab = document.getElementById(`tabLvl${i}`);
      const panel = document.getElementById(`corkLvl${i}`);
      if (tab) tab.classList.toggle('active', i === lvl);
      if (panel) panel.classList.toggle('active', i === lvl);
    }
    if (typeof window.cancelSurrenderConfirm === 'function') {
      window.cancelSurrenderConfirm();
    }
  }

  function resetConsoleToLevelOne() {
    State.gameEndedForTeam = false;
    State.endedAtMs = 0;
    State.proctorAckPending = false;
    State.lastTabEventAt = 0;
    State.fullscreenTransitionAt = 0;
    State.lbPage = 1;
    State.waitPage = 1;
    clearInterval(State.fuseStage1TimerInterval);
    State.fuseStage1TimerInterval = null;
    clearInterval(State.fuseTimerInterval);
    State.fuseTimerInterval = null;
    clearTimeout(State.fuseBoxOpenTimer);
    State.fuseBoxOpenTimer = null;
    clearTimeout(State.wireCutFinishTimer);
    State.wireCutFinishTimer = null;
    const waitEl = document.getElementById('endGameWaitOverlay');
    if (waitEl) waitEl.style.display = 'none';
    const sealModal = document.getElementById('sealModalOverlay');
    if (sealModal) sealModal.style.display = 'none';

    State.currentLevel = 1;
    State.maxUnlockedLevel = 1;
    State.sealsCleared = 0;
    State.points = STARTING_POINTS;
    State.purchasedHints.clear();
    State.hintsPaidCount = 0;
    State.elapsedSeconds = 0;
    State.startTime = Date.now();
    State.tabSwitchWarnings = 0;

    // Reset Level 1 state & UI
    State.safeCode = generateSafeCodeArray();
    State.safeCracked = false;
    State.attemptsLeft = 5;
    State.currentDigits = [];
    renderSafeSlots();
    const vaultDoor = document.getElementById('vaultDoor');
    if (vaultDoor) vaultDoor.classList.remove('unlocked');
    const vaultHist = document.getElementById('vaultHistory');
    if (vaultHist) vaultHist.innerHTML = '<div class="empty-log-note">No guesses tested yet.</div>';
    setInlineMessage('safeFeedbackLine', 'Type on the buttons or your keyboard (0\u20139, Backspace, Enter).', '');

    // Reset Level 2 state & UI
    State.riddleSolved = false;
    State.riddleAttemptsLeft = 2;
    State.tumblerIndices = [0, 0, 0];
    const dial1 = document.getElementById('dialVal1');
    const dial2 = document.getElementById('dialVal2');
    const dial3 = document.getElementById('dialVal3');
    if (dial1) dial1.textContent = State.tumbler1Options[0];
    if (dial2) dial2.textContent = State.tumbler2Options[0];
    if (dial3) dial3.textContent = State.tumbler3Options[0];
    setInlineMessage('riddleFeedback', 'Pick all 3 answers, then click Check Answer.', '');

    // Reset Level 3 state & UI
    State.cellFound = false;
    State.weighsRemaining = 2;
    State.weighLogs = [];
    State.cellDeclareAttemptsLeft = 2;
    State.cellPositions = {
      A: 'table', B: 'table', C: 'table', D: 'table',
      E: 'table', F: 'table', G: 'table', H: 'table'
    };
    updateDeskCellsDisplay();
    const beam = document.getElementById('scaleBeamGroup');
    if (beam) beam.setAttribute('class', 'scale-beam-group even');
    setInlineMessage('scaleResultPill', 'Click cells on the right to place them on a pan, then click Weigh Pans.', '');
    const weighRows = document.getElementById('weighHistoryRows');
    if (weighRows) weighRows.innerHTML = '<span class="wh-empty">No weighs yet.</span>';
    const poisonSelect = document.getElementById('poisonSelectBox');
    if (poisonSelect) poisonSelect.value = '';
    setInlineMessage('scaleDeclareMsg', '', '');

    // Reset Level 4 state & UI
    State.assignedColors = { 1: '', 2: '', 3: '', 4: '' };
    for (let slot = 1; slot <= 4; slot++) {
      const picker = document.getElementById(`picker${slot}`);
      if (picker) {
        picker.querySelectorAll('.swatch-btn').forEach((b) => b.classList.remove('selected'));
      }
      const chosenEl = document.getElementById(`chosenColor${slot}`);
      if (chosenEl) {
        chosenEl.textContent = 'Unassigned';
        chosenEl.style.color = '';
      }
    }
    setInlineMessage('fuseStage1Feedback', '', '');
    const plaqueDrawer = document.getElementById('plaqueDrawer');
    if (plaqueDrawer) plaqueDrawer.style.display = 'none';
    for (let w = 1; w <= 4; w++) {
      const cable = document.getElementById(`cable${w}`);
      if (cable) cable.classList.remove('severed');
    }
    State.fuseBoxOpen = false;
    State.fuseLatchAttemptsLeft = 2;
    State.fuseStage1Countdown = 180;
    State.fuseCountdown = 60;
    State.wireCut = false;
    State.wireCutAttemptsLeft = 2;
    renderFuseStage1Countdown();
    renderFuseCountdown();
    setInlineMessage('wireCutFeedback', 'Click one wire to cut it. Wrong cuts lose 15 seconds.', '');

    for (let i = 1; i <= 4; i++) {
      const key = `seal${i}`;
      if (SEAL_SCHEMATICS[key]) {
        SEAL_SCHEMATICS[key].unlocked = false;
        SEAL_SCHEMATICS[key].status = i === 1 ? 'ACTIVE' : 'LOCKED';
      }
      const card = document.getElementById(`cardSeal${i}`);
      const badge = document.getElementById(`badgeSeal${i}`);
      const tab = document.getElementById(`tabLvl${i}`);
      const note = document.getElementById(`noteSeal${i}`);
      if (card) {
        card.classList.remove('unlocked-seal');
        card.classList.toggle('locked-folio', i > 1);
      }
      if (badge) badge.textContent = i === 1 ? 'ACTIVE' : 'LOCKED';
      if (tab) {
        tab.classList.remove('completed');
        tab.classList.toggle('locked', i > 1);
        tab.disabled = i > 1;
        const lockSvg = tab.querySelector('.tab-lock-icon');
        if (lockSvg) lockSvg.style.display = i > 1 ? 'inline-block' : 'none';
      }
      if (note) {
        note.classList.remove('done');
        note.innerHTML = `<span class="box-mark"></span> ${SEAL_LEDGER_LABELS[i] || `0${i}. Sealed`}`;
      }
      setInlineMessage(`hintStatus${i}`, '', '');
      [1, 2].forEach((hNum) => {
        const hBox = document.getElementById(`hintBox${i}_${hNum}`);
        const hBtn = document.getElementById(`btnHint${i}_${hNum}`);
        if (hBox) hBox.style.display = 'none';
        if (hBtn) {
          hBtn.classList.remove('owned');
          const cost = (i === 4 && hNum === 2) ? 0 : (HINT_COSTS[hNum] || 50);
          hBtn.textContent = i === 4
            ? (hNum === 1 ? `Color Hint (-${cost} PTS)` : 'Wire Hint (FREE)')
            : `Hint ${hNum} (-${cost} PTS)`;
        }
      });
    }

    ['safeUnlockedMemo', 'lvl2UnlockedDossier', 'lvl3UnlockedDossier', 'fuseBoxInnerChamber'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });
    const outer = document.getElementById('fuseBoxOuterShell');
    if (outer) outer.style.display = 'flex';
    const sealsEl = document.getElementById('sealsCountDisplay');
    if (sealsEl) sealsEl.textContent = '0 / 4';
    const clockEl = document.getElementById('escapeClockDisplay');
    if (clockEl) clockEl.textContent = '00:00';
    const safeAtt = document.getElementById('safeAttemptsRemaining');
    if (safeAtt) safeAtt.textContent = '5 / 5';
    const ridAtt = document.getElementById('riddleAttemptsRemaining');
    if (ridAtt) ridAtt.textContent = '2 / 2';
    const weighEl = document.getElementById('deskWeighsRemaining');
    if (weighEl) weighEl.textContent = '2 / 2';
    const declEl = document.getElementById('scaleDeclareAttempts');
    if (declEl) declEl.textContent = '2 / 2';
    const latchEl = document.getElementById('fuseStage1Attempts');
    if (latchEl) latchEl.textContent = '2 / 2';
    const cutEl = document.getElementById('wireCutAttempts');
    if (cutEl) cutEl.textContent = '2 / 2';

    syncHintLockStates();
    setActiveStationTab(1);
  }

  function restoreStationProgressUI(data) {
    // 1. Restore purchased hints
    const hintsList = Array.isArray(data.purchasedHints) ? data.purchasedHints : [];
    State.purchasedHints = new Set(hintsList);
    hintsList.forEach((key) => {
      const [lvlStr, numStr] = String(key).split('_');
      const lvl = Number(lvlStr);
      const hintNum = Number(numStr);
      const box = document.getElementById(`hintBox${key}`);
      const btn = document.getElementById(`btnHint${key}`);
      if (box) box.style.display = 'block';
      if (btn) {
        btn.classList.add('owned');
        btn.textContent = lvl === 4
          ? (hintNum === 1 ? 'Color Hint (OWNED)' : 'Wire Hint (OWNED)')
          : `Hint ${hintNum} (OWNED)`;
      }
    });

    // 2. Restore cleared stations & unlock tabs
    const cleared = Math.max(0, Math.min(4, Number(data.sealsCleared) || 0));
    State.sealsCleared = cleared;
    State.maxUnlockedLevel = Math.max(1, Math.min(4, Number(data.maxUnlockedLevel) || Math.min(4, cleared + 1)));

    for (let s = 1; s <= cleared; s++) {
      applySealClearedUI(s, SEAL_LEDGER_LABELS[s]);
    }
    for (let u = 1; u <= State.maxUnlockedLevel; u++) {
      unlockStationTab(u);
    }

    // 3. Restore remaining station attempt limits
    if (cleared >= 1) {
      State.safeCracked = true;
      const vaultDoor = document.getElementById('vaultDoor');
      if (vaultDoor) vaultDoor.classList.add('unlocked');
      const safeMemo = document.getElementById('safeUnlockedMemo');
      if (safeMemo) safeMemo.style.display = 'flex';
      setInlineMessage('safeFeedbackLine', 'Correct code! Level 1 unlocked.', 'ok');
    }
    if (typeof data.attemptsLeft === 'number') State.attemptsLeft = Math.max(0, Math.min(5, data.attemptsLeft));
    const safeAtt = document.getElementById('safeAttemptsRemaining');
    if (safeAtt) safeAtt.textContent = `${State.attemptsLeft} / 5`;

    if (cleared >= 2) {
      State.riddleSolved = true;
      const lvl2Memo = document.getElementById('lvl2UnlockedDossier');
      if (lvl2Memo) lvl2Memo.style.display = 'flex';
      setInlineMessage('riddleFeedback', 'All 3 answers matched! Gate unlocked.', 'ok');
    }
    if (typeof data.riddleAttemptsLeft === 'number') State.riddleAttemptsLeft = Math.max(0, Math.min(2, data.riddleAttemptsLeft));
    const ridAtt = document.getElementById('riddleAttemptsRemaining');
    if (ridAtt) ridAtt.textContent = `${State.riddleAttemptsLeft} / 2`;

    if (cleared >= 3) {
      State.cellFound = true;
      const lvl3Memo = document.getElementById('lvl3UnlockedDossier');
      if (lvl3Memo) lvl3Memo.style.display = 'flex';
      setInlineMessage('scaleDeclareMsg', 'Correct! Cell C is the heavy cell (120 g).', 'ok');
    }
    if (typeof data.weighsRemaining === 'number') State.weighsRemaining = Math.max(0, Math.min(2, data.weighsRemaining));
    const weighEl = document.getElementById('deskWeighsRemaining');
    if (weighEl) weighEl.textContent = `${State.weighsRemaining} / 2`;
    if (typeof data.cellDeclareAttemptsLeft === 'number') {
      State.cellDeclareAttemptsLeft = Math.max(0, Math.min(2, data.cellDeclareAttemptsLeft));
    }
    const declEl = document.getElementById('scaleDeclareAttempts');
    if (declEl) declEl.textContent = `${State.cellDeclareAttemptsLeft} / 2`;

    if (cleared >= 4) {
      State.wireCut = true;
      State.fuseBoxOpen = true;
      const outer = document.getElementById('fuseBoxOuterShell');
      const inner = document.getElementById('fuseBoxInnerChamber');
      if (outer) outer.style.display = 'none';
      if (inner) inner.style.display = 'flex';
      const cable4 = document.getElementById('cable4');
      if (cable4) cable4.classList.add('severed');
      setInlineMessage('wireCutFeedback', 'Safe wire cut!', 'ok');
    }
    if (typeof data.fuseLatchAttemptsLeft === 'number') {
      State.fuseLatchAttemptsLeft = Math.max(0, Math.min(2, data.fuseLatchAttemptsLeft));
    }
    const latchEl = document.getElementById('fuseStage1Attempts');
    if (latchEl) latchEl.textContent = `${State.fuseLatchAttemptsLeft} / 2`;

    if (typeof data.fuseStage1Countdown === 'number') {
      State.fuseStage1Countdown = Math.max(0, Math.min(180, data.fuseStage1Countdown));
    }
    renderFuseStage1Countdown();

    if (typeof data.wireCutAttemptsLeft === 'number') {
      State.wireCutAttemptsLeft = Math.max(0, Math.min(2, data.wireCutAttemptsLeft));
    }
    const cutEl = document.getElementById('wireCutAttempts');
    if (cutEl) cutEl.textContent = `${State.wireCutAttemptsLeft} / 2`;

    if (typeof data.fuseCountdown === 'number') {
      State.fuseCountdown = Math.max(1, Math.min(60, data.fuseCountdown));
    }
    if (typeof data.tabWarnings === 'number') {
      State.tabSwitchWarnings = Math.max(0, Math.min(10, data.tabWarnings));
    }
    if (data.fuseBoxOpen && !State.wireCut && data.status === 'ACTIVE') {
      State.fuseBoxOpen = true;
      const outer = document.getElementById('fuseBoxOuterShell');
      const inner = document.getElementById('fuseBoxInnerChamber');
      if (outer) outer.style.display = 'none';
      if (inner) inner.style.display = 'flex';
      startFuseCountdown(State.fuseCountdown);
    }

    syncHintLockStates();
    const sealsEl = document.getElementById('sealsCountDisplay');
    if (sealsEl) sealsEl.textContent = `${State.sealsCleared} / 4`;
    const clockEl = document.getElementById('escapeClockDisplay');
    if (clockEl) clockEl.textContent = formatDuration(State.elapsedSeconds);
  }

  function activateAuthenticatedTeam(teamData, gameState) {
    const prevTeamId = State.teamId;
    const prevSafeCode = parseSafeCodeArray(State.safeCode);
    resetConsoleToLevelOne();

    if (gameState) {
      applyRemoteGameState(gameState, gameState.status === 'ENDED');
    }

    State.teamId = sanitizeTeamId(teamData.teamId || makeCanonicalTeamId(teamData.teamName));
    const parsedSafeCode = parseSafeCodeArray(teamData.safeCode);
    if (parsedSafeCode) {
      State.safeCode = parsedSafeCode;
    } else if (State.teamId === prevTeamId && prevSafeCode) {
      State.safeCode = prevSafeCode;
    } else {
      State.safeCode = generateSafeCodeArray();
    }
    State.teamName = String(teamData.teamName || '').trim();
    State.teamMembers = String(teamData.members || '').trim();
    State.teamCode = String(teamData.teamCode || State.teamCode || 'TEAM');
    State.points = typeof teamData.points === 'number' ? teamData.points : STARTING_POINTS;
    State.hintsPaidCount = typeof teamData.hintsUsed === 'number' ? teamData.hintsUsed : 0;
    State.elapsedSeconds = typeof teamData.elapsedSeconds === 'number' ? teamData.elapsedSeconds : 0;
    State.teamEntered = true;
    State.lastSubmittedEntry = { ...teamData, updatedAtMs: teamData.updatedAt || Date.now() };
    State.cachedTeams = mergeTeamList(State.cachedTeams);

    try {
      localStorage.setItem(LAST_TEAM_NAME_KEY, State.teamName);
    } catch (_) {}

    restoreStationProgressUI(teamData);
    updateAccountHud();

    const pwEl = document.getElementById('teamPasswordInput');
    if (pwEl) pwEl.value = '';
    const entryOverlay = document.getElementById('teamEntryOverlay');
    if (entryOverlay) entryOverlay.style.display = 'none';

    const savedStatus = teamData.status || 'ACTIVE';
    const exhaustedOnLoad =
      (State.attemptsLeft <= 0 && !State.safeCracked) ||
      (State.riddleAttemptsLeft <= 0 && !State.riddleSolved) ||
      (State.cellDeclareAttemptsLeft <= 0 && !State.cellFound) ||
      ((State.fuseLatchAttemptsLeft <= 0 || State.fuseStage1Countdown <= 0) && !State.fuseBoxOpen) ||
      (State.wireCutAttemptsLeft <= 0 && !State.wireCut);

    if (
      savedStatus === 'ESCAPED' ||
      savedStatus === 'FAILED' ||
      savedStatus === 'SURRENDERED' ||
      savedStatus === 'CLOSED' ||
      exhaustedOnLoad ||
      State.remoteGameStatus === 'ENDED'
    ) {
      State.gameEndedForTeam = true;
      State.endedAtMs = Number(teamData.updatedAt || Date.now());
      clearInterval(State.timerInterval);
      clearInterval(State.fuseTimerInterval);
      const endStatus = (savedStatus === 'ACTIVE')
        ? (exhaustedOnLoad ? 'FAILED' : 'CLOSED')
        : savedStatus;
      showWaitingHallOverlay(
        endStatus,
        teamData.reason || (exhaustedOnLoad ? 'No attempts left' : 'Round ended')
      );
      return;
    }

    setActiveStationTab(State.maxUnlockedLevel);
    evaluateHostLock();
    if (!State.hostLocked && State.proctorStrict) {
      requestGameFullscreen();
    }
    syncProctorOverlays();
    scheduleJitteredPoll();
    window.refreshLeaderboardFromServer();
  }

  async function directFirebaseAuth(action, teamName, password, members) {
    if (!State.firebaseUrl) {
      throw new Error('Server unavailable. Please check your connection.');
    }
    const teamId = makeCanonicalTeamId(teamName);
    const authUrl = `${State.firebaseUrl}/${State.authPath}/${encodeURIComponent(teamId)}.json`;
    const teamUrl = `${State.firebaseUrl}/${State.leaderboardPath}/${encodeURIComponent(teamId)}.json`;

    if (action === 'register') {
      const checkRes = await fetch(authUrl);
      if (checkRes.ok) {
        const existing = await checkRes.json();
        if (existing !== null) {
          return {
            ok: false,
            error: 'This team name is already registered. Switch to Login to continue.'
          };
        }
      }
      const salt = randomSaltHex();
      const passwordHash = await sha256HexClient(`${salt}:${password}`);
      const putAuth = await fetch(authUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teamId, teamName, salt, passwordHash, createdAt: Date.now() })
      });
      if (!putAuth.ok) {
        return {
          ok: false,
          error: putAuth.status === 401 || putAuth.status === 403
            ? 'Team name already exists. Use Login to continue.'
            : 'Unable to register team right now.'
        };
      }
      const initialTeam = {
        teamId,
        teamName,
        members,
        teamCode: State.teamCode || 'TEAM',
        gameNumber: 3,
        gameName: 'Vault Zero',
        status: 'ACTIVE',
        reason: 'Entered Station I',
        sealsCleared: 0,
        points: State.points,
        hintsUsed: 0,
        elapsedSeconds: 0,
        maxUnlockedLevel: 1,
        purchasedHints: [],
        safeCode: generateSafeCodeArray().join(''),
        attemptsLeft: 5,
        riddleAttemptsLeft: 2,
        weighsRemaining: 2,
        cellDeclareAttemptsLeft: 2,
        fuseLatchAttemptsLeft: 2,
        fuseBoxOpen: false,
        fuseCountdown: 60,
        wireCutAttemptsLeft: 2,
        updatedAt: Date.now()
      };
      const [putTeam, gsRes] = await Promise.all([
        fetch(teamUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(initialTeam)
        }),
        fetch(`${State.firebaseUrl}/${State.gameStatePath}.json`)
      ]);
      if (!putTeam.ok) {
        return { ok: false, error: 'Failed to create team record.' };
      }
      const gsData = gsRes.ok ? await gsRes.json() : null;
      State.storageMode = 'Firebase Direct';
      return { ok: true, gameState: gsData || undefined, payload: initialTeam };
    }

    const [aRes, tRes, gRes] = await Promise.all([
      fetch(authUrl),
      fetch(teamUrl),
      fetch(`${State.firebaseUrl}/${State.gameStatePath}.json`)
    ]);
    if (!aRes.ok) return { ok: false, error: 'Could not reach server.' };
    const authData = await aRes.json();
    if (!authData || !authData.salt || !authData.passwordHash) {
      return { ok: false, error: 'Team not found. Check spelling or register as a new team.' };
    }
    const candidate = await sha256HexClient(`${authData.salt}:${password}`);
    if (candidate !== authData.passwordHash) {
      return { ok: false, error: 'Incorrect password for this team.' };
    }
    const teamData = tRes.ok ? await tRes.json() : null;
    const gsData = gRes.ok ? await gRes.json() : null;
    State.storageMode = 'Firebase Direct';
    return {
      ok: true,
      gameState: gsData || undefined,
      payload: teamData || {
        teamId,
        teamName: authData.teamName || teamName,
        status: 'ACTIVE',
        points: STARTING_POINTS
      }
    };
  }

  function redirectToAdminPortal(token, username, mode) {
    try {
      sessionStorage.setItem('p0_vault_zero_admin_token', JSON.stringify({
        token,
        username,
        mode: mode || 'api'
      }));
    } catch (_) {}
    setInlineMessage('teamEntryFeedback', 'Admin verified. Redirecting to Admin Console...', 'ok');
    const path = (window.location && window.location.pathname) ? window.location.pathname : '';
    const proto = (window.location && window.location.protocol) ? window.location.protocol : '';
    const target = (proto === 'file:' || path.endsWith('.html')) ? 'admin.html' : '/admin';
    window.location.href = target;
  }

  async function tryAdminLoginAndRedirect(username, password) {
    let apiError = null;
    try {
      const admRes = await fetch('/api/admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'login', username, password })
      });
      if (admRes.ok) {
        const data = await admRes.json();
        if (data && data.ok && data.token) {
          redirectToAdminPortal(data.token, data.username || username, 'api');
          return { redirected: true };
        }
      } else if (admRes.status === 401) {
        return { redirected: false, error: 'Invalid admin password.' };
      }
    } catch (err) {
      apiError = err;
    }

    // Direct Firebase RTDB fallback when /api/admin is unavailable (e.g. local HTTP / Live Server)
    if (State.firebaseUrl) {
      try {
        const admRes = await fetch(`${State.firebaseUrl}/vaultZero/adminAuth.json`);
        if (admRes.ok) {
          const adminData = await admRes.json();
          if (adminData && adminData.username && username.toLowerCase() === String(adminData.username).toLowerCase()) {
            const candidate = await sha256HexClient(`${adminData.salt}:${password}`);
            if (candidate !== adminData.passwordHash) {
              return { redirected: false, error: 'Invalid admin password.' };
            }
            const directToken = `direct:${adminData.passwordHash}`;
            redirectToAdminPortal(directToken, adminData.username, 'direct');
            return { redirected: true };
          }
        }
      } catch (_) {}
    }

    if (apiError && /^(vaultadmin|admin)$/i.test(username)) {
      return { redirected: false, error: 'Unable to verify Admin credentials right now.' };
    }
    return { redirected: false };
  }

  window.submitTeamAuth = async function () {
    if (State.teamEntered || State.authSubmitting) return;

    const nameEl = document.getElementById('teamNameInput');
    const pwEl = document.getElementById('teamPasswordInput');
    const submitBtn = document.getElementById('teamAuthSubmitBtn');

    const enteredName = (nameEl ? nameEl.value : '').trim().slice(0, 40);
    const enteredPw = pwEl ? pwEl.value : '';
    const enteredMembers = '';
    const action = State.authMode === 'login' ? 'login' : 'register';
    const looksAdmin = /^(vaultadmin|admin)$/i.test(enteredName);

    if (enteredName.length < 2) {
      setInlineMessage('teamEntryFeedback', 'Please enter a valid team name (at least 2 characters).', 'warn');
      return;
    }
    if (action === 'register' && !looksAdmin && (enteredPw.length < 4 || enteredPw.length > 64)) {
      setInlineMessage('teamEntryFeedback', 'Create a password between 4 and 64 characters.', 'warn');
      return;
    }
    if (!enteredPw) {
      setInlineMessage('teamEntryFeedback', 'Enter your password to log in.', 'warn');
      return;
    }

    State.authSubmitting = true;
    if (submitBtn) submitBtn.disabled = true;
    setInlineMessage(
      'teamEntryFeedback',
      looksAdmin ? 'Verifying credentials...' : (action === 'register' ? 'Registering team...' : 'Signing in...'),
      ''
    );

    try {
      // If user entered Admin credentials on the login page, redirect directly to Admin Portal
      if (looksAdmin) {
        const admCheck = await tryAdminLoginAndRedirect(enteredName, enteredPw);
        if (admCheck.redirected) return;
        if (admCheck.error) {
          setInlineMessage('teamEntryFeedback', admCheck.error, 'err');
          return;
        }
      }

      let result = null;
      let lbStatus = 0;

      try {
        const apiRes = await fetch('/api/leaderboard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action,
            teamName: enteredName,
            password: enteredPw,
            members: enteredMembers,
            teamCode: State.teamCode || 'TEAM',
            points: State.points
          })
        });
        lbStatus = apiRes.status;
        const json = await apiRes.json();
        if (json && json.ok && json.isAdmin && json.token) {
          redirectToAdminPortal(json.token, json.username || enteredName, 'api');
          return;
        }
        const hasAppAuthError = apiRes.status >= 400 && apiRes.status < 500 && apiRes.status !== 405
          && !(apiRes.status === 404 && !String(json && json.error || '').includes('Team not found'));
        if (json && json.mode === 'firebase-rtdb') {
          State.storageMode = 'Firebase Synced';
          result = json;
        } else if (hasAppAuthError && json && json.error) {
          result = json;
        }
      } catch (_) {}

      // Also support custom Admin usernames entered on Login
      if (action === 'login' && (lbStatus === 404 || lbStatus === 0) && !looksAdmin) {
        const admCheck = await tryAdminLoginAndRedirect(enteredName, enteredPw);
        if (admCheck.redirected) return;
        if (admCheck.error) {
          setInlineMessage('teamEntryFeedback', admCheck.error, 'err');
          return;
        }
      }

      if (!result) {
        result = await directFirebaseAuth(action, enteredName, enteredPw, enteredMembers);
      }

      if (!result || !result.ok || !result.payload) {
        setInlineMessage('teamEntryFeedback', (result && result.error) || 'Authentication failed.', 'err');
        return;
      }

      activateAuthenticatedTeam(result.payload, result.gameState);
    } catch (err) {
      setInlineMessage('teamEntryFeedback', err.message || 'Network error. Please try again.', 'err');
    } finally {
      State.authSubmitting = false;
      if (submitBtn) submitBtn.disabled = false;
    }
  };

  window.registerTeamAndStart = window.submitTeamAuth;

  window.playerLogout = function () {
    if (State.isAdminPreview) {
      const path = (window.location && window.location.pathname) ? window.location.pathname : '';
      const proto = (window.location && window.location.protocol) ? window.location.protocol : '';
      window.location.href = (proto === 'file:' || path.endsWith('.html')) ? 'admin.html' : '/admin';
      return;
    }

    if (State.teamEntered && !State.gameEndedForTeam && !State.hostLocked) {
      upsertTeamRecord('ACTIVE', 'Signed out (paused)', true);
    }

    State.teamEntered = false;
    State.proctorAckPending = false;
    State.gameEndedForTeam = false;
    State.lastSubmittedEntry = null;
    State.endedAtMs = 0;
    State.teamId = `t_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    State.teamName = 'Pending Check-In';
    State.teamMembers = '';
    resetConsoleToLevelOne();
    updateAccountHud();
    clearInterval(State.timerInterval);
    clearInterval(State.fuseStage1TimerInterval);
    clearInterval(State.fuseTimerInterval);
    clearTimeout(State.pollTimeout);
    clearTimeout(State.syncTimer);
    State.timerInterval = null;
    State.fuseStage1TimerInterval = null;
    State.fuseTimerInterval = null;

    const waitSearchEl = document.getElementById('waitSearchInput');
    const lbSearchEl = document.getElementById('lbSearchInput');
    const lbFilterEl = document.getElementById('lbStatusFilter');
    if (waitSearchEl) waitSearchEl.value = '';
    if (lbSearchEl) lbSearchEl.value = '';
    if (lbFilterEl) lbFilterEl.value = 'ALL';

    if (typeof document !== 'undefined' && isDocumentFullscreen() && typeof document.exitFullscreen === 'function') {
      try { document.exitFullscreen(); } catch (_) {}
    }

    try {
      localStorage.removeItem(LAST_TEAM_NAME_KEY);
      sessionStorage.removeItem('p0_vault_zero_admin_token');
    } catch (_) {}

    ['hostStandbyOverlay', 'fullscreenGateOverlay', 'proctorWarningOverlay', 'endGameWaitOverlay', 'liveLeaderboardModalOverlay'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });

    const nameIn = document.getElementById('teamNameInput');
    const pwIn = document.getElementById('teamPasswordInput');
    if (nameIn) nameIn.value = '';
    if (pwIn) pwIn.value = '';
    window.setTeamAuthMode('login');
    setInlineMessage('teamEntryFeedback', 'Signed out.', '');

    const entryOverlay = document.getElementById('teamEntryOverlay');
    if (entryOverlay) entryOverlay.style.display = 'flex';
  };

  function applyHostPayload(payload) {
    if (!payload || typeof payload !== 'object') return;
    if (payload.teamId) State.teamId = sanitizeTeamId(payload.teamId);
    if (payload.teamName || payload.team) {
      State.teamName = String(payload.teamName || payload.team).trim();
      const nameInput = document.getElementById('teamNameInput');
      if (nameInput && !nameInput.value) nameInput.value = State.teamName;
    }
    if (payload.members || payload.teamMembers) {
      State.teamMembers = normalizeMembers(payload.members || payload.teamMembers);
    }
    if (payload.teamCode) State.teamCode = String(payload.teamCode).toUpperCase();
    const incomingPts = payload.points ?? payload.balance ?? payload.score;
    if (incomingPts !== undefined && incomingPts !== null && !Number.isNaN(Number(incomingPts))) {
      State.points = Math.max(0, Number(incomingPts));
    }
    if (payload.returnUrl) {
      State.returnUrl = sanitizeReturnUrl(payload.returnUrl);
    }
    if (payload.fbUrl || payload.firebaseUrl || payload.databaseURL) {
      State.firebaseUrl = String(payload.fbUrl || payload.firebaseUrl || payload.databaseURL).trim().replace(/\/+$/, '');
    }
    if (payload.autoStart === true && State.teamName && State.teamName !== 'Pending Check-In' && !State.teamEntered) {
      State.teamEntered = true;
      const entryOverlay = document.getElementById('teamEntryOverlay');
      if (entryOverlay) entryOverlay.style.display = 'none';
    }
    // Proctor listeners: fullscreen enforcement & tab-switch detection
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange'].forEach((ev) => {
      document.addEventListener(ev, syncProctorOverlays);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) handleTabSwitchViolation();
    });
  }
  window.addEventListener('blur', handleTabSwitchViolation);

  updateAccountHud();
  }

  function evaluateHostLock() {
    let params = null;
    try {
      params = new URLSearchParams(window.location.search);
    } catch (_) {}

    let portalLocked = false;
    const paramLocked = params ? params.get('locked') : null;
    const paramActiveGame = params ? params.get('activeGame') : null;
    let storedGame = null;
    try {
      storedGame = localStorage.getItem(ACTIVE_GAME_KEY);
    } catch (_) {}

    if (paramLocked === 'true') portalLocked = true;
    else if (paramActiveGame === '1' || paramActiveGame === '2') portalLocked = true;
    else if (!paramActiveGame && (storedGame === '1' || storedGame === '2')) portalLocked = true;

    const awaitingAdminStart = !State.isAdminPreview && State.remoteGameStatus === 'WAITING';
    const shouldLock = !State.isAdminPreview && (portalLocked || awaitingAdminStart);
    State.hostLocked = shouldLock;

    const overlay = document.getElementById('hostStandbyOverlay');
    if (overlay) {
      const showStandby = shouldLock && State.teamEntered && !State.gameEndedForTeam;
      overlay.style.display = showStandby ? 'flex' : 'none';
      if (showStandby) {
        const badgeEl = document.getElementById('hostStandbyBadge');
        const titleEl = document.getElementById('hostStandbyTitle');
        const bannerTitleEl = document.getElementById('hostStandbyBannerTitle');
        if (portalLocked) {
          if (badgeEl) badgeEl.textContent = 'VAULT ZERO \u00B7 STANDBY';
          if (titleEl) titleEl.textContent = 'Standby';
          if (bannerTitleEl) bannerTitleEl.textContent = 'WAITING FOR EARLIER ROUND TO FINISH';
        } else {
          if (badgeEl) badgeEl.textContent = 'VAULT ZERO \u00B7 STANDBY';
          if (titleEl) titleEl.textContent = 'Waiting for Game to Start';
          if (bannerTitleEl) bannerTitleEl.textContent = 'WAITING FOR HOST TO START THE ROUND';
        }
      }
    }

    if (shouldLock) {
      clearInterval(State.timerInterval);
      State.timerInterval = null;
    } else if (State.teamEntered && !State.timerInterval && !State.gameEndedForTeam) {
      startEscapeClock();
      upsertTeamRecord('ACTIVE', 'Game started — Station I active', true);
      if (State.currentLevel === 4 && !State.fuseBoxOpen && !State.fuseStage1TimerInterval) {
        startFuseStage1Countdown(State.fuseStage1Countdown);
      }
    }
  }

  function loadHostContext() {
    // 0. Purge any legacy local/demo leaderboard cache so only Firebase registered teams show
    try {
      localStorage.removeItem(LEGACY_LEADERBOARD_KEY);
    } catch (_) {}

    // 1. Load static firebase-config.js defaults if set
    try {
      if (typeof window.VAULT_FIREBASE_CONFIG === 'object' && window.VAULT_FIREBASE_CONFIG) {
        if (window.VAULT_FIREBASE_CONFIG.databaseURL) {
          State.firebaseUrl = String(window.VAULT_FIREBASE_CONFIG.databaseURL).trim().replace(/\/+$/, '');
        }
        if (window.VAULT_FIREBASE_CONFIG.leaderboardPath) {
          State.leaderboardPath = String(window.VAULT_FIREBASE_CONFIG.leaderboardPath).replace(/^\/+|\/+$/g, '');
        }
        if (window.VAULT_FIREBASE_CONFIG.eventStatePath) {
          State.eventStatePath = String(window.VAULT_FIREBASE_CONFIG.eventStatePath).replace(/^\/+|\/+$/g, '');
        }
      }
    } catch (_) {}

    // 2. If user played previously in this browser, switch gate to Login tab with saved Team Name
    try {
      const lastTeam = (localStorage.getItem(LAST_TEAM_NAME_KEY) || '').trim();
      if (lastTeam.length >= 2) {
        window.setTeamAuthMode('login');
        const nameInput = document.getElementById('teamNameInput');
        if (nameInput && !nameInput.value) nameInput.value = lastTeam;
      }
    } catch (_) {}

    // 3. Read shared localStorage team context set by external host portal
    try {
      const savedTeam = JSON.parse(localStorage.getItem(ACTIVE_TEAM_KEY) || 'null');
      if (savedTeam) applyHostPayload(savedTeam);
    } catch (_) {}

    // 4. Read URL query params passed by external portal
    try {
      const params = new URLSearchParams(window.location.search);
      const urlPayload = {};
      if (params.get('teamId')) urlPayload.teamId = params.get('teamId');
      if (params.get('teamName') || params.get('team')) {
        urlPayload.teamName = params.get('teamName') || params.get('team');
      }
      if (params.get('members') || params.get('teamMembers')) {
        urlPayload.members = params.get('members') || params.get('teamMembers');
      }
      if (params.get('teamCode')) urlPayload.teamCode = params.get('teamCode');
      if (params.get('points') || params.get('balance') || params.get('score')) {
        urlPayload.points = params.get('points') || params.get('balance') || params.get('score');
      }
      if (params.get('returnUrl')) urlPayload.returnUrl = params.get('returnUrl');
      if (params.get('fbUrl') || params.get('firebaseUrl')) {
        urlPayload.fbUrl = params.get('fbUrl') || params.get('firebaseUrl');
      }
      applyHostPayload(urlPayload);
    } catch (_) {}

    State.cachedTeams = [];

    // 5. Host Player-View Preview (only allowed with an active Admin session token)
    let enteredPreview = false;
    try {
      const p = new URLSearchParams(window.location.search);
      const savedAdm = JSON.parse(sessionStorage.getItem('p0_vault_zero_admin_token') || 'null');
      if (p.get('preview') === 'admin' && savedAdm && savedAdm.token) {
        enteredPreview = true;
        State.isAdminPreview = true;
        State.teamEntered = true;
        State.teamName = 'PREVIEW MODE';
        State.hostLocked = false;
        State.proctorStrict = false;
        for (let i = 1; i <= 4; i++) unlockStationTab(i);
        const entryOverlay = document.getElementById('teamEntryOverlay');
        if (entryOverlay) entryOverlay.style.display = 'none';
        const badge = document.getElementById('headerTeamBadge');
        if (badge) badge.textContent = 'VAULT ZERO \u00B7 PREVIEW MODE';
        const logoutBtn = document.getElementById('playerLogoutBtn');
        if (logoutBtn) logoutBtn.textContent = 'Back to Console';
        startEscapeClock();
      }
    } catch (_) {}

    if (!enteredPreview) {
      evaluateHostLock();
    }
    State.soundEnabled = true;
    installGlobalAudioUnlock();
    if (enteredPreview) {
      const introEl = document.getElementById('vaultIntroOverlay');
      if (introEl) introEl.classList.add('is-hidden');
      State.introActive = false;
    } else {
      startVaultIntro();
    }
    window.refreshLeaderboardFromServer();
  }

  // ==========================================
  // AUDIO SYNTHESIZER (ALWAYS ON) & INTRO
  // ==========================================
  function ensureVaultAudioCtx(tryResume) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!State.audioCtx) {
        State.audioCtx = new AudioCtx();
      }
      if (tryResume && State.audioCtx.state === 'suspended') {
        State.audioCtx.resume().catch(() => {});
      }
      return State.audioCtx;
    } catch (_) {
      return null;
    }
  }

  function installGlobalAudioUnlock() {
    const unlock = () => {
      const ctx = ensureVaultAudioCtx(true);
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().then(() => {
          if (State.introActive && State.introAudioNodes.length === 0) {
            playIntroSoundscape();
          }
        }).catch(() => {});
      }
    };
    document.addEventListener('pointerdown', unlock, { passive: true });
    document.addEventListener('keydown', unlock, { passive: true });
  }

  function stopIntroAudio(fadeOut) {
    if (Array.isArray(State.introTimers)) {
      State.introTimers.forEach((id) => clearTimeout(id));
    }
    State.introTimers = [];

    const nodes = State.introAudioNodes || [];
    State.introAudioNodes = [];
    const ctx = State.audioCtx;
    const now = ctx ? ctx.currentTime : 0;

    nodes.forEach((node) => {
      try {
        if (fadeOut && node.gain && ctx) {
          node.gain.cancelScheduledValues(now);
          node.gain.setValueAtTime(Math.max(0.0001, node.gain.value), now);
          node.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
        }
        if (node.stop) {
          node.stop(fadeOut && ctx ? now + 0.28 : 0);
        }
      } catch (_) {}
    });
  }

  function playVaultSfx(kind) {
    const ctx = ensureVaultAudioCtx(true);
    if (!ctx || ctx.state === 'suspended') return;

    const now = ctx.currentTime;
    try {
      if (kind === 'click') {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(760, now);
        osc.frequency.exponentialRampToValueAtTime(340, now + 0.04);
        g.gain.setValueAtTime(0.07, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
        osc.connect(g).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.05);
      } else if (kind === 'tumbler') {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(240, now);
        osc.frequency.exponentialRampToValueAtTime(115, now + 0.07);
        g.gain.setValueAtTime(0.11, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
        osc.connect(g).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.08);
      } else if (kind === 'hint') {
        [659.25, 880].forEach((freq, i) => {
          const t = now + i * 0.09;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, t);
          g.gain.setValueAtTime(0.08, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
          osc.connect(g).connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 0.26);
        });
      } else if (kind === 'unlock') {
        [293.66, 369.99, 440, 587.33].forEach((freq, i) => {
          const t = now + i * 0.085;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, t);
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(0.1, t + 0.02);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
          osc.connect(g).connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 0.58);
        });
      } else if (kind === 'error') {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(150, now);
        osc.frequency.exponentialRampToValueAtTime(98, now + 0.19);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(420, now);
        g.gain.setValueAtTime(0.1, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
        osc.connect(filter).connect(g).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.23);
      }
    } catch (_) {}
  }

  function playIntroSoundscape() {
    const ctx = ensureVaultAudioCtx(true);
    if (!ctx || ctx.state === 'suspended') return false;

    stopIntroAudio(false);
    const now = ctx.currentTime;
    const tracked = [];

    try {
      // Continuous warm chamber drone (Act 1 + Act 2: 0.0s -> 7.0s)
      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.001, now);
      masterGain.gain.linearRampToValueAtTime(0.14, now + 0.6);
      masterGain.gain.setValueAtTime(0.14, now + 5.7);
      masterGain.gain.exponentialRampToValueAtTime(0.0005, now + 7.1);
      masterGain.connect(ctx.destination);
      tracked.push({ gain: masterGain });

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.setValueAtTime(180, now);
      lowpass.frequency.linearRampToValueAtTime(440, now + 3.2);
      lowpass.frequency.linearRampToValueAtTime(520, now + 5.0);
      lowpass.frequency.linearRampToValueAtTime(220, now + 7.0);
      lowpass.connect(masterGain);

      [55, 110].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        const subG = ctx.createGain();
        subG.gain.setValueAtTime(idx === 0 ? 0.55 : 0.28, now);
        osc.connect(subG).connect(lowpass);
        osc.start(now);
        osc.stop(now + 7.2);
        tracked.push(osc);
      });

      // ACT 1: A.I. CLUB crystalline chime + frame lock (0.25s -> 1.9s)
      [523.25, 659.25, 783.99].forEach((freq, i) => {
        const t = now + 0.25 + i * 0.18;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.07, t + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0005, t + 1.15);
        osc.connect(g).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 1.2);
        tracked.push(osc, { gain: g });
      });

      // ACT 2: VAULT ZERO stroke shimmer (3.25s -> 4.65s)
      const shimmer = ctx.createOscillator();
      const shimFilter = ctx.createBiquadFilter();
      const shimGain = ctx.createGain();
      shimmer.type = 'sine';
      shimmer.frequency.setValueAtTime(329.63, now + 3.25);
      shimmer.frequency.exponentialRampToValueAtTime(659.25, now + 4.45);
      shimFilter.type = 'bandpass';
      shimFilter.frequency.setValueAtTime(750, now + 3.25);
      shimGain.gain.setValueAtTime(0.001, now + 3.25);
      shimGain.gain.linearRampToValueAtTime(0.07, now + 3.8);
      shimGain.gain.exponentialRampToValueAtTime(0.0005, now + 4.75);
      shimmer.connect(shimFilter).connect(shimGain).connect(ctx.destination);
      shimmer.start(now + 3.25);
      shimmer.stop(now + 4.8);
      tracked.push(shimmer, { gain: shimGain });

      // Mechanical lock clicks (Act 1 crest 1.35s, Act 2 ring/crest lock 4.1s & 4.5s)
      [1.35, 4.1, 4.5].forEach((delaySec) => {
        const t = now + delaySec;
        const clickOsc = ctx.createOscillator();
        const clickG = ctx.createGain();
        clickOsc.type = 'triangle';
        clickOsc.frequency.setValueAtTime(160, t);
        clickOsc.frequency.exponentialRampToValueAtTime(52, t + 0.08);
        clickG.gain.setValueAtTime(0.2, t);
        clickG.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
        clickOsc.connect(clickG).connect(ctx.destination);
        clickOsc.start(t);
        clickOsc.stop(t + 0.12);
        tracked.push(clickOsc, { gain: clickG });
      });

      // Brass chord swell on VAULT ZERO title reveal (4.9s)
      const chordFilter = ctx.createBiquadFilter();
      chordFilter.type = 'lowpass';
      chordFilter.frequency.setValueAtTime(920, now + 4.9);
      chordFilter.frequency.exponentialRampToValueAtTime(360, now + 6.9);

      const chordGain = ctx.createGain();
      chordGain.gain.setValueAtTime(0.001, now + 4.9);
      chordGain.gain.linearRampToValueAtTime(0.11, now + 5.25);
      chordGain.gain.exponentialRampToValueAtTime(0.0005, now + 7.1);
      chordFilter.connect(chordGain).connect(ctx.destination);
      tracked.push({ gain: chordGain });

      [146.83, 220, 293.66, 369.99].forEach((freq) => {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + 4.9);
        osc.connect(chordFilter);
        osc.start(now + 4.9);
        osc.stop(now + 7.15);
        tracked.push(osc);
      });

      State.introAudioNodes = tracked;
      return true;
    } catch (_) {
      return false;
    }
  }

  function startVaultIntro() {
    const overlay = document.getElementById('vaultIntroOverlay');
    if (!overlay) return;

    clearTimeout(State.introAutoCloseTimer);
    stopIntroAudio(false);

    State.introActive = true;
    overlay.classList.remove('is-hidden');
    overlay.classList.remove('is-playing');
    void overlay.offsetWidth;
    overlay.classList.add('is-playing');

    playIntroSoundscape();

    State.introAutoCloseTimer = setTimeout(() => {
      window.skipVaultIntro();
    }, 7400);
  }

  window.skipVaultIntro = function () {
    const overlay = document.getElementById('vaultIntroOverlay');
    clearTimeout(State.introAutoCloseTimer);
    State.introAutoCloseTimer = null;
    State.introActive = false;
    stopIntroAudio(true);

    if (overlay) {
      overlay.classList.add('is-hidden');
    }
    const entryOverlay = document.getElementById('teamEntryOverlay');
    const nameInput = document.getElementById('teamNameInput');
    if (entryOverlay && entryOverlay.style.display !== 'none' && nameInput) {
      setTimeout(() => nameInput.focus(), 220);
    }
  };

  function startEscapeClock() {
    clearInterval(State.timerInterval);
    State.startTime = Date.now() - (State.elapsedSeconds || 0) * 1000;
    State.timerInterval = setInterval(() => {
      if (!State.teamEntered || State.gameEndedForTeam || State.hostLocked) return;
      State.elapsedSeconds = Math.floor((Date.now() - State.startTime) / 1000);
      const el = document.getElementById('escapeClockDisplay');
      if (el) el.textContent = formatDuration(State.elapsedSeconds);
    }, 1000);
  }

  // ==========================================
  // SEQUENTIAL NAVIGATION & PAID HINTS
  // ==========================================
  window.switchDeskLevel = function (lvl) {
    if (!isConsolePlayable()) return;

    if (lvl > State.maxUnlockedLevel) {
      return;
    }
    setActiveStationTab(lvl);
    if (lvl === 4 && !State.fuseBoxOpen && !State.fuseStage1TimerInterval && !State.gameEndedForTeam) {
      startFuseStage1Countdown(State.fuseStage1Countdown);
    }
  };

  function syncHintLockStates() {
    for (let lvl = 1; lvl <= 4; lvl++) {
      const hasFirst = State.purchasedHints.has(`${lvl}_1`);
      const hasSecond = State.purchasedHints.has(`${lvl}_2`);
      const btn2 = document.getElementById(`btnHint${lvl}_2`);
      if (!btn2) continue;
      const unlocked = hasFirst || hasSecond;
      btn2.disabled = !unlocked;
      btn2.classList.toggle('locked-hint', !unlocked);
      btn2.title = unlocked
        ? ''
        : (lvl === 4 ? 'Take Color Hint first to unlock' : 'Take Hint 1 first to unlock');
    }
  }

  window.purchaseHint = function (level, hintNum) {
    if (!isConsolePlayable()) return;
    if (level > State.maxUnlockedLevel) return;

    const key = `${level}_${hintNum}`;
    const box = document.getElementById(`hintBox${key}`);
    const btn = document.getElementById(`btnHint${key}`);
    const statusId = `hintStatus${level}`;
    const isFree = level === 4 && hintNum === 2;
    const cost = isFree ? 0 : (HINT_COSTS[hintNum] || 50);

    // Already unlocked: toggle visibility at zero additional cost
    if (State.purchasedHints.has(key)) {
      if (box) box.style.display = box.style.display === 'none' ? 'block' : 'none';
      return;
    }

    if (hintNum === 2 && !State.purchasedHints.has(`${level}_1`)) {
      setInlineMessage(
        statusId,
        `Take ${level === 4 ? 'Color Hint' : 'Hint 1'} first to unlock this hint.`,
        'warn'
      );
      return;
    }

    if (!isFree && State.points < cost) {
      setInlineMessage(statusId, `Not enough points (need ${cost} PTS, you have ${State.points} PTS).`, 'err');
      return;
    }

    if (!isFree) {
      State.points -= cost;
      State.hintsPaidCount++;
    }
    State.purchasedHints.add(key);
    syncHintLockStates();
    // Proctor listeners: fullscreen enforcement & tab-switch detection
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange'].forEach((ev) => {
      document.addEventListener(ev, syncProctorOverlays);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) handleTabSwitchViolation();
    });
  }
  window.addEventListener('blur', handleTabSwitchViolation);

  updateAccountHud();

    if (box) box.style.display = 'block';
    playVaultSfx('hint');
    if (btn) {
      btn.classList.add('owned');
      btn.textContent = level === 4
        ? (hintNum === 1 ? 'Color Hint (OWNED)' : 'Wire Hint (OWNED)')
        : `Hint ${hintNum} (OWNED)`;
    }
    setInlineMessage(
      statusId,
      isFree
        ? `Free Wire Hint opened! Points left: ${State.points} PTS.`
        : `Hint ${hintNum} unlocked (-${cost} PTS). Points left: ${State.points} PTS.`,
      isFree ? 'ok' : 'warn'
    );
    upsertTeamRecord('ACTIVE', `Purchased hint ${level}.${hintNum}`);
  };

  window.openSealModal = function (sealId) {
    const data = SEAL_SCHEMATICS[sealId];
    if (!data) return;
    document.getElementById('modalSealTitle').textContent = data.title;
    document.getElementById('modalSealBadge').textContent = data.badge;
    document.getElementById('modalSealRole').textContent = data.role;

    const stamp = document.getElementById('modalSealStatusStamp');
    stamp.textContent = data.status;
    stamp.classList.toggle('unlocked', data.unlocked);

    document.getElementById('modalSealSvgWrap').innerHTML = data.svg;

    if (data.level > State.maxUnlockedLevel) {
      document.getElementById('modalSealBackground').textContent = 'This level is locked until you finish the earlier level.';
      document.getElementById('modalSealOverride').textContent = 'Finish your current level first to unlock this one.';
      document.getElementById('modalSealClue').textContent = 'Tip will appear after this level unlocks.';
    } else {
      document.getElementById('modalSealBackground').textContent = data.background;
      document.getElementById('modalSealOverride').textContent = data.override;
      document.getElementById('modalSealClue').textContent = data.clue;
    }

    document.getElementById('sealModalOverlay').style.display = 'flex';
  };

  window.closeSealModal = function (e) {
    if (e && e.target !== e.currentTarget && !e.currentTarget.classList.contains('modal-close-btn')) {
      return;
    }
    document.getElementById('sealModalOverlay').style.display = 'none';
  };

  // ==========================================
  // END OF GAME: SURRENDER / FAIL / VICTORY
  // ==========================================
  window.requestSurrenderConfirm = function () {
    if (!isConsolePlayable()) return;
    document.getElementById('surrenderInitBtn').style.display = 'none';
    document.getElementById('surrenderConfirmGroup').style.display = 'flex';
  };

  window.cancelSurrenderConfirm = function () {
    const initBtn = document.getElementById('surrenderInitBtn');
    const grp = document.getElementById('surrenderConfirmGroup');
    if (initBtn) initBtn.style.display = 'inline-block';
    if (grp) grp.style.display = 'none';
  };

  window.confirmSurrender = function () {
    finishTeamRun('SURRENDERED', `Ended game early at Level ${State.currentLevel}`);
  };

  function showWaitingHallOverlay(outcome, reason) {
    const headerStrip = document.getElementById('endWaitHeaderStrip');
    headerStrip.classList.remove('header-escaped', 'header-failed', 'header-surrendered');

    if (outcome === 'ESCAPED') {
      headerStrip.classList.add('header-escaped');
      document.getElementById('endWaitBadge').textContent = 'ALL 4 LEVELS CLEARED';
      document.getElementById('endWaitTitle').textContent = 'You Escaped Vault Zero!';
    } else if (outcome === 'FAILED') {
      headerStrip.classList.add('header-failed');
      document.getElementById('endWaitBadge').textContent = 'OUT OF TRIES';
      document.getElementById('endWaitTitle').textContent = reason || 'Game Over';
    } else if (outcome === 'CLOSED') {
      headerStrip.classList.add('header-surrendered');
      document.getElementById('endWaitBadge').textContent = 'GAME ENDED';
      document.getElementById('endWaitTitle').textContent = 'Final Leaderboard';
    } else {
      headerStrip.classList.add('header-surrendered');
      document.getElementById('endWaitBadge').textContent = 'ENDED EARLY';
      document.getElementById('endWaitTitle').textContent = reason || 'Game Ended';
    }

    document.getElementById('endStatOutcome').textContent = outcome;
    document.getElementById('endStatPoints').textContent = `${State.points} PTS`;
    document.getElementById('endStatSeals').textContent = `${State.sealsCleared} / 4`;
    document.getElementById('endStatTime').textContent = formatDuration(State.elapsedSeconds);

    renderWaitingHall();

    const waitFooter = document.getElementById('waitHallFooter');
    const portalLink = document.getElementById('portalReturnLink');
    if (State.returnUrl && waitFooter && portalLink) {
      portalLink.href = State.returnUrl;
      portalLink.style.display = 'inline-flex';
      waitFooter.style.display = 'flex';
    }

    document.getElementById('endGameWaitOverlay').style.display = 'flex';
    window.refreshLeaderboardFromServer();
    scheduleJitteredPoll();
  }

  function finishTeamRun(outcome, reason) {
    if (State.gameEndedForTeam) return;
    State.gameEndedForTeam = true;
    State.endedAtMs = Date.now();
    State.proctorAckPending = false;
    clearInterval(State.timerInterval);
    clearInterval(State.fuseStage1TimerInterval);
    clearInterval(State.fuseTimerInterval);

    const fsGate = document.getElementById('fullscreenGateOverlay');
    const warnGate = document.getElementById('proctorWarningOverlay');
    if (fsGate) fsGate.style.display = 'none';
    if (warnGate) warnGate.style.display = 'none';
    if (typeof document !== 'undefined' && isDocumentFullscreen() && typeof document.exitFullscreen === 'function') {
      try { document.exitFullscreen(); } catch (_) {}
    }

    State.elapsedSeconds = Math.floor((Date.now() - State.startTime) / 1000);
    upsertTeamRecord(outcome, reason, true);
    showWaitingHallOverlay(outcome, reason);
  }

  function renderPaginatedTable(opts) {
    const ended = isEventEnded();
    const sorted = sortRecords(State.cachedTeams);
    const rankMap = new Map();
    sorted.forEach((rec, i) => rankMap.set(rec.teamId, i + 1));

    const query = (opts.searchText || '').trim().toLowerCase();
    const statusFilter = opts.statusFilter || 'ALL';

    const filtered = sorted.filter((rec) => {
      if (statusFilter !== 'ALL' && rec.status !== statusFilter) return false;
      if (!query) return true;
      const hay = `${rec.teamName || ''} ${rec.members || ''}`.toLowerCase();
      return hay.includes(query);
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const clampedPage = Math.max(1, Math.min(opts.page, totalPages));
    const startIdx = (clampedPage - 1) * PAGE_SIZE;
    const pageRows = filtered.slice(startIdx, startIdx + PAGE_SIZE);

    if (opts.totalEl) opts.totalEl.textContent = `(${sorted.length} TEAMS)`;
    if (opts.pageInfoEl) opts.pageInfoEl.textContent = `Page ${clampedPage} of ${totalPages}`;
    if (opts.prevBtn) opts.prevBtn.disabled = clampedPage <= 1;
    if (opts.nextBtn) opts.nextBtn.disabled = clampedPage >= totalPages;

    if (opts.tbodyEl) {
      if (pageRows.length === 0) {
        const emptyText = sorted.length === 0 ? 'No registered teams yet.' : 'No matching teams found.';
        opts.tbodyEl.innerHTML = `<tr><td colspan="6">${emptyText}</td></tr>`;
      } else {
        opts.tbodyEl.innerHTML = pageRows
          .map((rec) => {
            const isMine = rec.teamId === State.teamId;
            const globalRank = rankMap.get(rec.teamId);
            const rankCell = ended ? `#${globalRank}` : 'WAIT';
            return `<tr class="${isMine ? 'lb-row-mine' : ''}">
              <td>${rankCell}</td>
              <td>${escapeHtml(rec.teamName)}${isMine ? ' (YOU)' : ''}</td>
              <td>${escapeHtml(rec.status)}</td>
              <td>${rec.sealsCleared} / 4</td>
              <td>${rec.points} PTS</td>
              <td>${formatDuration(rec.elapsedSeconds)}</td>
            </tr>`;
          })
          .join('');
      }
    }

    const myRank = rankMap.get(State.teamId);
    return { ended, totalTeams: sorted.length, myRank, clampedPage };
  }

  function renderWaitingHall() {
    const ended = isEventEnded();
    const banner = document.getElementById('eventWaitBanner');
    const heading = document.getElementById('waitBannerHeading');
    const rankSummary = document.getElementById('myRankSummary');

    if (ended) {
      banner.classList.remove('waiting');
      banner.classList.add('concluded');
      heading.textContent = 'FINAL STANDINGS';
      rankSummary.classList.add('official');
    } else {
      banner.classList.remove('concluded');
      banner.classList.add('waiting');
      heading.textContent = 'AWAITING FINAL STANDINGS';
      rankSummary.classList.remove('official');
    }

    const searchVal = (document.getElementById('waitSearchInput') || {}).value || '';
    const res = renderPaginatedTable({
      searchText: searchVal,
      statusFilter: 'ALL',
      page: State.waitPage,
      tbodyEl: document.getElementById('waitLeaderboardBody'),
      totalEl: document.getElementById('waitTotalCount'),
      pageInfoEl: document.getElementById('waitPageInfo'),
      prevBtn: document.getElementById('waitPrevBtn'),
      nextBtn: document.getElementById('waitNextBtn')
    });
    State.waitPage = res.clampedPage;

    if (ended && res.myRank) {
      rankSummary.textContent = `POSITION: #${res.myRank} OF ${res.totalTeams}`;
    } else {
      rankSummary.textContent = 'POSITION: PENDING';
    }
  }

  function renderLiveLeaderboard() {
    const searchVal = (document.getElementById('lbSearchInput') || {}).value || '';
    const statusVal = (document.getElementById('lbStatusFilter') || {}).value || 'ALL';
    const res = renderPaginatedTable({
      searchText: searchVal,
      statusFilter: statusVal,
      page: State.lbPage,
      tbodyEl: document.getElementById('liveLeaderboardBody'),
      totalEl: document.getElementById('lbTotalCount'),
      pageInfoEl: document.getElementById('lbPageInfo'),
      prevBtn: document.getElementById('lbPrevBtn'),
      nextBtn: document.getElementById('lbNextBtn')
    });
    State.lbPage = res.clampedPage;

    const pill = document.getElementById('lbEventStatePill');
    if (pill) {
      pill.textContent = res.ended
        ? 'EVENT CONCLUDED'
        : (State.remoteGameStatus === 'WAITING' ? 'STANDBY (AWAITING START)' : 'EVENT LIVE');
      pill.classList.toggle('official', res.ended);
    }

    document.getElementById('lbMyTeamName').textContent = State.teamEntered ? State.teamName : 'Not checked in';
    document.getElementById('lbMyTeamStatus').textContent = State.gameEndedForTeam ? document.getElementById('endStatOutcome').textContent : 'ACTIVE';
    document.getElementById('lbMyTeamPoints').textContent = `${State.points} PTS`;
    document.getElementById('lbMyTeamRank').textContent = (res.ended && res.myRank)
      ? `#${res.myRank} OF ${res.totalTeams}`
      : 'PENDING';
  }

  window.openLeaderboardModal = function () {
    document.getElementById('liveLeaderboardModalOverlay').style.display = 'flex';
    renderLiveLeaderboard();
    window.refreshLeaderboardFromServer();
    scheduleJitteredPoll();
  };

  window.closeLeaderboardModal = function (e) {
    if (e && e.target !== e.currentTarget && !e.currentTarget.classList.contains('modal-close-btn')) {
      return;
    }
    document.getElementById('liveLeaderboardModalOverlay').style.display = 'none';
    scheduleJitteredPoll();
  };

  window.onLbFilterChange = function () {
    State.lbPage = 1;
    renderLiveLeaderboard();
  };

  window.changeLbPage = function (delta) {
    State.lbPage += delta;
    renderLiveLeaderboard();
  };

  window.onWaitFilterChange = function () {
    State.waitPage = 1;
    renderWaitingHall();
  };

  window.changeWaitPage = function (delta) {
    State.waitPage += delta;
    renderWaitingHall();
  };

  // External host portal listeners (storage sync + BroadcastChannel + postMessage bridge)
  if (syncChannel) {
    syncChannel.onmessage = (e) => {
      if (e.data && e.data.type === 'TEAM_UPDATE') {
        State.cachedTeams = mergeTeamList([e.data.entry]);
        if (document.getElementById('liveLeaderboardModalOverlay').style.display === 'flex') renderLiveLeaderboard();
        if (document.getElementById('endGameWaitOverlay').style.display === 'flex') renderWaitingHall();
      }
    };
  }

  window.addEventListener('storage', (e) => {
    if (e.key === ACTIVE_GAME_KEY) {
      evaluateHostLock();
    } else if (e.key === ACTIVE_TEAM_KEY) {
      try {
        const savedTeam = JSON.parse(e.newValue || 'null');
        if (savedTeam) applyHostPayload(savedTeam);
      } catch (_) {}
    } else if (e.key === EVENT_ENDED_KEY) {
      if (document.getElementById('liveLeaderboardModalOverlay').style.display === 'flex') renderLiveLeaderboard();
      if (document.getElementById('endGameWaitOverlay').style.display === 'flex') renderWaitingHall();
    }
  });

  window.addEventListener('message', (e) => {
    const data = e.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'INIT_TEAM') {
      applyHostPayload(data.payload || data);
    } else if (data.type === 'UNLOCK_GAME_3' || (data.type === 'SET_ACTIVE_GAME' && String(data.game) === '3')) {
      try { localStorage.setItem(ACTIVE_GAME_KEY, '3'); } catch (_) {}
      evaluateHostLock();
    } else if (data.type === 'END_GAME_FOR_ALL') {
      setEventEndedFlag(true);
      if (Array.isArray(data.leaderboard)) {
        State.cachedTeams = mergeTeamList(data.leaderboard);
      }
      if (document.getElementById('liveLeaderboardModalOverlay').style.display === 'flex') renderLiveLeaderboard();
      if (document.getElementById('endGameWaitOverlay').style.display === 'flex') renderWaitingHall();
    }
  });

  window.VaultZeroHost = {
    initTeam(payload) {
      applyHostPayload(payload);
    },
    unlockGame() {
      try { localStorage.setItem(ACTIVE_GAME_KEY, '3'); } catch (_) {}
      evaluateHostLock();
    },
    endEventForAll(leaderboard) {
      setEventEndedFlag(true);
      if (Array.isArray(leaderboard)) {
        State.cachedTeams = mergeTeamList(leaderboard);
      }
      if (document.getElementById('liveLeaderboardModalOverlay').style.display === 'flex') renderLiveLeaderboard();
      if (document.getElementById('endGameWaitOverlay').style.display === 'flex') renderWaitingHall();
    },
    getState() {
      return {
        teamId: State.teamId,
        teamName: State.teamName,
        members: State.teamMembers,
        gameNumber: 3,
        sealsCleared: State.sealsCleared,
        points: State.points,
        hintsUsed: State.hintsPaidCount,
        elapsedSeconds: State.elapsedSeconds,
        ended: State.gameEndedForTeam
      };
    }
  };

  // ==========================================
  // LEVEL 1: AIRLOCK CRYPT-LOCK (6 ATTEMPTS)
  // ==========================================
  window.pressSafeDigit = function (d) {
    if (!isConsolePlayable() || State.safeCracked || State.currentDigits.length >= 4) return;
    playVaultSfx('click');
    State.currentDigits.push(d);
    renderSafeSlots();
  };

  window.clearSafeDigits = function () {
    if (State.gameEndedForTeam || State.safeCracked) return;
    State.currentDigits = [];
    renderSafeSlots();
    setInlineMessage('safeFeedbackLine', 'Input cleared. Enter 4 digits.', '');
  };

  function renderSafeSlots() {
    for (let i = 0; i < 4; i++) {
      const slot = document.getElementById(`slot${i}`);
      if (!slot) continue;
      if (i < State.currentDigits.length) {
        slot.textContent = State.currentDigits[i];
        slot.classList.remove('active');
      } else if (i === State.currentDigits.length) {
        slot.textContent = '\u2013';
        slot.classList.add('active');
      } else {
        slot.textContent = '\u2013';
        slot.classList.remove('active');
      }
    }
  }

  window.submitSafeCodeGuess = function () {
    if (State.gameEndedForTeam || State.safeCracked) return;

    if (State.currentDigits.length !== 4) {
      setInlineMessage('safeFeedbackLine', 'Enter all 4 digits before submitting.', 'warn');
      return;
    }

    const guess = State.currentDigits.slice();
    State.currentDigits = [];
    renderSafeSlots();

    const code = State.safeCode;
    const lights = ['red', 'red', 'red', 'red'];
    const usedCode = [false, false, false, false];
    const usedGuess = [false, false, false, false];

    for (let i = 0; i < 4; i++) {
      if (guess[i] === code[i]) {
        lights[i] = 'green';
        usedCode[i] = true;
        usedGuess[i] = true;
      }
    }

    for (let i = 0; i < 4; i++) {
      if (usedGuess[i]) continue;
      for (let j = 0; j < 4; j++) {
        if (!usedCode[j] && guess[i] === code[j]) {
          lights[i] = 'yellow';
          usedCode[j] = true;
          usedGuess[i] = true;
          break;
        }
      }
    }

    const hist = document.getElementById('vaultHistory');
    const emptyNote = hist.querySelector('.empty-log-note');
    if (emptyNote) emptyNote.remove();

    const row = document.createElement('div');
    row.className = 'guess-row';
    const cellsHtml = guess
      .map((digit, idx) => {
        const status = lights[idx];
        return `<div class="guess-slot ${status}"><span class="slot-num">${digit}</span><span class="diag-light ${status}"></span></div>`;
      })
      .join('');
    row.innerHTML = `<div class="guess-slots-grid">${cellsHtml}</div>`;
    hist.appendChild(row);
    hist.scrollTop = hist.scrollHeight;

    const greens = lights.filter((l) => l === 'green').length;
    const ambers = lights.filter((l) => l === 'yellow').length;

    if (greens === 4) {
      State.safeCracked = true;
      playVaultSfx('unlock');
      document.getElementById('vaultDoor').classList.add('unlocked');
      markSealCleared(1, '01. 4-Digit Lock');
      setInlineMessage('safeFeedbackLine', 'Correct code! Level 1 unlocked.', 'ok');
      document.getElementById('safeUnlockedMemo').style.display = 'flex';
      document.getElementById('safeUnlockedMemo').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      State.attemptsLeft--;
      playVaultSfx('error');
      document.getElementById('safeAttemptsRemaining').textContent = `${State.attemptsLeft} / 5`;

      if (State.attemptsLeft <= 0) {
        setInlineMessage('safeFeedbackLine', 'Out of tries — lock sealed.', 'err');
        finishTeamRun('FAILED', 'Level 1: Used all 5 tries');
      } else {
        setInlineMessage(
          'safeFeedbackLine',
          `${greens} right spot, ${ambers} wrong spot. ${State.attemptsLeft} ${State.attemptsLeft === 1 ? 'try' : 'tries'} left.`,
          'warn'
        );
        upsertTeamRecord('ACTIVE', `Level 1 try (${State.attemptsLeft} left)`);
      }
    }
  };

  window.addEventListener('keydown', (e) => {
    if (State.introActive) return;
    if (!isConsolePlayable() || State.currentLevel !== 1 || State.safeCracked) return;
    if (document.getElementById('hostStandbyOverlay').style.display !== 'none') return;
    if (document.getElementById('teamEntryOverlay').style.display !== 'none') return;
    if (e.key >= '0' && e.key <= '9') {
      window.pressSafeDigit(e.key);
    } else if (e.key === 'Backspace') {
      State.currentDigits.pop();
      renderSafeSlots();
    } else if (e.key === 'Enter') {
      window.submitSafeCodeGuess();
    }
  });

  // ==========================================
  // LEVEL 2: STONE GATE (4 ATTEMPTS)
  // ==========================================
  window.cycleTumbler = function (num, direction) {
    if (State.gameEndedForTeam || State.riddleSolved || State.currentLevel > State.maxUnlockedLevel) return;

    const idx = num - 1;
    const list = num === 1
      ? State.tumbler1Options
      : (num === 2 ? State.tumbler2Options : State.tumbler3Options);

    State.tumblerIndices[idx] = (State.tumblerIndices[idx] + direction + list.length) % list.length;
    document.getElementById(`dialVal${num}`).textContent = list[State.tumblerIndices[idx]];
    playVaultSfx('tumbler');
  };

  window.verifyRiddleTumblers = function () {
    if (State.gameEndedForTeam || State.riddleSolved) return;

    const val1 = State.tumbler1Options[State.tumblerIndices[0]];
    const val2 = State.tumbler2Options[State.tumblerIndices[1]];
    const val3 = State.tumbler3Options[State.tumblerIndices[2]];

    let wrongCount = 0;
    if (val1 !== 'ECHO') wrongCount++;
    if (val2 !== 'FOOTSTEPS') wrongCount++;
    if (val3 !== 'SILENCE') wrongCount++;

    if (wrongCount === 0) {
      State.riddleSolved = true;
      playVaultSfx('unlock');
      markSealCleared(2, '02. Riddle Gate');
      setInlineMessage('riddleFeedback', 'All 3 answers matched! Gate unlocked.', 'ok');
      document.getElementById('lvl2UnlockedDossier').style.display = 'flex';
      document.getElementById('lvl2UnlockedDossier').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      State.riddleAttemptsLeft--;
      playVaultSfx('error');
      document.getElementById('riddleAttemptsRemaining').textContent = `${State.riddleAttemptsLeft} / 2`;

      if (State.riddleAttemptsLeft <= 0) {
        setInlineMessage('riddleFeedback', 'Out of tries — gate locked.', 'err');
        finishTeamRun('FAILED', 'Level 2: Used all 2 tries');
      } else {
        const noun = wrongCount === 1 ? '1 ring is' : `${wrongCount} rings are`;
        setInlineMessage(
          'riddleFeedback',
          `Wrong answer — ${noun} incorrect. ${State.riddleAttemptsLeft} try left.`,
          'err'
        );
        upsertTeamRecord('ACTIVE', `Level 2 try (${State.riddleAttemptsLeft} left)`);
      }
    }
  };

  // ==========================================
  // LEVEL 3: ANALYTICAL BALANCE BENCH (2 TRIES)
  // ==========================================
  window.cycleDeskVial = function (id) {
    if (State.gameEndedForTeam || State.cellFound) return;

    const curr = State.cellPositions[id];
    let next = 'left';
    if (curr === 'left') next = 'right';
    else if (curr === 'right') next = 'table';

    State.cellPositions[id] = next;
    updateDeskCellsDisplay();
  };

  function updateDeskCellsDisplay() {
    const leftPanTray = document.getElementById('leftPanVials');
    const rightPanTray = document.getElementById('rightPanVials');
    const leftList = [];
    const rightList = [];

    ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].forEach((l) => {
      const pos = State.cellPositions[l];
      const itemEl = document.getElementById(`vial${l}`);
      const stateEl = document.getElementById(`state${l}`);

      itemEl.classList.remove('on-left', 'on-right');
      if (pos === 'left') {
        itemEl.classList.add('on-left');
        stateEl.textContent = 'LEFT';
        leftList.push(l);
      } else if (pos === 'right') {
        itemEl.classList.add('on-right');
        stateEl.textContent = 'RIGHT';
        rightList.push(l);
      } else {
        stateEl.textContent = 'RACK';
      }
    });

    leftPanTray.innerHTML = leftList.length
      ? leftList.map((c) => `<span class="pan-chip">${c}</span>`).join('')
      : '<span class="tray-empty">Empty</span>';

    rightPanTray.innerHTML = rightList.length
      ? rightList.map((c) => `<span class="pan-chip">${c}</span>`).join('')
      : '<span class="tray-empty">Empty</span>';
  }

  window.resetDeskVials = function () {
    if (State.gameEndedForTeam || State.cellFound) return;
    ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].forEach((l) => {
      State.cellPositions[l] = 'table';
    });
    const beam = document.getElementById('scaleBeamGroup');
    if (beam) beam.setAttribute('class', 'scale-beam-group even');
    setInlineMessage('scaleResultPill', 'Pans cleared. Pick cells to place on Left or Right pan.', '');
    updateDeskCellsDisplay();
  };

  window.performDeskWeighing = function () {
    if (State.gameEndedForTeam || State.cellFound) return;

    if (State.weighsRemaining <= 0) {
      setInlineMessage(
        'scaleResultPill',
        'No weighs left (0/2). Pick the heavy cell from the list on the right.',
        'err'
      );
      return;
    }

    let leftWeight = 0;
    let rightWeight = 0;
    const leftGroup = [];
    const rightGroup = [];

    ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].forEach((l) => {
      const wt = (l === State.heavyCell) ? 120 : 100;
      if (State.cellPositions[l] === 'left') {
        leftWeight += wt;
        leftGroup.push(l);
      } else if (State.cellPositions[l] === 'right') {
        rightWeight += wt;
        rightGroup.push(l);
      }
    });

    if (leftGroup.length === 0 && rightGroup.length === 0) {
      setInlineMessage('scaleResultPill', 'Place at least one cell on a pan first.', 'warn');
      return;
    }
    const beam = document.getElementById('scaleBeamGroup');
    playVaultSfx('tumbler');
    let verdictText = 'Balanced (equal mass)';

    if (leftWeight > rightWeight) {
      beam.setAttribute('class', 'scale-beam-group tilt-left');
      verdictText = 'Left pan heavier';
      setInlineMessage('scaleResultPill', 'Left pan drops — the left side is heavier.', 'warn');
    } else if (rightWeight > leftWeight) {
      beam.setAttribute('class', 'scale-beam-group tilt-right');
      verdictText = 'Right pan heavier';
      setInlineMessage('scaleResultPill', 'Right pan drops — the right side is heavier.', 'warn');
    } else {
      beam.setAttribute('class', 'scale-beam-group even');
      setInlineMessage('scaleResultPill', 'Scale is balanced — both sides weigh the same.', 'ok');
    }

    State.weighsRemaining--;
    document.getElementById('deskWeighsRemaining').textContent = `${State.weighsRemaining} / 2`;

    const weighNumber = 2 - State.weighsRemaining;
    const leftStr = leftGroup.length ? leftGroup.join(' ') : '-';
    const rightStr = rightGroup.length ? rightGroup.join(' ') : '-';
    State.weighLogs.push(`#${weighNumber}: [${leftStr}] vs [${rightStr}] \u2192 ${verdictText}`);

    const logContainer = document.getElementById('weighHistoryRows');
    logContainer.innerHTML = State.weighLogs.map((line) => `<span>${line}</span>`).join('');
  };

  window.submitPoisonVial = function () {
    if (State.gameEndedForTeam || State.cellFound) return;

    const selected = document.getElementById('poisonSelectBox').value;
    if (!selected) {
      setInlineMessage('scaleDeclareMsg', 'Pick a cell first before clicking Submit.', 'warn');
      return;
    }

    if (selected === State.heavyCell) {
      State.cellFound = true;
      playVaultSfx('unlock');
      markSealCleared(3, '03. Heavy Cell');
      setInlineMessage('scaleDeclareMsg', 'Correct! Cell C is the heavy cell (120 g).', 'ok');
      document.getElementById('lvl3UnlockedDossier').style.display = 'flex';
      document.getElementById('lvl3UnlockedDossier').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      State.cellDeclareAttemptsLeft--;
      playVaultSfx('error');
      document.getElementById('scaleDeclareAttempts').textContent = `${State.cellDeclareAttemptsLeft} / 2`;

      if (State.cellDeclareAttemptsLeft <= 0) {
        setInlineMessage('scaleDeclareMsg', 'Wrong cell — out of tries.', 'err');
        finishTeamRun('FAILED', 'Level 3: Picked the wrong cell twice');
      } else {
        setInlineMessage(
          'scaleDeclareMsg',
          `Cell ${selected} weighs 100 g (not heavy). ${State.cellDeclareAttemptsLeft} try left.`,
          'err'
        );
        upsertTeamRecord('ACTIVE', `Level 3 try (${State.cellDeclareAttemptsLeft} left)`);
      }
    }
  };

  // ==========================================
  // LEVEL 4: JUNCTION BOX 4B (3 LATCH, 60s / 2 CUTS)
  // ==========================================
  window.pickConduitColor = function (slotNum, color, btnEl) {
    if (State.gameEndedForTeam || State.fuseBoxOpen) return;

    State.assignedColors[slotNum] = color;
    const picker = document.getElementById(`picker${slotNum}`);
    if (picker) {
      picker.querySelectorAll('.swatch-btn').forEach((b) => b.classList.remove('selected'));
    }
    btnEl.classList.add('selected');

    const chosenEl = document.getElementById(`chosenColor${slotNum}`);
    if (chosenEl) {
      chosenEl.textContent = color;
      chosenEl.style.color = '#e7e1d5';
    }
  };

  window.verifyFuseBoxColors = function () {
    if (State.gameEndedForTeam || State.fuseBoxOpen) return;

    const c = [
      State.assignedColors[1],
      State.assignedColors[2],
      State.assignedColors[3],
      State.assignedColors[4]
    ];

    if (c.some((val) => !val)) {
      setInlineMessage('fuseStage1Feedback', 'Pick a color for all 4 terminals first.', 'warn');
      return;
    }

    if (new Set(c).size !== 4) {
      setInlineMessage('fuseStage1Feedback', 'Each terminal must have a different color.', 'warn');
      return;
    }

    let mismatches = 0;
    for (let i = 0; i < 4; i++) {
      if (c[i] !== State.correctColors[i]) mismatches++;
    }

    if (mismatches === 0) {
      State.fuseBoxOpen = true;
      clearInterval(State.fuseStage1TimerInterval);
      State.fuseStage1TimerInterval = null;
      playVaultSfx('unlock');
      setInlineMessage('fuseStage1Feedback', 'Correct colors! Opening wire box...', 'ok');

      clearTimeout(State.fuseBoxOpenTimer);
      State.fuseBoxOpenTimer = setTimeout(() => {
        State.fuseBoxOpenTimer = null;
        if (!State.teamEntered || State.gameEndedForTeam || !State.fuseBoxOpen) return;
        document.getElementById('fuseBoxOuterShell').style.display = 'none';
        document.getElementById('fuseBoxInnerChamber').style.display = 'flex';
        startFuseCountdown();
      }, 550);
    } else {
      State.fuseLatchAttemptsLeft--;
      playVaultSfx('error');
      document.getElementById('fuseStage1Attempts').textContent = `${State.fuseLatchAttemptsLeft} / 2`;

      if (State.fuseLatchAttemptsLeft <= 0) {
        clearInterval(State.fuseStage1TimerInterval);
        setInlineMessage('fuseStage1Feedback', 'Out of tries — wire box locked.', 'err');
        finishTeamRun('FAILED', 'Level 4: Wrong colors 2 times');
      } else {
        const countText = mismatches === 1 ? '1 color is' : `${mismatches} colors are`;
        setInlineMessage(
          'fuseStage1Feedback',
          `Wrong order — ${countText} in the wrong spot. ${State.fuseLatchAttemptsLeft} try left.`,
          'err'
        );
        upsertTeamRecord('ACTIVE', `Level 4 Part A try (${State.fuseLatchAttemptsLeft} left)`);
      }
    }
  };

  function startFuseStage1Countdown(initialSeconds) {
    clearInterval(State.fuseStage1TimerInterval);
    State.fuseStage1Countdown = (typeof initialSeconds === 'number' && initialSeconds > 0 && initialSeconds <= 180)
      ? Math.round(initialSeconds)
      : 180;
    renderFuseStage1Countdown();

    State.fuseStage1TimerInterval = setInterval(() => {
      if (State.gameEndedForTeam || State.fuseBoxOpen || State.hostLocked || !State.teamEntered) return;
      State.fuseStage1Countdown--;
      renderFuseStage1Countdown();

      if (State.fuseStage1Countdown <= 0) {
        clearInterval(State.fuseStage1TimerInterval);
        State.fuseStage1TimerInterval = null;
        playVaultSfx('error');
        setInlineMessage('fuseStage1Feedback', 'Time is up — wire box locked.', 'err');
        finishTeamRun('FAILED', 'Level 4A: 3-minute timer ran out');
      }
    }, 1000);
  }

  function renderFuseStage1Countdown() {
    const el = document.getElementById('fuseStage1CountdownDigits');
    if (el) el.textContent = formatDuration(Math.max(0, State.fuseStage1Countdown));
  }

  window.togglePlaqueDrawer = function () {
    const drawer = document.getElementById('plaqueDrawer');
    if (!drawer) return;
    drawer.style.display = drawer.style.display === 'none' ? 'block' : 'none';
  };

  function startFuseCountdown(initialSeconds) {
    clearInterval(State.fuseTimerInterval);
    State.fuseCountdown = (typeof initialSeconds === 'number' && initialSeconds > 0 && initialSeconds <= 60)
      ? Math.round(initialSeconds)
      : 60;
    renderFuseCountdown();

    State.fuseTimerInterval = setInterval(() => {
      if (State.gameEndedForTeam || State.wireCut) return;
      State.fuseCountdown--;
      renderFuseCountdown();

      if (State.fuseCountdown <= 0) {
        clearInterval(State.fuseTimerInterval);
        finishTeamRun('FAILED', 'Level 4: Time ran out');
      }
    }, 1000);
  }

  function renderFuseCountdown() {
    const secs = String(Math.max(0, State.fuseCountdown)).padStart(2, '0');
    const el = document.getElementById('fuseCountdownDigits');
    if (el) el.textContent = `00:${secs}`;
  }

  window.cutFuseWire = function (slotNum) {
    if (State.gameEndedForTeam || State.wireCut) return;

    if (slotNum === 4) {
      State.wireCut = true;
      playVaultSfx('unlock');
      clearInterval(State.fuseTimerInterval);

      document.getElementById('cable4').classList.add('severed');

      // Time margin bonus before final record
      State.points += State.fuseCountdown * 2;
      markSealCleared(4, '04. Wire Cut');

      setInlineMessage(
        'wireCutFeedback',
        `Safe wire cut with ${State.fuseCountdown}s left! (+${State.fuseCountdown * 2} bonus points)`,
        'ok'
      );

      clearTimeout(State.wireCutFinishTimer);
      State.wireCutFinishTimer = setTimeout(() => {
        State.wireCutFinishTimer = null;
        if (!State.teamEntered || State.gameEndedForTeam || !State.wireCut) return;
        finishTeamRun('ESCAPED', `Escaped all 4 levels with ${State.fuseCountdown}s left`);
      }, 750);
    } else {
      State.wireCutAttemptsLeft--;
      playVaultSfx('error');
      document.getElementById('wireCutAttempts').textContent = `${State.wireCutAttemptsLeft} / 2`;
      State.fuseCountdown = Math.max(0, State.fuseCountdown - 15);
      renderFuseCountdown();

      if (State.wireCutAttemptsLeft <= 0 || State.fuseCountdown <= 0) {
        clearInterval(State.fuseTimerInterval);
        setInlineMessage('wireCutFeedback', 'Wrong wire — out of tries.', 'err');
        finishTeamRun('FAILED', 'Level 4: Cut wrong wires');
      } else if (slotNum === 1) {
        setInlineMessage('wireCutFeedback', 'Wrong wire (Terminal 01). -15s penalty, 1 cut left.', 'err');
      } else if (slotNum === 2) {
        setInlineMessage('wireCutFeedback', 'Wrong wire (Terminal 02). -15s penalty, 1 cut left.', 'err');
      } else if (slotNum === 3) {
        setInlineMessage('wireCutFeedback', 'Wrong wire (Terminal 03, decoy). -15s penalty, 1 cut left.', 'err');
      }
      if (State.wireCutAttemptsLeft > 0 && State.fuseCountdown > 0) {
        upsertTeamRecord('ACTIVE', `Level 4 wire cut try (${State.wireCutAttemptsLeft} left)`);
      }
    }
  };

  const teamNameEl = document.getElementById('teamNameInput');
  const teamPasswordEl = document.getElementById('teamPasswordInput');
  [teamNameEl, teamPasswordEl].forEach((el) => {
    if (!el) return;
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') window.submitTeamAuth();
    });
  });

  // Proctor listeners: fullscreen enforcement & tab-switch detection
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    ['fullscreenchange', 'webkitfullscreenchange', 'mozfullscreenchange', 'MSFullscreenChange'].forEach((ev) => {
      document.addEventListener(ev, syncProctorOverlays);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) handleTabSwitchViolation();
    });
  }
  window.addEventListener('blur', handleTabSwitchViolation);

  updateAccountHud();
  loadHostContext();
})();
