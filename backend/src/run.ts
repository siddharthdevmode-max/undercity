// ============================================================
// RUNTIME BOOTSTRAP — UNDERCITY
// ============================================================
// TRUE startup entrypoint.
//
// WHY THIS FILE EXISTS:
//   Static imports are hoisted, so dotenv/config + validateEnv()
//   inside server.ts cannot actually run before other imports.
//   That causes config to read process.env too early.
//
// ORDER GUARANTEE:
//   1. Load .env
//   2. Validate env
//   3. Import server.ts (which imports config safely)
// ============================================================

import * as dotenv from "dotenv";
import * as path   from "path";

// Load .env before any app module is imported
dotenv.config({ path: path.resolve(__dirname, "../.env") });

async function run(): Promise<void> {
  try {
    const { validateEnv } = await import("./utils/envValidator");
    validateEnv();

    // Import server only AFTER env is loaded and validated
    await import("./server");
  } catch (err) {
    // Cannot rely on logger here — logger depends on config
    // eslint-disable-next-line no-console
    console.error(
      "[Run] Fatal bootstrap error:",
      err instanceof Error ? err.stack ?? err.message : String(err)
    );
    process.exit(1);
  }
}

void run();
