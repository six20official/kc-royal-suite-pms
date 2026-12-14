// This module exposes the Supabase client for the HTML application.
// Supabase Auth is active for staff sign-in. Operational record synchronisation is a separate unfinished step.
// The library is bundled locally (js/vendor/supabase.js) so login does not depend on an external CDN.
// CDNs are only a fallback if the local file is missing.
async function loadCreateClient() {
  if (window.supabase?.createClient) return window.supabase.createClient;
  for (const src of ["https://esm.sh/@supabase/supabase-js@2", "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm"]) {
    try { return (await import(src)).createClient; }
    catch (error) { console.warn("Could not load Supabase from", src, error); }
  }
  return null;
}
const config = window.KC_SUPABASE_CONFIG;
const createClient = await loadCreateClient();
if (!config?.url || !config?.publishableKey) {
  console.warn("K&C PMS Supabase configuration is missing.");
} else if (createClient) {
  window.kcSupabase = createClient(config.url, config.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: true }
  });
  window.dispatchEvent(new CustomEvent("kc:supabase-ready"));
} else {
  console.error("Supabase library could not be loaded.");
}
