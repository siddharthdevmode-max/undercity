import * as fs from "fs";
import * as path from "path";
import crypto from "crypto";

const BACKUP_DIR = process.env.BACKUP_DIR ?? "./backups";
const MAX_BACKUPS = parseInt(process.env.MAX_BACKUPS ?? "7");

export async function backupDatabase(): Promise<string> {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `undercity-db-backup-${timestamp}.sql`;
  const filepath = path.join(BACKUP_DIR, filename);

  console.log(`📦 Starting database backup...`);

  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  }

  try {
    // Parse from DATABASE_URL if available (Docker uses service name "db")
    const dbUrl  = process.env.DATABASE_URL;
    let dbHost   = process.env.DB_HOST ?? "localhost";
    let dbName   = process.env.DB_NAME ?? "undercity";
    let dbUser   = process.env.DB_USER ?? "postgres";
    let dbPass   = process.env.DB_PASSWORD ?? process.env.PGPASSWORD ?? "";

    if (dbUrl) {
      try {
        const u = new URL(dbUrl);
        dbHost  = u.hostname;
        dbName  = u.pathname.slice(1);
        dbUser  = u.username;
        dbPass  = u.password;
      } catch { /* use defaults */ }
    }

    // Set env for pg_dump
    const dumpEnv = { ...process.env, PGPASSWORD: dbPass };

    const { execSync } = require("child_process");
    execSync(
      `pg_dump -h ${dbHost} -U ${dbUser} -d ${dbName} -F p -f ${filepath} --no-password`,
      { env: dumpEnv, stdio: "inherit" }
    );

    console.log(`✅ Backup created: ${filepath}`);
    cleanupOldBackups();
    generateChecksum(filepath);

    return filename;
  } catch (error) {
    console.error(`❌ Backup failed:`, error);
    throw error;
  }
}

function cleanupOldBackups(): void {
  const backups = fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  while (backups.length > MAX_BACKUPS) {
    const oldest = backups.shift();
    if (oldest) {
      fs.unlinkSync(path.join(BACKUP_DIR, oldest));
      console.log(`🗑️  Deleted old backup: ${oldest}`);
    }
  }
}

function generateChecksum(filepath: string): void {
  const content = fs.readFileSync(filepath);
  const hash = crypto.createHash("sha256").update(content).digest("hex");
  fs.writeFileSync(`${filepath}.sha256`, hash);
  console.log(`🔐 Checksum saved: ${hash.substring(0, 16)}...`);
}

if (require.main === module) {
  backupDatabase()
    .then(() => process.exit(0))
    .catch(() => process.exit(1));
}
