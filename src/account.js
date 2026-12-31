import {
  createUserWithEmailAndPassword, getIdTokenResult, onIdTokenChanged, reload,
  sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, signOut,
} from "firebase/auth";

const authMessages = {
  "auth/invalid-credential": "Sign-in failed. Check your email and password.",
  "auth/user-not-found": "Sign-in failed. Check your email and password.",
  "auth/wrong-password": "Sign-in failed. Check your email and password.",
  "auth/email-already-in-use": "Could not create an account. Try signing in or resetting your password.",
  "auth/invalid-email": "Enter a valid email address.",
  "auth/weak-password": "Choose a stronger password.",
  "auth/password-does-not-meet-requirements": "Choose a password that meets the account policy.",
  "auth/too-many-requests": "Too many attempts. Try again later.",
  "auth/network-request-failed": "Could not connect. Check your internet connection and try again.",
};

export function setupAccount(auth, onSession) {
  const element = (id) => document.getElementById(id);
  const form = element("auth-form");
  const email = element("auth-email");
  const password = element("auth-password");
  const passwordToggle = element("password-toggle");

  function showPassword(show) {
    password.type = show ? "text" : "password";
    passwordToggle.textContent = show ? "Hide" : "Show";
    passwordToggle.setAttribute("aria-label", show ? "Hide password" : "Show password");
  }

  passwordToggle.addEventListener("click", () => showPassword(password.type === "password"));
  const verification = element("auth-verification");
  const status = element("auth-status");
  const loading = element("auth-loading");
  const overlay = element("auth-overlay");
  const logout = element("logout-btn");
  const controls = [...form.querySelectorAll("button"), ...verification.querySelectorAll("button"), logout];
  let sessionKey;
  let sessionVersion = 0;
  let busy = false;

  function message(text, isError = false) {
    status.textContent = text;
    status.classList.toggle("status-error", isError);
  }

  async function action(task) {
    if (busy) return;
    busy = true;
    message("");
    controls.forEach((button) => { button.disabled = true; });
    try {
      await task();
    } catch (error) {
      if (overlay.hidden) {
        document.dispatchEvent(new CustomEvent("vault-error", { detail: "Could not sign out. Try again." }));
      } else {
        message(authMessages[error.code] || "The account request failed. Please try again.", true);
      }
    } finally {
      busy = false;
      controls.forEach((button) => { button.disabled = false; });
    }
  }

  function showSession(user, verified = false) {
    const nextKey = user ? user.uid + ":" + verified : "";
    if (sessionKey === nextKey) return;
    sessionKey = nextKey;
    form.hidden = Boolean(user);
    verification.hidden = !user || verified;
    overlay.hidden = verified;
    loading.hidden = true;
    password.value = "";
    showPassword(false);
    if (user) element("auth-recipient").textContent = user.email || "your email address";
    message("");
    onSession(verified ? user : null);
    if (!verified) {
      (user ? element("auth-check-verification") : email).focus();
    }
  }

  async function syncSession(user, refresh = false) {
    const revision = ++sessionVersion;
    if (!user || (!user.emailVerified && !refresh)) {
      showSession(user);
      return false;
    }
    try {
      const { claims } = await getIdTokenResult(user, refresh);
      if (revision !== sessionVersion || auth.currentUser !== user) return;
      const verified = claims.email_verified === true;
      showSession(user, verified);
      return verified;
    } catch {
      if (revision !== sessionVersion || auth.currentUser !== user) return;
      showSession(user);
      message("Could not check your session. Please try again.", true);
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const address = email.value.trim();
    const secret = password.value;
    const signingUp = event.submitter?.id === "auth-signup-btn";
    if (signingUp && secret.length < 8) {
      message("Use at least 8 characters for a new password.", true);
      password.focus();
      return;
    }
    action(async () => {
      if (!signingUp) {
        await signInWithEmailAndPassword(auth, address, secret);
        return;
      }
      const { user } = await createUserWithEmailAndPassword(auth, address, secret);
      showSession(user);
      await sendEmailVerification(user);
      message("Verification email sent.");
    });
  });

  element("auth-reset-btn").addEventListener("click", () => {
    if (!email.reportValidity()) return;
    action(async () => {
      try {
        await sendPasswordResetEmail(auth, email.value.trim());
      } catch (error) {
        if (error.code !== "auth/user-not-found") throw error;
      }
      message("If this email has an account, a password reset link will be sent.");
    });
  });

  element("auth-check-verification").addEventListener("click", () => action(async () => {
    const user = auth.currentUser;
    if (!user) return;
    await reload(user);
    if (auth.currentUser !== user) return;
    if (await syncSession(user, true) === false) {
      message("This email is still unverified. Open the link in your inbox first.", true);
    }
  }));

  element("auth-resend-verification").addEventListener("click", () => action(async () => {
    if (!auth.currentUser) return;
    await sendEmailVerification(auth.currentUser);
    message("Verification email sent.");
  }));

  for (const button of [logout, element("auth-signout-btn")]) {
    button.addEventListener("click", () => action(() => signOut(auth)));
  }

  onIdTokenChanged(auth, (user) => syncSession(user), () => {
    sessionVersion += 1;
    showSession(null);
    message("Could not restore the session. Please sign in.", true);
  });
}
