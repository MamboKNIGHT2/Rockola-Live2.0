// operator.js — Panel del Operador
const token = localStorage.getItem('rk_token');
const user  = JSON.parse(localStorage.getItem('rk_user') || 'null');

if (!token || !user || user.role !== 'operator') {
  window.location.href = '/login';
}

document.getElementById('op-username').textContent = '👤 ' + (user?.username || '');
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
}
function clearAlert(elId) { document.getElementById(elId).innerHTML = ''; }

// ─── SALAS ────────────────────────────────────────────────────────────────────
let editingRoomId = null;
let allRooms      = [];

async function loadRooms() {
  try {
    allRooms = await api('GET', '/api/rooms');
    const el = document.getElementById('rooms-list');
    if (!allRooms.length) {
      el.innerHTML = '<div class="empty-state"><span class="empty-state-icon">🏠</span><div class="empty-state-title">Sin salas</div><div class="empty-state-sub">Crea la primera sala</div></div>';
      return;
    }
    el.innerHTML = `
      <div class="table-wrap">
        <table>
          <thead><tr><th>Código</th><th>Nombre</th><th>Estado</th><th>Admins</th><th>API Keys</th><th>Acciones</th></tr></thead>
          <tbody>
            ${allRooms.map(r => `
              <tr>
                <td><span class="badge badge-gold" style="font-size:0.9rem;letter-spacing:0.1em">${r.code}</span></td>
                <td><strong>${escHtml(r.name)}</strong></td>
                <td>${r.active ? '<span class="badge badge-green">Activa</span>' : '<span class="badge badge-red">Inactiva</span>'}</td>
                <td>${r.admin_count}</td>
                <td>${r.key_count}</td>
                <td>
                  <div class="flex gap-1 flex-wrap">
                    <button class="btn btn-ghost btn-sm" onclick="openEditRoom(${r.id},'${escAttr(r.name)}')">✏️</button>
                    <button class="btn btn-ghost btn-sm" onclick="openAdmins(${r.id},'${escAttr(r.name)}')">👥 Admins</button>
                    <button class="btn btn-ghost btn-sm" onclick="toggleRoom(${r.id},${r.active})">${r.active ? '🔴 Dar de baja' : '🟢 Activar'}</button>
                    <a class="btn btn-ghost btn-sm" href="/screen/${r.code}" target="_blank">📺 Screen</a>
                    <button class="btn btn-danger btn-sm" onclick="deleteRoom(${r.id})">🗑️</button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>`;
  } catch (err) {
    showAlert('alert-area', '⚠️ ' + err.message);
  }
}

document.getElementById('btn-new-room').addEventListener('click', () => {
  editingRoomId = null;
  document.getElementById('room-name-input').value = '';
  document.getElementById('modal-room-title').textContent = 'Nueva sala';
  clearAlert('modal-room-alert');
  openModal('modal-room');
});

function openEditRoom(id, name) {
  editingRoomId = id;
  document.getElementById('room-name-input').value = name;
  document.getElementById('modal-room-title').textContent = 'Editar sala';
  clearAlert('modal-room-alert');
  openModal('modal-room');
}

document.getElementById('btn-save-room').addEventListener('click', async () => {
  const name = document.getElementById('room-name-input').value.trim();
  if (!name) { showAlert('modal-room-alert', 'Nombre requerido'); return; }
  try {
    if (editingRoomId) {
      await api('PUT', `/api/rooms/${editingRoomId}`, { name });
    } else {
      await api('POST', '/api/rooms', { name });
    }
    closeModal('modal-room');
    loadRooms();
  } catch (err) { showAlert('modal-room-alert', '⚠️ ' + err.message); }
});

async function toggleRoom(id, active) {
  try {
    await api('PUT', `/api/rooms/${id}`, { active: active ? 0 : 1 });
    loadRooms();
  } catch (err) { showAlert('alert-area', '⚠️ ' + err.message); }
}

async function deleteRoom(id) {
  if (!confirm('¿Eliminar esta sala? Se borrarán todos sus datos.')) return;
  try {
    await api('DELETE', `/api/rooms/${id}`);
    loadRooms();
  } catch (err) { showAlert('alert-area', '⚠️ ' + err.message); }
}

// ─── ADMINS ───────────────────────────────────────────────────────────────────
let currentAdminRoomId = null;

async function openAdmins(roomId, roomName) {
  currentAdminRoomId = roomId;
  document.getElementById('modal-admins-room-name').textContent = roomName;
  document.getElementById('new-admin-user').value = '';
  document.getElementById('new-admin-pass').value = '';
  clearAlert('modal-admins-alert');
  openModal('modal-admins');
  loadAdmins();
}

async function loadAdmins() {
  try {
    const admins = await api('GET', `/api/rooms/${currentAdminRoomId}/admins`);
    const el = document.getElementById('admins-list');
    if (!admins.length) { el.innerHTML = '<p class="text-muted" style="padding:0.5rem">Sin administradores</p>'; return; }
    el.innerHTML = `<table><thead><tr><th>Usuario</th><th>Estado</th><th></th></tr></thead><tbody>
      ${admins.map(a => `<tr>
        <td>${escHtml(a.username)}</td>
        <td>${a.active ? '<span class="badge badge-green">Activo</span>' : '<span class="badge badge-red">Inactivo</span>'}</td>
        <td><button class="btn btn-danger btn-sm" onclick="removeAdmin(${a.id})">🗑️</button></td>
      </tr>`).join('')}
    </tbody></table>`;
  } catch {}
}

document.getElementById('btn-add-admin').addEventListener('click', async () => {
  const username = document.getElementById('new-admin-user').value.trim();
  const password = document.getElementById('new-admin-pass').value;
  try {
    await api('POST', `/api/rooms/${currentAdminRoomId}/admins`, { username, password });
    document.getElementById('new-admin-user').value = '';
    document.getElementById('new-admin-pass').value = '';
    clearAlert('modal-admins-alert');
    loadAdmins();
  } catch (err) { showAlert('modal-admins-alert', '⚠️ ' + err.message); }
});

async function removeAdmin(userId) {
  if (!confirm('¿Desactivar este administrador?')) return;
  try {
    await api('DELETE', `/api/rooms/${currentAdminRoomId}/admins/${userId}`);
    loadAdmins();
  } catch (err) { showAlert('modal-admins-alert', '⚠️ ' + err.message); }
}

// ─── ESTACIONES GLOBALES ──────────────────────────────────────────────────────
let currentStationId = null;

async function loadStations() {
  try {
    const stations = await api('GET', '/api/stations');
    const el = document.getElementById('stations-list');
    if (!stations.length) {
      el.innerHTML = '<div class="empty-state"><span class="empty-state-icon">🎵</span><div class="empty-state-title">Sin estaciones</div><div class="empty-state-sub">Crea la primera estación global</div></div>';
      return;
    }
    el.innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>Ícono</th><th>Nombre</th><th>Género</th><th>Videos</th><th>Acciones</th></tr></thead>
      <tbody>${stations.map(s => `<tr>
        <td style="font-size:1.5rem">${s.icon}</td>
        <td><strong>${escHtml(s.name)}</strong></td>
        <td><span class="badge badge-gold">${escHtml(s.genre)}</span></td>
        <td><span class="badge badge-green">${s.video_count} videos</span></td>
        <td><div class="flex gap-1 flex-wrap">
          <button class="btn btn-ghost btn-sm" onclick="openVideos(${s.id},'${escAttr(s.name)}')">🎬 Videos</button>
          <button class="btn btn-danger btn-sm" onclick="deleteStation(${s.id})">🗑️</button>
        </div></td>
      </tr>`).join('')}</tbody>
    </table></div>`;
  } catch {}
}

document.getElementById('btn-new-station').addEventListener('click', () => {
  document.getElementById('station-name-input').value  = '';
  document.getElementById('station-genre-input').value = '';
  document.getElementById('station-icon-input').value  = '🎵';
  clearAlert('modal-station-alert');
  openModal('modal-station');
});

document.getElementById('btn-save-station').addEventListener('click', async () => {
  const name  = document.getElementById('station-name-input').value.trim();
  const genre = document.getElementById('station-genre-input').value.trim();
  const icon  = document.getElementById('station-icon-input').value.trim() || '🎵';
  if (!name || !genre) { showAlert('modal-station-alert', 'Nombre y género requeridos'); return; }
  try {
    await api('POST', '/api/stations', { name, genre, icon });
    closeModal('modal-station');
    loadStations();
  } catch (err) { showAlert('modal-station-alert', '⚠️ ' + err.message); }
});

async function deleteStation(id) {
  if (!confirm('¿Eliminar esta estación? Se borrarán todos sus videos.')) return;
  try {
    await api('DELETE', `/api/stations/${id}`);
    loadStations();
  } catch {}
}

// ─── VIDEOS DE ESTACIÓN ───────────────────────────────────────────────────────
async function openVideos(stationId, stationName) {
  currentStationId = stationId;
  document.getElementById('modal-videos-station-name').textContent = stationName;
  document.getElementById('new-video-url').value = '';
  clearAlert('modal-videos-alert');

  // Poblar selector de salas para elegir qué API key usar
  const sel = document.getElementById('video-room-select');
  sel.innerHTML = '<option value="">— Selecciona sala —</option>' +
    allRooms.filter(r => r.active && r.key_count > 0)
      .map(r => `<option value="${r.id}">${escHtml(r.name)} (${r.key_count} keys)</option>`).join('');

  openModal('modal-videos');
  loadVideos();
}

async function loadVideos() {
  try {
    const videos = await api('GET', `/api/stations/${currentStationId}/videos`);
    const el = document.getElementById('videos-list');
    if (!videos.length) { el.innerHTML = '<p class="text-muted" style="padding:0.5rem">Sin videos aún</p>'; return; }
    el.innerHTML = `<table><thead><tr><th></th><th>Título</th><th></th></tr></thead><tbody>
      ${videos.map(v => `<tr>
        <td><img src="${v.thumbnail}" style="width:60px;height:45px;object-fit:cover;border-radius:4px"></td>
        <td style="font-size:0.85rem">${escHtml(v.title)}</td>
        <td><button class="btn btn-danger btn-sm" onclick="removeVideo(${v.id})">🗑️</button></td>
      </tr>`).join('')}
    </tbody></table>`;
  } catch {}
}

document.getElementById('btn-add-video').addEventListener('click', async () => {
  const url     = document.getElementById('new-video-url').value.trim();
  const room_id = document.getElementById('video-room-select').value;
  if (!url)     { showAlert('modal-videos-alert', 'Ingresa una URL de YouTube'); return; }
  if (!room_id) { showAlert('modal-videos-alert', 'Selecciona una sala para usar su API key'); return; }

  const btn = document.getElementById('btn-add-video');
  btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>';
  try {
    await api('POST', `/api/stations/${currentStationId}/videos`, { url, room_id: parseInt(room_id) });
    document.getElementById('new-video-url').value = '';
    clearAlert('modal-videos-alert');
    // Si el video tiene warning de embedding, mostrarlo
    const result = await api('GET', `/api/stations/${currentStationId}/videos`);
    const last = result[0];
    if (last && last.warning) {
      showAlert('modal-videos-alert', last.warning, 'warning');
    }
    loadVideos();
    loadStations();
  } catch (err) { showAlert('modal-videos-alert', '⚠️ ' + err.message); }
  finally { btn.disabled = false; btn.innerHTML = '➕ Agregar'; }
});

async function removeVideo(videoDbId) {
  try {
    await api('DELETE', `/api/stations/${currentStationId}/videos/${videoDbId}`);
    loadVideos();
    loadStations();
  } catch {}
}

// ─── Modal helpers ────────────────────────────────────────────────────────────
function openModal(id)  { document.getElementById(id).classList.remove('hidden'); }
function closeModal(id) { document.getElementById(id).classList.add('hidden'); }
document.querySelectorAll('.modal-backdrop').forEach(m => {
  m.addEventListener('click', e => { if (e.target === m) closeModal(m.id); });
});

function escHtml(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function escAttr(s) { return String(s).replace(/'/g,'&#39;').replace(/"/g,'&quot;'); }

// ─── Init ─────────────────────────────────────────────────────────────────────
loadRooms();
