# Play service-account key — step by step

Goal: produce `.secrets/play-service-account.json` so
`eas submit --platform android --profile production` can upload to Play without a
human in the loop.

Everything here needs your Google login, so it cannot be automated from the
agent side. Each step names exactly what to click and what the result should look
like, and §6 verifies the outcome from the CLI.

---

## 0. Prerequisites

| Requirement | Status |
|---|---|
| Play Console account | ✅ enrolled (personal; org conversion submitted 2026-07-31) |
| App record for `Marble Universe` (package `com.onyxmoon.marblesgenerations`) | ❓ create if absent — **step 1 depends on it** |
| Google Cloud project | created/linked during step 2 |

The **app record must exist first**. Play will not let you grant an account
permission on an app that has not been created.

---

## 1. Create the app record (skip if it exists)

Play Console → **All apps → Create app**.

- App name: `Marble Universe`
- Default language: English (United States)
- App or game: **Game**
- Free or paid: **Free**
- Declarations: developer programme policies + US export laws

The package name is **not** chosen here — it is fixed by the first upload, and
`app.json` already pins it to `com.onyxmoon.marblesgenerations`. It is
**permanent** once published; there is no rename.

---

## 2. Link a Google Cloud project

Play Console → **Setup → API access**.

Either accept the offer to create a new Cloud project, or link an existing one.
A fresh project dedicated to Play is cleaner: it keeps the release credential
away from anything else, so revoking it later cannot break unrelated services.

---

## 3. Create the service account

From the same **API access** page, follow the link into Google Cloud Console
(this ensures you land in the linked project — navigating manually risks creating
the account in the wrong one).

Cloud Console → **IAM & Admin → Service accounts → Create service account**.

- Name: `eas-play-publisher`
- Description: `EAS Submit uploads for Marble Universe`
- **Grant no Cloud IAM roles.** This is the step people over-grant. Publishing
  permission comes from Play Console (step 5), *not* from Cloud IAM. A Cloud
  role here would widen access to the Cloud project without helping the upload.

---

## 4. Create the JSON key

On the new service account → **Keys → Add key → Create new key → JSON → Create**.

The file downloads immediately and **cannot be re-downloaded**. Lose it and you
create a new key and delete the old one.

Move it into place (Windows Downloads → WSL):

```bash
cd ~/Projects/project-chalice
mkdir -p .secrets
mv /mnt/c/Users/acolo/Downloads/<downloaded-name>.json \
   .secrets/play-service-account.json
chmod 600 .secrets/play-service-account.json
```

**Verify it is ignored before any `git add`:**

```bash
git check-ignore -v .secrets/play-service-account.json
# must print: .gitignore:64:.secrets/   .secrets/play-service-account.json
# NO OUTPUT means NOT ignored — stop and fix .gitignore first
```

`git status` showing the file as untracked is *not* the same as ignored; the next
`git add -A` would commit it.

---

## 5. Grant it release permission in Play Console

Back to Play Console → **Users and permissions → Invite new users**.

- Email: the service account's address (`eas-play-publisher@<project>.iam.gserviceaccount.com`
  — it is the `client_email` field in the JSON)
- App permissions: add `Marble Universe`
- Role: **Release manager**, or the minimum set:
  - Releases: *create and edit*
  - Releases: *release to testing tracks*

`eas.json` targets `track: internal` with `releaseStatus: draft`, so
testing-track permission is sufficient — production-release permission is not
needed and should not be granted yet.

Permission propagation is not instant. Allow a few minutes before step 6.

---

## 6. Verify from the CLI

```bash
cd ~/Projects/project-chalice

# the file is valid JSON and is the right kind of key
node -e "const k=require('./.secrets/play-service-account.json');
console.log('type   ', k.type);
console.log('email  ', k.client_email);
console.log('project', k.project_id);
console.log('has key', !!k.private_key)"
# type must be 'service_account'
```

Then a real dry run — this authenticates against Play without uploading:

```bash
npx eas-cli@latest submit --platform android --profile production --dry-run
```

Failure modes and what they mean:

| Error | Cause |
|---|---|
| `The current user has insufficient permissions` | Step 5 not done, or still propagating |
| `Package not found` | App record does not exist (step 1) |
| `Invalid JWT / invalid_grant` | Clock skew, or the key was deleted in Cloud Console |
| `APK/AAB not found` | Expected on a dry run with no build — auth still succeeded |

---

## 7. The first release must be manual

**The Play Developer API cannot perform the first upload for a package.** Google
requires the initial AAB to go through the console by hand. `eas submit` will
fail on release #1 no matter how correct the credential is.

So:

```bash
npx eas-cli@latest build --platform android --profile production
# download the .aab, upload it manually via Play Console -> Internal testing
```

From release #2 onward:

```bash
npx eas-cli@latest submit --platform android --profile production
```

---

## 8. Preferred long-term: let EAS hold the key

```bash
npx eas-cli@latest credentials
# Android -> production -> Google Service Account -> Manage -> upload the JSON
```

This stores the credential server-side, so it is not sitting on the laptop, and
`serviceAccountKeyPath` in `eas.json` becomes unnecessary. Worth doing when the
LLC-owned Play account replaces the personal one — at that point the key is
reissued anyway, so there is no migration cost.

---

## Pitfalls

- **Do not grant Cloud IAM roles** to the service account. Publishing rights come
  from Play Console. Extra Cloud roles widen blast radius for no benefit.
- **The JSON key downloads exactly once.** No re-download.
- **`git check-ignore` before `git add -A`**, every time. Untracked ≠ ignored.
- **The app record must exist before permissions can be granted** — the two Play
  Console pages give unhelpful errors if done out of order.
- **First upload is manual.** Do not debug `eas submit` against a package with no
  prior release; it is a documented API restriction, not a misconfiguration.
- **Permissions take minutes to propagate.** An immediate
  `insufficient permissions` right after step 5 may just be timing — retry before
  changing anything.
- **The `client_email`, not your own address**, is what gets invited in step 5.
- Org conversion is pending on this account. If it completes between now and
  submission, **re-check that the service account survived** the transition —
  ownership changes can drop user grants.
