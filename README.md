# Vault Zero — Game 03 Escape Room

Standalone 4-station deduction escape room designed to run as **Game 03** inside a multi-game event portal and deploy cleanly as a static site on **Vercel**.

## Files

- `detective-desk.html` — Game UI and station views
- `detective-desk.css` — Physical brass/cast-iron styling
- `detective-desk.js` — Game state, sequential station locking, paid hints, failure/surrender handlers, and host portal bridge
- `vercel.json` — Static Vercel configuration routing `/` and `/vault-zero` to `/detective-desk.html`
- `.gitignore` — Excludes `.vercel`, `.DS_Store`, `.env*`, and logs

## Deploying on Vercel

1. Connect the GitHub repository (`vishalsoni2006/vault-zero`) in the Vercel dashboard.
2. Keep **Framework Preset** as `Other`, **Build Command** empty, and **Output Directory** as `.` (preconfigured via `vercel.json`).
3. Deploy — both `/` and `/detective-desk.html` will serve the game directly.

## Event Portal Integration (Game 03)

An external coordinator/admin portal can supply team data and control event state via any of these mechanisms:

- **URL Query Parameters:**
  `?teamId=T04&teamName=Cipher%20Squad&members=Aryan,Meera&points=500&activeGame=3&returnUrl=https://your-portal.vercel.app/`
- **Shared `localStorage` Keys (same origin):**
  - `p0_active_team`: JSON `{ teamId, teamName, members, points, returnUrl }`
  - `p0_active_game`: `'1'` or `'2'` places Game 03 in standby; `'3'` activates play
  - `p0_vault_zero_event_ended`: `'true'` unlocks official leaderboard positions on waiting screens
  - `p0_vault_zero_leaderboard`: stores team outcomes (`ESCAPED`, `FAILED`, `SURRENDERED`)
- **`postMessage` Events:**
  - Inbound: `INIT_TEAM`, `UNLOCK_GAME_3`, `SET_ACTIVE_GAME`, `END_GAME_FOR_ALL`
  - Outbound to `window.parent` / `window.opener`: `VAULT_PROGRESS`, `VAULT_FINISHED`
