import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const site = "https://jiemes.github.io";
const allow = {
  "Access-Control-Allow-Origin": site,
  "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
  "Content-Type": "application/json",
  "Vary": "Origin",
};
const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

function reply(status: number, data: object) {
  return new Response(JSON.stringify(data), { status, headers: allow });
}

Deno.serve(async (request) => {
  const origin = request.headers.get("Origin");
  if (origin && origin !== site) return reply(403, { error: "origin" });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: allow });
  if (request.method !== "POST") return reply(405, { error: "method" });
  let body;
  try {
    body = await request.json();
  } catch {
    return reply(400, { error: "input" });
  }
  if (!body || typeof body !== "object") return reply(400, { error: "input" });

  const setup = typeof body.setup === "string" ? body.setup : "";
  let email: string;
  if (setup) {
    if (!/^[a-f0-9]{64}$/.test(setup)) return reply(403, { error: "access" });
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(setup));
    const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const { data, error } = await admin.rpc("fp_consume_setup", { candidate_hash: hash });
    if (error) return reply(500, { error: "setup" });
    if (!data) return reply(403, { error: "access" });
    email = data;
  } else {
    const jwt = request.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!jwt) return reply(401, { error: "access" });
    const { data: identity, error: authError } = await admin.auth.getUser(jwt);
    if (authError || !identity.user) return reply(401, { error: "access" });
    const { data: authorized, error: roleError } = await admin.from("fp_admins").select("user_id")
      .eq("user_id", identity.user.id).maybeSingle();
    if (roleError) return reply(500, { error: "access" });
    if (!authorized) return reply(403, { error: "access" });

    email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400, { error: "email" });
    const { data: member, error: memberError } = await admin.from("fp_members")
      .select("user_id").eq("email", email).maybeSingle();
    if (memberError) return reply(500, { error: "invite" });
    if (member) {
      const { data: existingAdmin, error } = await admin.from("fp_admins").select("user_id")
        .eq("user_id", member.user_id).maybeSingle();
      if (error) return reply(500, { error: "invite" });
      if (existingAdmin) return reply(403, { error: "access" });
    }
  }

  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (linkError || !link?.properties?.hashed_token || !link.user?.id) return reply(500, { error: "invite" });

  const { error: grantError } = await admin.from("fp_members").upsert({ user_id: link.user.id, email });
  if (grantError) return reply(500, { error: "invite" });
  if (setup) {
    const { error } = await admin.from("fp_admins").upsert({ user_id: link.user.id });
    if (error) return reply(500, { error: "setup" });
  }
  return reply(200, { token: link.properties.hashed_token });
});
