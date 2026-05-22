// client.js — Lógica del cliente (index.html)
let roomId   = null;
let roomCode = null;
let socket   = null;

// ─── Detectar código en URL (/sala/ABC123) ────────────────────────────────────
const pathMatch = window.location.pathname.match(/^\/sala\/([A-Z0-9]{4,8})$/i);
if (pathMatch) {
  joinRoom(pathMatch[1].toUpperCase());
}

// ─── Botón entrar ─────────────────────────────────────────────────────────────
document.getElementById('btn-join').addEventListener('click', () => {
  const code = document.getElementById('room-code').value.trim().toUpperCase();
  if (!code) return;
  joinRoom(code);
});
document.getElementById('room-code').addEventListener('keydown', e => {
  if (e.key === 'Enter') document.getElementById('btn-join').click();
});

async function joinRoom(code) {
  const alertEl = document.getElementById('join-alert');
  alertEl.innerHTML = '<div class="alert alert-warning"><span class="spinner"></span> Buscando sala...</div>';
  try {
    const res  = await fetch(`/api/rooms/join/${code}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    roomId   = data.id;
    roomCode = data.code;
    document.getElementById('room-name-header').textContent = data.name;
    document.getElementById('join-screen').classList.add('hidden');
    document.getElementById('room-screen').classList.remove('hidden');
    initSocket();
    loadQueue();
  } catch (err) {
    alertEl.innerHTML = `<div class="alert alert-error">⚠️ ${err.message}</div>`;
  }
}

// ─── Socket ───────────────────────────────────────────────────────────────────
function initSocket() {
  socket = io();
  socket.emit('join:room', roomId);
  socket.on('connect',    () => setBadge(true));
  socket.on('disconnect', () => setBadge(false));
  socket.on('queue:updated', () => loadQueue());
  socket.on('queue:next',    () => loadQueue());
  socket.on('queue:empty',   () => loadQueue());
  socket.on('queue:reordered', () => loadQueue());
  socket.on('station:activated', () => loadQueue());
}

function setBadge(online) {
  const b = document.getElementById('conn-badge');
  b.textContent = online ? '🟢 En vivo' : '🔴 Sin conexión';
  b.className   = online ? 'badge badge-green' : 'badge badge-red';
}

// ─── Cargar cola ──────────────────────────────────────────────────────────────
async function loadQueue() {
  try {
    const res  = await fetch(`/api/rooms/${roomId}/queue`);
    const data = await res.json();
    renderQueue(data.queue || []);
    const playing = (data.queue || []).find(i => i.status === 'playing');
    setNowPlaying(playing || null);
  } catch {}
}

function renderQueue(queue) {
  const list    = document.getElementById('queue-list');
  const section = document.getElementById('queue-section');
  const empty   = document.getElementById('empty-state');
  const count   = document.getElementById('queue-count');
  const pending = queue.filter(i => i.status === 'pending');
  count.textContent = pending.length;
  if (pending.length === 0) {
    section.style.display = 'none';
    empty.style.display   = 'block';
    return;
  }
  section.style.display = 'block';
  empty.style.display   = 'none';
  list.innerHTML = pending.map((item, idx) => `
    <li class="queue-item">
      <span class="queue-position">${idx + 1}</span>
      <img class="queue-thumb" src="${item.thumbnail}" alt="" onerror="this.style.display='none'">
      <div class="queue-info">
        <div class="queue-title">${escHtml(item.title)}</div>
        <div class="queue-meta">${item.requested_by ? '👤 ' + escHtml(item.requested_by) : ''}</div>
      </div>
    </li>
  `).join('');
}

function setNowPlaying(item) {
  const wrap  = document.getElementById('now-playing-wrap');
  const thumb = document.getElementById('np-thumb');
  const title = document.getElementById('np-title');
  if (item) {
    thumb.src         = item.thumbnail || '';
    title.textContent = item.title;
    wrap.classList.remove('hidden');
  } else {
    wrap.classList.add('hidden');
  }
}

// ─── Búsqueda ─────────────────────────────────────────────────────────────────
document.getElementById('btn-search').addEventListener('click', doSearch);
document.getElementById('search-input').addEventListener('keydown', e => {
  if (e.key === 'Enter') doSearch();
});

async function doSearch() {
  const q       = document.getElementById('search-input').value.trim();
  const alertEl = document.getElementById('search-alert');
  const list    = document.getElementById('results-list');
  if (!q) return;
  alertEl.innerHTML = '<div class="alert alert-warning"><span class="spinner"></span> Buscando...</div>';
  list.innerHTML    = '';
  try {
    const res  = await fetch(`/api/rooms/${roomId}/queue/search?q=${encodeURIComponent(q)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    alertEl.innerHTML = '';
    if (data.length === 0) {
      alertEl.innerHTML = '<div class="alert alert-warning">Sin resultados</div>';
      return;
    }
    list.innerHTML = data.map(item => `
      <li class="result-item">
        <img class="result-thumb" src="${item.thumbnail}" alt="" onerror="this.style.display='none'">
        <div class="result-info">
          <div class="result-title">${escHtml(item.title)}</div>
          <div class="text-muted" style="font-size:0.78rem">${escHtml(item.channel || '')}</div>
        </div>
        <button class="btn btn-gold btn-sm" onclick="addToQueue('${item.videoId}','${escAttr(item.title)}','${escAttr(item.thumbnail)}')">
          ➕ Pedir
        </button>
      </li>
    `).join('');
  } catch (err) {
    alertEl.innerHTML = `<div class="alert alert-error">⚠️ ${err.message}</div>`;
  }
}

async function addToQueue(videoId, title, thumbnail) {
  try {
    const res = await fetch(`/api/rooms/${roomId}/queue`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ videoId, title, thumbnail })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    showToast();
    document.getElementById('results-list').innerHTML  = '';
    document.getElementById('search-input').value     = '';
    document.getElementById('search-alert').innerHTML = '';
  } catch (err) {
    document.getElementById('search-alert').innerHTML = `<div class="alert alert-error">⚠️ ${err.message}</div>`;
  }
}

function showToast() {
  const t = document.getElementById('toast');
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 2500);
}

function escHtml(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function escAttr(s) { return String(s).replace(/'/g,'&#39;').replace(/"/g,'&quot;'); }
