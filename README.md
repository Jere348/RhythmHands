# RhythmHands

Juego de ritmo en el navegador que se juega con las manos frente a la cámara (MediaPipe Hand Landmarker, 2 manos).

## Jugar

```bash
npm install
npm start
```

Ejecuta `npm install` una sola vez para descargar Electron y el modelo de manos (requiere conexión). Después, abre la aplicación con `npm start`; funciona completamente sin conexión. Permite el acceso a la cámara. Pulsa `F11` para alternar la pantalla completa.

- **Modo principal — Melodía 2 Dedos**: apunta tus dos dedos índices frente a la cámara. El ala izquierda (cian) sigue tu dedo izquierdo y el ala derecha (rosa) sigue tu dedo derecho de forma totalmente independiente. Sube el dedo para notas agudas y bájalo para notas graves siguiendo orbes y cintas melódicas. Teclado alternativo: `W/S` o `1–5` (dedo izquierdo) y `↑/↓` o `6–0` (dedo derecho).
- **Modo Clásico (4 carriles)** (seleccionable junto a la dificultad): ✊ puño + golpe abajo · ✋ mano abierta + golpe abajo · ✌️ dos dedos + golpe arriba para destruir 💣 bombas. Teclado: `1-4`, `Q W E R`, `A S D F`. `Esc` sale.
- En **Ajustes** puedes elegir la webcam del equipo, [conectar un celular por Wi-Fi](#cámara-wi-fi), fijar los FPS objetivo, usar el modo espejo y calibrar la latencia.
- Sin cámara: teclado `1-4` puño, `Q W E R` abierta, `A S D F` ✌️. `Esc` sale.

## Crear el ejecutable

```bash
npm run dist
```

Genera `dist/RhythmHands-*.AppImage` para Linux x64 y `dist/RhythmHands *.exe` para Windows x64 portable (sin instalación). Para generar solo Linux, usa `npm run dist:linux`.

En Linux, da permiso de ejecución con `chmod +x dist/RhythmHands-*.AppImage` y abre el AppImage con doble clic. En Windows, abre el `.exe` con doble clic.

En el primer inicio aparece una carpeta `songs` junto al ejecutable: ahí van las canciones y mods nuevos. Conserva esa carpeta al actualizar el ejecutable. Si la ubicación no permite escribir, se usa la carpeta `songs` de los datos de usuario de la aplicación; la ruta se muestra en el registro de inicio.

## Cámara Wi-Fi

1. Conecta la computadora y el Android o iPhone a la misma red Wi-Fi. En **Ajustes**, abre **Conectar celular por Wi-Fi**. Los ejecutables de Linux y Windows incluyen la dirección del servicio compartido.
2. Escanea el QR con el celular, abre el enlace en Safari o Chrome y toca **Activar cámara**. Coloca el celular en horizontal, encuadra ambas manos y mantén la página abierta.
3. Comprueba los **FPS video** que decodifica la computadora y los **FPS manos** que procesa el juego. El modo **Máximo disponible** intenta capturar hasta 120 FPS con un objetivo de 720p. La cámara, el navegador, la red y el rendimiento de la computadora determinan el resultado. Si la señal es irregular, prueba con **60 FPS**.

### Servicio de cámara en Cloudflare

El servicio compartido vive en [Cámara de RhythmHands](https://rhythmhands-camera.rhythmhands.workers.dev). Workers sirve la página HTTPS y D1 conserva temporalmente los mensajes de emparejamiento. El video va por WebRTC entre el celular y la computadora. Para distribuir el juego con otro servicio, define `VITE_PHONE_CAMERA_URL` con su URL base HTTPS al compilar Vite.

El código y la configuración de Wrangler están en `phone-camera/hosted`. Desde la raíz del repositorio, con una cuenta de Cloudflare autorizada, publica las actualizaciones con:

```bash
node phone-camera/hosted/build.mjs dist/phone-camera/index.js
npx --yes wrangler@4.169.0 d1 migrations apply DB --remote --config phone-camera/hosted/wrangler.jsonc
npx --yes wrangler@4.169.0 deploy --config phone-camera/hosted/wrangler.jsonc
```

### Servicio local de cámara

RhythmHands necesita un origen HTTPS con un certificado que el celular reconozca para servir la página de cámara y abrir el WebSocket de emparejamiento. Para una prueba, ejecuta en dos terminales:

```bash
npm run phone:serve
cloudflared tunnel --url http://127.0.0.1:8787
```

Introduce en Ajustes la URL HTTPS temporal que imprima [Cloudflare Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/). También puedes publicar `npm run phone:serve` tras tu propio proxy HTTPS con soporte para WebSocket en `/signal`, o configurar `PHONE_CAMERA_TLS_CERT` y `PHONE_CAMERA_TLS_KEY` con las rutas de los archivos PEM para que el servicio atienda HTTPS directamente. `PHONE_CAMERA_HOST` y `PHONE_CAMERA_PORT` controlan la dirección de escucha.

Para redes con aislamiento entre clientes, el operador del servidor Node puede configurar servidores STUN o TURN con `PHONE_CAMERA_ICE_SERVERS` como una lista JSON de objetos `RTCIceServer`.

## Audio

El juego incluye **Massive** (VTEMO) y **Don't Fight It** (Wavedash, wylie hopkins) con su audio. Para un mod, coloca el archivo de audio en la carpeta de su canción. Los audios de mods locales se excluyen de Git por defecto.

## Añadir canciones (mods)

Ver [songs/README.md](songs/README.md). Resumen: carpeta `songs/<id>/` con `song.json`, audio y charts; añade `<id>` a `songs/index.json`; valida con `node tools/validate-charts.mjs`.

## Pruebas

```bash
npm test
```
