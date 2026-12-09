// This module exposes the Supabase client for the HTML application.
// Supabase Auth is active for staff sign-in. Operational record synchronisation is a separate unfinished step.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const config = window.KC_SUPABASE_CONFIG;
if (!config?.url || !config?.publishableKey) {
  console.warn("K&C PMS Supabase configuration is missing.");
} else {
  window.kcSupabase = createClient(config.url, config.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: true }
  });
  window.dispatchEvent(new CustomEvent("kc:supabase-ready"));
}
