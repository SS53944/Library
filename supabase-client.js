(function () {
  const SUPABASE_URL = "https://fburbolthjhlgghvjxvf.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_ySsL8PwWRawni9oGYHcbDQ_nVCSnVdX";

  let clientInstance = null;

  function getSupabaseClient() {
    if (!window.supabase || typeof window.supabase.createClient !== "function") {
      throw new Error("Supabase JS client failed to load from CDN.");
    }
    if (!clientInstance) {
      clientInstance = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      });
    }
    return clientInstance;
  }

  async function fetchCurrentMemberProfile(client) {
    const {
      data: { user },
      error: authError,
    } = await client.auth.getUser();

    if (authError || !user) {
      return { user: null, profile: null, error: authError };
    }

    const { data: profile, error: profileError } = await client
      .from("users")
      .select("user_id, auth_user_id, full_name, email, role, is_active")
      .eq("auth_user_id", user.id)
      .maybeSingle();

    return { user, profile, error: profileError };
  }

  function escapeHtml(value) {
    if (value === null || value === undefined) return "";
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDate(isoString) {
    if (!isoString) return "—";
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  }

  window.LibraryApp = {
    getSupabaseClient,
    fetchCurrentMemberProfile,
    escapeHtml,
    formatDate,
  };
})();
