import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader) return json({ error: "Missing authorization" }, 401);

    // Resolve the caller with their own JWT (anon key + their token)
    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) return json({ error: "Unauthorized" }, 401);

    const { data: profile, error: profileErr } = await userClient
      .from("profiles").select("role, is_active").eq("id", userData.user.id).maybeSingle();
    if (profileErr || !profile?.is_active) return json({ error: "No active profile" }, 403);
    if (profile.role !== "admin") return json({ error: "Admin role required" }, 403);

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const body = await req.json();
    const action = body?.action;

    if (action === "create") {
      const email = String(body.email ?? "").trim().toLowerCase();
      const password = String(body.password ?? "");
      const fullName = String(body.full_name ?? "").trim();
      const role = ["admin", "manager", "cashier"].includes(body.role) ? body.role : "cashier";

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "A valid email is required" }, 400);
      if (password.length < 6) return json({ error: "Password must be at least 6 characters" }, 400);

      const { data, error: createErr } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName },
      });
      if (createErr) return json({ error: createErr.message }, 400);

      if (data.user && role !== "cashier") {
        await admin.from("profiles").update({ role }).eq("id", data.user.id);
      }
      return json({ ok: true, user_id: data.user?.id });
    }

    if (action === "set_password") {
      const userId = String(body.user_id ?? "");
      const password = String(body.password ?? "");
      if (!userId) return json({ error: "user_id is required" }, 400);
      if (password.length < 6) return json({ error: "Password must be at least 6 characters" }, 400);
      const { error: updErr } = await admin.auth.admin.updateUserById(userId, { password });
      if (updErr) return json({ error: updErr.message }, 400);
      return json({ ok: true });
    }

    if (action === "set_active") {
      const userId = String(body.user_id ?? "");
      const isActive = Boolean(body.is_active);
      if (!userId) return json({ error: "user_id is required" }, 400);
      if (userId === userData.user.id && !isActive) {
        return json({ error: "You cannot deactivate your own account" }, 400);
      }
      const { error: updErr } = await admin.from("profiles").update({ is_active: isActive }).eq("id", userId);
      if (updErr) return json({ error: updErr.message }, 400);
      if (!isActive) {
        await admin.auth.admin.signOut(userId);
      }
      return json({ ok: true });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "Unexpected error" }, 500);
  }
});
