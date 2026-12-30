import { initializeApp } from "firebase/app";
import { browserLocalPersistence, connectAuthEmulator, initializeAuth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";

export function connectFirebase() {
  const config = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
  };
  const useEmulators = import.meta.env.DEV &&
    (import.meta.env.MODE === "emulator" || !Object.values(config).some(Boolean));

  if (!useEmulators && !Object.values(config).every(Boolean)) {
    throw new Error("Firebase configuration is incomplete. See the project setup guide.");
  }

  const app = initializeApp(useEmulators
    ? { apiKey: "demo-text-vault", projectId: "demo-text-vault", appId: "demo-text-vault" }
    : config);
  const auth = initializeAuth(app, { persistence: browserLocalPersistence });
  const db = getFirestore(app);

  if (useEmulators) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
  }
  return { auth, db };
}
