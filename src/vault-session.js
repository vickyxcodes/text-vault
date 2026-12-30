import { downloadFile } from "./download.js";

export function createVaultSession({ onReset, onItems, onError }) {
  const root = document.getElementById("app-root");
  const status = document.getElementById("vault-status");
  const content = document.getElementById("vault-content");
  const retry = document.getElementById("vault-retry");
  const backup = document.getElementById("legacy-export");
  const add = document.getElementById("add-text-btn");
  const loadingSignout = document.getElementById("loading-signout");
  const errorMessage = {
    "permission-denied": "Access denied. Sign in again and check email verification.",
    "unavailable": "Could not reach the database. Check your connection and retry.",
    "deadline-exceeded": "The database took too long to respond. Please retry.",
  };

  let store = null;
  let unsubscribe;
  let generation = 0;
  let loaded = false;

  function present(message, canRetry = false, canExport = false) {
    status.textContent = message;
    status.hidden = !message;
    retry.hidden = !canRetry;
    backup.hidden = !canExport;
    content.hidden = !loaded;
    add.disabled = !loaded;
    loadingSignout.hidden = !store || loaded;
  }

  async function start() {
    const token = ++generation;
    const active = store;
    const current = () => token === generation;
    unsubscribe?.();
    loaded = false;
    present("Loading your vault…");
    try {
      await active.migrateLegacy(current);
    } catch (error) {
      if (current()) present(errorMessage[error.code] || error.message || "Could not migrate your vault.", true, true);
      return;
    }
    if (!current()) return;
    unsubscribe = active.subscribe((items) => {
      if (!current()) return;
      if (items === null) {
        present(loaded ? "Waiting for the database. Showing your last confirmed snippets." : "Connecting to your vault…");
        return;
      }
      const first = !loaded;
      loaded = true;
      present("");
      onItems(items);
      if (first) {
        active.removeExpired(items, current);
        add.focus();
      }
    }, (error) => {
      if (current()) present(errorMessage[error.code] || "Could not sync your vault.", true);
    });
  }

  retry.addEventListener("click", start);
  backup.addEventListener("click", async () => {
    const active = store;
    const token = generation;
    backup.disabled = true;
    try {
      const texts = await active.readLegacy();
      if (generation !== token) return;
      downloadFile("TextVault-Legacy.json", JSON.stringify({ texts }), "application/json");
    } catch {
      if (generation === token) onError("Could not download the old backup.");
    } finally {
      backup.disabled = false;
    }
  });

  return {
    setSession(next) {
      generation += 1;
      unsubscribe?.();
      unsubscribe = undefined;
      store = next;
      loaded = false;
      onReset();
      root.hidden = !store;
      present("");
      if (store) start();
    },
    async write(operation, onSuccess, onFailure = onError) {
      const token = generation;
      if (!store || !loaded) return;
      try {
        await operation(store);
      } catch (error) {
        if (token === generation) onFailure(errorMessage[error.code] ||
          (error.code ? "The database could not save this change. Please retry." : error.message));
        return;
      }
      if (token === generation) onSuccess();
    },
    current() {
      return store;
    },
  };
}
