/**
 * VAULT ZERO — ADMIN COMMAND CONSOLE
 */

(function () {
  'use strict';

  const ADMIN_TOKEN_KEY = 'p0_vault_zero_admin_token';
  const PAGE_SIZE = 50;

  const AdminState = {
    token: '',
    username: '',
    gameState: { status: 'WAITING', startedAt: null, endedAt: null, updatedAt: 0 },
    teams: [],
    page: 1,
    pollTimer: null,
    clockTimer: null,
    pendingDeleteId: null
  };

  function setFeedback(id, msg, tone) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = msg || '';
    if (tone === 'ok') el.style.color = '#6bc481';
    else if (tone === 'err') el.style.color = '#e06b62';
    else if (tone === 'warn') el.style.color = '#e6a23c';
    else el.style.color = '#989184';
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatDuration(totalSecs) {
    const safe = Math.max(0, Math.floor(Number(totalSecs) || 0));
    const m = String(Math.floor(safe / 60)).padStart(2, '0');
    const s = String(safe % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  function getDirectDbUrl() {
    const cfg = (typeof window !== 'undefined' && window.VAULT_FIREBASE_CONFIG) || {};
    return String(cfg.databaseURL || '').trim().replace(/\/+$/, '');
  }

  async function fetchDirectSnapshot(baseUrl) {
    const [tRes, gRes, eRes] = await Promise.all([
      fetch(`${baseUrl}/vaultZero/teams.json`),
      fetch(`${baseUrl}/vaultZero/gameState.json`),
      fetch(`${baseUrl}/vaultZero/eventEnded.json`)
    ]);
    const tObj = tRes.ok ? await tRes.json() : {};
    const gsRaw = gRes.ok ? await gRes.json() : null;
    const evRaw = eRes.ok ? await eRes.json() : false;
    const status = gsRaw && ['WAITING', 'LIVE', 'ENDED'].includes(gsRaw.status)
      ? gsRaw.status
      : (evRaw === true ? 'ENDED' : 'WAITING');
    const gameState = {
      status,
      startedAt: gsRaw && typeof gsRaw.startedAt === 'number' ? gsRaw.startedAt : null,
      endedAt: gsRaw && typeof gsRaw.endedAt === 'number' ? gsRaw.endedAt : null,
      proctorStrict: gsRaw && typeof gsRaw.proctorStrict === 'boolean' ? gsRaw.proctorStrict : true,
      announcement: gsRaw && typeof gsRaw.announcement === 'string' ? gsRaw.announcement : '',
      updatedAt: gsRaw && typeof gsRaw.updatedAt === 'number' ? gsRaw.updatedAt : 0
    };
    const teams = tObj && typeof tObj === 'object'
      ? Object.values(tObj).filter((v) => v && v.teamId && v.teamName)
      : [];
    const sorted = (window.VaultCrypto && typeof window.VaultCrypto.sortRecords === 'function')
      ? window.VaultCrypto.sortRecords(teams)
      : teams;
    return { gameState, eventEnded: gameState.status === 'ENDED', teams: sorted };
  }

  async function writeDirectGameState(baseUrl, nextState) {
    await Promise.all([
      fetch(`${baseUrl}/vaultZero/gameState.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextState)
      }),
      fetch(`${baseUrl}/vaultZero/eventEnded.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextState.status === 'ENDED')
      })
    ]);
  }

  async function directAdminFallback(payload) {
    const baseUrl = getDirectDbUrl();
    if (!baseUrl) {
      return { ok: false, status: 500, data: { error: 'Firebase Database URL not configured.' } };
    }
    const admRes = await fetch(`${baseUrl}/vaultZero/adminAuth.json`);
    if (!admRes.ok) {
      return { ok: false, status: 502, data: { error: 'Failed reading Admin credentials from Firebase.' } };
    }
    const adminRec = await admRes.json();
    if (!adminRec || !adminRec.passwordHash) {
      return { ok: false, status: 503, data: { error: 'Admin credentials not initialized in Firebase.' } };
    }

    const action = payload.action || 'status';
    if (action === 'login') {
      const u = String(payload.username || '').trim();
      const p = String(payload.password || '');
      if (u.toLowerCase() !== String(adminRec.username || '').toLowerCase()) {
        return { ok: false, status: 401, data: { error: 'Invalid admin username or password.' } };
      }
      const cand = await window.VaultCrypto.sha256Hex(`${adminRec.salt}:${p}`);
      if (cand !== adminRec.passwordHash) {
        return { ok: false, status: 401, data: { error: 'Invalid admin username or password.' } };
      }
      const snap = await fetchDirectSnapshot(baseUrl);
      return {
        ok: true,
        status: 200,
        data: { ok: true, token: `direct:${adminRec.passwordHash}`, username: adminRec.username, ...snap }
      };
    }

    if (AdminState.token !== `direct:${adminRec.passwordHash}`) {
      window.adminLogout();
      return { ok: false, status: 401, data: { error: 'Unauthorized direct admin session.' } };
    }

    if (action === 'status') {
      return { ok: true, status: 200, data: { ok: true, ...(await fetchDirectSnapshot(baseUrl)) } };
    }

    const now = Date.now();
    const cur = await fetchDirectSnapshot(baseUrl);
    if (action === 'start') {
      await writeDirectGameState(baseUrl, { ...cur.gameState, status: 'LIVE', startedAt: now, endedAt: null, updatedAt: now });
      return { ok: true, status: 200, data: { ok: true, message: 'Game started for all teams.', ...(await fetchDirectSnapshot(baseUrl)) } };
    }
    if (action === 'wait') {
      await writeDirectGameState(baseUrl, { ...cur.gameState, status: 'WAITING', startedAt: null, endedAt: null, updatedAt: now });
      return { ok: true, status: 200, data: { ok: true, message: 'Game returned to Standby mode.', ...(await fetchDirectSnapshot(baseUrl)) } };
    }
    if (action === 'end') {
      await writeDirectGameState(baseUrl, { ...cur.gameState, status: 'ENDED', startedAt: cur.gameState.startedAt || now, endedAt: now, updatedAt: now });
      const activeTeams = cur.teams.filter((t) => t.status === 'ACTIVE');
      await Promise.all(activeTeams.map((t) =>
        fetch(`${baseUrl}/vaultZero/teams/${encodeURIComponent(t.teamId)}.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...t, status: 'CLOSED', reason: 'Event ended by Admin', updatedAt: now })
        })
      ));
      return { ok: true, status: 200, data: { ok: true, message: 'Event ended. Final leaderboard unlocked.', ...(await fetchDirectSnapshot(baseUrl)) } };
    }
    if (action === 'setProctor') {
      const strict = Boolean(payload.proctorStrict);
      await writeDirectGameState(baseUrl, { ...cur.gameState, proctorStrict: strict, updatedAt: now });
      return { ok: true, status: 200, data: { ok: true, message: strict ? 'Proctor Mode ON.' : 'Proctor Mode OFF.', ...(await fetchDirectSnapshot(baseUrl)) } };
    }
    if (action === 'broadcast') {
      const announcement = String(payload.announcement || '').trim().slice(0, 200);
      await writeDirectGameState(baseUrl, { ...cur.gameState, announcement, updatedAt: now });
      return { ok: true, status: 200, data: { ok: true, message: announcement ? 'Broadcast sent.' : 'Broadcast cleared.', ...(await fetchDirectSnapshot(baseUrl)) } };
    }
    if (action === 'adjustPoints') {
      const team = cur.teams.find((t) => t.teamId === payload.teamId);
      if (!team) return { ok: false, status: 404, data: { error: 'Team not found.' } };
      const nextPts = Math.max(0, Math.min(5000, Math.round((team.points ?? 500) + Number(payload.delta || 0))));
      await fetch(`${baseUrl}/vaultZero/teams/${encodeURIComponent(team.teamId)}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...team, points: nextPts, reason: 'Admin points adjustment', updatedAt: now })
      });
      return { ok: true, status: 200, data: { ok: true, message: 'Points updated.', ...(await fetchDirectSnapshot(baseUrl)) } };
    }
    if (action === 'closeTeam') {
      const team = cur.teams.find((t) => t.teamId === payload.teamId);
      if (!team) return { ok: false, status: 404, data: { error: 'Team not found.' } };
      await fetch(`${baseUrl}/vaultZero/teams/${encodeURIComponent(team.teamId)}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...team, status: 'CLOSED', reason: 'Force-submitted by Admin', updatedAt: now })
      });
      return { ok: true, status: 200, data: { ok: true, message: 'Team closed.', ...(await fetchDirectSnapshot(baseUrl)) } };
    }
    if (action === 'reviveTeam') {
      const team = cur.teams.find((t) => t.teamId === payload.teamId);
      if (!team) return { ok: false, status: 404, data: { error: 'Team not found.' } };
      if (team.status === 'ACTIVE' || team.status === 'ESCAPED') {
        return { ok: false, status: 400, data: { error: 'Only Failed, Surrendered, or Closed teams can be revived.' } };
      }
      const revived = window.VaultCrypto.buildRevivedTeamPayload(team, now);
      await fetch(`${baseUrl}/vaultZero/teams/${encodeURIComponent(team.teamId)}.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(revived)
      });
      return {
        ok: true,
        status: 200,
        data: {
          ok: true,
          message: `Gave ${team.teamName} another chance from Level ${revived.maxUnlockedLevel}.`,
          ...(await fetchDirectSnapshot(baseUrl))
        }
      };
    }
    if (action === 'deleteTeam') {
      await Promise.all([
        fetch(`${baseUrl}/vaultZero/teams/${encodeURIComponent(payload.teamId)}.json`, { method: 'DELETE' }),
        fetch(`${baseUrl}/vaultZero/auth/${encodeURIComponent(payload.teamId)}.json`, { method: 'DELETE' })
      ]);
      return { ok: true, status: 200, data: { ok: true, message: 'Team removed.', ...(await fetchDirectSnapshot(baseUrl)) } };
    }
    if (action === 'reset') {
      await Promise.all([
        ...cur.teams.map((t) => fetch(`${baseUrl}/vaultZero/teams/${encodeURIComponent(t.teamId)}.json`, { method: 'DELETE' })),
        ...cur.teams.map((t) => fetch(`${baseUrl}/vaultZero/auth/${encodeURIComponent(t.teamId)}.json`, { method: 'DELETE' }))
      ]);
      await writeDirectGameState(baseUrl, { status: 'WAITING', startedAt: null, endedAt: null, proctorStrict: true, announcement: '', updatedAt: now });
      return { ok: true, status: 200, data: { ok: true, message: 'All teams cleared and game reset.', ...(await fetchDirectSnapshot(baseUrl)) } };
    }
    if (action === 'changePassword') {
      const curHash = await window.VaultCrypto.sha256Hex(`${adminRec.salt}:${payload.currentPassword || ''}`);
      if (curHash !== adminRec.passwordHash) return { ok: false, status: 401, data: { error: 'Current password is incorrect.' } };
      const nextSalt = window.VaultCrypto.randomSaltHex();
      const nextHash = await window.VaultCrypto.sha256Hex(`${nextSalt}:${payload.newPassword}`);
      await fetch(`${baseUrl}/vaultZero/adminAuth.json`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: adminRec.username, salt: nextSalt, passwordHash: nextHash, updatedAt: now })
      });
      return { ok: true, status: 200, data: { ok: true, token: `direct:${nextHash}`, message: 'Admin password updated.' } };
    }
    return { ok: false, status: 400, data: { error: 'Unknown action.' } };
  }

  async function callAdminApi(payload) {
    if (AdminState.token && AdminState.token.startsWith('direct:')) {
      return directAdminFallback(payload);
    }

    try {
      const res = await fetch('/api/admin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(AdminState.token ? { Authorization: `Bearer ${AdminState.token}` } : {})
        },
        body: JSON.stringify(payload)
      });
      if (res.status === 404 || res.status === 405 || res.status >= 500) {
        return directAdminFallback(payload);
      }
      const data = await res.json();
      if (res.status === 401 && payload.action !== 'login' && payload.action !== 'changePassword') {
        window.adminLogout();
      }
      return { ok: res.ok && data.ok, status: res.status, data };
    } catch (_) {
      return directAdminFallback(payload);
    }
  }

  window.adminLogin = async function () {
    const userEl = document.getElementById('adminUsernameInput');
    const pwEl = document.getElementById('adminPasswordInput');
    const btn = document.getElementById('adminLoginBtn');
    const username = (userEl ? userEl.value : '').trim();
    const password = pwEl ? pwEl.value : '';

    if (!username || !password) {
      setFeedback('adminLoginFeedback', 'Enter both admin username and password.', 'warn');
      return;
    }

    if (btn) btn.disabled = true;
    setFeedback('adminLoginFeedback', 'Verifying credentials...', '');

    try {
      const res = await callAdminApi({ action: 'login', username, password });
      if (!res.ok) {
        setFeedback('adminLoginFeedback', res.data.error || 'Authentication failed.', 'err');
        return;
      }

      AdminState.token = res.data.token;
      AdminState.username = res.data.username || username;
      AdminState.gameState = res.data.gameState || AdminState.gameState;
      AdminState.teams = Array.isArray(res.data.teams) ? res.data.teams : [];

      try {
        sessionStorage.setItem(ADMIN_TOKEN_KEY, JSON.stringify({
          token: AdminState.token,
          username: AdminState.username
        }));
      } catch (_) {}

      if (pwEl) pwEl.value = '';
      openDashboard();
    } catch (err) {
      setFeedback('adminLoginFeedback', 'Could not reach /api/admin.', 'err');
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  window.openPlayerView = function () {
    const path = (window.location && window.location.pathname) ? window.location.pathname : '';
    const proto = (window.location && window.location.protocol) ? window.location.protocol : '';
    const target = (proto === 'file:' || path.endsWith('.html'))
      ? 'detective-desk.html?preview=admin'
      : '/?preview=admin';
    window.location.href = target;
  };

  window.adminLogout = function (redirectToLogin = false) {
    AdminState.token = '';
    AdminState.username = '';
    clearInterval(AdminState.pollTimer);
    clearInterval(AdminState.clockTimer);
    try {
      sessionStorage.removeItem(ADMIN_TOKEN_KEY);
      localStorage.removeItem(ADMIN_TOKEN_KEY);
    } catch (_) {}

    const userIn = document.getElementById('adminUsernameInput');
    const pwIn = document.getElementById('adminPasswordInput');
    const pwModal = document.getElementById('changePwModal');
    if (userIn) userIn.value = '';
    if (pwIn) pwIn.value = '';
    if (pwModal) pwModal.style.display = 'none';
    setFeedback('adminLoginFeedback', redirectToLogin ? 'Signed out cleanly.' : '', '');

    document.getElementById('adminDashboard').style.display = 'none';
    document.getElementById('adminLoginGate').style.display = 'flex';

    if (redirectToLogin) {
      const path = (window.location && window.location.pathname) ? window.location.pathname : '';
      const proto = (window.location && window.location.protocol) ? window.location.protocol : '';
      window.location.href = (proto === 'file:' || path.endsWith('.html')) ? 'detective-desk.html' : '/';
    }
  };

  function openDashboard() {
    document.getElementById('adminLoginGate').style.display = 'none';
    document.getElementById('adminDashboard').style.display = 'block';
    document.getElementById('adminUserBadge').textContent = `ADMIN: ${AdminState.username.toUpperCase()}`;
    renderAll();

    clearInterval(AdminState.pollTimer);
    AdminState.pollTimer = setInterval(window.refreshAdminData, 5000);
    clearInterval(AdminState.clockTimer);
    AdminState.clockTimer = setInterval(updateRoundClock, 1000);
  }

  function updateRoundClock() {
    const gs = AdminState.gameState || {};
    const el = document.getElementById('kpiRoundClock');
    if (!el) return;
    if (gs.status === 'WAITING' || !gs.startedAt) {
      el.textContent = '00:00';
    } else if (gs.status === 'ENDED' && gs.endedAt) {
      el.textContent = formatDuration((gs.endedAt - gs.startedAt) / 1000);
    } else {
      el.textContent = formatDuration((Date.now() - gs.startedAt) / 1000);
    }
  }

  function renderControls() {
    const status = (AdminState.gameState && AdminState.gameState.status) || 'WAITING';
    const pill = document.getElementById('globalStatePill');
    const title = document.getElementById('controlStatusTitle');
    const btnStart = document.getElementById('btnStartGame');
    const btnEndInit = document.getElementById('btnEndGameInit');
    const btnWait = document.getElementById('btnWaitMode');

    pill.classList.remove('waiting', 'live', 'ended');
    if (status === 'LIVE') {
      pill.classList.add('live');
      pill.textContent = 'GAME LIVE';
      title.textContent = 'Round Active';
      btnStart.disabled = true;
      btnEndInit.disabled = false;
      btnWait.disabled = false;
    } else if (status === 'ENDED') {
      pill.classList.add('ended');
      pill.textContent = 'ROUND ENDED';
      title.textContent = 'Final Standings Unlocked';
      btnStart.disabled = false;
      btnStart.textContent = 'Re-Open Live';
      btnEndInit.disabled = true;
      btnWait.disabled = false;
    } else {
      pill.classList.add('waiting');
      pill.textContent = 'STANDBY';
      title.textContent = 'Standby — Ready to Start';
      btnStart.disabled = false;
      btnStart.textContent = 'Start Game';
      btnEndInit.disabled = true;
      btnWait.disabled = true;
    }

    const strict = AdminState.gameState.proctorStrict !== false;
    const proctorBtn = document.getElementById('btnProctorToggle');
    if (proctorBtn) {
      proctorBtn.textContent = strict ? 'Proctor Mode: ON' : 'Proctor Mode: OFF';
      proctorBtn.classList.toggle('on', strict);
      proctorBtn.classList.toggle('off', !strict);
    }

    const ann = (AdminState.gameState && AdminState.gameState.announcement) || '';
    const bTag = document.getElementById('broadcastStatusTag');
    if (bTag) bTag.textContent = ann ? 'LIVE BANNER' : 'NONE ACTIVE';
    updateRoundClock();
  }

  function renderKpis() {
    const teams = AdminState.teams;
    const active = teams.filter((t) => t.status === 'ACTIVE').length;
    const escaped = teams.filter((t) => t.status === 'ESCAPED').length;
    const endedOthers = teams.filter((t) => t.status === 'FAILED' || t.status === 'SURRENDERED' || t.status === 'CLOSED').length;
    const warningsTotal = teams.filter((t) => (t.tabWarnings || 0) > 0).length;

    document.getElementById('kpiTotalTeams').textContent = String(teams.length);
    document.getElementById('kpiActiveTeams').textContent = String(active);
    document.getElementById('kpiEscapedTeams').textContent = String(escaped);
    document.getElementById('kpiEndedTeams').textContent = String(endedOthers);
    document.getElementById('kpiTabWarnings').textContent = String(warningsTotal);

    const st1 = teams.filter((t) => (t.sealsCleared || 0) === 0).length;
    const st2 = teams.filter((t) => (t.sealsCleared || 0) === 1).length;
    const st3 = teams.filter((t) => (t.sealsCleared || 0) === 2).length;
    const st4 = teams.filter((t) => (t.sealsCleared || 0) === 3).length;
    const cl = teams.filter((t) => (t.sealsCleared || 0) >= 4).length;

    document.getElementById('funnelSt1').textContent = String(st1);
    document.getElementById('funnelSt2').textContent = String(st2);
    document.getElementById('funnelSt3').textContent = String(st3);
    document.getElementById('funnelSt4').textContent = String(st4);
    document.getElementById('funnelCleared').textContent = String(cl);
  }

  function renderTable() {
    const query = (document.getElementById('adminSearchInput').value || '').trim().toLowerCase();
    const filterStatus = document.getElementById('adminStatusFilter').value || 'ALL';

    const rankMap = new Map();
    AdminState.teams.forEach((t, i) => rankMap.set(t.teamId, i + 1));

    const filtered = AdminState.teams.filter((t) => {
      if (filterStatus === 'WARNED') {
        if ((t.tabWarnings || 0) <= 0) return false;
      } else if (filterStatus !== 'ALL' && t.status !== filterStatus) {
        return false;
      }
      if (!query) return true;
      return `${t.teamName || ''} ${t.members || ''}`.toLowerCase().includes(query);
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    AdminState.page = Math.max(1, Math.min(AdminState.page, totalPages));
    const startIdx = (AdminState.page - 1) * PAGE_SIZE;
    const pageRows = filtered.slice(startIdx, startIdx + PAGE_SIZE);

    document.getElementById('adminTotalTag').textContent = `(${AdminState.teams.length} TEAMS)`;
    document.getElementById('adminPageInfo').textContent = `Page ${AdminState.page} of ${totalPages}`;
    document.getElementById('adminPrevBtn').disabled = AdminState.page <= 1;
    document.getElementById('adminNextBtn').disabled = AdminState.page >= totalPages;

    const tbody = document.getElementById('adminTeamsBody');
    if (pageRows.length === 0) {
      const msg = AdminState.teams.length === 0 ? 'No registered teams yet.' : 'No matching teams found.';
      tbody.innerHTML = `<tr><td colspan="9">${msg}</td></tr>`;
      return;
    }

    tbody.innerHTML = pageRows
      .map((t) => {
        const rank = rankMap.get(t.teamId);
        const delLabel = AdminState.pendingDeleteId === t.teamId ? 'Confirm?' : 'Remove';
        const warns = Number(t.tabWarnings || 0);
        const warnHtml = warns >= 2
          ? `<span class="warn-pill critical">${warns} (AUTO-LOCK)</span>`
          : (warns === 1 ? '<span class="warn-pill">1 WARN</span>' : '0');
        const forceEndBtn = t.status === 'ACTIVE'
          ? `<button type="button" class="row-mini-btn" onclick="forceCloseTeam('${escapeHtml(t.teamId)}')">End</button>`
          : '';
        const reviveBtn = (t.status === 'FAILED' || t.status === 'SURRENDERED' || t.status === 'CLOSED')
          ? `<button type="button" class="row-revive-btn" onclick="reviveTeamRun('${escapeHtml(t.teamId)}')">Give Chance</button>`
          : '';
        return `<tr>
          <td>#${rank}</td>
          <td>${escapeHtml(t.teamName)}</td>
          <td><span class="status-chip status-${escapeHtml(t.status)}">${escapeHtml(t.status)}</span></td>
          <td>${t.sealsCleared || 0} / 4</td>
          <td>${t.points ?? 500} PTS</td>
          <td>${t.hintsUsed || 0}</td>
          <td>${warnHtml}</td>
          <td>${formatDuration(t.elapsedSeconds)}</td>
          <td>
            <div class="row-actions-wrap">
              ${reviveBtn}
              <button type="button" class="row-mini-btn" onclick="adjustTeamScore('${escapeHtml(t.teamId)}', 50)">+50</button>
              <button type="button" class="row-mini-btn" onclick="adjustTeamScore('${escapeHtml(t.teamId)}', -50)">-50</button>
              ${forceEndBtn}
              <button type="button" class="row-del-btn" onclick="deleteTeamRow('${escapeHtml(t.teamId)}')">${delLabel}</button>
            </div>
          </td>
        </tr>`;
      })
      .join('');
  }

  function renderAll() {
    renderControls();
    renderKpis();
    renderTable();
  }

  window.refreshAdminData = async function () {
    if (!AdminState.token) return;
    try {
      const res = await callAdminApi({ action: 'status' });
      if (res.ok) {
        AdminState.gameState = res.data.gameState || AdminState.gameState;
        AdminState.teams = Array.isArray(res.data.teams) ? res.data.teams : [];
        renderAll();
      }
    } catch (_) {}
  };

  window.requestEndConfirm = function () {
    document.getElementById('btnEndGameInit').style.display = 'none';
    document.getElementById('endGameConfirmPair').style.display = 'flex';
  };

  window.requestResetConfirm = function () {
    document.getElementById('btnResetInit').style.display = 'none';
    document.getElementById('resetConfirmPair').style.display = 'flex';
  };

  window.cancelConfirms = function () {
    document.getElementById('btnEndGameInit').style.display = 'inline-block';
    document.getElementById('endGameConfirmPair').style.display = 'none';
    document.getElementById('btnResetInit').style.display = 'inline-block';
    document.getElementById('resetConfirmPair').style.display = 'none';
  };

  window.triggerGameAction = async function (action) {
    window.cancelConfirms();
    setFeedback('adminActionFeedback', 'Updating round...', '');
    try {
      const res = await callAdminApi({ action });
      if (!res.ok) {
        setFeedback('adminActionFeedback', res.data.error || 'Action failed.', 'err');
        return;
      }
      AdminState.gameState = res.data.gameState || AdminState.gameState;
      AdminState.teams = Array.isArray(res.data.teams) ? res.data.teams : [];
      setFeedback('adminActionFeedback', res.data.message || 'Updated successfully.', 'ok');
      renderAll();
    } catch (_) {
      setFeedback('adminActionFeedback', 'Network error executing command.', 'err');
    }
  };

  window.toggleProctorMode = async function () {
    const cur = AdminState.gameState.proctorStrict !== false;
    const res = await callAdminApi({ action: 'setProctor', proctorStrict: !cur });
    if (res.ok) {
      AdminState.gameState = res.data.gameState || AdminState.gameState;
      setFeedback('adminActionFeedback', res.data.message || 'Proctor policy updated.', 'ok');
      renderAll();
    }
  };

  window.sendBroadcast = async function (clearFlag) {
    const inputEl = document.getElementById('broadcastInput');
    const text = clearFlag ? '' : (inputEl ? inputEl.value.trim() : '');
    if (clearFlag && inputEl) inputEl.value = '';
    const res = await callAdminApi({ action: 'broadcast', announcement: text });
    if (res.ok) {
      AdminState.gameState = res.data.gameState || AdminState.gameState;
      setFeedback('adminActionFeedback', res.data.message || 'Broadcast updated.', 'ok');
      renderAll();
    }
  };

  window.adjustTeamScore = async function (teamId, delta) {
    const res = await callAdminApi({ action: 'adjustPoints', teamId, delta });
    if (res.ok) {
      AdminState.teams = Array.isArray(res.data.teams) ? res.data.teams : [];
      setFeedback('adminActionFeedback', res.data.message || 'Points updated.', 'ok');
      renderAll();
    }
  };

  window.forceCloseTeam = async function (teamId) {
    const res = await callAdminApi({ action: 'closeTeam', teamId });
    if (res.ok) {
      AdminState.teams = Array.isArray(res.data.teams) ? res.data.teams : [];
      setFeedback('adminActionFeedback', res.data.message || 'Team closed.', 'warn');
      renderAll();
    }
  };

  window.reviveTeamRun = async function (teamId) {
    setFeedback('adminActionFeedback', 'Restoring team...', '');
    const res = await callAdminApi({ action: 'reviveTeam', teamId });
    if (res.ok) {
      AdminState.teams = Array.isArray(res.data.teams) ? res.data.teams : [];
      setFeedback('adminActionFeedback', res.data.message || 'Team revived from current level.', 'ok');
      renderAll();
    } else {
      setFeedback('adminActionFeedback', (res.data && res.data.error) || 'Could not restore team.', 'err');
    }
  };

  window.deleteTeamRow = async function (teamId) {
    if (AdminState.pendingDeleteId !== teamId) {
      AdminState.pendingDeleteId = teamId;
      renderTable();
      return;
    }
    AdminState.pendingDeleteId = null;
    try {
      const res = await callAdminApi({ action: 'deleteTeam', teamId });
      if (res.ok) {
        AdminState.teams = Array.isArray(res.data.teams) ? res.data.teams : [];
        setFeedback('adminActionFeedback', 'Team removed.', 'warn');
        renderAll();
      }
    } catch (_) {}
  };

  window.onAdminFilterChange = function () {
    AdminState.page = 1;
    renderTable();
  };

  window.changeAdminPage = function (delta) {
    AdminState.page += delta;
    renderTable();
  };

  window.exportStandingsCsv = function () {
    const header = ['Rank', 'Team Name', 'Status', 'Seals Cleared', 'Points', 'Hints Used', 'Tab Warnings', 'Elapsed Time'];
    const rows = AdminState.teams.map((t, idx) => [
      idx + 1,
      `"${String(t.teamName || '').replace(/"/g, '""')}"`,
      t.status,
      t.sealsCleared || 0,
      t.points ?? 500,
      t.hintsUsed || 0,
      t.tabWarnings || 0,
      formatDuration(t.elapsedSeconds)
    ].join(','));
    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `vault-zero-standings-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
  };

  window.openPasswordModal = function () {
    document.getElementById('curAdminPwInput').value = '';
    document.getElementById('newAdminPwInput').value = '';
    setFeedback('changePwFeedback', '', '');
    document.getElementById('changePwModal').style.display = 'flex';
  };

  window.closePasswordModal = function (e) {
    if (e && e.target !== e.currentTarget) return;
    document.getElementById('changePwModal').style.display = 'none';
  };

  window.submitPasswordChange = async function () {
    const currentPassword = document.getElementById('curAdminPwInput').value;
    const newPassword = document.getElementById('newAdminPwInput').value;
    if (!currentPassword || newPassword.length < 6) {
      setFeedback('changePwFeedback', 'Enter current password and a new password (min 6 chars).', 'warn');
      return;
    }
    const res = await callAdminApi({ action: 'changePassword', currentPassword, newPassword });
    if (!res.ok) {
      setFeedback('changePwFeedback', res.data.error || 'Could not update password.', 'err');
      return;
    }
    AdminState.token = res.data.token;
    try {
      sessionStorage.setItem(ADMIN_TOKEN_KEY, JSON.stringify({
        token: AdminState.token,
        username: AdminState.username
      }));
    } catch (_) {}
    setFeedback('changePwFeedback', 'Password updated successfully.', 'ok');
    setTimeout(() => window.closePasswordModal(), 700);
  };

  // Keyboard shortcuts for login modal
  const uIn = document.getElementById('adminUsernameInput');
  const pIn = document.getElementById('adminPasswordInput');
  [uIn, pIn].forEach((el) => {
    if (!el) return;
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') window.adminLogin();
    });
  });

  // Auto-restore admin session across page refresh
  try {
    const saved = JSON.parse(sessionStorage.getItem(ADMIN_TOKEN_KEY) || 'null');
    if (saved && saved.token) {
      AdminState.token = saved.token;
      AdminState.username = saved.username || 'Admin';
      callAdminApi({ action: 'status' }).then((res) => {
        if (res.ok) {
          AdminState.gameState = res.data.gameState || AdminState.gameState;
          AdminState.teams = Array.isArray(res.data.teams) ? res.data.teams : [];
          openDashboard();
        } else {
          window.adminLogout();
        }
      });
    }
  } catch (_) {}
})();
