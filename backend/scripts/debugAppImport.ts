import * as dotenv from "dotenv";
import * as path from "path";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

async function main() {
  console.log("debug: before app import");
  await import("../src/app");
  console.log("debug: app import ok");
  process.exit(0);
}

main().catch((err) => {
  console.error("debug: app import failed", err);
  process.exit(1);
});
