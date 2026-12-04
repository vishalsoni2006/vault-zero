# Vault Zero — Game 03 Escape Room

Standalone 4-station deduction escape room designed to run as **Game 03** inside a multi-game event portal, store live team data in **Firebase Realtime Database**, and handle **500+ simultaneous participants** cleanly on **Vercel**.

## Files

- `detective-desk.html` — Game console, Team Check-In gate, and Paginated Live Leaderboard
- `detective-desk.css` — Physical brass/cast-iron styling
- `detective-desk.js` — Station locks, paid hints (`-50` / `-100`), `+100` clear rewards, finite attempts, surrender, Firebase sync, and 50-per-page leaderboard rendering
- `firebase-config.js` — Client Firebase Realtime Database URL config (optional if using Vercel env vars)
- `api/leaderboard.js` — Vercel Serverless Function proxying lock-free per-team `PUT` writes to Firebase RTDB and serving `GET` with 2-second Vercel Edge caching (`s-maxage=2, stale-while-revalidate=5`)
- `vercel.json` — Routes `/` and `/vault-zero` to `/detective-desk.html` without overriding `/api/*` cache rules

## Firebase Setup (Required for Multi-Device 500-Player Sync)

1. In the Firebase Console, create a **Realtime Database** (not Firestore—per-node REST `PUT` + Vercel Edge caching avoids WebSocket connection caps and read-quota spikes across 500 simultaneous players).
2. Connect Firebase using **either** method:
   - **Recommended (Vercel Environment Variables):** In Vercel Project Settings $\to$ **Environment Variables**, set:
     - `FIREBASE_DATABASE_URL` = `https://<your-project>-default-rtdb.firebaseio.com`
     - `FIREBASE_DB_AUTH` *(optional database secret / token if rules require auth)*
   - **Direct Client Config:** Paste your Realtime Database URL into `firebase-config.js` (`databaseURL`).
3. To end the event globally from your external Admin portal so waiting teams see official rank positions (`#1, #2...`), set `/vaultZero/eventEnded` to `true` in Firebase RTDB (or send `postMessage({ type: 'END_GAME_FOR_ALL' })` / set `localStorage.p0_vault_zero_event_ended = 'true'`).

## Deploying on Vercel

1. Import `vishalsoni2006/vault-zero` into Vercel (`Framework Preset: Other`, empty Build Command, Output Directory `.`).
2. Add `FIREBASE_DATABASE_URL` in Vercel Environment Variables.
3. Redeploy. Both `/` and `/detective-desk.html` serve Vault Zero directly, and `/api/leaderboard` handles shared leaderboard reads/writes.
