/**
 * modules/index.ts
 *
 * Module pattern available for future features.
 * Currently all routes/services live in /src/routes/ + /src/services/
 * and are mounted directly in app.ts.
 *
 * Convention for new features:
 *   1. Build full implementation in /modules/<feature>/
 *   2. Export from here
 *   3. Mount in app.ts
 *   4. Delete corresponding file from /routes/
 */

// No active modules — all routes use /routes/ + /services/ pattern
export {};
