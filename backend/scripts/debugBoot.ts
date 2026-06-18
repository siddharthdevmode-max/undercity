import * as dotenv from "dotenv";
import * as path from "path";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

async function main() {
  console.log("debug: env loaded");

  const { config } = await import("../src/config");
  console.log("debug: config loaded", {
    env: config.nodeEnv,
    port: config.port,
    redis: `${config.redis.host}:${config.redis.port}`,
    db: config.databaseUrl.slice(0, 40) + "...",
  });

  const { testDatabaseConnection } = await import("../src/config/database");
  await testDatabaseConnection();
  console.log("debug: db ok");

  const { connectRedis, testRedisConnection } = await import("../src/config/redis");
  await connectRedis();
  await testRedisConnection();
  console.log("debug: redis ok");

  process.exit(0);
}

main().catch((err) => {
  console.error("debug: failed", err);
  process.exit(1);
});
