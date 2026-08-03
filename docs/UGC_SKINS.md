# UGC Skins — Moderation & Legal Runbook

You accepted the moderation and Play-policy work. This is what that concretely
means, and what the schema does and does not do for you.

---

## What the schema guarantees

**Nothing renders on a stranger's device until you approve it.** This is enforced
in the database, not in app code, so no client bug and no forgotten `WHERE`
clause in a future query can leak an unreviewed image.

| Guarantee | Mechanism |
|---|---|
| Pending/rejected skins invisible to others | RLS: `SELECT` requires `review_state='approved'`, plus an author-only policy |
| No client can publish | `approve_skin()` is `service_role` **only** — there is no client path at all |
| No client can self-entitle | `player_entitlements` has RLS + write grants revoked; only `purchase_skin()` writes |
| Price cannot be forged | `purchase_skin()` reads `price_tokens` from the table; the client never sends a price |
| Pulled art stops rendering everywhere | `reject_skin()` also NULLs the selection on every world using it |
| Queue cannot be flooded | max 5 pending submissions per author |
| Authors can preview privately | An unapproved skin is selectable **only** by its author, on a world they own |

The author gets an entitlement immediately on submit (`source='author'`) so they
can preview — but that does **not** make it selectable by anyone else.

---

## What the schema does NOT do — your responsibility

1. **Image content review.** There is no automated scanning. Every pending
   submission needs a human look before `approve_skin()`. Consider Cloud Vision
   SafeSearch as a pre-filter, but do not treat it as sufficient.
2. **IP verification.** Users uploading brand logos they do not own is the
   default outcome, not the edge case. Approval is where that is caught.
3. **Play Data Safety declaration** must state that the app collects
   user-generated content and images.
4. **Privacy policy.** `PRODUCT_DECISIONS.md` §4 already flags that
   https://www.onyxmoon.fun/privacy does not cover AdMob. It now also needs a
   UGC section.
5. **A reporting path for approved content.** Play policy expects users to be
   able to report content that got through review. Not yet built.
6. **Storage bucket policy.** The `asset_path` column records a Supabase Storage
   path; the bucket itself must be configured so unapproved assets are not
   publicly fetchable by URL. **The DB gate does not protect the bucket.**

> **The bucket is the one place the database cannot help you.** If the bucket is
> public, an unapproved asset is reachable by anyone who guesses or is told its
> URL, regardless of what RLS says about the `skins` row. Make it private and
> serve via signed URLs, or approval is cosmetic.

---

## Reviewing submissions

Needs `service_role` (REST) — no client path exists by design.

```bash
# Queue
curl -s "$URL/rest/v1/skins?review_state=eq.pending&select=id,key,surface,display_name,author_id,asset_path,created_at" \
  -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY"

# Approve, and set the price at the same time
curl -s -X POST "$URL/rest/v1/rpc/approve_skin" \
  -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"p_skin_id": 42, "p_price_tokens": 500, "p_license_note": "Brand X, contract 2026-08"}'

# Reject (also deselects it from every world using it)
curl -s -X POST "$URL/rest/v1/rpc/reject_skin" \
  -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" \
  -H 'Content-Type: application/json' -d '{"p_skin_id": 42}'
```

Rejected rows are **kept**, not deleted, so a resubmission of the same asset is
recognisable and there is an audit trail for an appeal.

---

## Brand / contracted skins

Use `license_note` to record the agreement, and set `price_tokens` per the deal.
The column is free text on purpose — it is a record for humans, not something
the app branches on.

Contracted skins are simply UGC with `author_id` set to the account you upload
them from, approved with a licence note. There is no separate mechanism, and
adding one would mean a second publish path to secure.

---

## Token prices (first-party seed)

Free defaults so a new player is never skinless:

| Tier | Tokens | Examples |
|---|---|---|
| Default | 0 | Classic Amber, Clear Glass, Stone Plinth, Dune at Dusk |
| Common | 200 | Cobalt Swirl, Salt Flats |
| Rare | 500 | Molten Core, Smoked Quartz, Obsidian Plinth |
| Premium | 1000 | Galaxy Shard |

Calibration against the ad economy: 10 tokens/view, 5 views/day = **50
tokens/day**. So a Common is 4 days of ads, a Rare 10 days, a Premium 20. That
is deliberately slow enough that IAP is attractive without making the free path
feel pointless. `BACKLOG.md` listed skin prices as the open question blocking
reward calibration — this is a starting point, not a final answer, and it is one
`approve_skin()` call to change any of them.

---

## Surfaces

`marble`, `glass`, `pedestal`, `desert` — an ENUM, so a typo cannot create a
fifth surface that silently renders nowhere. Selection lives on **`worlds`**, not
`vessels`: a world is the stable lineage and vessels are per-level rows, so
putting skins on vessels would reset the look every level.

`worlds.skin_*` are deliberately **not** foreign keys. A skin pulled for
moderation must degrade to the default, not break the world row or cascade-delete
it.
