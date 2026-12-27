# OIST RACERS

> **Race Together. Rule the Streets.**

A browser-based 3D open-world racing game built with **React, TypeScript, Vite, Three.js, and React Three Fiber**, inspired by the open-world festival spirit of *Forza Horizon* and the high-energy arcade style of *Asphalt 9*.

---

## Development Progress

- [x] **Architecture & Roadmap** — Modular `shared/` + `client/` monorepo designed for future Rapier physics, multi-map streaming, Supabase progression, and Socket.IO multiplayer.
- [x] **Phase 2 (Frontend & AAA User Interface)** — Complete dark-neon UI featuring Main Menu, interactive 3D Garage & Live Customization, Game Modes (Solo Racing, Multiplayer Preview, Time Trial, Drift Challenge, Drag Racing), Events, Leaderboards, Settings (with live Web Audio synth & graphics quality controls).
- [x] **Phase 3 (Playable 3D Racing Environment)** — Complete **OIST Harbor Bay Circuit**: 4-lane asphalt road with procedural markings & apex curbs, instanced barriers/reflectors, streetlights, skyline towers, coastal trees, 360° mountain backdrop, illuminated Start/Finish gantry, and 8 checkpoint gates.
- [x] **Phase 4 (Rapier Physics Vehicle Driving System)** — 4-wheel raycast suspension + Rapier rigid-body momentum, steering, acceleration, braking, reverse, tire friction, handbrake drifting, nitro boost + exhaust flames, stunt ramp & dynamic pylon collisions, Chase/Hood/Orbit cameras (`C`), and live HUD (Speed `km/h`, Gear, segmented RPM tachometer, Nitro meter, Minimap).
- [x] **Phase 5 (Complete Racing Gameplay System)** — Reusable mode engine for **Circuit Racing**, **Time Trial**, **Drift Challenge**, and **Drag Racing**, featuring `3-2-1-GO!` countdown, painted starting grid, anti-skip sequential checkpoints, best-lap persistence, pause/resume, restart (`R`), and race results with CR/XP rewards.
- [x] **Phase 6 (AI Racing Opponents & Multi-Track Circuits)** — 5 autonomous AI opponents using waypoint lookahead steering, curvature-based corner braking with brake lights, forward collision avoidance & overtaking, 3 difficulty levels (`Casual`, `Pro`, `Legend`), live 6-car standings, plus a 2nd complete playable circuit (**Neon Coastline Expressway**).
- [x] **Phase 7 (Online Multiplayer Racing)** — Server-authoritative Node.js + Socket.IO multiplayer (`server/`): private rooms with unique 6-character codes, 2–8 players, live lobby roster with car & ready/unready states, host-controlled track/mode/laps/start, 20Hz snapshot interpolation + dead-reckoning for remote cars, server-side anti-cheat checkpoint & finish validation, disconnect/reconnect recovery, and synchronized Race Results.
- [x] **Phase 8 (Vehicle Garage & Customization)** — Full 3D Custom Workshop: paint color picker & finishes, rims & rim colors, spoilers, stickers/decals, custom front/rear number plates, exhaust styles, neon underglow, 6-category performance upgrades (`Engine`, `Turbo`, `Acceleration`, `Handling`, `Suspension`, `Braking`) wired into live stats & Rapier physics, persistent saves, and CR unlock/purchase economy that blocks unaffordable purchases.
- [x] **Phase 9 (Player Accounts & Cloud Progression — Supabase)** — Supabase Auth (Login/Register/persistent sessions), unique usernames, profile management, XP & auto-leveling, wallet & transactions ledger, daily UTC login rewards, achievements, race history, lap records, friends crew, Global XP / Friends / Track leaderboards, strict Row Level Security (RLS), `SECURITY DEFINER` atomic RPCs, and server-verified `/api/race/complete` reward validation.
- [ ] **Phase 7–8 (Backend & Multiplayer)** — Supabase accounts/leaderboards and Node.js + Socket.IO real-time rooms.

---

## Prerequisites

- **Node.js** `v20+` (tested on `v24.20.0`)
- **npm** `v10+` (tested on `v11.19.0`)

---

## Local Setup & Running

1. **Install dependencies** from the project root:
   ```bash
   npm install
   ```

2. Configure environment variables before starting cloud or multiplayer features:
   - Use `.env.example` as the variable checklist for the server process or
     deployment provider (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PORT`,
     and `CLIENT_ORIGIN`).
   - Copy the `VITE_*` public values to `client/.env.local` for local Vite runs.
   - Never put `SUPABASE_SERVICE_ROLE_KEY` in a `VITE_*` variable or client file.

3. **Start the game and multiplayer server together**:
   ```bash
   npm run dev
   ```
   This starts the Node.js + Socket.IO server on `http://localhost:4000` and Vite on
   `http://localhost:5173` (or the next available port). The development CORS allowlist
   includes localhost ports 5173 and 5174. Open the Vite URL shown in the terminal.
   To run them separately, use `npm run dev:server` and `npm --workspace=client run dev`.

4. **Run unit tests**:
   ```bash
   npm test
   ```

5. **Build for production**:
   ```bash
   npm run build
   ```

6. **Run linter**:
   ```bash
   npm run lint
   ```

---

## Project Structure

```text
OIST RACERS/
├── package.json        # Root npm workspace scripts
├── .env.example        # Safe environment variable template
├── shared/             # Shared TypeScript types, vehicle catalog, map & mode metadata
└── client/             # React + Vite + Three.js / React Three Fiber frontend
    └── src/
        ├── state/      # Zustand stores (navigation, garage, customization, settings)
        ├── engine/     # Web Audio synth/SFX engine
        ├── components/ # 3D showroom canvas, procedural preview cars, shared UI pieces
        └── screens/    # MainMenu, Garage, GameModes, Events, Leaderboards, Settings, RacePreview
```

---

## Security Notes

- No API keys or secrets are stored in frontend code.
- `.env` and `.env.local` are ignored via `.gitignore`.
- The browser receives only the Supabase project URL and anon key. RLS policies
  and authenticated RPCs enforce user-level access; the service-role key is read
  only by the Node server from its runtime environment.
- Apply database migrations `001` through `008` in numeric order in Supabase.
  The client cannot write verified race history, lap records, wallet rewards, or
  friend relationship state directly.
- In production, configure `CLIENT_ORIGIN` as an exact comma-separated list of
  frontend origins and provide `SUPABASE_URL` plus `SUPABASE_SERVICE_ROLE_KEY`
  only to the server. Configure `VITE_MULTIPLAYER_URL` to the HTTPS/WSS server
  origin or same-origin reverse proxy before building the client.
