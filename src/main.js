import "@fortawesome/fontawesome-free/css/fontawesome.min.css";
import "@fortawesome/fontawesome-free/css/solid.min.css";
import "@fortawesome/fontawesome-free/css/regular.min.css";
import "./styles.css";
import { setupAccount } from "./account.js";
import { connectFirebase } from "./firebase.js";
import { createVaultStore } from "./vault-store.js";
import { createVaultUI } from "./vault-ui.js";

const ui = createVaultUI();

try {
  const { auth, db } = connectFirebase();
  setupAccount(auth, (user) => {
    ui.setSession(user ? createVaultStore(db, user.uid) : null);
  });
} catch {
  document.getElementById("auth-loading").textContent =
    "Text Vault is missing its Firebase configuration. See the setup guide.";
}
