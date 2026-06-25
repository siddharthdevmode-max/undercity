/**
 * modules/index.ts
 *
 * Only REAL module implementations are exported here.
 * Everything else lives in /src/routes/ + /src/services/
 * and is mounted directly in app.ts.
 *
 * Convention for new features:
 *   1. Build full implementation in /modules/<feature>/
 *   2. Export from here
 *   3. Mount in app.ts
 *   4. Delete corresponding stub from /routes/
 */
export { default as crimeRoutes } from "./crimes/crimeRoutes";
export { default as authRoutes }  from "./auth/authRoutes";
export { default as mfaRoutes }   from "./auth/mfaRoutes";
