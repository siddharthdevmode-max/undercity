
import * as dotenv from "dotenv";
import * as path   from "path";

dotenv.config({ path: path.resolve(__dirname, "../.env") });

async function run(): Promise<void> {
  try {
    const { validateEnv } = await import("./utils/envValidator");
    validateEnv();

    await import("./server");
  } catch (err) {
    console.error(
      "[Run] Fatal bootstrap error:",
      err instanceof Error ? err.stack ?? err.message : String(err)
    );
    process.exit(1);
  }
}

void run();
