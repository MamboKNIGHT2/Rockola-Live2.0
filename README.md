# 🎸 Rockola en Vivo

## Instalación

### 1. Base de datos
Abre MySQL Workbench y ejecuta el archivo `server/schema.sql` completo.

### 2. Configurar .env
Edita el archivo `.env` con tus datos de MySQL:
```
DB_PASSWORD=tu_contraseña_de_mysql
JWT_SECRET=cambia_esto_por_algo_aleatorio_largo
```

### 3. Instalar dependencias
Abre CMD en la carpeta `rockola/` y ejecuta:
```cmd
npm install
```

### 4. Iniciar el servidor
```cmd
npm start
```
O en modo desarrollo (reinicia automáticamente):
```cmd
npm run dev
```

## URLs

| Página | URL |
|--------|-----|
| Login operador/admin | http://localhost:3000/login |
| Panel operador | http://localhost:3000/operador |
| Panel admin | http://localhost:3000/admin |
| Cliente (sala) | http://localhost:3000/sala/CODIGO |
| Pantalla local | http://localhost:3000/screen/CODIGO |

## Credenciales por defecto
- **Usuario:** `operador`
- **Contraseña:** `password` ← CAMBIA ESTO después del primer login

> Nota: el hash en schema.sql corresponde a `password`. Cámbiala desde el panel una vez que entres.

## Flujo de uso

1. **Operador** entra a `/login` → crea salas → crea admins para cada sala
2. **Admin** entra a `/login` → agrega API keys de YouTube → crea estaciones → agrega videos
3. **Pantalla del local** abre `/screen/CODIGO` en TV
4. **Clientes** escanean QR o van a `/sala/CODIGO` → buscan y piden canciones

## Obtener API Key de YouTube
1. Ve a https://console.cloud.google.com
2. Crea un proyecto nuevo
3. Habilita "YouTube Data API v3"
4. Crea credenciales → API Key
5. Cópiala en el panel admin de la sala
