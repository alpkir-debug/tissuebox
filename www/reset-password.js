(() => {
  "use strict";
  const SUPABASE_URL = "https://yaujdcrmczlubdzglmzg.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_Ecx45d3ZilDXdDCyg4IBEA_1wuT8FDJ";
  const resetView = document.getElementById("reset-view");
  const successView = document.getElementById("success-view");
  const form = document.getElementById("reset-form");
  const password = document.getElementById("password");
  const confirmation = document.getElementById("password-confirm");
  const submit = document.getElementById("submit");
  const message = document.getElementById("message");
  const query = new URLSearchParams(location.search);
  const fragment = new URLSearchParams(location.hash.replace(/^#/, ""));
  let accessToken = fragment.get("access_token") || "";

  function errorFromLink() {
    return fragment.get("error_description") || query.get("error_description") || fragment.get("error") || query.get("error") || "";
  }

  async function initialise() {
    const linkError = errorFromLink();
    const type = fragment.get("type") || query.get("type") || "";
    if (location.hash) history.replaceState(null, "", `${location.pathname}${location.search}`);
    if (linkError) {
      message.textContent = decodeURIComponent(linkError.replace(/\+/g, " "));
      return;
    }
    if (type === "signup" && accessToken) {
      try {
        const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
          headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${accessToken}` }
        });
        if (!response.ok) throw new Error("This confirmation link could not be verified. Please return to TissueBOX and sign in.");
        document.title = "Welcome to TissueBOX";
        document.getElementById("success-title").textContent = "Welcome to TissueBOX";
        document.getElementById("success-message").textContent = "Your email is confirmed. Open TissueBOX and sign in to start your library.";
        resetView.classList.add("hidden");
        successView.classList.remove("hidden");
      } catch (error) { message.textContent = error.message; }
      finally { accessToken = ""; }
      return;
    }
    if (type !== "recovery" || !accessToken) {
      message.textContent = "This reset link is invalid or has expired. Request a new email from TissueBOX.";
      return;
    }
    form.classList.remove("hidden");
    password.focus();
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    message.textContent = "";
    if (password.value.length < 6) { message.textContent = "Use at least 6 characters."; password.focus(); return; }
    if (password.value !== confirmation.value) { message.textContent = "Passwords do not match."; confirmation.focus(); return; }
    submit.disabled = true;
    try {
      const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        method: "PUT",
        headers: { "apikey": SUPABASE_PUBLISHABLE_KEY, "Authorization": `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ password: password.value })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.msg || result.message || result.error_description || "Could not update the password.");
      // The account password is now changed. A local encryption migration is
      // separate: its failure must never claim the cloud update failed.
      let localMessage = "Return to TissueBOX and sign in with your new password.";
      try {
        if (!result.id || !globalThis.TissueBOXLocal) throw new Error("Local archive unavailable");
        const migration = await TissueBOXLocal.rewrapUnlocked(result.id, password.value);
        localMessage += migration.locked.length
          ? " A locked archive on this browser may ask for the old password once to preserve offline changes. Your new account password is already active."
          : " Unlocked libraries on this browser are ready to use the new password.";
      } catch (_) {
        localMessage += " The account update succeeded. This browser may still ask for the old password once to unlock its saved archive.";
      }
      document.getElementById("success-message").textContent = localMessage;
      accessToken = "";
      password.value = "";
      confirmation.value = "";
      resetView.classList.add("hidden");
      successView.classList.remove("hidden");
    } catch (error) {
      message.textContent = error.message || "Could not update the password.";
      submit.disabled = false;
    }
  });

  initialise();
})();
