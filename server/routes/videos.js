// videos.js — Rutas para descarga y streaming de videos locales
const express    = require('express');
const path       = require('path');
const fs         = require('fs');
const downloader = require('../downloader');
const { requireAdmin } = require('../auth');

const router = express.Router({ mergeParams: true });

// ─── GET /api/rooms/:roomId/queue/:itemId/prepare ─────────────────────────────
// El screen llama esto antes de reproducir — descarga si no existe
router.post('/rooms/:roomId/queue/:itemId/prepare', async (req, res) => {
  const { videoId } = req.body;
  if (!videoId) return res.status(400).json({ error: 'videoId requerido' });

  try {
    // Si ya está descargado, responder inmediatamente
    if (downloader.isDownloaded(videoId, 'queue')) {
      return res.json({ ready: true, url: downloader.getVideoUrl(videoId, 'queue') });
    }

    // Iniciar descarga en background y responder que está en progreso
    res.json({ ready: false, message: 'Descargando...' });

    // Descargar en background
    downloader.downloadQueueVideo(videoId).catch(err => {
      console.error('Error descargando video de cola:', err.message);
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── GET /api/videos/status/:videoId — verificar si está listo ───────────────
router.get('/status/:type/:videoId', (req, res) => {
  const { type, videoId } = req.params;
  const ready = downloader.isDownloaded(videoId, type);
  res.json({
    ready,
    url: ready ? downloader.getVideoUrl(videoId, type) : null,
  });
});

// ─── POST /api/videos/download — descargar video (admin/operador) ─────────────
// Para pre-descargar videos de estaciones
router.post('/download', requireAdmin, async (req, res) => {
  const { videoId, type } = req.body; // type: 'queue' | 'station'
  if (!videoId) return res.status(400).json({ error: 'videoId requerido' });

  try {
    if (type === 'station') {
      // Responder inmediatamente, descargar en background
      res.json({ ok: true, message: 'Descarga iniciada en background' });
      downloader.downloadStationVideo(videoId).catch(err => {
        console.error('Error pre-descargando video de estación:', err.message);
      });
    } else {
      const filePath = await downloader.downloadQueueVideo(videoId);
      res.json({ ok: true, url: downloader.getVideoUrl(videoId, 'queue') });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── DELETE /api/videos/queue/:videoId — borrar video de cola ────────────────
router.delete('/queue/:videoId', (req, res) => {
  downloader.deleteQueueVideo(req.params.videoId);
  res.json({ ok: true });
});

module.exports = router;
