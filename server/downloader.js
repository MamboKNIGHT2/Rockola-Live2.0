// downloader.js — Sistema de descarga de videos con yt-dlp
const { spawn }  = require('child_process');
const path       = require('path');
const fs         = require('fs');
const db         = require('./db');

// ─── Configuración ────────────────────────────────────────────────────────────
// yt-dlp puede estar en el PATH o en una ruta específica
// Si lo pusiste en una carpeta específica, cambia esta variable:
const YTDLP_PATH = process.env.YTDLP_PATH || 'yt-dlp';
const FFMPEG_PATH = process.env.FFMPEG_PATH || 'ffmpeg';

const DOWNLOADS_DIR = path.join(__dirname, '../downloads');
const QUEUE_DIR     = path.join(DOWNLOADS_DIR, 'queue');
const STATION_DIR   = path.join(DOWNLOADS_DIR, 'stations');

// Crear carpetas si no existen
[DOWNLOADS_DIR, QUEUE_DIR, STATION_DIR].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// ─── Cola de descargas (evitar descargas simultáneas del mismo video) ─────────
const downloadingNow = new Set();

// ─── Descargar video ──────────────────────────────────────────────────────────
function downloadVideo(videoId, destDir) {
  return new Promise((resolve, reject) => {
    const outputPath = path.join(destDir, `${videoId}.mp4`);

    // Si ya existe, no descargar de nuevo
    if (fs.existsSync(outputPath)) {
      return resolve(outputPath);
    }

    // Si ya se está descargando, esperar
    if (downloadingNow.has(videoId)) {
      const interval = setInterval(() => {
        if (!downloadingNow.has(videoId)) {
          clearInterval(interval);
          if (fs.existsSync(outputPath)) resolve(outputPath);
          else reject(new Error('Descarga falló'));
        }
      }, 500);
      return;
    }

    downloadingNow.add(videoId);
    console.log(`⬇️  Descargando: ${videoId}`);

    const url  = `https://www.youtube.com/watch?v=${videoId}`;
    const args = [
      url,
      '--format', 'bestvideo[ext=mp4][height<=1080]+bestaudio[ext=m4a]/best[ext=mp4]/best',
      '--merge-output-format', 'mp4',
      '--ffmpeg-location', FFMPEG_PATH,
      '--output', outputPath,
      '--no-playlist',
      '--no-warnings',
      '--quiet',
    ];

    const proc = spawn(YTDLP_PATH, args);
    let stderr = '';

    proc.stderr.on('data', d => { stderr += d.toString(); });

    proc.on('close', code => {
      downloadingNow.delete(videoId);
      if (code === 0 && fs.existsSync(outputPath)) {
        console.log(`✅ Descargado: ${videoId}`);
        resolve(outputPath);
      } else {
        console.error(`❌ Error descargando ${videoId}:`, stderr);
        reject(new Error(`yt-dlp falló (código ${code}): ${stderr.slice(0, 200)}`));
      }
    });

    proc.on('error', err => {
      downloadingNow.delete(videoId);
      reject(new Error(`No se pudo ejecutar yt-dlp: ${err.message}. Verifica que está instalado.`));
    });
  });
}

// ─── API pública ──────────────────────────────────────────────────────────────

// Descargar video de cola (se borra después de reproducirse)
async function downloadQueueVideo(videoId) {
  return downloadVideo(videoId, QUEUE_DIR);
}

// Descargar video de estación (permanente)
async function downloadStationVideo(videoId) {
  return downloadVideo(videoId, STATION_DIR);
}

// Verificar si un video ya está descargado
function isDownloaded(videoId, type = 'queue') {
  const dir  = type === 'station' ? STATION_DIR : QUEUE_DIR;
  const file = path.join(dir, `${videoId}.mp4`);
  return fs.existsSync(file);
}

// Obtener ruta del archivo descargado
function getVideoPath(videoId, type = 'queue') {
  const dir = type === 'station' ? STATION_DIR : QUEUE_DIR;
  return path.join(dir, `${videoId}.mp4`);
}

// URL pública del video (para el frontend)
function getVideoUrl(videoId, type = 'queue') {
  return `/videos/${type}/${videoId}.mp4`;
}

// Borrar video de cola después de reproducirse
function deleteQueueVideo(videoId) {
  const file = path.join(QUEUE_DIR, `${videoId}.mp4`);
  if (fs.existsSync(file)) {
    fs.unlink(file, err => {
      if (!err) console.log(`🗑️  Borrado: ${videoId}`);
    });
  }
}

// Limpiar videos de cola viejos (más de 2 horas) — llamar periódicamente
function cleanOldQueueVideos() {
  const files = fs.readdirSync(QUEUE_DIR);
  const now   = Date.now();
  files.forEach(file => {
    const filePath = path.join(QUEUE_DIR, file);
    const stat     = fs.statSync(filePath);
    const ageHours = (now - stat.mtimeMs) / (1000 * 60 * 60);
    if (ageHours > 2) {
      fs.unlink(filePath, () => {});
    }
  });
}

// Limpiar cada hora
setInterval(cleanOldQueueVideos, 60 * 60 * 1000);

module.exports = {
  downloadQueueVideo,
  downloadStationVideo,
  isDownloaded,
  getVideoPath,
  getVideoUrl,
  deleteQueueVideo,
  QUEUE_DIR,
  STATION_DIR,
};
