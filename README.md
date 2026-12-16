# Planning Calendar

A shared planning and scheduling app for **Kanik Singh (Manager-Admin)** and **Deepa (EA)**.
Both sides plan both ways — either person can schedule for themselves, for the other, or
for both together. Every plan can carry a **typed note**, a **voice note recorded in the
app**, and **attachments in any format** (photo, PDF, Excel, Word, zip — anything).

It installs on a phone, tablet and desktop like a normal app (home-screen icon, no browser
bars) and **updates itself** — no reinstall, no store.

---

## Already built for you

- Whole app in `index.html` + `app.js` — UI, calendar, recorder, uploads
- `backend/Code.gs` — Apps Script backend: Google Sheet is the database, a Drive folder
  holds the attachments. It creates both by itself on first run.
- Service worker, manifest and icons — installable and auto-updating out of the box
- Two logins, Kanik and Deepa, PIN-based, each able to plan for the other

## Step 1 — Backend (10 minutes)

1. **script.google.com → New project**, name it `Kanik-Deepa Calendar`.
2. Delete the sample code, paste all of `backend/Code.gs`.
3. **Change the PINs** at the top — they decide who gets in:
   ```js
   var USERS = [
     { username: 'kanik', pin: '1234', name: 'Kanik Singh', role: 'Manager - Admin' },
     { username: 'deepa', pin: '5678', name: 'Deepa',     role: 'Executive Assistant' }
   ];
   ```
   Use 6 digits, not 4. The hosting repo is public, so the only thing standing between the
   outside world and the calendar is the PIN.
4. **Run → setup** once, approve the permissions. It creates the Sheet and the Drive folder
   and prints their links in the log.
5. **Deploy → New deployment → Web app** — Execute as **Me**, Who has access **Anyone** —
   then copy the **`/exec`** URL.

> Later code changes: **Deploy → Manage deployments → pencil → Version: New version → Deploy.**
> That keeps the same URL. A *new* deployment gives a new URL and every device has to be re-pointed.

## Step 2 — Finish hosting (GitHub Pages)

1. Create a **public** repo named `planning-calendar` in `mis2ibaadatenterprises`.
2. Upload every file in this folder to the repo root — **except the `backend/` folder**,
   which holds the PINs and belongs only in Apps Script.
3. **Settings → Pages → Source: Deploy from a branch → `main` / `(root)` → Save.**
4. Wait ~1 minute. The URL is:

   **`https://mis2ibaadatenterprises.github.io/planning-calendar/`**

5. Open it, paste the `/exec` URL into **Backend URL** on the login screen, tap **Connect**.
   Asked once per device, then it is remembered. (Or hardcode it in `config.js` before
   uploading and nobody is ever asked.)

## Step 3 — The links to send out

Same URL on all three, it just installs differently:

| Platform | What to send | How it installs |
|---|---|---|
| **Android** | the Pages URL | Chrome → ⋮ → **Install app** |
| **Windows** | the Pages URL | Edge or Chrome → install icon in the address bar → own window + Start Menu |
| **iPhone / iPad** | the Pages URL | **Safari only** → Share → **Add to Home Screen** |

Apple does not allow sideloading, so the Home Screen install *is* the iPhone app — full
screen, own icon, and voice notes record fine in Safari 16.4 and newer.

## Step 4 — Real `.apk` for Android

The app is already a valid installable PWA, so wrapping is mechanical:

1. Go to <https://www.pwabuilder.com>, paste `https://mis2ibaadatenterprises.github.io/planning-calendar/`.
2. **Package for stores → Android → Download package.**
3. Inside is a signed `.apk` / `.aab` plus `signing.keystore` — **keep that keystore file
   forever**; every future update must be signed with the same one.
4. Put the `.apk` in a public `planning-calendar-releases` repo under **Releases**, exactly like
   the DSO and Outstanding apps. The link you circulate is then:

   `https://github.com/mis2ibaadatenterprises/planning-calendar-releases/releases/latest`

The wrapper is a Trusted Web Activity — it loads the hosted URL, so **the app keeps
auto-updating without a new APK**. You only rebuild it if the icon, name or permissions change.

> When PWABuilder asks about permissions, allow **Microphone** — that is what the voice
> notes need.

## How auto-update works

Two layers, both already wired:

1. **Service worker** (`sw.js`) — app code is fetched network-first, so a new push to the
   repo is live on the next open. If a new build arrives while the app is open, an
   **"A new version is ready — Update now"** bar appears.
2. **APK version notice** — the app reads `version.json`:
   ```json
   { "web": "1.0.0", "apk": "1.0.0", "apkUrl": "https://github.com/…/releases/latest" }
   ```
   If `apk` differs from the version installed, phones running the APK show an update bar
   linking to the download. Phones running the PWA ignore it — they are already current.

**To release:** bump `SHELL` in `sw.js`, bump `web` in `version.json`, push. For a new APK,
rebuild on PWABuilder and bump `apk` too.

## Day to day

- **+** adds a plan. **Kanik Singh / Deepa / Both** decides whose it is — either can set the other's.
- Colour bar and month dots: orange = Kanik Singh, blue = Deepa, purple = both.
- Chips filter the month: All / Kanik Singh / Deepa / Together / Open only.
- **☰** switches to the 14-day agenda plus a log of who changed what and when.
- Tap a plan to edit; status runs Planned → Confirmed → Done / Cancelled.
- Mic button records, tap again to stop, it uploads on save and plays back in the card.
- Works offline — plans queue on the phone and sync on reconnect. The dot beside the
  header turns red when offline, amber while syncing.

## Files

| File | What it is |
|---|---|
| `index.html` | Screens and styling |
| `app.js` | The whole app logic — calendar, editor, recorder, uploads, sync |
| `config.js` | Backend URL and poll interval (the only file you normally edit) |
| `sw.js` | Service worker: offline shell + auto-update |
| `manifest.webmanifest` | Makes it installable |
| `404.html` | Copy of `index.html` so deep links resolve on Pages |
| `version.json` | Drives the APK update bar |
| `icon-*.png` | App icons |
| `backend/Code.gs` | Apps Script backend — **do not upload to the public repo** |
| `optional-native-wrapper/` | Gradle WebView project, if you ever want to build the APK yourself instead of PWABuilder — **not for the repo root** |

## Data shape

```
Sheet "Kanik-Deepa Calendar — Database"
  Events   id, title, forWhom, date, startTime, endTime, allDay, category, priority,
           location, withWhom, notes, attachments(JSON), status, reminderMins,
           createdBy, createdAt, updatedBy, updatedAt, deleted
  Log      timestamp, user, action, eventId, detail

Drive "Kanik-Deepa Calendar — Attachments"
  2026-12/ , 2027-01/ …   one subfolder per month
```

## Optional — 7am agenda email

In `Code.gs` set `AGENDA_MAIL_TO` to both addresses, then Apps Script →
**Triggers → Add trigger → `sendDailyAgenda` → Time-driven → Day timer → 7–8am.**

## Notes and limits

- Attachments are capped at 25 MB each in the app; raise it in `app.js` if needed.
- Voice notes stop at 5 minutes, which keeps the files small.
- Drive files are set to *anyone with the link can view*, so attachments open from the app
  without a second sign-in. Don't attach anything you wouldn't want link-shared.
- The Sheet is a normal sheet — filter and pivot it like your other MIS sheets.
