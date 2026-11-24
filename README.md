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
- Menú **Ajustes**: **Tipo de cámara** (Webcam/USB del equipo o **Celular Android por cable USB** a 60–120+ FPS con selección de lente, rotación y espejo), **Velocidad visual** (solo cambia lo rápido que se ven caer las notas, no el tiempo), **Latencia** (ms que se restan a tus golpes; súbela si tus aciertos salen "tarde"), **Fuerza del golpe** (tamaño mínimo del golpe; bájala si no detecta tus golpes).
- Cámara de celular por cable USB: conecta un celular Android 12+ por cable USB con *Depuración USB* activada, acepta el permiso en la pantalla del celular y elige **Celular por cable** en Ajustes (requiere `adb` instalado en el sistema; usa automáticamente 60 FPS o alta velocidad 120+ FPS si el lente lo permite, e incluye opción de **linterna trasera automática**).
- Sin cámara: teclado `1-4` puño, `Q W E R` abierta, `A S D F` ✌️. `Esc` sale.

## Crear el ejecutable

```bash
npm run dist
```

Genera `dist/RhythmHands-*.AppImage` para Linux x64 y `dist/RhythmHands *.exe` para Windows x64 portable (sin instalación). Para generar solo Linux, usa `npm run dist:linux`.

En Linux, da permiso de ejecución con `chmod +x dist/RhythmHands-*.AppImage` y abre el AppImage con doble clic. En Windows, abre el `.exe` con doble clic.

En el primer inicio aparece una carpeta `songs` junto al ejecutable: ahí van las canciones y mods nuevos. Conserva esa carpeta al actualizar el ejecutable. Si la ubicación no permite escribir, se usa la carpeta `songs` de los datos de usuario de la aplicación; la ruta se muestra en el registro de inicio.

## Audio

El audio no se sube a git (`.gitignore`). Va en `songs/beethoven-virus/audio.mp3`; si falta, suena un metrónomo.
El chart está sincronizado con la versión "Beethoven Virus - Extended" de YouTube recortada a una vuelta (los primeros 109,5 s):
156 BPM, primer beat en 0,354 s. Si usas otra versión, ajusta `"bpm"` y `"offset"` (segundos) en `songs/beethoven-virus/song.json`.

## Añadir canciones (mods)

Ver [songs/README.md](songs/README.md). Resumen: carpeta `songs/<id>/` con `song.json`, audio y charts; añade `<id>` a `songs/index.json`; valida con `node tools/validate-charts.mjs`.

## Pruebas

```bash
node tools/test-gestures.mjs && node tools/test-chart.mjs && node tools/validate-charts.mjs
```
