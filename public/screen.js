// screen.js — Pantalla del local (solo YouTube iframe)
let roomId        = null;
let socket        = null;
let ytPlayer      = null;
let ytReady       = false;
let currentMode   = 'idle';   // 'queue' | 'station' | 'idle'
let stationVideos = [];
let stationIdx    = 0;
let currentItem   = null;
let pendingStation = null;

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
    roomId = data.id;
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
      autoplay: 1, controls: 0, disablekb: 1,
      fs: 0, modestbranding: 1, rel: 0, iv_load_policy: 3,
    },
    events: {
      onReady:       () => { ytReady = true; loadCurrentState(); },
      onStateChange: onStateChange,
      onError:       onError,
    }
  });
};

function onStateChange(event) {
  if (event.data === YT.PlayerState.ENDED) trackEnded();
}

// Video bloqueado o no disponible → saltar al siguiente
function onError(event) {
  console.warn('YouTube error:', event.data, '— saltando...');
  setTimeout(() => trackEnded(), 1000);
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

// ─── Reproducir item ─────────────────────────────────────────────────────────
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

// ─── trackEnded: prioridad absoluta a la cola ─────────────────────────────────
async function trackEnded() {
  try {
    const res   = await fetch(`/api/rooms/${roomId}/queue`);
    const data  = await res.json();
    const state = data.state;
    const nextInQueue = (data.queue || []).find(i => i.status === 'pending');

    if (nextInQueue) {
      pendingStation = null;
      const advRes  = await fetch(`/api/rooms/${roomId}/queue/next`, { method: 'POST' });
      const advData = await advRes.json();
      if (advData.item) {
        currentMode = 'queue';
        playItem(advData.item);
        return;
      }
    }

    if (pendingStation) {
      const ps = pendingStation;
      pendingStation = null;
      startStation(ps.stationId, ps.videos);
      return;
    }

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
  playItem(stationVideos[stationIdx++]);
}

// ─── UI ───────────────────────────────────────────────────────────────────────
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
}
function hidePause() {
  document.getElementById('pause-overlay').classList.add('hidden');
  if (ytReady && ytPlayer) try { ytPlayer.playVideo(); } catch {}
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
  socket.on('queue:updated', ({ action }) => {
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
