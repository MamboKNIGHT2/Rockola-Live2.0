require('dotenv').config();
const express   = require('express');
const http      = require('http');
const { Server } = require('socket.io');
const path      = require('path');
const cors      = require('cors');

const app    = express();
const server = http.createServer(app);
const io     = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

// ─── Middlewares ──────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json());

// Exponer io a las rutas
app.set('io', io);

// ─── Servir videos descargados ────────────────────────────────────────────────
const downloadsPath = path.join(__dirname, '../downloads');
app.use('/videos', express.static(downloadsPath));

// ─── Rutas API (ANTES del static para evitar conflictos) ─────────────────────
try {
  app.use('/api/auth',                  require('./routes/auth'));
  app.use('/api/rooms',                 require('./routes/rooms'));
  app.use('/api/rooms/:roomId/apikeys', require('./routes/apikeys'));
  app.use('/api/rooms/:roomId/queue',   require('./routes/queue'));
  app.use('/api/stations',              require('./routes/stations'));
  app.use('/api/videos',                require('./routes/videos'));
  console.log('✅ Todas las rutas cargadas correctamente');
} catch (err) {
  console.error('❌ Error cargando rutas:', err);
  process.exit(1);
}

// ─── Archivos estáticos ───────────────────────────────────────────────────────
app.use(express.static(path.join(__dirname, '../public')));

// ─── Rutas de páginas (SPA-like) ──────────────────────────────────────────────
app.get('/sala/:code',    (req, res) => res.sendFile(path.join(__dirname, '../public/index.html')));
app.get('/screen/:code',  (req, res) => res.sendFile(path.join(__dirname, '../public/screen.html')));
app.get('/operador',      (req, res) => res.sendFile(path.join(__dirname, '../public/operator.html')));
app.get('/admin',         (req, res) => res.sendFile(path.join(__dirname, '../public/admin.html')));
app.get('/login',         (req, res) => res.sendFile(path.join(__dirname, '../public/login.html')));

// ─── Socket.io ────────────────────────────────────────────────────────────────
io.on('connection', (socket) => {
  // Cliente se une a una sala
  socket.on('join:room', (roomId) => {
    socket.join(`room:${roomId}`);
  });

  // Cliente sale de sala
  socket.on('leave:room', (roomId) => {
    socket.leave(`room:${roomId}`);
  });

  socket.on('disconnect', () => {});
});

// ─── Iniciar servidor ─────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🎸 Rockola corriendo en http://localhost:${PORT}`);
  console.log(`   Operador: http://localhost:${PORT}/operador`);
  console.log(`   Login:    http://localhost:${PORT}/login`);
});
