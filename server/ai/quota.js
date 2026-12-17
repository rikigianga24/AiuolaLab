// Quote del consulente IA: per utente (secondo il piano) e per tutta l'app
// (tetto giornaliero sotto il limite gratuito di Google).
import crypto from "node:crypto";
import { config } from "../config.js";
import { query, transaction } from "../db.js";
import { PLANS, planOf, quotaLabel, quotaStatus } from "../../src/lib/plans.js";

// Giorno secondo Google: le quote gratuite si azzerano a mezzanotte di Los Angeles.
export function googleDay(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(now);
}

// Impronta dell'email con un segreto che sta solo nel database: serve a
// riconoscere chi cancella l'account e si registra di nuovo.
let secret = null;
async function userHash(user) {
  if (!secret) {
    await query("INSERT INTO app_settings (key, value) VALUES ('ai_hash', $1) ON CONFLICT (key) DO NOTHING", [
      JSON.stringify({ secret: crypto.randomBytes(32).toString("hex") }),
    ]);
    secret = (await query("SELECT value FROM app_settings WHERE key = 'ai_hash'")).rows[0].value.secret;
  }
  return crypto.createHmac("sha256", secret).update(String(user.email).trim().toLowerCase()).digest("hex");
}

// Stato della quota di un utente, più il tetto globale. `run` permette di
// leggerla dentro una transazione.
export async function aiQuota(user, now = new Date(), run = query, hash = null) {
  const plan = planOf(user);
  const ai = PLANS[plan].ai;
  hash ??= await userHash(user);
  const { rows: mine } = await run(
    "SELECT created_at FROM ai_usage WHERE (user_id = $1 OR user_hash = $3) AND created_at > $2 ORDER BY created_at",
    [user.id, new Date(now.getTime() - ai.hours * 3600 * 1000), hash],
  );
  const { rows: day } = await run("SELECT count(*)::int AS n FROM ai_usage WHERE google_day = $1", [googleDay(now)]);
  const status = quotaStatus(
    mine.map((r) => r.created_at),
    ai,
    now.getTime(),
  );
  return {
    plan,
    planLabel: PLANS[plan].label,
    limit: ai.count,
    hours: ai.hours,
    label: quotaLabel(ai),
    ...status,
    globalExhausted: day[0].n >= config.gemini.dailyLimit,
  };
}

// Controlla quota e tetto e registra la proposta in un colpo solo, prima di
// chiamare Google: il lock fa passare una richiesta alla volta, altrimenti
// più utenti insieme leggerebbero tutti lo stesso contatore.
// Ritorna { id } se si può procedere, { quota } se non si può.
// Se poi la chiamata fallisce si annulla con releaseAi.
export async function reserveAi(user, now = new Date()) {
  const hash = await userHash(user);
  await query("UPDATE ai_usage SET user_hash = NULL WHERE user_hash IS NOT NULL AND created_at < now() - interval '48 hours'");
  return transaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(4812001)");
    const quota = await aiQuota(user, now, (text, params) => client.query(text, params), hash);
    if (quota.remaining <= 0 || quota.globalExhausted) return { quota };
    const { rows } = await client.query(
      "INSERT INTO ai_usage (user_id, user_hash, google_day, created_at) VALUES ($1, $2, $3, $4) RETURNING id",
      [user.id, hash, googleDay(now), now],
    );
    return { id: rows[0].id };
  });
}

export const releaseAi = (id) => query("DELETE FROM ai_usage WHERE id = $1", [id]);

export const recordUsage = (id, usage) =>
  query("UPDATE ai_usage SET input_tokens = $2, output_tokens = $3 WHERE id = $1", [id, usage?.input ?? null, usage?.output ?? null]);

export async function cachedProposal(key) {
  const { rows } = await query("SELECT data FROM ai_cache WHERE cache_key = $1 AND created_at > now() - interval '30 days'", [key]);
  return rows[0]?.data ?? null;
}

export const storeProposal = (key, data) =>
  query(
    `INSERT INTO ai_cache (cache_key, data) VALUES ($1, $2)
     ON CONFLICT (cache_key) DO UPDATE SET data = EXCLUDED.data, created_at = now()`,
    [key, data],
  );
