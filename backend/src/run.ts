/* eslint-disable no-console */
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";

function loadEnvironment(): string {
  const candidates = [
    path.resolve(process.cwd(), "backend/.env"),
    path.resolve(process.cwd(), ".env"),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      dotenv.config({ path: candidate });
      return candidate;
    }
  }

  dotenv.config();
  return "process environment";
}

async function run(): Promise<void> {
  const envSource = loadEnvironment();

  try {
    const { validateEnv } = await import("./utils/envValidator");
    validateEnv();

    console.info(`[Run] Environment loaded from: ${envSource}`);

    await import("./server");
  } catch (err) {
    console.error(
      "[Run] Fatal bootstrap error:",
      err instanceof Error ? (err.stack ?? err.message) : String(err),
    );
    process.exit(1);
  }
}

void run();
