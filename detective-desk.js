/**
 * VAULT ZERO — GAME 03 ESCAPE ENGINE
 * Mandatory Team Entry, Firebase RTDB / Vercel Edge Sync (500+ Scale), Sequential Locks & Wait Hall
 */

(function () {
  'use strict';

  const ACTIVE_TEAM_KEY = 'p0_active_team';
  const ACTIVE_GAME_KEY = 'p0_active_game';
  const LEADERBOARD_KEY = 'p0_vault_zero_leaderboard';
  const EVENT_ENDED_KEY = 'p0_vault_zero_event_ended';

  const HINT_COSTS = { 1: 50, 2: 100 };
  const STARTING_POINTS = 500;
  const LEVEL_REWARD_POINTS = 100;
  const PAGE_SIZE = 50;

  const SEAL_SCHEMATICS = {
    seal1: {
      level: 1,
      title: 'Airlock Crypt-Lock',
      badge: 'FOLIO 01 — PRIMARY CONTAINMENT',
      role: 'Pneumatic Bulkhead Relay',
      status: 'ACTIVE',
      unlocked: false,
      svg: '<svg viewBox="0 0 40 40" width="56" height="56" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="20" cy="20" r="14"/><circle cx="20" cy="20" r="5"/><path d="M20 6v4M20 30v4M6 20h4M30 20h4M10.1 10.1l2.8 2.8M27.1 27.1l2.8 2.8M29.9 10.1l-2.8 2.8M12.9 27.1l-2.8 2.8"/></svg>',
      background: 'Reinforced bulkhead door sealed by a 4-digit non-repeating relay lock. Six test cycles remain before full containment lockout.',
      override: 'Test 4-digit sequences on the keypad. Each slot reports green, amber, or red for that exact digit position.',
      clue: 'Narrow candidate digits across disjoint guesses before locking in exact slot positions.'
    },
    seal2: {
      level: 2,
      title: 'The Three Ephemera',
      badge: 'FOLIO 02 — SANCTUM ARCHWAY',
      role: 'Basalt Counterweight Lock',
      status: 'LOCKED',
      unlocked: false,
      svg: '<svg viewBox="0 0 40 40" width="56" height="56" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="8" y="6" width="24" height="28" rx="2"/><circle cx="20" cy="16" r="5"/><path d="M13 26h14M15 30h10"/></svg>',
      background: 'Pre-industrial stone seal held by three concentric ring tumblers. Up to four tests of the locking bar are permitted.',
      override: 'Read all three stanzas carefully, rotate Rings I, II, and III to the matching concepts, and test the locking bar.',
      clue: 'Beware literal traps: each stanza describes an intangible phenomenon rather than solid matter.'
    },
    seal3: {
      level: 3,
      title: 'Plasma Battery Bay',
      badge: 'FOLIO 03 — REACTOR BENCH',
      role: 'Dual-Pan Analytical Scale',
      status: 'LOCKED',
      unlocked: false,
      svg: '<svg viewBox="0 0 40 40" width="56" height="56" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M20 7v26M14 33h12M8 14h24"/><path d="M8 14l-4 10h8l-4-10zM32 14l-4 10h8l-4-10z"/></svg>',
      background: 'Eight identical glass cells labeled A through H. Seven are depleted (100 g); a single supercharged cell weighs 120 g.',
      override: 'The beam arrest permits two weighings. Isolate the heavy cell and seat it within two engagement tries.',
      clue: 'Group cells carefully so one weighing eliminates most of the rack in a single motion.'
    },
    seal4: {
      level: 4,
      title: 'Junction Box 4B',
      badge: 'FOLIO 04 — EXIT OVERRIDE',
      role: 'High-Voltage Containment Coil',
      status: 'LOCKED',
      unlocked: false,
      svg: '<svg viewBox="0 0 40 40" width="56" height="56" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="9" y="6" width="22" height="28" rx="2"/><path d="M21 11l-5 9h6l-3 9"/></svg>',
      background: 'Final exit bulkhead wired across four colored conductors under a two-stage lockout housing and a 60-second purge timer.',
      override: 'Part A: Assign the four conduit colors Left-to-Right (3 attempts). Part B: Sever the safe harmonic vein before timer or cut attempts expire.',
      clue: 'Match each element to its position along the four terminals and verify shortest optical wavelength at the fourth post.'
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

    firebaseUrl: '',
    leaderboardPath: 'vaultZero/teams',
    eventStatePath: 'vaultZero/eventEnded',
    storageMode: 'Local Session',
    eventEndedRemote: false,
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

    // Level 1: Airlock Safe (6 attempts)
    safeCode: ['5', '8', '2', '4'],
    currentDigits: [],
    attemptsLeft: 6,
    safeCracked: false,

    // Level 2: Ephemera Riddle Dials (4 attempts)
    tumbler1Options: ['SHADOW', 'ECHO', 'WIND', 'MIRROR', 'THUNDER'],
    tumbler2Options: ['TIME', 'FOOTSTEPS', 'BREATH', 'MEMORY', 'HORIZON'],
    tumbler3Options: ['GLASS', 'ICE', 'SILENCE', 'DARKNESS', 'SECRET'],
    tumblerIndices: [0, 0, 0],
    riddleAttemptsLeft: 4,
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

    // Level 4: Fuse Box Defusal (3 latch attempts, 60s timer, 2 wire-cut tries)
    assignedColors: { 1: '', 2: '', 3: '', 4: '' },
    correctColors: ['YELLOW', 'RED', 'GREEN', 'BLUE'],
    fuseLatchAttemptsLeft: 3,
    fuseBoxOpen: false,
    fuseCountdown: 60,
    fuseTimerInterval: null,
    wireCutAttemptsLeft: 2,
    wireCut: false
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

  function makeTeamIdFromName(name) {
    const slug = String(name || 'team').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 20) || 'team';
    const rand = Math.random().toString(36).slice(2, 7);
    return `t_${slug}_${Date.now().toString(36)}_${rand}`;
  }

  function readLocalLeaderboard() {
    try {
      return JSON.parse(localStorage.getItem(LEADERBOARD_KEY) || '[]');
    } catch (_) {
      return [];
    }
  }

  function writeLocalLeaderboard(list) {
    try {
      localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(list));
    } catch (_) {}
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
    return records.slice().sort((a, b) => {
      if ((b.sealsCleared || 0) !== (a.sealsCleared || 0)) return (b.sealsCleared || 0) - (a.sealsCleared || 0);
      if ((b.points || 0) !== (a.points || 0)) return (b.points || 0) - (a.points || 0);
      return (a.elapsedSeconds || 0) - (b.elapsedSeconds || 0);
    });
  }

  function mergeTeamList(remoteList) {
    const map = new Map();
    readLocalLeaderboard().forEach((r) => {
      if (r && r.teamId) map.set(r.teamId, r);
    });
    (remoteList || []).forEach((r) => {
      if (!r || !r.teamId) return;
      const existing = map.get(r.teamId);
      if (!existing || (r.updatedAtMs || 0) >= (existing.updatedAtMs || 0)) {
        map.set(r.teamId, r);
      }
    });
    return sortRecords(Array.from(map.values()));
  }

  function buildCurrentEntry(statusLabel, reason) {
    return {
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
      updatedAtMs: Date.now()
    };
  }

  async function pushTeamToFirebase(entry, retryCount = 0) {
    if (!State.teamEntered || !entry || !entry.teamName) return;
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
    if (!State.teamEntered) return;
    const entry = buildCurrentEntry(statusLabel, reason);

    const records = readLocalLeaderboard();
    const idx = records.findIndex((r) => r.teamId === State.teamId);
    if (idx >= 0) records[idx] = entry;
    else records.push(entry);
    writeLocalLeaderboard(records);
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

  window.refreshLeaderboardFromServer = async function () {
    let remoteTeams = null;

    if (typeof fetch === 'function') {
      try {
        const apiRes = await fetch('/api/leaderboard');
        if (apiRes.ok) {
          const data = await apiRes.json();
          if (data && data.mode === 'firebase-rtdb' && Array.isArray(data.teams)) {
            remoteTeams = data.teams;
            State.eventEndedRemote = Boolean(data.eventEnded);
            State.storageMode = 'Firebase Synced';
          }
        }
      } catch (_) {}

      if (!remoteTeams && State.firebaseUrl) {
        try {
          const [tRes, eRes] = await Promise.all([
            fetch(`${State.firebaseUrl}/${State.leaderboardPath}.json`),
            fetch(`${State.firebaseUrl}/${State.eventStatePath}.json`)
          ]);
          if (tRes.ok) {
            const obj = await tRes.json();
            remoteTeams = obj && typeof obj === 'object'
              ? Object.values(obj).filter((v) => v && v.teamId)
              : [];
            if (eRes.ok) {
              const eVal = await eRes.json();
              State.eventEndedRemote = eVal === true || eVal === 'true';
            }
            State.storageMode = 'Firebase Direct';
          }
        } catch (_) {}
      }
    }

    State.cachedTeams = mergeTeamList(remoteTeams);
    updateSyncIndicators();

    if (document.getElementById('liveLeaderboardModalOverlay').style.display === 'flex') {
      renderLiveLeaderboard();
    }
    if (document.getElementById('endGameWaitOverlay').style.display === 'flex') {
      renderWaitingHall();
    }
  };

  function scheduleJitteredPoll() {
    clearTimeout(State.pollTimeout);
    const lbOpen = document.getElementById('liveLeaderboardModalOverlay').style.display === 'flex';
    const waitOpen = document.getElementById('endGameWaitOverlay').style.display === 'flex';
    if (!lbOpen && !waitOpen) return;

    // 12s - 18s randomized jitter avoids 500-client thundering-herd spikes
    const delayMs = 12000 + Math.floor(Math.random() * 6000);
    State.pollTimeout = setTimeout(async () => {
      await window.refreshLeaderboardFromServer();
      scheduleJitteredPoll();
    }, delayMs);
  }

  function updateSyncIndicators() {
    const syncBadge = document.getElementById('lbSyncBadge');
    if (syncBadge) {
      syncBadge.textContent = `LIVE STANDINGS \u00B7 ${State.storageMode.toUpperCase()}`;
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
    const standbyMembers = document.getElementById('standbyTeamMembers');
    const standbyPts = document.getElementById('standbyTeamPoints');

    if (topPts) topPts.textContent = ptsText;
    if (standbyName) standbyName.textContent = State.teamName;
    if (standbyMembers) standbyMembers.textContent = State.teamMembers;
    if (standbyPts) standbyPts.textContent = ptsText;
    if (headerBadge) {
      headerBadge.textContent = `GAME 03 \u00B7 TEAM: ${State.teamName.toUpperCase()}`;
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

  function markSealCleared(sealNum, ledgerLabel) {
    const card = document.getElementById(`cardSeal${sealNum}`);
    const badge = document.getElementById(`badgeSeal${sealNum}`);
    const tab = document.getElementById(`tabLvl${sealNum}`);
    const note = document.getElementById(`noteSeal${sealNum}`);
    const key = `seal${sealNum}`;

    if (SEAL_SCHEMATICS[key] && !SEAL_SCHEMATICS[key].unlocked) {
      SEAL_SCHEMATICS[key].unlocked = true;
      SEAL_SCHEMATICS[key].status = 'CLEARED';
      State.sealsCleared++;
      State.points += LEVEL_REWARD_POINTS;
      document.getElementById('sealsCountDisplay').textContent = `${State.sealsCleared} / 4`;
      updateAccountHud();
    }

    if (card) {
      card.classList.remove('locked-folio');
      card.classList.add('unlocked-seal');
    }
    if (badge) badge.textContent = 'CLEARED';
    if (tab) tab.classList.add('completed');
    if (note) {
      note.classList.add('done');
      note.innerHTML = `<span class="box-mark"></span> ${ledgerLabel}`;
    }

    if (sealNum < 4) {
      unlockStationTab(sealNum + 1);
    }
    upsertTeamRecord('ACTIVE', `Cleared Station ${sealNum}`, true);
  }

  // ==========================================
  // TEAM NAME CHECK-IN & HOST INITIALIZATION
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

  window.registerTeamAndStart = function () {
    if (State.teamEntered) return;
    const nameEl = document.getElementById('teamNameInput');
    const membersEl = document.getElementById('teamMembersInput');
    const enteredName = (nameEl ? nameEl.value : '').trim();
    const enteredMembers = (membersEl ? membersEl.value : '').trim();

    if (enteredName.length < 2) {
      setInlineMessage('teamEntryFeedback', 'Please enter a valid team name (at least 2 characters).', 'warn');
      return;
    }

    State.teamName = enteredName;
    if (enteredMembers) State.teamMembers = enteredMembers;
    if (!State.teamId || State.teamId.startsWith('t_17') || State.teamId.indexOf('_') === 1) {
      State.teamId = makeTeamIdFromName(enteredName);
    }
    State.teamEntered = true;

    const entryOverlay = document.getElementById('teamEntryOverlay');
    if (entryOverlay) entryOverlay.style.display = 'none';

    updateAccountHud();
    if (!State.hostLocked && !State.gameEndedForTeam) {
      startEscapeClock();
      upsertTeamRecord('ACTIVE', 'Entered Station I', true);
    }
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
      const memInput = document.getElementById('teamMembersInput');
      if (memInput && !memInput.value) memInput.value = State.teamMembers;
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
    updateAccountHud();
  }

  function evaluateHostLock() {
    let params = null;
    try {
      params = new URLSearchParams(window.location.search);
    } catch (_) {}

    let shouldLock = false;
    const paramLocked = params ? params.get('locked') : null;
    const paramActiveGame = params ? params.get('activeGame') : null;
    let storedGame = null;
    try {
      storedGame = localStorage.getItem(ACTIVE_GAME_KEY);
    } catch (_) {}

    if (paramLocked === 'true') shouldLock = true;
    else if (paramActiveGame === '1' || paramActiveGame === '2') shouldLock = true;
    else if (!paramActiveGame && (storedGame === '1' || storedGame === '2')) shouldLock = true;

    State.hostLocked = shouldLock;
    const overlay = document.getElementById('hostStandbyOverlay');
    if (overlay) {
      overlay.style.display = shouldLock ? 'flex' : 'none';
    }
    if (!shouldLock && State.teamEntered && !State.timerInterval && !State.gameEndedForTeam) {
      startEscapeClock();
      upsertTeamRecord('ACTIVE', 'Game 03 initialized', true);
    }
  }

  function loadHostContext() {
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

    // 2. Read shared localStorage team context set by external host portal
    try {
      const savedTeam = JSON.parse(localStorage.getItem(ACTIVE_TEAM_KEY) || 'null');
      if (savedTeam) applyHostPayload(savedTeam);
    } catch (_) {}

    // 3. Read URL query params passed by external portal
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

    State.cachedTeams = mergeTeamList([]);
    evaluateHostLock();
    window.refreshLeaderboardFromServer();
  }

  function startEscapeClock() {
    clearInterval(State.timerInterval);
    State.startTime = Date.now();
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
    if (!State.teamEntered || State.gameEndedForTeam) return;

    if (lvl > State.maxUnlockedLevel) {
      return;
    }
    State.currentLevel = lvl;

    for (let i = 1; i <= 4; i++) {
      const tab = document.getElementById(`tabLvl${i}`);
      const panel = document.getElementById(`corkLvl${i}`);
      if (tab) tab.classList.toggle('active', i === lvl);
      if (panel) panel.classList.toggle('active', i === lvl);
    }

    window.cancelSurrenderConfirm();
  };

  window.purchaseHint = function (level, hintNum) {
    if (!State.teamEntered || State.gameEndedForTeam || State.hostLocked) return;
    if (level > State.maxUnlockedLevel) return;

    const key = `${level}_${hintNum}`;
    const box = document.getElementById(`hintBox${key}`);
    const btn = document.getElementById(`btnHint${key}`);
    const statusId = `hintStatus${level}`;
    const cost = HINT_COSTS[hintNum] || 50;

    // Already paid: toggle visibility at zero additional cost
    if (State.purchasedHints.has(key)) {
      if (box) box.style.display = box.style.display === 'none' ? 'block' : 'none';
      return;
    }

    if (State.points < cost) {
      setInlineMessage(statusId, `Insufficient account points (need ${cost} PTS, balance ${State.points} PTS).`, 'err');
      return;
    }

    State.points -= cost;
    State.hintsPaidCount++;
    State.purchasedHints.add(key);
    updateAccountHud();

    if (box) box.style.display = 'block';
    if (btn) {
      btn.classList.add('owned');
      btn.textContent = level === 4
        ? (hintNum === 1 ? 'Color Hint (OWNED)' : 'Wire Hint (OWNED)')
        : `Hint ${hintNum} (OWNED)`;
    }
    setInlineMessage(statusId, `Hint ${hintNum} unlocked for ${cost} PTS. Remaining balance: ${State.points} PTS.`, 'warn');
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
      document.getElementById('modalSealBackground').textContent = 'Station schematic sealed until preceding chamber is cleared.';
      document.getElementById('modalSealOverride').textContent = 'Clear the active chamber to unlock access.';
      document.getElementById('modalSealClue').textContent = 'Unavailable while chamber remains sealed.';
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
    if (!State.teamEntered || State.gameEndedForTeam) return;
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
    finishTeamRun('SURRENDERED', `Surrendered at Station ${State.currentLevel}`);
  };

  function finishTeamRun(outcome, reason) {
    if (State.gameEndedForTeam) return;
    State.gameEndedForTeam = true;
    clearInterval(State.timerInterval);
    clearInterval(State.fuseTimerInterval);

    State.elapsedSeconds = Math.floor((Date.now() - State.startTime) / 1000);
    upsertTeamRecord(outcome, reason, true);

    const headerStrip = document.getElementById('endWaitHeaderStrip');
    headerStrip.classList.remove('header-escaped', 'header-failed', 'header-surrendered');

    if (outcome === 'ESCAPED') {
      headerStrip.classList.add('header-escaped');
      document.getElementById('endWaitBadge').textContent = 'ALL CONTAINMENT SEALS CLEARED';
      document.getElementById('endWaitTitle').textContent = 'Vault Zero: Escape Complete';
      document.getElementById('endWaitLead').textContent =
        `Conduit 04 (Blue) severed with ${State.fuseCountdown}s remaining. Your team score and escape time are locked in Firebase.`;
    } else if (outcome === 'FAILED') {
      headerStrip.classList.add('header-failed');
      document.getElementById('endWaitBadge').textContent = 'CONTAINMENT LOCKOUT TRIGGERED';
      document.getElementById('endWaitTitle').textContent = 'Run Locked Out — Waiting for Standings';
      document.getElementById('endWaitLead').textContent =
        `${reason}. Your run is locked at ${State.sealsCleared} / 4 seals cleared.`;
    } else {
      headerStrip.classList.add('header-surrendered');
      document.getElementById('endWaitBadge').textContent = 'OPERATIVE SURRENDER';
      document.getElementById('endWaitTitle').textContent = 'Run Ended — Waiting for Standings';
      document.getElementById('endWaitLead').textContent =
        `${reason}. Your remaining account points and cleared seals are saved.`;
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
        opts.tbodyEl.innerHTML = '<tr><td colspan="6">No matching teams found.</td></tr>';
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
    const sub = document.getElementById('waitBannerSub');
    const rankSummary = document.getElementById('myRankSummary');

    if (ended) {
      banner.classList.remove('waiting');
      banner.classList.add('concluded');
      heading.textContent = 'EVENT CONCLUDED — OFFICIAL FINAL STANDINGS';
      sub.textContent = 'The event coordinator has ended all games. Final leaderboard positions are now official.';
      rankSummary.classList.add('official');
    } else {
      banner.classList.remove('concluded');
      banner.classList.add('waiting');
      heading.textContent = 'WAITING FOR EVENT COORDINATOR TO END GAME FOR ALL TEAMS';
      sub.textContent = 'Your score is synced. Official rank positions remain pending until the coordinator concludes the event for everyone.';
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
      pill.textContent = res.ended ? 'EVENT CONCLUDED' : 'EVENT LIVE';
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
    if (document.getElementById('endGameWaitOverlay').style.display !== 'flex') {
      clearTimeout(State.pollTimeout);
    }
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
    } else if (e.key === EVENT_ENDED_KEY || e.key === LEADERBOARD_KEY) {
      State.cachedTeams = mergeTeamList([]);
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
        writeLocalLeaderboard(data.leaderboard);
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
        writeLocalLeaderboard(leaderboard);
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
    if (!State.teamEntered || State.gameEndedForTeam || State.safeCracked || State.currentDigits.length >= 4) return;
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
      document.getElementById('vaultDoor').classList.add('unlocked');
      markSealCleared(1, '01. Airlock Crypt-Lock');
      setInlineMessage('safeFeedbackLine', 'Code accepted. Airlock bolts retracted.', 'ok');
      document.getElementById('safeUnlockedMemo').style.display = 'flex';
      document.getElementById('safeUnlockedMemo').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      State.attemptsLeft--;
      document.getElementById('safeAttemptsRemaining').textContent = `${State.attemptsLeft} / 6`;

      if (State.attemptsLeft <= 0) {
        setInlineMessage('safeFeedbackLine', 'Attempts exhausted — relay locked permanently.', 'err');
        finishTeamRun('FAILED', 'Failed Station I: Exhausted all 6 Crypt-Lock attempts');
      } else {
        setInlineMessage(
          'safeFeedbackLine',
          `${greens} exact, ${ambers} misplaced. ${State.attemptsLeft} attempts left.`,
          'warn'
        );
      }
    }
  };

  window.addEventListener('keydown', (e) => {
    if (!State.teamEntered || State.gameEndedForTeam || State.hostLocked || State.currentLevel !== 1 || State.safeCracked) return;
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
      markSealCleared(2, '02. Three Ephemera');
      setInlineMessage('riddleFeedback', 'All three tumblers seated cleanly. Gate unlocked.', 'ok');
      document.getElementById('lvl2UnlockedDossier').style.display = 'flex';
      document.getElementById('lvl2UnlockedDossier').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      State.riddleAttemptsLeft--;
      document.getElementById('riddleAttemptsRemaining').textContent = `${State.riddleAttemptsLeft} / 4`;

      if (State.riddleAttemptsLeft <= 0) {
        setInlineMessage('riddleFeedback', 'Locking bar seized permanently.', 'err');
        finishTeamRun('FAILED', 'Failed Station II: Stone gate jammed after 4 failed attempts');
      } else {
        const noun = wrongCount === 1 ? 'tumbler refuses' : 'tumblers refuse';
        setInlineMessage(
          'riddleFeedback',
          `Locking bar jammed — ${wrongCount} ${noun} to engage. ${State.riddleAttemptsLeft} attempts left.`,
          'err'
        );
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
    setInlineMessage('scaleResultPill', 'Pans cleared. Assign cells and release arrest.', '');
    updateDeskCellsDisplay();
  };

  window.performDeskWeighing = function () {
    if (State.gameEndedForTeam || State.cellFound) return;

    if (State.weighsRemaining <= 0) {
      setInlineMessage(
        'scaleResultPill',
        'Scale arrest locked (0 weighings left). Select your deduced cell below.',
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
    let verdictText = 'Balanced (equal mass)';

    if (leftWeight > rightWeight) {
      beam.setAttribute('class', 'scale-beam-group tilt-left');
      verdictText = 'Left pan heavier';
      setInlineMessage('scaleResultPill', 'Left pan drops — left load is heavier.', 'warn');
    } else if (rightWeight > leftWeight) {
      beam.setAttribute('class', 'scale-beam-group tilt-right');
      verdictText = 'Right pan heavier';
      setInlineMessage('scaleResultPill', 'Right pan drops — right load is heavier.', 'warn');
    } else {
      beam.setAttribute('class', 'scale-beam-group even');
      setInlineMessage('scaleResultPill', 'Beam levels out — both pans hold equal mass.', 'ok');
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
      setInlineMessage('scaleDeclareMsg', 'Choose a cell before engaging the socket.', 'warn');
      return;
    }

    if (selected === State.heavyCell) {
      State.cellFound = true;
      markSealCleared(3, '03. Plasma Cell C');
      setInlineMessage('scaleDeclareMsg', 'Cell C accepted. Generator bus online.', 'ok');
      document.getElementById('lvl3UnlockedDossier').style.display = 'flex';
      document.getElementById('lvl3UnlockedDossier').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      State.cellDeclareAttemptsLeft--;
      document.getElementById('scaleDeclareAttempts').textContent = `${State.cellDeclareAttemptsLeft} / 2`;

      if (State.cellDeclareAttemptsLeft <= 0) {
        setInlineMessage('scaleDeclareMsg', 'Generator socket shorted out.', 'err');
        finishTeamRun('FAILED', 'Failed Station III: Generator socket shorted after 2 wrong cells');
      } else {
        setInlineMessage(
          'scaleDeclareMsg',
          `Cell ${selected} reads depleted (100 g). ${State.cellDeclareAttemptsLeft} try left.`,
          'err'
        );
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
      setInlineMessage('fuseStage1Feedback', 'Assign a color to every terminal before unlatching.', 'warn');
      return;
    }

    if (new Set(c).size !== 4) {
      setInlineMessage('fuseStage1Feedback', 'Each of the four terminals carries a distinct color.', 'warn');
      return;
    }

    let mismatches = 0;
    for (let i = 0; i < 4; i++) {
      if (c[i] !== State.correctColors[i]) mismatches++;
    }

    if (mismatches === 0) {
      State.fuseBoxOpen = true;
      setInlineMessage('fuseStage1Feedback', 'Latches released. Opening live junction housing...', 'ok');

      setTimeout(() => {
        if (State.gameEndedForTeam) return;
        document.getElementById('fuseBoxOuterShell').style.display = 'none';
        document.getElementById('fuseBoxInnerChamber').style.display = 'flex';
        startFuseCountdown();
      }, 550);
    } else {
      State.fuseLatchAttemptsLeft--;
      document.getElementById('fuseStage1Attempts').textContent = `${State.fuseLatchAttemptsLeft} / 3`;

      if (State.fuseLatchAttemptsLeft <= 0) {
        setInlineMessage('fuseStage1Feedback', 'Housing deadbolted permanently.', 'err');
        finishTeamRun('FAILED', 'Failed Station IV-A: Junction latches deadbolted after 3 bad sequences');
      } else {
        const countText = mismatches === 1 ? '1 terminal' : `${mismatches} terminals`;
        setInlineMessage(
          'fuseStage1Feedback',
          `Latch locked — ${countText} misaligned. ${State.fuseLatchAttemptsLeft} attempts left.`,
          'err'
        );
      }
    }
  };

  window.togglePlaqueDrawer = function () {
    const drawer = document.getElementById('plaqueDrawer');
    if (!drawer) return;
    drawer.style.display = drawer.style.display === 'none' ? 'block' : 'none';
  };

  function startFuseCountdown() {
    clearInterval(State.fuseTimerInterval);
    State.fuseCountdown = 60;
    renderFuseCountdown();

    State.fuseTimerInterval = setInterval(() => {
      if (State.gameEndedForTeam || State.wireCut) return;
      State.fuseCountdown--;
      renderFuseCountdown();

      if (State.fuseCountdown <= 0) {
        clearInterval(State.fuseTimerInterval);
        finishTeamRun('FAILED', 'Failed Station IV-B: 60-second purge timer expired');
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
      clearInterval(State.fuseTimerInterval);

      document.getElementById('cable4').classList.add('severed');

      // Time margin bonus before final record
      State.points += State.fuseCountdown * 2;
      markSealCleared(4, '04. Junction Box 4B');

      setInlineMessage(
        'wireCutFeedback',
        `Harmonic conduit severed with ${State.fuseCountdown}s remaining. Blast doors unsealed.`,
        'ok'
      );

      setTimeout(() => {
        finishTeamRun('ESCAPED', `Escaped all 4 seals with ${State.fuseCountdown}s purge margin`);
      }, 750);
    } else {
      State.wireCutAttemptsLeft--;
      document.getElementById('wireCutAttempts').textContent = `${State.wireCutAttemptsLeft} / 2`;
      State.fuseCountdown = Math.max(0, State.fuseCountdown - 15);
      renderFuseCountdown();

      if (State.wireCutAttemptsLeft <= 0 || State.fuseCountdown <= 0) {
        clearInterval(State.fuseTimerInterval);
        setInlineMessage('wireCutFeedback', 'Fatal coil discharge — containment sealed.', 'err');
        finishTeamRun('FAILED', 'Failed Station IV-B: Wrong conduits severed under purge');
      } else if (slotNum === 1) {
        setInlineMessage('wireCutFeedback', 'Arc discharge on Terminal 01 (sulfur edge). -15s penalty, 1 cut left.', 'err');
      } else if (slotNum === 2) {
        setInlineMessage('wireCutFeedback', 'High-voltage surge on Terminal 02 (30,000V coil). -15s penalty, 1 cut left.', 'err');
      } else if (slotNum === 3) {
        setInlineMessage('wireCutFeedback', 'Dead ground loop on Terminal 03 (copper decoy). -15s penalty, 1 cut left.', 'err');
      }
    }
  };

  const teamNameEl = document.getElementById('teamNameInput');
  const teamMembersEl = document.getElementById('teamMembersInput');
  if (teamNameEl) {
    teamNameEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') window.registerTeamAndStart();
    });
  }
  if (teamMembersEl) {
    teamMembersEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') window.registerTeamAndStart();
    });
  }

  updateAccountHud();
  loadHostContext();
})();
