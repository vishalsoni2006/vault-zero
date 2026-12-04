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

  async function callAdminApi(payload) {
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(AdminState.token ? { Authorization: `Bearer ${AdminState.token}` } : {})
      },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (res.status === 401 && payload.action !== 'login' && payload.action !== 'changePassword') {
      window.adminLogout();
    }
    return { ok: res.ok && data.ok, status: res.status, data };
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

  window.adminLogout = function () {
    AdminState.token = '';
    AdminState.username = '';
    clearInterval(AdminState.pollTimer);
    clearInterval(AdminState.clockTimer);
    try { sessionStorage.removeItem(ADMIN_TOKEN_KEY); } catch (_) {}
    document.getElementById('adminDashboard').style.display = 'none';
    document.getElementById('adminLoginGate').style.display = 'flex';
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
    const desc = document.getElementById('controlStatusDesc');
    const btnStart = document.getElementById('btnStartGame');
    const btnEndInit = document.getElementById('btnEndGameInit');
    const btnWait = document.getElementById('btnWaitMode');

    pill.classList.remove('waiting', 'live', 'ended');
    if (status === 'LIVE') {
      pill.classList.add('live');
      pill.textContent = 'GAME LIVE';
      title.textContent = 'Game Live — Teams Active Across Stations I to IV';
      desc.textContent = 'Teams finishing early are held at the Waiting Hall with positions masked as PENDING until you click End Game for All.';
      btnStart.disabled = true;
      btnEndInit.disabled = false;
      btnWait.disabled = false;
    } else if (status === 'ENDED') {
      pill.classList.add('ended');
      pill.textContent = 'ENDED · FINAL STANDINGS';
      title.textContent = 'Event Concluded — Official Rankings Visible to All Teams';
      desc.textContent = 'All teams see their final leaderboard position (#1, #2, ...). You can export CSV, re-open live play, or reset for a new round.';
      btnStart.disabled = false;
      btnStart.textContent = 'Re-Open Live';
      btnEndInit.disabled = true;
      btnWait.disabled = false;
    } else {
      pill.classList.add('waiting');
      pill.textContent = 'STANDBY';
      title.textContent = 'Standby Mode — Waiting for Admin to Click Start';
      desc.textContent = 'Teams can register and log in right now, but stations stay locked at 00:00 until you click Start Game.';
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
      tbody.innerHTML = `<tr><td colspan="10">${msg}</td></tr>`;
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
        return `<tr>
          <td>#${rank}</td>
          <td>${escapeHtml(t.teamName)}</td>
          <td>${escapeHtml(t.members || '-')}</td>
          <td><span class="status-chip status-${escapeHtml(t.status)}">${escapeHtml(t.status)}</span></td>
          <td>${t.sealsCleared || 0} / 4</td>
          <td>${t.points ?? 500} PTS</td>
          <td>${t.hintsUsed || 0}</td>
          <td>${warnHtml}</td>
          <td>${formatDuration(t.elapsedSeconds)}</td>
          <td>
            <div class="row-actions-wrap">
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
    setFeedback('adminActionFeedback', 'Applying update to Firebase...', '');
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
        setFeedback('adminActionFeedback', 'Team removed from database.', 'warn');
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
    const header = ['Rank', 'Team Name', 'Members', 'Status', 'Seals Cleared', 'Points', 'Hints Used', 'Elapsed Time'];
    const rows = AdminState.teams.map((t, idx) => [
      idx + 1,
      `"${String(t.teamName || '').replace(/"/g, '""')}"`,
      `"${String(t.members || '').replace(/"/g, '""')}"`,
      t.status,
      t.sealsCleared || 0,
      t.points ?? 500,
      t.hintsUsed || 0,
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
