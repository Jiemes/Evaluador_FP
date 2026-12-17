import { cleanRecord } from "./rules.mjs?v=20261217b";

const projectUrl = "https://synobkpwgncweddfkuci.supabase.co";
const publishableKey = "sb_publishable_ymSx7WTTXMnNKBnTD5KOkw_1fwF_QMp";
const columns = "id,evaluation,revision";
let loading;

export class SharedConflict extends Error {}

export function connectWorkspace() {
  loading ??= loadWorkspace().catch(error => {
    loading = undefined;
    throw error;
  });
  return loading;
}

async function loadWorkspace() {
  const { createClient } = globalThis.supabase;
  const client = createClient(projectUrl, publishableKey, {
    auth: {
      detectSessionInUrl: false,
      storage: sessionStorage,
      storageKey: "evaluador-fp-comision-auth"
    }
  });

  async function unwrap(result) {
    const { data, error } = await result;
    if (error) throw error;
    return data;
  }

  async function open() {
    const { session } = await unwrap(client.auth.getSession());
    if (!session) return null;
    const { user } = await unwrap(client.auth.getUser());
    const member = await unwrap(client.from("fp_members").select("email").eq("user_id", user.id).maybeSingle());
    if (!member) return null;
    const admin = await unwrap(client.from("fp_admins").select("user_id").eq("user_id", user.id).maybeSingle());
    return { ...member, admin: Boolean(admin) };
  }

  async function inviteLink(payload) {
    const { token } = await unwrap(client.functions.invoke("fp-invite", { body: payload }));
    if (!token) throw new Error("Falta el código de ingreso.");
    return token;
  }

  async function confirmSaved(record) {
    const row = await unwrap(client.from("fp_evaluations").select(columns).eq("id", record.id).maybeSingle());
    if (row && JSON.stringify(cleanRecord(row.evaluation)) === JSON.stringify(cleanRecord(record))) return row;
    throw new SharedConflict();
  }

  return {
    open,
    signIn: (email, password) => unwrap(client.auth.signInWithPassword({ email, password })),
    accept: token => unwrap(client.auth.verifyOtp({ type: "email", token_hash: token })),
    setup: setup => inviteLink({ setup }),
    setPassword: password => unwrap(client.auth.updateUser({ password })),
    signOut: () => unwrap(client.auth.signOut({ scope: "local" })),
    invite: email => inviteLink({ email }),
    members: () => unwrap(client.from("fp_members").select("user_id,email").order("email")),
    revoke: async userId => {
      const removed = await unwrap(client.from("fp_members").delete().eq("user_id", userId).select("user_id"));
      if (!removed.length) throw new Error("El acceso ya fue retirado o no se puede retirar.");
    },
    list: async () => {
      const rows = [];
      let page;
      do {
        let request = client.from("fp_evaluations").select(columns).order("id").limit(100);
        if (rows.length) request = request.gt("id", rows.at(-1).id);
        page = await unwrap(request);
        rows.push(...page);
      } while (page.length === 100);
      return rows;
    },
    save: async (record, revision) => {
      const table = client.from("fp_evaluations");
      if (revision === undefined) {
        const { data, error } = await table.insert({ id: record.id, evaluation: record }).select(columns).single();
        if (error?.code === "23505") return confirmSaved(record);
        if (error) throw error;
        return data;
      }
      const saved = await unwrap(table.update({ evaluation: record }).eq("id", record.id)
        .eq("revision", revision).select(columns).maybeSingle());
      return saved || confirmSaved(record);
    },
    remove: async selection => {
      if (!selection.length) return;
      const { error } = await client.rpc("fp_delete_evaluations", { expected: selection });
      if (error?.code === "40001") throw new SharedConflict();
      if (error) throw error;
    }
  };
}
