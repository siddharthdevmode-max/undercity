const express = require("express");
const Redis = require("ioredis");
const { Queue } = require("bullmq");
const { createBullBoard } = require("@bull-board/api");
const { BullMQAdapter } = require("@bull-board/api/bullMQAdapter");
const { ExpressAdapter } = require("@bull-board/express");

const REDIS_HOST = process.env.REDIS_HOST || "redis";
const REDIS_PORT = parseInt(process.env.REDIS_PORT || "6379", 10);
const REDIS_PASSWORD = process.env.REDIS_PASSWORD || undefined;
const PORT = parseInt(process.env.PORT || "8082", 10);

const connection = {
  host: REDIS_HOST,
  port: REDIS_PORT,
  password: REDIS_PASSWORD || undefined,
  connectTimeout: 10000,
  maxRetriesPerRequest: null,
};

const queueNames = [
  "trust-recovery",
  "database-backup",
  "idempotency-cleanup",
  "email",
  "game-tick",
  "payment-webhook",
];

const queues = queueNames.map((name) => new Queue(name, { connection }));

const serverAdapter = new ExpressAdapter();
serverAdapter.setBasePath("/");

createBullBoard({
  queues: queues.map((q) => new BullMQAdapter(q)),
  serverAdapter,
});

const app = express();
app.use("/", serverAdapter.getRouter());

app.listen(PORT, () => {
  console.log(`Bull Board running on http://0.0.0.0:${PORT}`);
  console.log(`Redis: ${REDIS_HOST}:${REDIS_PORT}`);
});
