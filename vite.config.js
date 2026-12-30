import { defineConfig } from "vite";

export default defineConfig({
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
});
