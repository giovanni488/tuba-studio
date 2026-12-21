# Tuba Studio

Aplicación web progresiva (PWA) pensada para **Safari en iPhone** que te permite tocar sonido realista de **tuba** usando un **teclado** o las **cuerdas de una guitarra**, grabar tus pistas en estéreo y guardarlas como archivo **`.wav`**.

## Funciones principales

- **Motor realista de tuba (Web Audio API)** con 3 timbres:
  - **Banda** (pegada brillante estilo banda / sousafón)
  - **Sinfónica** (profunda y cálida de orquesta)
  - **Suave** (redonda y melódica)
- **Controles de sonido:** brillo, ataque, reverberación de sala, vibrato, volumen, octava, notación (`Do Re Mi` / `C D E`) y sostén.
- **Dos interfaces multitáctiles:**
  - **Teclado** (1 o 2 octavas con deslizamiento / glissando)
  - **Cuerdas de guitarra** (6 cuerdas vibrantes en registro real de tuba `E1` o estándar `E2`, trastes `0–7` o `0–12`, guía de notas opcional y zona de rasgueo)
- **Grabación estéreo y archivo WAV:** graba directamente el audio sin necesidad de micrófono, guarda tus tomas en el dispositivo (IndexedDB), reprodúcelas, renómbralas y expórtalas como `.wav` (compatible con **Archivos**, AirDrop, WhatsApp, GarageBand, etc.).
- **Metrónomo independiente:** el clic solo suena para ti y **no** se incluye en la grabación.
- **Funciona sin conexión** gracias al Service Worker y manifest PWA.

## Cómo agregarla a tu iPhone

1. Abre la URL publicada (GitHub Pages) en **Safari** en tu iPhone.
2. Toca el botón **Compartir** (cuadrado con flecha hacia arriba).
3. Elige **Agregar a pantalla de inicio** y confirma tocando **Agregar**.
