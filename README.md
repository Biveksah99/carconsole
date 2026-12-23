# DEMO:- https://carconsole.onrender.com/

# APEX GRID — Multiplayer Browser Racing Game

A realistic 3D multiplayer browser racing game inspired by modern console motorsport visuals and AirConsole's phone-as-controller experience. One laptop or desktop browser acts as the shared race broadcast display, and 2–6+ friends join directly from their smartphone browsers using a room code or scannable QR code—no app install required.

---

## Features

- **Real-Time Authoritative Multiplayer (3–7 Players)**
  - Node.js + Express + Socket.IO server managing rooms, unique 4-character codes, reconnection tokens, host transfer, rate-limited inputs, 60 Hz physics simulation, and ~25 Hz state snapshots.
  - Checkpoint-validated lap counting prevents cutting corners or reversing across the start/finish line.
  - Disconnected players safely coast and decelerate.
- **Phone-as-Controller (Landscape Optimized)**
  - Ultra-lightweight UI (no 3D scene rendered on phones).
  - Simultaneous multi-touch steering + gas/brake/handbrake + optional manual gear shifting.
  - **Touch Steering**: draggable virtual steering wheel (with spring return-to-center) or large L/R buttons.
  - **Motion Steering**: tilt-to-steer using `DeviceOrientationEvent` with iOS permission flow, calibration, sensitivity, deadzone, and low-pass smoothing.
  - Optional haptic vibration feedback and automatic reconnect overlay.
- **Realistic 3D Rendering (Three.js + WebGL)**
  - Physically based materials with metallic clearcoat automotive paint (`MeshPhysicalMaterial`) and procedural PMREM sky environment reflections.
  - **3 distinct sculpted sports cars**: **Stratos RS** (AWD Supercar), **Veloce GT-S** (Lightweight Coupe), and **Barracuda V8** (Muscle GT).
  - Working headlights, dynamic emissive brake lights, steering front wheels, rotating tires/alloy rims, brake calipers, racing number decals, and floating player labels.
  - **Solara Grand Prix Circuit**: closed spline circuit with elevation changes, banking, procedural asphalt (tire groove, cracks, edge lines), red/white curbs, gravel runoff, guardrails, grandstands, pit garages, instanced trees, distant hills, interactive 5-light start/finish countdown gantry, tire smoke, off-track dust, and collision sparks.
  - Cinematic shared camera system (`Broadcast`, `Pack Chase`, `Leader`, `Overview`) that smoothly frames all active cars.
- **Procedural Web Audio Engine**
  - Dynamic RPM-based engine synthesizer, gear shift blips, slip-based tire squeal, speed-based wind noise, collision thuds, countdown tones, and checkered flag fanfare.
- **Keyboard Test Mode & Time Trial**
  - Test or play solo directly on your laptop using `WASD` / `Arrow Keys`, `Space` (handbrake), `R` (reset to track), and `C` (switch camera angle).

---

## Project Structure

```
packages/
  shared/    # Shared TS types, car specs, Solara GP spline track, physics, validation
  server/    # Authoritative Express + Socket.IO server & RoomManager
  web/       # React + TypeScript + Vite + Three.js display & mobile controller UI
```

---

## Getting Started (Local Development)

**Prerequisites:** Node.js `>= 20` and `npm`.

```bash
# 1. Install all workspace dependencies
npm install

# 2. Build shared package
npm run build:shared

# 3. Start the authoritative multiplayer server (port 3001)
npm run dev:server

# 4. In a second terminal, start the Vite frontend dev server (port 5173)
npm run dev:web
```

- Open `http://localhost:5173` on your laptop/desktop.
- Click **Create Race** to open the lobby and generate a room code + QR code.
- Phones on the same Wi-Fi network scan the QR code (the server automatically detects your LAN IP via `/api/network-info` and avoids hardcoding `localhost`).

---

## Production Build & Single-Server Deployment

```bash
npm run build
npm start
```

The Express server automatically serves the built `packages/web/dist` frontend alongside Socket.IO on `PORT` (default `3001`).

### Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3001` | HTTP / WebSocket server port |
| `HOST` | `0.0.0.0` | Network interface bind address |
| `PUBLIC_URL` | *(auto LAN IP)* | Public HTTPS URL used in QR codes (e.g. `https://race.yourdomain.com`) |

### HTTPS & Mobile Motion Sensors

Modern mobile browsers (especially iOS Safari and Chrome) require a **secure context (HTTPS)** to expose `DeviceOrientationEvent` tilt sensors.

- On plain `http://` LAN Wi-Fi, **Touch Steering** (Virtual Wheel & L/R Buttons) works fully on all phones.
- For **Motion Tilt Steering**, deploy behind HTTPS (e.g., Render, Fly.io, Railway, Cloudflare Tunnel, or a reverse proxy like Caddy/Nginx with TLS) and set `PUBLIC_URL=https://your-domain`.

---

## Testing & Type Checking

```bash
# Run automated unit tests for shared physics, lap validation, and server rooms
npm test

# Typecheck all packages
npm run typecheck
```

---

## Limitations & Roadmap

- The current release uses high-detail procedural multi-part sports car geometry and procedural PBR canvas textures rather than external `.glb` photogrammetry assets so the app loads instantaneously with zero external CDN dependencies. The `buildSportsCarRig` interface in `packages/web/src/engine/carModel.ts` is isolated for easy upgrade to `.glb` models via `GLTFLoader`.
- Physics runs a custom fixed-timestep 2.5D vehicle dynamics model shared identically between Node.js and the browser (instead of WASM Rapier) for ultra-low server CPU overhead and deterministic client/server parity.
- Additional circuits can be added by appending entries to `TRACKS` in `packages/shared/src/track.ts`.
# carconsole
