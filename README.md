# RhythmHands
Rhythm game using MediaPipe as player input via hard tracking.

## Play

```bash
npm install
npm run start
```

## Crear el ejecutable

```bash
npm run dist
```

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
