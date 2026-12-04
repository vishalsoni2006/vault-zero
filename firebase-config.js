/**
 * Vault Zero — Firebase Realtime Database Configuration
 *
 * Option A (Client-side): Paste your Firebase Realtime Database URL below, e.g.:
 *   databaseURL: 'https://your-project-id-default-rtdb.firebaseio.com'
 *
 * Option B (Vercel Environment Variables - Recommended for production):
 *   Set FIREBASE_DATABASE_URL (and optional FIREBASE_DB_AUTH) in Vercel Settings.
 *   Leave databaseURL empty below and the game will route automatically via /api/leaderboard.
 */
window.VAULT_FIREBASE_CONFIG = {
  databaseURL: 'https://vault0-6bc43-default-rtdb.firebaseio.com',
  leaderboardPath: 'vaultZero/teams',
  eventStatePath: 'vaultZero/eventEnded'
};
