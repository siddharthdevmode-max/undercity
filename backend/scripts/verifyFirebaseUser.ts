import admin from "firebase-admin";
import fs from "fs";
import path from "path";

async function main() {
  const email = process.argv[2];

  if (!email) {
    console.error("Usage: npx tsx scripts/verifyFirebaseUser.ts <email>");
    process.exit(1);
  }

  const serviceAccountPath = path.resolve(process.cwd(), "firebase-service-account.json");

  if (!fs.existsSync(serviceAccountPath)) {
    throw new Error(`Missing service account file: ${serviceAccountPath}`);
  }

  const serviceAccount = JSON.parse(fs.readFileSync(serviceAccountPath, "utf8"));

  if (!admin.apps.length) {
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    });
  }

  const user = await admin.auth().getUserByEmail(email);
  await admin.auth().updateUser(user.uid, { emailVerified: true });

  console.log(`✅ Verified Firebase user: ${email}`);
  console.log(`UID: ${user.uid}`);
}

main().catch((err) => {
  console.error("❌ Failed to verify user:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
