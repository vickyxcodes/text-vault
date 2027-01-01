import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  if (mode === "pages") {
    const env = loadEnv(mode, process.cwd());
    const missing = ["API_KEY", "AUTH_DOMAIN", "PROJECT_ID", "APP_ID"]
      .map((key) => "VITE_FIREBASE_" + key)
      .filter((key) => !env[key]?.trim());
    if (missing.length) throw new Error("Missing Firebase web config for GitHub Pages: " + missing.join(", "));
  }

  return {
    base: "./",
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: "firebase-auth", test: /[/\\]@firebase[/\\]auth[/\\]/ },
              { name: "firebase-firestore", test: /[/\\]@firebase[/\\]firestore[/\\]/ },
            ],
          },
        },
      },
    },
  };
});
