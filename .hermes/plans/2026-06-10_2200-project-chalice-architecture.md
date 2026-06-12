# Project Chalice — Architecture Plan

**Working name:** project-chalice (rename later)
**Genesis:** Spun out from Project Marbles. New game, 3D-first, cooperative-multiplayer-first.
**Date:** 2026-06-10
**Status:** Phase 0 — scaffolding

## High-Level Concept

A cooperative tap-to-spawn physics game where players together fill procedurally-growing 3D vessels. Each level requires more marbles than the last; players unlock the next vessel by collectively filling the current one. Visual style is off-axis 3D with a rotatable camera. Marble variants alter spawn or destruction dynamics.

## Stack

| Concern | Choice | Why |
|---|---|---|
| Runtime | Expo SDK 54 + React Native 0.81 + React 19 | Same baseline as Project Marbles — known-good, phone's Expo Go is pinned to SDK 54 |
| Language | TypeScript 5.9 strict | Matches Project Marbles |
| 3D renderer | `three` + `@react-three/fiber` + `@react-three/drei` + `expo-gl` | Standard RN 3D stack. Drei provides `OrbitControls` for rotatable camera |
| Physics | `cannon-es` (with `@react-three/cannon` wrapper) | 3D rigid-body physics. Mature, deterministic, OTA-safe (pure JS) |
| State | Zustand | Tiny, no provider, plays well with R3F |
| Realtime | Supabase Realtime channels + Presence | Already in stack across user's projects, low-rate shared state is exactly the use case |
| Auth | Supabase Auth | Continuity with Marbles |
| Build/OTA | EAS Build + EAS Update | Standard Expo flow, same provider as Marbles |
| Tests | Jest + jest-expo + ts-jest | Same as Marbles |

**Decisions deferred until we hit them:**
- Audio engine (likely expo-av + procedural like Marbles)
- Monetization (later)
- Custom dev client vs Expo Go — we'll need a custom dev client to run `expo-gl` reliably for development. Expo Go *does* ship `expo-gl`, so initial iteration works in Expo Go; custom dev client when we need a native module Expo Go lacks.

## Project Goals

1. **3D off-axis rotatable view** of a chalice/vessel on a pedestal
2. **Procedural level scaling**: vessel radius/height grows each level by a deterministic curve
3. **Fill-to-advance**: bowl reaches target marble count → advance, not tap-to-next
4. **Cooperative multiplayer**: players in a shared session contribute to the same vessel
5. **Marble type system**: normal, multiplier (spawn 3 on impact), exploder (destroy nearby marbles), eraser (delete self + 1 contact)
6. **Camera**: free-rotate (orbit) around vessel, pinch-zoom

## Phased Implementation Roadmap

Each phase ends with passing tests, a commit, and (where applicable) a runtime check on device.

### Phase 0 — Foundation (this session)
- Scaffold Expo + TS + Jest project
- Install 3D + physics deps with `--legacy-peer-deps`
- Folder structure
- First failing test for procedural scaling formula
- Static 3D scene render: chalice mesh on a pedestal with orbit controls
- Git init + first commit + push to GitHub

### Phase 1 — Procedural Scaling Engine (TDD)
- `getLevelConfig(level: number)` returns `{ radius, height, requiredCount }`
- Pure functions, fully unit-tested before any visual integration
- Smooth growth curve (no jarring jumps), level 1 ≈ 20 marbles, level 10 ≈ ~150, level 100 ≈ ~4000

### Phase 2 — Physics + Marble Spawning
- `cannon-es` world with gravity + pedestal floor
- Chalice as compound static body (revolution of profile around Y axis)
- Tap-to-spawn drops a marble above the chalice opening
- Marble count via in-bowl detection (3D analog of `countInBowl`)

### Phase 3 — Marble Type System
- `MarbleKind = 'normal' | 'multiplier' | 'exploder' | 'eraser'`
- Type registry as plain data: spawn config, on-impact behaviour, lifetime
- Selector UI (single button cycles types initially)
- Visual differentiation (color + emissive material)

### Phase 4 — Fill Detection + Level Advance
- `isVesselFull(marbles, vesselConfig, requiredCount)` test-first
- Win screen, advance animation, vessel scales up to next config

### Phase 5 — Cooperative Multiplayer
- Supabase room model: `sessions` table, `session_id`, host, max players
- Realtime channel per session broadcasts spawn events
- Presence for player list
- Soft consistency — physics runs locally for each client, "marble dropped by X" event is the wire format
- Initially co-op: everyone contributes to same vessel, no PvP

### Phase 6 — Polish
- Free-rotate camera with smoothing
- Pinch-zoom limits
- Procedural audio (port pattern from Marbles)
- Skin system
- HUD: contributor list, fill progress

### Phase 7 — Release Pipeline
- EAS Update channels (development / preview / production)
- Version display in credits (OTA verification pattern from Marbles)
- Custom dev client APK for testing

## Folder Structure

```
project-chalice/
├── app/                       # expo-router screens
│   ├── _layout.tsx
│   └── index.tsx              # main game screen (R3F Canvas)
├── src/
│   ├── game/
│   │   ├── leveling.ts        # getLevelConfig, isVesselFull
│   │   ├── leveling.test.ts
│   │   ├── marbleTypes.ts     # MarbleKind registry
│   │   └── marbleTypes.test.ts
│   ├── physics/
│   │   ├── world.ts           # cannon-es world factory
│   │   ├── chalice.ts         # vessel body builder
│   │   └── world.test.ts
│   ├── render/
│   │   ├── ChaliceScene.tsx   # R3F Canvas root
│   │   ├── Chalice.tsx        # vessel mesh
│   │   ├── Marble.tsx
│   │   ├── Pedestal.tsx
│   │   └── Camera.tsx         # OrbitControls wrapper
│   ├── multiplayer/
│   │   ├── session.ts         # Supabase realtime channel mgmt
│   │   └── session.test.ts
│   ├── state/
│   │   └── store.ts           # Zustand
│   └── lib/
│       └── supabase.ts
├── tests/
├── assets/
├── .hermes/
│   └── plans/
├── app.json
├── eas.json
├── package.json
├── tsconfig.json
├── jest.config.js
├── AGENTS.md                  # operating notes for any future agent on this project
└── README.md
```

## Operating Rules (locked in)

1. **TDD enforced** — no feature ship without a failing test first
2. **Never `expo install <pkg>`** — always `npm install <pkg> --legacy-peer-deps`
3. **Run from `/home/andrew/Projects/project-chalice/`** (WSL native, not `/mnt/c/`)
4. **WSL dev server:** `npx expo start --tunnel --port 8082` (Marbles already owns 8081)
5. **Branch model:** trunk + feature branches; `main` always green
6. **OTA-first for JS-only changes;** APK rebuild for native module additions or app.json native changes
7. **Version in credits** — bump `OTA_TAG` constant each EAS Update push
8. **No `expo-gl` direct calls outside `src/render/`** — keep 3D layer isolated

## Open Questions (parked for later)

- Will rotatable camera + finger-tap-to-spawn create UX confusion? (Plan: dedicated "spawn" thumb-button instead of tap-on-canvas)
- How do exploder marbles propagate in multiplayer (deterministic seed vs. host authority)?
- Vessel growth — visual scaling or new mesh per level tier?

## Out of Scope (explicitly)

- Project Marbles continues independently. No code shared between projects yet — Chalice is a clean restart with lessons learned.
- No PvP for v1.
- No AR mode.
- No web target initially (3D + cannon-es works on web, but native ships first).
