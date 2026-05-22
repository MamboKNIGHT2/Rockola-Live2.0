// screen.js — Lógica de la pantalla del local
let roomId        = null;
let roomCode      = null;
let socket        = null;
let ytPlayer      = null;
let ytReady       = false;

// Estado de reproducción
let currentMode    = 'idle';   // 'queue' | 'station' | 'idle'
let stationVideos  = [];
let stationIdx     = 0;
let currentItem    = null;
let pendingStation = null;     // estación esperando para activarse al terminar canción actual

// ─── Detectar sala desde URL /screen/CODE ─────────────────────────────────────
const pathMatch = window.location.pathname.match(/^\/screen\/([A-Z0-9]{4,8})$/i);
if (pathMatch) {
  initScreen(pathMatch[1].toUpperCase());
} else {
  const code = prompt('Código de sala:');
  if (code) initScreen(code.toUpperCase());
}

async function initScreen(code) {
  try {
    const res  = await fetch(`/api/rooms/join/${code}`);
    const data = await res.json();
    if (!res.ok) { alert('Sala no encontrada'); return; }
    roomId   = data.id;
    roomCode = data.code;
    document.getElementById('screen-url').textContent =
      `${window.location.hostname}/sala/${data.code}`;
    loadYouTubeAPI();
    initSocket();
  } catch (err) { alert('Error: ' + err.message); }
}

// ─── YouTube IFrame API ───────────────────────────────────────────────────────
function loadYouTubeAPI() {
  const tag = document.createElement('script');
  tag.src   = 'https://www.youtube.com/iframe_api';
  document.head.appendChild(tag);
}

window.onYouTubeIframeAPIReady = function () {
  ytPlayer = new YT.Player('yt-player-container', {
    width:  '100%',
    height: '100%',
    playerVars: {
      autoplay:       1,
      controls:       0,
      disablekb:      1,
      fs:             0,
      modestbranding: 1,
      rel:            0,
      iv_load_policy: 3,
    },
    events: {
      onReady:       onPlayerReady,
      onStateChange: onPlayerStateChange,
      onError:       onPlayerError,
    }
  });
};

function onPlayerReady() {
  ytReady = true;
  loadCurrentState();
}

function onPlayerStateChange(event) {
  // Solo nos importa cuando el video termina
  if (event.data === YT.PlayerState.ENDED) {
    trackEnded();
  }
}

// Error de YouTube:
// 101, 150 = bloqueado para embedding → descargar con yt-dlp
// otros    → saltar al siguiente
function onPlayerError(event) {
  console.warn('YouTube error código:', event.data);
  if (event.data === 101 || event.data === 150) {
    fallbackToLocal(currentItem);
  } else {
    setTimeout(() => trackEnded(), 1000);
  }
}

// ─── Fallback: descargar con yt-dlp y reproducir local ───────────────────────
async function fallbackToLocal(item) {
  if (!item) return;
  const videoId = item.video_id || item.videoId;
  const type    = currentMode === 'station' ? 'station' : 'queue';

  console.log('Descargando localmente:', videoId);

  // Pausar YouTube
  try { if (ytPlayer && ytReady) ytPlayer.stopVideo(); } catch {}

  // Verificar si ya está descargado
  try {
    const r = await fetch(`/api/videos/status/${type}/${videoId}`);
    const s = await r.json();
    if (s.ready) { playLocalFile(s.url, item.title); return; }
  } catch {}

  // Mostrar overlay de descarga
  showDownloadingOverlay(item.title);

  // Iniciar descarga
  fetch('/api/videos/download', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ videoId, type })
  }).catch(() => {});

  // Polling hasta que esté listo (máx 6 min)
  let attempts = 0;
  const poll = setInterval(async () => {
    attempts++;
    if (attempts > 360) {
      clearInterval(poll);
      hideDownloadingOverlay();
      trackEnded();
      return;
    }
    try {
      const r = await fetch(`/api/videos/status/${type}/${videoId}`);
      const s = await r.json();
      if (s.ready) {
        clearInterval(poll);
        hideDownloadingOverlay();
        playLocalFile(s.url, item.title);
      }
    } catch {}
  }, 1000);
}

function playLocalFile(url, title) {
  // Crear o reutilizar elemento <video>
  let videoEl = document.getElementById('local-video');
  if (!videoEl) {
    videoEl = document.createElement('video');
    videoEl.id          = 'local-video';
    videoEl.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;object-fit:contain;background:#000;z-index:2';
    videoEl.autoplay    = true;
    videoEl.controls    = false;
    videoEl.playsInline = true;
    videoEl.addEventListener('ended', () => {
      videoEl.style.display = 'none';
      // Borrar si era de cola
      if (currentMode === 'queue' && currentItem) {
        const vid = currentItem.video_id || currentItem.videoId;
        fetch(`/api/videos/queue/${vid}`, { method: 'DELETE' }).catch(() => {});
      }
      trackEnded();
    });
    videoEl.addEventListener('error', () => {
      videoEl.style.display = 'none';
      setTimeout(() => trackEnded(), 1000);
    });
    document.body.appendChild(videoEl);
  }
  videoEl.style.display = 'block';
  videoEl.src = url;
  videoEl.load();
  videoEl.play().catch(() => {});
  setNowPlayingBar(title);
}

// ─── trackEnded: prioridad absoluta a la cola ─────────────────────────────────
async function trackEnded() {
  hideDownloadingOverlay();

  // Ocultar video local si estaba visible
  const localVid = document.getElementById('local-video');
  if (localVid) localVid.style.display = 'none';

  // Si hay estación pendiente, pero primero revisar la cola
  try {
    const res   = await fetch(`/api/rooms/${roomId}/queue`);
    const data  = await res.json();
    const state = data.state;
    const nextInQueue = (data.queue || []).find(i => i.status === 'pending');

    if (nextInQueue) {
      // Cola tiene canciones → reproducir siguiente, cancelar pendiente
      pendingStation = null;
      const advRes  = await fetch(`/api/rooms/${roomId}/queue/next`, { method: 'POST' });
      const advData = await advRes.json();
      if (advData.item) {
        currentMode = 'queue';
        playItem(advData.item);
        return;
      }
    }

    // Cola vacía → activar estación pendiente si hay
    if (pendingStation) {
      const ps = pendingStation;
      pendingStation = null;
      startStation(ps.stationId, ps.videos);
      return;
    }

    // Cola vacía → continuar estación activa
    if (state && state.active_station_id) {
      if (currentMode === 'station' && stationVideos.length > 0) {
        playNextStationVideo();
      } else {
        await loadAndStartStation(state.active_station_id);
      }
      return;
    }

    showWaiting();
  } catch { showWaiting(); }
}

// ─── Estado inicial ───────────────────────────────────────────────────────────
async function loadCurrentState() {
  try {
    const res   = await fetch(`/api/rooms/${roomId}/queue`);
    const data  = await res.json();
    const state = data.state;
    const playing = (data.queue || []).find(i => i.status === 'playing');

    if (playing) {
      currentMode = 'queue';
      playItem(playing);
    } else if (state && state.active_station_id) {
      await loadAndStartStation(state.active_station_id);
    } else {
      showWaiting();
    }
    if (state && state.playback === 'paused') showPause();
  } catch {}
}

// ─── Reproducir item (YouTube) ────────────────────────────────────────────────
function playItem(item) {
  currentItem = item;
  const videoId = item.video_id || item.videoId;
  hideWaiting();
  setNowPlayingBar(item.title);
  if (ytReady && ytPlayer) {
    ytPlayer.loadVideoById(videoId);
    ytPlayer.playVideo();
  }
}

// ─── Cola ─────────────────────────────────────────────────────────────────────
function playQueueItem(item) {
  currentMode = 'queue';
  playItem(item);
}

// ─── Estaciones ───────────────────────────────────────────────────────────────
async function loadAndStartStation(stationId) {
  try {
    const res    = await fetch(`/api/stations/${stationId}/videos`);
    const videos = await res.json();
    if (!videos.length) { showWaiting(); return; }
    startStation(stationId, videos);
  } catch { showWaiting(); }
}

function startStation(stationId, videos) {
  currentMode   = 'station';
  stationVideos = shuffle(videos);
  stationIdx    = 0;
  playNextStationVideo();
}

function playNextStationVideo() {
  if (!stationVideos.length) { showWaiting(); return; }
  if (stationIdx >= stationVideos.length) {
    stationVideos = shuffle(stationVideos);
    stationIdx    = 0;
  }
  const video = stationVideos[stationIdx++];
  playItem(video);
}

// ─── UI helpers ───────────────────────────────────────────────────────────────
function setNowPlayingBar(title) {
  document.getElementById('screen-song-title').textContent = title || '—';
  document.getElementById('now-playing-bar').classList.remove('hidden');
}
function showWaiting() {
  currentMode = 'idle';
  currentItem = null;
  document.getElementById('waiting-screen').classList.remove('hidden');
  document.getElementById('now-playing-bar').classList.add('hidden');
  if (ytReady && ytPlayer) try { ytPlayer.stopVideo(); } catch {}
}
function hideWaiting() {
  document.getElementById('waiting-screen').classList.add('hidden');
}
function showPause() {
  document.getElementById('pause-overlay').classList.remove('hidden');
  if (ytReady && ytPlayer) try { ytPlayer.pauseVideo(); } catch {}
  const lv = document.getElementById('local-video');
  if (lv && lv.style.display !== 'none') lv.pause();
}
function hidePause() {
  document.getElementById('pause-overlay').classList.add('hidden');
  if (ytReady && ytPlayer) try { ytPlayer.playVideo(); } catch {}
  const lv = document.getElementById('local-video');
  if (lv && lv.style.display !== 'none') lv.play();
}
function showDownloadingOverlay(title) {
  let el = document.getElementById('downloading-overlay');
  if (!el) {
    el = document.createElement('div');
    el.id = 'downloading-overlay';
    el.style.cssText = `position:fixed;inset:0;z-index:6;display:flex;flex-direction:column;
      align-items:center;justify-content:center;
      background:radial-gradient(ellipse at center,#1a0a00 0%,#000 70%);`;
    el.innerHTML = `
      <div style="font-size:4rem;margin-bottom:1rem;animation:float 2s ease-in-out infinite">🎵</div>
      <div style="font-size:1.5rem;font-weight:700;color:#f4a261;margin-bottom:0.5rem" id="dl-title"></div>
      <div style="color:rgba(255,255,255,0.6);margin-bottom:1.5rem">Preparando canción...</div>
      <div style="width:200px;height:4px;background:rgba(255,255,255,0.1);border-radius:2px;overflow:hidden">
        <div style="height:100%;background:#f4a261;border-radius:2px;animation:loading-bar 1.5s ease-in-out infinite"></div>
      </div>
      <style>
        @keyframes loading-bar{0%{width:0%;margin-left:0}50%{width:60%;margin-left:20%}100%{width:0%;margin-left:100%}}
      </style>`;
    document.body.appendChild(el);
  }
  document.getElementById('dl-title').textContent = title || '';
  el.style.display = 'flex';
}
function hideDownloadingOverlay() {
  const el = document.getElementById('downloading-overlay');
  if (el) el.style.display = 'none';
}
function showStationPendingToast() {
  let t = document.getElementById('station-pending-toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'station-pending-toast';
    t.style.cssText = `position:fixed;bottom:5rem;left:50%;transform:translateX(-50%);
      background:rgba(244,162,97,0.95);color:#1a0a00;padding:0.6rem 1.4rem;
      border-radius:999px;font-weight:700;font-size:0.9rem;z-index:50;
      box-shadow:0 4px 20px rgba(0,0,0,0.5);`;
    document.body.appendChild(t);
  }
  t.textContent = '🎵 Nueva estación lista — arranca al terminar esta canción';
  t.style.display = 'block';
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => { t.style.display = 'none'; }, 4000);
}
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ─── Pantalla completa ────────────────────────────────────────────────────────
document.getElementById('btn-fullscreen').addEventListener('click', () => {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
  else document.exitFullscreen().catch(() => {});
});
document.addEventListener('fullscreenchange', () => {
  document.getElementById('btn-fullscreen').textContent =
    document.fullscreenElement ? '✕ Salir' : '⛶ Pantalla completa';
});
document.getElementById('start-overlay').addEventListener('click', function () {
  this.classList.add('hidden');
  if (ytReady && ytPlayer) ytPlayer.playVideo();
});

// ─── Socket ───────────────────────────────────────────────────────────────────
function initSocket() {
  socket = io();
  socket.emit('join:room', roomId);
  socket.on('connect',    () => document.getElementById('disconnect-badge').classList.add('hidden'));
  socket.on('disconnect', () => document.getElementById('disconnect-badge').classList.remove('hidden'));

  socket.on('queue:updated', ({ action, item }) => {
    if (action === 'added' && currentMode === 'idle') loadCurrentState();
  });
  socket.on('queue:next',  ({ item }) => { if (item) playQueueItem(item); });
  socket.on('queue:empty', ({ state }) => {
    if (state && state.active_station_id) loadAndStartStation(state.active_station_id);
    else showWaiting();
  });
  socket.on('station:activated', ({ stationId, videos }) => {
    if (currentMode === 'idle') startStation(stationId, videos);
    else { pendingStation = { stationId, videos }; showStationPendingToast(); }
  });
  socket.on('playback:pause',  () => showPause());
  socket.on('playback:resume', () => hidePause());
  socket.on('playback:skip',   ({ next }) => {
    pendingStation = null;
    if (next) playQueueItem(next);
    else trackEnded();
  });
}
