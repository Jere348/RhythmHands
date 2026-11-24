# Canciones de RythimHands

## Formato de charts

Cada archivo de chart (`easy.json`, `normal.json`, `hard.json`, etc.) es un documento JSON con una única propiedad `"notes"` ordenada por `beat` y luego por `lane`:

```json
{
  "notes": [
    [beat, lane, type]
  ]
}
```

- **`beat`** (`number`): Múltiplo de `0.5`, con `beat >= 4` (`beat 0` corresponde al `offset` de la canción; el tiempo en segundos se calcula como `offset + beat * 60 / bpm`).
- **`lane`** (`0..3`): Columna de izquierda a derecha. Los carriles `0` y `1` corresponden a la **mano izquierda** y los carriles `2` y `3` a la **mano derecha**.
- **`type`** (`"fist" | "open" | "peace"`):
  - `"fist"`: Cerrar el puño y bajar la mano rápidamente en ese carril (acentos fuertes).
  - `"open"`: Palma abierta bajando la mano rápidamente en ese carril (notas ligeras o pasajes legato).
  - `"peace"`: Dos dedos arriba (señal de paz) subiendo la mano rápidamente. El motor genera automáticamente una bomba en el mismo carril en `beat + bombGap` (definido en `song.json`, por defecto `1`), y golpear la nota `"peace"` destruye la bomba.

### Reglas de validación

1. **R1 (Formato y orden)**: `beat` múltiplo de `0.5` y `>= 4`, `lane` entero entre `0` y `3`, `type` válido y arreglo ordenado ascendentemente por `beat` y `lane`.
2. **R2 (Una nota por mano a la vez)**: No puede haber dos notas en el mismo `beat` para la misma mano (máximo 2 notas simultáneas: una en carriles `0..1` y otra en carriles `2..3`).
3. **R3 (Espaciado por mano)**: La separación entre notas consecutivas de la misma mano debe ser `>= 1` beat (`>= 2` beats en dificultad `easy`).
4. **R4 (Espaciado con `peace`)**: Si cualquiera de dos notas consecutivas en la misma mano es `"peace"`, la separación debe ser `>= 1.5` beats (`>= 3` beats en `easy`).
5. **R5 (Ventana de bomba despejada)**: Tras una nota `"peace"` en un carril, no puede haber otra nota en ese mismo carril dentro del intervalo `(beat, beat + bombGap + 0.5]`.
6. **R6 (Etiqueta de dificultad)**: El nombre de la dificultad proviene de la clave en el objeto `"charts"` de `song.json`.

### Cómo añadir una nueva canción

1. Crear el directorio `songs/<id>/` con:
   - `song.json` (metadatos: `title`, `artist`, `audio`, `bpm`, `offset`, `bombGap` y el mapa `charts`).
   - El archivo de audio (`audio.mp3` u otro nombre configurado en `song.json`).
   - Los archivos JSON de charts listados en `song.json`.
2. Añadir el `<id>` de la canción al arreglo en `songs/index.json`.
3. Ejecutar el validador para comprobar que todos los charts cumplan las reglas:
   ```bash
   node tools/validate-charts.mjs
   ```
