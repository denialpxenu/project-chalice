# Multiplayer Setup — Marbles Generations

The shared-vessel code ships in the APK, but the app **degrades to solo play**
until the database side exists. Three steps, ~5 minutes total.

Supabase project: `frtedkwjcdmlsukxstrv` (shared with Project Marbles).

---

## Step 1 — Apply the schema (required)

1. Open the [SQL Editor](https://supabase.com/dashboard/project/frtedkwjcdmlsukxstrv/sql/new).
2. Paste the entire contents of `supabase/migrations/0001_shared_vessel.sql`.
3. Click **Run**.

The migration is idempotent — re-running it is safe.

It creates:

| Object | Purpose |
|---|---|
| `vessels` | One row per level ("generation"). Server-authoritative `marble_count`. |
| `contributions` | Append-only log of who contributed what. |
| `contribute_marble(p_amount)` | The **only** write path. Atomic increment. |
| `current_vessel()` | Fetch/lazily-create the active generation. |
| `my_contribution(p_level)` | Caller's marble count for a level. |
| `required_for_level(p_level)` | SQL mirror of the TS growth curve. |

### Verify

```sql
SELECT * FROM vessels;                    -- expect level 1, required_count 20
SELECT * FROM contribute_marble(1);       -- expect marble_count 1
SELECT * FROM contribute_marble(5);       -- expect marble_count 6
```

Reset while testing:

```sql
TRUNCATE contributions, vessels RESTART IDENTITY;
INSERT INTO vessels (level, required_count) VALUES (1, required_for_level(1));
```

---

## Step 2 — Enable anonymous sign-ins (recommended)

Dashboard → **Authentication → Providers → Anonymous** → enable.

This attributes contributions to a stable per-device user so
`my_contribution()` and future leaderboards work.

**If you skip this:** the game still works. Contributions record with
`user_id = NULL` (the column is nullable by design) — you just lose attribution.

---

## Step 3 — Register credentials with EAS (for future builds)

The APK currently in flight already has these inlined from the local `.env`.
Register them on EAS so they survive on clean CI builds:

```bash
cd ~/Projects/project-chalice
eas env:create --name EXPO_PUBLIC_SUPABASE_URL      --value "<url>"      --environment preview,production --visibility plaintext
eas env:create --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value "<anon-key>" --environment preview,production --visibility plaintext
```

Values are in the local `.env` (gitignored). The anon key is public-by-design:
all writes go through `SECURITY DEFINER` RPCs and there is **no client
INSERT/UPDATE policy** on `vessels`, so a client cannot forge a fill count.

---

## How to test that it actually works

Needs two devices (or one device + the SQL editor).

1. Install the APK on device A, tap **DROP MARBLE** a few times.
2. In the SQL editor: `SELECT level, marble_count FROM vessels;` — the count
   should reflect A's taps.
3. Run `SELECT * FROM contribute_marble(10);` in the editor.
4. **Device A's counter should jump within ~1 second, with no interaction.**
   That is the realtime subscription proving the vessel is shared.

The HUD shows `shared vessel` under the drop button when connected, and
`N sent` when running solo/offline.

---

## Design notes

**Physics is deliberately not synced.** Syncing hundreds of rigid bodies at 60Hz
is infeasible on mobile and pointless here — marbles come to rest anyway. Only
the *count* is authoritative; each client spawns local marbles to represent
remote contributions. Everyone sees an identical-in-count vessel with no
determinism guarantees required.

**Realtime has no ordering guarantee.** `src/net/sync.ts` merges monotonically:
a late-arriving smaller count is ignored, or the vessel would appear to *drain*
as if other players were removing marbles.

**Reconcile is capped** at 120 spawns per call. Joining a level already thousands
of marbles deep would otherwise instantiate thousands of cannon-es bodies in one
frame and stall the JS thread.

**The SQL curve is duplicated** from `src/game/leveling.ts` so the server can
seed a generation with no client present. `tests/levelingParity.test.ts` asserts
the two agree across 200 levels — if you change one, that test fails until you
change the other.
