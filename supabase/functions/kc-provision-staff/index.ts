import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json" },
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!token) return json({ error: "A valid Owner session is required." }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json({ error: "Server configuration is incomplete. Contact the system administrator." }, 500);
  }

  // Validate the caller's JWT independently, then verify the linked active Owner profile.
  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await callerClient.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "Your session is invalid or expired. Sign in again." }, 401);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: owner, error: ownerError } = await admin
    .from("staff_profiles")
    .select("id,staff_id,full_name,role,is_active")
    .eq("auth_user_id", authData.user.id)
    .maybeSingle();
  if (ownerError) return json({ error: "Could not verify Owner permissions." }, 500);
  if (!owner || owner.role !== "owner" || owner.is_active !== true) {
    return json({ error: "Only an active Owner can create staff accounts." }, 403);
  }

  let input: Record<string, unknown>;
  try { input = await req.json(); } catch { return json({ error: "Invalid JSON request." }, 400); }
  const staffId = String(input.staffId || "").trim().toUpperCase();
  const fullName = String(input.fullName || "").trim().replace(/\s+/g, " ");
  const role = String(input.role || "").trim().toLowerCase();
  const password = String(input.temporaryPassword || "");

  if (!/^KC[0-9]{3,6}$/.test(staffId)) return json({ error: "Staff ID must look like KC002 (3–6 digits after KC)." }, 400);
  if (fullName.length < 2 || fullName.length > 100) return json({ error: "Enter a valid staff full name." }, 400);
  if (!["manager", "receptionist", "auditor"].includes(role)) return json({ error: "Select Manager, Receptionist or Auditor. Owner accounts cannot be created here." }, 400);
  if (password.length < 6 || password.length > 128) return json({ error: "Temporary password must contain at least 6 characters." }, 400);

  const email = `${staffId.toLowerCase()}@staff.kcroyalsuite.invalid`;

  // Reject a duplicate Staff ID up front with a clear message (no Auth user is created).
  const { data: existing, error: existingError } = await admin
    .from("staff_profiles")
    .select("id")
    .eq("staff_id", staffId)
    .maybeSingle();
  if (existingError) return json({ error: "Could not check whether that Staff ID is already in use." }, 500);
  if (existing) return json({ error: "That Staff ID is already in use." }, 409);

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { staff_id: staffId, full_name: fullName, must_change_password: true },
  });
  if (createError || !created.user) {
    return json({ error: createError?.message || "Supabase could not create the Auth account." }, 409);
  }

  const { data: profile, error: profileError } = await admin
    .from("staff_profiles")
    .insert({
      staff_id: staffId,
      full_name: fullName,
      role,
      is_active: true,
      auth_user_id: created.user.id,
    })
    .select("id,staff_id,full_name,role,is_active,auth_user_id,created_at")
    .single();

  if (profileError) {
    // Roll back the newly created Auth identity if its staff profile cannot be created.
    await admin.auth.admin.deleteUser(created.user.id);
    return json({ error: profileError.code === "23505" ? "That Staff ID is already in use." : `Staff profile creation failed: ${profileError.message}` }, 409);
  }

  const { error: auditError } = await admin.from("kc_staff_admin_audit").insert({
    actor_user_id: authData.user.id,
    actor_staff_id: owner.staff_id,
    action: "staff_created",
    target_staff_id: staffId,
    target_user_id: created.user.id,
    details: { role, full_name: fullName },
  });
  if (auditError) {
    // Keep the account, but clearly report that audit recording failed for administrator follow-up.
    return json({
      success: true,
      profile,
      loginId: staffId,
      loginEmail: email,
      auditWarning: "Account was created, but its audit event could not be recorded. Check the staff admin audit table.",
    }, 201);
  }

  return json({
    success: true,
    profile,
    loginId: staffId,
    loginEmail: email,
    firstLogin: "Staff must change this temporary password immediately after their first sign-in.",
  }, 201);
});
