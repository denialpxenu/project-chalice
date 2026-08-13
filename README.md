# Marble Universe

3D cooperative-multiplayer marble physics game (working repo name: `project-chalice`).
Spun out from Project Marbles to explore:
- Off-axis rotatable 3D camera (`three` + `@react-three/fiber` + `expo-gl`)
- Procedurally scaling vessels (each level grows; high levels demand cooperation)
- Fill-to-advance progression
- Marble type system (normal / multiplier / exploder / eraser)
- Real-time shared sessions via Supabase Realtime

**Status:** Version 1.1.0 is on Google Play internal testing. See `docs/MARBLE_UNIVERSE_SUMMARY.md` for the product summary and milestone timeline; `docs/NEW_APP_PUBLISHING.md` and `docs/POST_RELEASE_WRAPUP.md` define the release process.

## Run It

```bash
cd /home/andrew/Projects/project-chalice
npm run tunnel        # Expo tunnel on port 8082 (8081 is owned by project-marbles)
```

## Run Tests

```bash
npm test              # all jest suites
npm run typecheck     # tsc --noEmit
```

## Operating Rules

See `AGENTS.md`. Most important:
- **SDK 54 pinned.** Never `expo install <pkg>` — always `npm install <pkg> --legacy-peer-deps`, then `npx expo install --check`.
- Run from WSL native path `/home/andrew/Projects/project-chalice/`, never `/mnt/c/`.
- TDD: failing test before any non-trivial logic.
- Bump `OTA_TAG` in `app/index.tsx` for every `eas update` push so the in-app HUD shows which build is loaded.
