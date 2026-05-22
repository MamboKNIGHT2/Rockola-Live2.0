// admin.js — Panel del Administrador de sala
const token = localStorage.getItem('rk_token');
const user  = JSON.parse(localStorage.getItem('rk_user') || 'null');

if (!token || !user || !['operator','admin'].includes(user.role)) {
  window.location.href = '/login';
}

const roomId = user.room_id;
if (!roomId && user.role !== 'operator') {
  alert('Este usuario no tiene sala asignada');
  window.location.href = '/login';
}

// Si es operador sin sala, redirigir al panel de operador
if (user.role === 'operator' && !roomId) {
  window.location.href = '/operador';
}

document.getElementById('admin-room-badge').textContent = '🏠 Sala #' + roomId;
document.getElementById('btn-logout').addEventListener('click', () => {
  localStorage.removeItem('rk_token');
  localStorage.removeItem('rk_user');
  window.location.href = '/login';
});

// ─── Tabs ─────────────────────────────────────────────────────────────────────
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
    if (btn.dataset.tab === 'stations') loadStations();
    if (btn.dataset.tab === 'apikeys')  loadApiKeys();
  });
});

// ─── API helper ───────────────────────────────────────────────────────────────
async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Error');
  return data;
}

function showAlert(elId, msg, type = 'error') {
  document.getElementById(elId).innerHTML = `<div class="alert alert-${type}">${msg}</div>`;
  setTimeout(() => { const el = document.getElementById(elId); if (el) el.innerHTML = ''; }, 4000);
}

// ─── Socket ───────────────────────────────────────────────────────────────────
const socket = io();
socket.emit('join:room', roomId);
socket.on('queue:updated', () => loadQueue());
socket.on('queue:next',    () => loadQueue());
socket.on('queue:empty',   () => loadQueue());
socket.on('playback:pause',  () => setPlaybackUI('paused'));
socket.on('playback:resume', () => setPlaybackUI('playing'));

// ─── Playback controls ────────────────────────────────────────────────────────
document.getElementById('btn-pause').addEventListener('click', async () => {
  try { await api('POST', `/api/rooms/${roomId}/queue/playback`, { action: 'pause' }); }
  catch (err) { showAlert('alert-area', '⚠️ ' + err.message); }
});
document.getElementById('btn-resume').addEventListener('click', async () => {
  try { await api('POST', `/api/rooms/${roomId}/queue/playback`, { action: 'resume' }); }
  catch (err) { showAlert('alert-area', '⚠️ ' + err.message); }
});
document.getElementById('btn-skip').addEventListener('click', async () => {
  try { await api('POST', `/api/rooms/${roomId}/queue/skip`); }
  catch (err) { showAlert('alert-area', '⚠️ ' + err.message); }
});
document.getElementById('btn-clear-queue').addEventListener('click', async () => {
  if (!confirm('¿Limpiar toda la cola?')) return;
  try {
    const queue = await api('GET', `/api/rooms/${roomId}/queue`);
    for (const item of (queue.queue || [])) {
      await api('DELETE', `/api/rooms/${roomId}/queue/${item.id}`);
    }
    loadQueue();
  } catch (err) { showAlert('alert-area', '⚠️ ' + err.message); }
});

function setPlaybackUI(state) {
  const badge   = document.getElementById('playback-badge');
  const btnP    = document.getElementById('btn-pause');
  const btnR    = document.getElementById('btn-resume');
  if (state === 'paused') {
    badge.textContent = '⏸️ Pausado';
    badge.className   = 'playback-state-badge paused';
    btnP.classList.add('hidden');
    btnR.classList.remove('hidden');
  } else {
    badge.textContent = '▶️ Reproduciendo';
    badge.className   = 'playback-state-badge playing';
    btnP.classList.remove('hidden');
    btnR.classList.add('hidden');
  }
}

// ─── Cola ─────────────────────────────────────────────────────────────────────
async function loadQueue() {
  try {
    const data  = await api('GET', `/api/rooms/${roomId}/queue`);
    const queue = (data.queue || []).filter(i => i.status === 'pending');
    document.getElementById('queue-count').textContent = queue.length;

    const el = document.getElementById('queue-list-admin');
    if (!queue.length) {
      el.innerHTML = '<div class="empty-state"><span class="empty-state-icon">🎵</span><div class="empty-state-title">Cola vacía</div><div class="empty-state-sub">Los clientes pueden pedir canciones desde la pantalla principal</div></div>';
      return;
    }
    el.innerHTML = `<ul class="queue-list">
      ${queue.map((item, idx) => `
        <li class="queue-item" data-id="${item.id}" draggable="true">
          <span class="drag-handle">⠿</span>
          <span class="queue-position">${idx + 1}</span>
          <img class="queue-thumb" src="${item.thumbnail}" alt="" onerror="this.style.display='none'">
          <div class="queue-info">
            <div class="queue-title">${escHtml(item.title)}</div>
            <div class="queue-meta">${item.requested_by ? '👤 ' + escHtml(item.requested_by) : ''}</div>
          </div>
          <div class="queue-actions">
            <button class="btn btn-danger btn-sm" onclick="removeFromQueue(${item.id})">🗑️</button>
          </div>
        </li>
      `).join('')}
    </ul>`;

    initDragDrop();
    if (data.state) setPlaybackUI(data.state.playback || 'playing');
  } catch {}
}

async function removeFromQueue(itemId) {
  try {
    await api('DELETE', `/api/rooms/${roomId}/queue/${itemId}`);
    loadQueue();
  } catch {}
}

// ─── Drag & Drop reorder ──────────────────────────────────────────────────────
let dragSrc = null;
function initDragDrop() {
  document.querySelectorAll('.queue-item[draggable]').forEach(item => {
    item.addEventListener('dragstart', e => { dragSrc = item; item.classList.add('dragging'); });
    item.addEventListener('dragend',   () => { item.classList.remove('dragging'); dragSrc = null; });
    item.addEventListener('dragover',  e => { e.preventDefault(); item.classList.add('drag-over'); });
    item.addEventListener('dragleave', () => item.classList.remove('drag-over'));
    item.addEventListener('drop', async e => {
      e.preventDefault();
      item.classList.remove('drag-over');
      if (!dragSrc || dragSrc === item) return;
      const list = [...document.querySelectorAll('.queue-item[data-id]')];
      const srcIdx  = list.indexOf(dragSrc);
      const destIdx = list.indexOf(item);
      list.splice(srcIdx, 1);
      list.splice(destIdx, 0, dragSrc);
      const ids = list.map(el => parseInt(el.dataset.id));
      try { await api('POST', `/api/rooms/${roomId}/queue/reorder`, { ids }); loadQueue(); }
      catch {}
    });
  });
}

// ─── Estaciones ───────────────────────────────────────────────────────────────
async function loadStations() {
  try {
    const stations = await api('GET', '/api/stations'); // globales
    const el = document.getElementById('stations-grid');
    if (!stations.length) {
      el.innerHTML = '<div class="empty-state" style="grid-column:1/-1"><span class="empty-state-icon">🎵</span><div class="empty-state-title">Sin estaciones</div><div class="empty-state-sub">El operador debe crear estaciones primero</div></div>';
      return;
    }
    el.innerHTML = stations.map(s => `
      <button class="station-btn" onclick="activateStation(${s.id}, this)">
        <span class="station-icon">${s.icon}</span>
        <span>${escHtml(s.name)}</span>
        <span class="badge badge-gold">${s.video_count} videos</span>
      </button>
    `).join('');
  } catch {}
}

async function activateStation(stationId, btn) {
  try {
    await api('POST', `/api/stations/${stationId}/activate`, { room_id: roomId });
    document.querySelectorAll('.station-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    showAlert('alert-area', '✅ Estación activada', 'success');
  } catch (err) { showAlert('alert-area', '⚠️ ' + err.message); }
}

// ─── API Keys ─────────────────────────────────────────────────────────────────
async function loadApiKeys() {
  try {
    const keys = await api('GET', `/api/rooms/${roomId}/apikeys`);
    const el   = document.getElementById('apikeys-list');
    if (!keys.length) {
      el.innerHTML = '<div class="empty-state"><span class="empty-state-icon">🔑</span><div class="empty-state-title">Sin API keys</div><div class="empty-state-sub">Agrega al menos una para que los clientes puedan buscar canciones</div></div>';
      return;
    }
    el.innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>Key</th><th>Uso hoy</th><th>Estado</th><th></th></tr></thead>
      <tbody>${keys.map(k => `<tr>
        <td style="font-family:monospace;font-size:0.85rem">${k.api_key_masked}</td>
        <td>
          <div style="display:flex;align-items:center;gap:0.5rem">
            <div style="flex:1;height:6px;background:var(--border);border-radius:3px;overflow:hidden">
              <div style="height:100%;width:${Math.min(100,(k.daily_used/10000)*100)}%;background:${k.daily_used>9000?'var(--accent-red)':k.daily_used>7000?'var(--accent-gold)':'var(--success)'}"></div>
            </div>
            <span style="font-size:0.78rem;color:var(--text-muted)">${k.daily_used}/10000</span>
          </div>
        </td>
        <td>${k.active ? '<span class="badge badge-green">Activa</span>' : '<span class="badge badge-red">Inactiva</span>'}</td>
        <td><button class="btn btn-danger btn-sm" onclick="deleteApiKey(${k.id})">🗑️</button></td>
      </tr>`).join('')}
      </tbody></table></div>`;
  } catch {}
}

document.getElementById('btn-add-apikey').addEventListener('click', async () => {
  const key = document.getElementById('new-apikey-input').value.trim();
  if (!key) return;
  try {
    await api('POST', `/api/rooms/${roomId}/apikeys`, { api_key: key });
    document.getElementById('new-apikey-input').value = '';
    loadApiKeys();
  } catch (err) { showAlert('apikey-alert', '⚠️ ' + err.message); }
});

async function deleteApiKey(keyId) {
  if (!confirm('¿Eliminar esta API key?')) return;
  try {
    await api('DELETE', `/api/rooms/${roomId}/apikeys/${keyId}`);
    loadApiKeys();
  } catch {}
}

function escHtml(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

// ─── Init ─────────────────────────────────────────────────────────────────────
loadQueue();
