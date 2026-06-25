
import { initializeApp }        from "firebase/app";
import { getAuth }              from "firebase/auth";


const REQUIRED_VARS = [
  "VITE_FIREBASE_API_KEY",
  "VITE_FIREBASE_AUTH_DOMAIN",
  "VITE_FIREBASE_PROJECT_ID",
  "VITE_FIREBASE_APP_ID",
] as const;

const missing = REQUIRED_VARS.filter(
  (key) => !import.meta.env[key]?.trim()
);

if (missing.length > 0) {
  throw new Error(
    `[Firebase] Missing required environment variables:\n` +
    missing.map((k) => `  • ${k}`).join("\n") +
    `\n\nFix: copy frontend/.env.example to frontend/.env and fill in values.` +
    `\nGet values from: Firebase Console → Project Settings → Your apps`
  );
}


const firebaseConfig = {
  apiKey:            import.meta.env["VITE_FIREBASE_API_KEY"]            as string,
  authDomain:        import.meta.env["VITE_FIREBASE_AUTH_DOMAIN"]        as string,
  projectId:         import.meta.env["VITE_FIREBASE_PROJECT_ID"]         as string,
  appId:             import.meta.env["VITE_FIREBASE_APP_ID"]             as string,

  storageBucket:     import.meta.env["VITE_FIREBASE_STORAGE_BUCKET"]     as string | undefined,
  messagingSenderId: import.meta.env["VITE_FIREBASE_MESSAGING_SENDER_ID"] as string | undefined,
  measurementId:     import.meta.env["VITE_FIREBASE_MEASUREMENT_ID"]     as string | undefined,
};


const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export default app;
