-- ─── Rockola en Vivo — Schema MySQL 8.0 ─────────────────────────────────────
-- Ejecutar en MySQL Workbench antes de iniciar el servidor

CREATE DATABASE IF NOT EXISTS rockola CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE rockola;

-- ─── Salas ────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS rooms (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  code        VARCHAR(10)  NOT NULL UNIQUE,   -- código que escribe el cliente
  name        VARCHAR(100) NOT NULL,
  active      TINYINT(1)   NOT NULL DEFAULT 1, -- 0 = dado de baja
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- ─── Usuarios (operador global + admins por sala) ─────────────────────────────
CREATE TABLE IF NOT EXISTS users (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  username      VARCHAR(50)  NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role          ENUM('operator','admin') NOT NULL DEFAULT 'admin',
  room_id       INT NULL,                        -- NULL = operador global
  active        TINYINT(1) NOT NULL DEFAULT 1,
  created_at    DATETIME   NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE SET NULL
);

-- ─── API Keys de YouTube (por sala, rotación automática) ─────────────────────
CREATE TABLE IF NOT EXISTS api_keys (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  room_id     INT          NOT NULL,
  api_key     VARCHAR(100) NOT NULL,
  daily_used  INT          NOT NULL DEFAULT 0,
  last_reset  DATE         NOT NULL DEFAULT (CURDATE()),
  active      TINYINT(1)   NOT NULL DEFAULT 1,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
);

-- ─── Estaciones de música (GLOBALES, creadas por el operador) ────────────────
CREATE TABLE IF NOT EXISTS stations (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(100) NOT NULL,
  genre      VARCHAR(50)  NOT NULL,
  icon       VARCHAR(10)  NOT NULL DEFAULT '🎵',
  active     TINYINT(1)   NOT NULL DEFAULT 1,
  created_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ─── Videos de estaciones (GLOBALES) ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS station_videos (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  station_id  INT          NOT NULL,
  video_id    VARCHAR(20)  NOT NULL,   -- ID de YouTube
  title       VARCHAR(255) NOT NULL,
  thumbnail   VARCHAR(500) NOT NULL,
  added_by    INT          NULL,       -- user_id que lo agregó
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (station_id) REFERENCES stations(id) ON DELETE CASCADE,
  FOREIGN KEY (added_by)   REFERENCES users(id)    ON DELETE SET NULL
);

-- ─── Cola de canciones (por sala) ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS queue (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  room_id      INT          NOT NULL,
  video_id     VARCHAR(20)  NOT NULL,
  title        VARCHAR(255) NOT NULL,
  thumbnail    VARCHAR(500) NOT NULL,
  requested_by VARCHAR(50)  NULL,      -- nombre/apodo del cliente (opcional)
  status       ENUM('pending','playing','played','skipped') NOT NULL DEFAULT 'pending',
  position     INT          NOT NULL DEFAULT 0,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
);

-- ─── Estado de reproducción por sala ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS room_state (
  room_id         INT PRIMARY KEY,
  playback        ENUM('playing','paused') NOT NULL DEFAULT 'playing',
  current_queue_id INT NULL,
  active_station_id INT NULL,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (room_id)           REFERENCES rooms(id)    ON DELETE CASCADE,
  FOREIGN KEY (current_queue_id)  REFERENCES queue(id)    ON DELETE SET NULL,
  FOREIGN KEY (active_station_id) REFERENCES stations(id) ON DELETE SET NULL
);

-- ─── Operador por defecto (password: Admin1234!) ──────────────────────────────
-- bcrypt hash de 'Admin1234!' con salt 10
INSERT IGNORE INTO users (username, password_hash, role, room_id)
VALUES ('operador', '$2a$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'operator', NULL);
-- IMPORTANTE: cambia la contraseña después del primer login
