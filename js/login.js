document.addEventListener("DOMContentLoaded", async () => {
  const form = document.getElementById("login-form");
  const emailInput = document.getElementById("email");
  const passwordInput = document.getElementById("password");
  const toggleBtn = document.getElementById("toggle-password");
  const submitBtn = document.getElementById("submit-btn");
  const errorBox = document.getElementById("login-error");

  function showError(message) {
    errorBox.textContent = message;
    errorBox.classList.remove("hidden");
  }

  function clearError() {
    errorBox.textContent = "";
    errorBox.classList.add("hidden");
  }

  toggleBtn.addEventListener("click", () => {
    const isPassword = passwordInput.type === "password";
    passwordInput.type = isPassword ? "text" : "password";
    toggleBtn.textContent = isPassword ? "Hide" : "Show";
    toggleBtn.setAttribute("aria-label", isPassword ? "Hide password" : "Show password");
  });

  let client;
  try {
    client = window.LibraryApp.getSupabaseClient();
  } catch (err) {
    showError(err.message);
    submitBtn.disabled = true;
    return;
  }

  // Redirect automatically if the user already has a valid active session.
  try {
    const { user, profile } = await window.LibraryApp.fetchCurrentMemberProfile(client);
    if (user && profile && profile.is_active) {
      window.location.replace("services.html");
      return;
    }
  } catch (_) {
    // Ignore session check failure on load and let user sign in manually.
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearError();

    const email = emailInput.value.trim().toLowerCase();
    const password = passwordInput.value.trim();

    if (!email || !password) {
      showError("Please enter both your email address and password.");
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "Signing in...";

    try {
      const { error: signInError } = await client.auth.signInWithPassword({
        email,
        password,
      });

      if (signInError) {
        showError(signInError.message || "Invalid email or password.");
        return;
      }

      const { profile, error: profileError } = await window.LibraryApp.fetchCurrentMemberProfile(client);

      if (profileError || !profile) {
        await client.auth.signOut();
        showError("No member record is linked to this account.");
        return;
      }

      if (!profile.is_active) {
        await client.auth.signOut();
        showError("Your member account is currently inactive.");
        return;
      }

      window.location.assign("services.html");
    } catch (err) {
      showError(err?.message || "Unable to connect to Supabase. Please try again.");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Sign In";
    }
  });
});
