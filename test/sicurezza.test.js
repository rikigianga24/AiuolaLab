// Test di sicurezza sull'API vera, con un Postgres vero.
// Girano solo con TEST_DATABASE_URL. Usano un database tutto loro (creato e
// cancellato qui), così non disturbano test/server.test.js che gira in parallelo.
// Gemini e Paddle sono finti: nessuna chiamata esce dal computer.
//
// I test marcati `todo` sono falle confermate e non ancora corrette: falliscono
// apposta senza far fallire la suite. Quando la falla è chiusa, togli il `todo`.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import net from "node:net";
import pg from "pg";

const DB = process.env.TEST_DATABASE_URL;
const skip = DB ? false : "serve TEST_DATABASE_URL";
const DB_NAME = `aiuolalab_sicurezza_${process.pid}`;
const WEBHOOK_SECRET = crypto.randomBytes(16).toString("hex");
const PASSWORD = crypto.randomBytes(12).toString("hex");

let admin, server, base, query, config;
const gemini = { calls: 0, delayMs: 0 };
const realFetch = globalThis.fetch;
let nextIp = 1;

function fakeGemini() {
  const proposal = { title: "Prova", concept: "Prova", plants: [], bloom_calendar: "", care_tips: [], warnings: [] };
  return Response.json({
    candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(proposal) }] } }],
    usageMetadata: {},
  });
}

// Un "browser": tiene il suo cookie e si presenta con un IP suo, così il
// limite per IP di un test non blocca gli altri.
function client() {
  let cookie = "";
  const ip = `10.9.${Math.floor(nextIp / 250)}.${nextIp++ % 250}`;
  const call = async (path, { method = "GET", body, headers = {} } = {}) => {
    const res = await realFetch(base + path, {
      method,
      headers: {
        "X-Forwarded-For": ip,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      cookie = pair.endsWith("=") ? "" : pair;
    }
    const text = await res.text();
    let data = text;
    try {
      data = JSON.parse(text);
    } catch {
      /* non è JSON */
    }
    return { status: res.status, data, headers: res.headers };
  };
  call.cookie = () => cookie;
  return call;
}

async function newUser(email = `${crypto.randomUUID()}@test.invalid`) {
  const c = client();
  const r = await c("/api/auth/register", { method: "POST", body: { email, password: PASSWORD, privacy: true } });
  assert.equal(r.status, 201);
  const id = r.data.user.id;
  await query("UPDATE users SET paddle_customer_id = $2 WHERE id = $1", [id, `ctm_${id}`]);
  return { c, email, id };
}

const project = (name = "Aiuola") => ({ name, data: { beds: [] } });
const suggestion = () => ({
  bed: { areaM2: 4, widthM: 2, depthM: 2 },
  conditions: { sunlight: "full_sun" },
  // note diverse a ogni chiamata: così la risposta non arriva dalla cache
  preferences: { notes: crypto.randomUUID() },
});

function signedWebhook(event) {
  const body = JSON.stringify(event);
  const ts = Math.floor(Date.now() / 1000);
  const h1 = crypto.createHmac("sha256", WEBHOOK_SECRET).update(`${ts}:${body}`).digest("hex");
  return realFetch(`${base}/api/billing/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Paddle-Signature": `ts=${ts};h1=${h1}` },
    body,
  });
}
const subscriptionEvent = (userId, priceId, id = `sub_${crypto.randomUUID()}`) => ({
  event_id: `evt_${crypto.randomUUID()}`,
  event_type: "subscription.created",
  data: {
    id,
    customer_id: `ctm_${userId}`,
    status: "active",
    custom_data: { user_id: userId },
    items: [{ price: { id: priceId, billing_cycle: { interval: "month" } } }],
    current_billing_period: { ends_at: new Date(Date.now() + 30 * 86400000).toISOString() },
    updated_at: new Date().toISOString(),
  },
});

let appPool;
before(async () => {
  if (!DB) return;
  admin = new pg.Client({ connectionString: DB });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${DB_NAME}`);
  const url = new URL(DB);
  url.pathname = `/${DB_NAME}`;
  Object.assign(process.env, {
    DATABASE_URL: url.href,
    DATABASE_SSL: "false",
    SCHEDULER: "off",
    GEMINI_API_KEY: "chiave-finta-per-i-test",
    PADDLE_API_KEY: "chiave-finta-per-i-test",
    PADDLE_CLIENT_TOKEN: "token-finto-per-i-test",
    PADDLE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    PADDLE_PRICE_MONTHLY: "pri_mese",
    PADDLE_PRICE_YEARLY: "pri_anno",
  });
  for (const k of ["SMTP_HOST", "BREVO_API_KEY", "PADDLE_ENV", "SENTRY_DSN"]) process.env[k] = "";
  globalThis.fetch = async (input) => {
    if (String(input).startsWith("https://generativelanguage.googleapis.com/")) {
      gemini.calls += 1;
      await new Promise((r) => setTimeout(r, gemini.delayMs));
      return fakeGemini();
    }
    throw new Error(`chiamata esterna non prevista nei test: ${input}`);
  };
  // db.js non espone il suo pool: lo prendo alla prima query, per chiuderlo alla fine
  const poolQuery = pg.Pool.prototype.query;
  pg.Pool.prototype.query = function (...args) {
    appPool = this;
    return poolQuery.apply(this, args);
  };
  const db = await import("../server/db.js");
  await db.initDatabase();
  pg.Pool.prototype.query = poolQuery;
  query = db.query;
  ({ config } = await import("../server/config.js"));
  const { initPush } = await import("../server/notify.js");
  await initPush();
  const { createApp } = await import("../server/app.js");
  server = createApp().listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  globalThis.fetch = realFetch;
  if (!DB) return;
  server?.closeAllConnections();
  server?.close();
  await appPool?.end();
  await admin?.query(`DROP DATABASE IF EXISTS ${DB_NAME}`);
  await admin?.end();
});

describe("accesso ai progetti degli altri", { skip }, () => {
  let a, b, id;
  before(async () => {
    a = await newUser();
    b = await newUser();
    const r = await a.c("/api/projects", { method: "POST", body: project("Segreto di A") });
    assert.equal(r.status, 201);
    id = r.data.id;
  });

  test("B non può leggerli", async () => {
    assert.equal((await b.c(`/api/projects/${id}`)).status, 404);
  });
  test("B non può modificarli", async () => {
    assert.equal((await b.c(`/api/projects/${id}`, { method: "PUT", body: project("bucato") })).status, 404);
    assert.equal((await a.c(`/api/projects/${id}`)).data.name, "Segreto di A");
  });
  test("B non può cancellarli", async () => {
    assert.equal((await b.c(`/api/projects/${id}`, { method: "DELETE" })).status, 404);
    assert.equal((await a.c(`/api/projects/${id}`)).status, 200);
  });
  test("B non può creare né revocare il link di condivisione", async () => {
    assert.equal((await b.c(`/api/projects/${id}/share`, { method: "POST" })).status, 404);
    assert.equal((await b.c(`/api/projects/${id}/share`, { method: "DELETE" })).status, 404);
  });
  test("non compaiono nell'elenco né nell'export di B", async () => {
    assert.deepEqual((await b.c("/api/projects")).data, []);
    assert.deepEqual((await b.c("/api/account/export")).data.projects, []);
  });
  test("X-Owner-Key non accetta la forma user:<id>", async () => {
    const r = await client()("/api/projects", { headers: { "X-Owner-Key": `user:${a.id}` } });
    assert.equal(r.status, 401);
  });
  test("un anonimo non vede i progetti di un altro dispositivo", async () => {
    const key = crypto.randomUUID();
    const p = await client()("/api/projects", { method: "POST", body: project(), headers: { "X-Owner-Key": key } });
    const r = await client()(`/api/projects/${p.data.id}`, { headers: { "X-Owner-Key": crypto.randomUUID() } });
    assert.equal(r.status, 404);
  });
  test("il link condiviso non espone posizione, proprietario né campi privati", async () => {
    await a.c(`/api/projects/${id}`, {
      method: "PUT",
      body: { name: "Segreto di A", data: { beds: [], map: { lat: 43.46, lon: 11.88 }, privato: "x" } },
    });
    const { data } = await a.c(`/api/projects/${id}/share`, { method: "POST" });
    const r = await client()(`/api/shared/${data.shareToken}`);
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.data.data).sort(), ["beds", "faucet", "irrigation", "northDeg", "obstacles", "type"]);
    assert.doesNotMatch(JSON.stringify(r.data), /43\.46|privato|owner/);
  });
});

describe("login e sessioni", { skip }, () => {
  test("password salvata con scrypt, mai in chiaro", async () => {
    const u = await newUser();
    const { rows } = await query("SELECT password_hash FROM users WHERE id = $1", [u.id]);
    assert.match(rows[0].password_hash, /^scrypt\$/);
    assert.ok(!rows[0].password_hash.includes(PASSWORD));
  });
  test("nel database c'è solo l'hash del token di sessione", async () => {
    const u = await newUser();
    const token = decodeURIComponent(u.c.cookie().split("=")[1]);
    assert.equal((await query("SELECT 1 FROM sessions WHERE token_hash = $1", [token])).rowCount, 0);
  });
  test("cookie HttpOnly e SameSite=Lax", async () => {
    const r = await client()("/api/auth/register", {
      method: "POST",
      body: { email: "cookie@test.invalid", password: PASSWORD, privacy: true },
    });
    const c = r.headers.get("set-cookie");
    assert.match(c, /HttpOnly/);
    assert.match(c, /SameSite=Lax/);
  });
  test("la risposta non contiene mai password_hash", async () => {
    const u = await newUser();
    for (const p of ["/api/auth/me", "/api/account", "/api/account/export"]) {
      assert.doesNotMatch(JSON.stringify((await u.c(p)).data), /password_hash|scrypt\$/, p);
    }
  });
  test("stessa risposta per password sbagliata ed email inesistente", async () => {
    const u = await newUser();
    const x = await client()("/api/auth/login", { method: "POST", body: { email: u.email, password: "sbagliata" } });
    const y = await client()("/api/auth/login", { method: "POST", body: { email: "nessuno@test.invalid", password: "sbagliata" } });
    assert.deepEqual([x.status, x.data], [y.status, y.data]);
  });
  test("dopo il logout il vecchio cookie non vale più", async () => {
    const u = await newUser();
    const old = u.c.cookie();
    await u.c("/api/auth/logout", { method: "POST" });
    assert.equal((await client()("/api/account", { headers: { Cookie: old } })).status, 401);
  });
  test("una sessione scaduta non vale", async () => {
    const u = await newUser();
    await query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE user_id = $1", [u.id]);
    assert.equal((await u.c("/api/account")).status, 401);
  });
  test("dopo 20 tentativi dallo stesso IP arriva 429", async () => {
    const c = client();
    let last;
    for (let i = 0; i < 21; i++) last = await c("/api/auth/login", { method: "POST", body: { email: "x@test.invalid", password: "no" } });
    assert.equal(last.status, 429);
  });
  test("password troppo corta o privacy non accettata: niente account", async () => {
    const c = client();
    assert.equal((await c("/api/auth/register", { method: "POST", body: { email: "a@test.invalid", password: "corta", privacy: true } })).status, 400);
    assert.equal((await c("/api/auth/register", { method: "POST", body: { email: "a@test.invalid", password: PASSWORD } })).status, 400);
  });
  test(
    "due registrazioni in contemporanea con la stessa email: 201 e 409, mai 500",
    async () => {
      const statuses = [];
      const log = console.error;
      console.error = () => {};
      try {
        for (let i = 0; i < 5; i++) {
          const body = { email: `${crypto.randomUUID()}@test.invalid`, password: PASSWORD, privacy: true };
          const rs = await Promise.all([1, 2, 3, 4].map(() => client()("/api/auth/register", { method: "POST", body })));
          statuses.push(...rs.map((r) => r.status));
        }
      } finally {
        console.error = log;
      }
      assert.deepEqual(statuses.filter((s) => s >= 500), []);
    },
  );
});

describe("reset password", { skip }, () => {
  async function tokenFor(userId, hours = 2) {
    const token = crypto.randomBytes(32).toString("base64url");
    await query("INSERT INTO auth_tokens VALUES ($1, $2, 'reset', now() + $3::interval)", [
      crypto.createHash("sha256").update(token).digest("hex"), userId, `${hours} hours`,
    ]);
    return token;
  }
  const reset = (token) => client()("/api/auth/reset", { method: "POST", body: { token, password: `${PASSWORD}-nuova` } });

  test("il link vale una volta sola", async () => {
    const t = await tokenFor((await newUser()).id);
    assert.equal((await reset(t)).status, 200);
    assert.equal((await reset(t)).status, 400);
  });
  test("un link scaduto non vale", async () => {
    assert.equal((await reset(await tokenFor((await newUser()).id, -1))).status, 400);
  });
  test("un link di conferma email non serve a cambiare password", async () => {
    const t = await tokenFor((await newUser()).id);
    await query("UPDATE auth_tokens SET purpose = 'verify'");
    assert.equal((await reset(t)).status, 400);
  });
  test("il reset butta fuori le sessioni già aperte", async () => {
    const u = await newUser();
    assert.equal((await reset(await tokenFor(u.id))).status, 200);
    assert.equal((await u.c("/api/account")).status, 401);
  });
});

describe("input ostili", { skip }, () => {
  test("richiesta da un altro sito (CSRF): 403", async () => {
    const u = await newUser();
    const r = await u.c("/api/account/consents", { method: "PUT", body: { marketing: true }, headers: { Origin: "https://sito-cattivo.example" } });
    assert.equal(r.status, 403);
  });
  test("non ci si può dare Premium da soli passando plan nelle impostazioni", async () => {
    const u = await newUser();
    await u.c("/api/account/settings", { method: "PUT", body: { plan: "premium" } });
    assert.equal((await u.c("/api/auth/me")).data.user.plan, "free");
  });
  test("SQL injection nel nome del progetto: resta testo", async () => {
    const u = await newUser();
    const name = "'; DROP TABLE users; --";
    const p = await u.c("/api/projects", { method: "POST", body: project(name) });
    assert.equal((await u.c(`/api/projects/${p.data.id}`)).data.name, name);
    assert.equal((await query("SELECT to_regclass('users') AS t")).rows[0].t, "users");
  });
  test("id che non sono UUID: 404, non 500", async () => {
    const u = await newUser();
    for (const id of ["1", "abc", "%27%20OR%201=1"]) assert.equal((await u.c(`/api/projects/${id}`)).status, 404, id);
  });
  test("JSON rotto: 400", async () => {
    const r = await realFetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{rotto" });
    assert.equal(r.status, 400);
  });
  test("corpo oltre 1 MB: 413", async () => {
    const r = await client()("/api/auth/login", { method: "POST", body: { x: "a".repeat(1_100_000) } });
    assert.equal(r.status, 413);
  });
  test("intestazioni di sicurezza presenti", async () => {
    const h = (await client()("/api/health")).headers;
    assert.equal(h.get("x-content-type-options"), "nosniff");
    assert.equal(h.get("x-frame-options"), "DENY");
    assert.equal(h.get("x-powered-by"), null);
  });
  test(
    "un anonimo non può riempire il database di progetti senza limiti",
    async () => {
      const c = client();
      const headers = { "X-Owner-Key": crypto.randomUUID() };
      const body = { name: "x", data: { beds: [], riempitivo: "a".repeat(900_000) } };
      let accepted = 0;
      for (let i = 0; i < 150; i++) if ((await c("/api/projects", { method: "POST", body, headers })).status === 201) accepted++;
      assert.ok(accepted < 150, `accettati ${accepted} progetti da ~900 KB dallo stesso IP e dispositivo`);
    },
  );
  test("il limite vale per i progetti nuovi, non per il salvataggio di uno esistente", async () => {
    const c = client();
    const headers = { "X-Owner-Key": crypto.randomUUID() };
    const first = await c("/api/projects", { method: "POST", body: project(), headers });
    for (let i = 1; i < 30; i++) assert.equal((await c("/api/projects", { method: "POST", body: project(), headers })).status, 201);
    assert.equal((await c("/api/projects", { method: "POST", body: project(), headers })).status, 429);
    for (let i = 0; i < 50; i++) assert.equal((await c(`/api/projects/${first.data.id}`, { method: "PUT", body: project(`v${i}`), headers })).status, 200);
  });
  test("massimo 100 progetti per proprietario, anche cambiando IP", async () => {
    const u = await newUser();
    await query("INSERT INTO projects (owner_key, name, data) SELECT $1, 'x', '{}' FROM generate_series(1, 100)", [`user:${u.id}`]);
    assert.equal((await u.c("/api/projects", { method: "POST", body: project() })).status, 409);
  });
  test("IP del visitatore: CF-Connecting-IP solo su Render", async () => {
    const { clientIp } = await import("../server/auth.js");
    const req = { ip: "172.71.1.1", get: (h) => (h === "CF-Connecting-IP" ? "203.0.113.9" : undefined) };
    assert.equal(clientIp(req, { RENDER: "true" }), "203.0.113.9");
    assert.equal(clientIp(req, {}), "172.71.1.1");
    assert.equal(clientIp({ ip: "172.71.1.1", get: () => undefined }, { RENDER: "true" }), "172.71.1.1");
  });
  test(
    "l'indirizzo push scelto dall'utente non fa collegare il server alla rete interna (SSRF)",
    async () => {
      let connections = 0;
      const internal = net.createServer((s) => { connections++; s.destroy(); });
      await new Promise((r) => internal.listen(0, "127.0.0.1", r));
      const log = console.warn;
      console.warn = () => {};
      try {
        const u = await newUser();
        const ecdh = crypto.createECDH("prime256v1");
        await u.c("/api/account/push", {
          method: "POST",
          body: {
            endpoint: `https://127.0.0.1:${internal.address().port}/interno`,
            keys: { p256dh: ecdh.generateKeys("base64url"), auth: crypto.randomBytes(16).toString("base64url") },
          },
        });
        // anche se fosse già nel database da prima della correzione
        await query("INSERT INTO push_subscriptions VALUES ($1, $2, $3)", [
          `https://127.0.0.1:${internal.address().port}/vecchio`, u.id,
          JSON.stringify({ p256dh: ecdh.getPublicKey("base64url"), auth: crypto.randomBytes(16).toString("base64url") }),
        ]);
        await u.c("/api/account/test-notification", { method: "POST", body: {} });
      } finally {
        console.warn = log;
        internal.close();
      }
      assert.equal(connections, 0);
    },
  );
});

test("indirizzi push: solo i servizi dei browser", async () => {
  const { isPushEndpoint } = await import("../server/notify.js");
  for (const ok of ["https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/QG", "https://wns2-par02p.notify.windows.com/w/?token=x"]) assert.ok(isPushEndpoint(ok), ok);
  for (const no of ["http://fcm.googleapis.com/x", "https://127.0.0.1/x", "https://169.254.169.254/", "https://fcm.googleapis.com.evil.example/x", "https://evilpush.apple.com.example/", "https://fcm.googleapis.com:8443/x", "https://user@fcm.googleapis.com/x", "non-un-url"]) assert.ok(!isPushEndpoint(no), no);
});

describe("consulente IA", { skip }, () => {
  beforeEach(async () => {
    await query("DELETE FROM ai_usage");
    gemini.calls = 0;
    gemini.delayMs = 0;
    config.gemini.dailyLimit = 230;
  });
  const ask = (u) => u.c("/api/suggest", { method: "POST", body: suggestion() });

  test("senza account: 401 e nessuna chiamata a Gemini", async () => {
    assert.equal((await client()("/api/suggest", { method: "POST", body: suggestion() })).status, 401);
    assert.equal(gemini.calls, 0);
  });
  test("piano gratis: la seconda proposta è bloccata", async () => {
    const u = await newUser();
    assert.equal((await ask(u)).status, 200);
    assert.equal((await ask(u)).status, 429);
    assert.equal(gemini.calls, 1);
  });
  test("stesso utente, 10 richieste insieme: parte una sola chiamata", async () => {
    const u = await newUser();
    gemini.delayMs = 300;
    await Promise.all(Array.from({ length: 10 }, () => ask(u)));
    assert.equal(gemini.calls, 1);
  });
  test(
    "cancellare e ricreare l'account non azzera la quota",
    async () => {
      const email = "furbo@test.invalid";
      for (let i = 0; i < 5; i++) {
        const u = await newUser(email);
        await ask(u);
        assert.equal((await u.c("/api/account", { method: "DELETE", body: { password: PASSWORD } })).status, 200);
      }
      assert.equal(gemini.calls, 1);
    },
  );
  test(
    "cancellare l'account non fa scendere il contatore del tetto giornaliero",
    async () => {
      config.gemini.dailyLimit = 1;
      const a = await newUser();
      assert.equal((await ask(a)).status, 200);
      await a.c("/api/account", { method: "DELETE", body: { password: PASSWORD } });
      assert.equal((await ask(await newUser())).status, 429);
    },
  );
  test("dopo 48 ore l'impronta dell'email viene tolta", async () => {
    const u = await newUser();
    assert.equal((await ask(u)).status, 200);
    await query("UPDATE ai_usage SET created_at = now() - interval '49 hours'");
    assert.equal((await ask(u)).status, 200);
    assert.equal((await query("SELECT 1 FROM ai_usage WHERE user_hash IS NOT NULL AND created_at < now() - interval '48 hours'")).rowCount, 0);
  });
  test(
    "il tetto giornaliero regge con più utenti nello stesso istante",
    async () => {
      const users = [];
      for (let i = 0; i < 12; i++) users.push(await newUser());
      config.gemini.dailyLimit = 2;
      gemini.delayMs = 300;
      await Promise.all(users.map(ask));
      assert.ok(gemini.calls <= 2, `tetto 2, chiamate partite ${gemini.calls}`);
    },
  );
});

describe("Premium e Paddle", { skip }, () => {
  const plan = async (u) => (await u.c("/api/auth/me")).data.user.plan;

  test("webhook senza firma: 401 e nessun Premium", async () => {
    const u = await newUser();
    const log = console.warn;
    console.warn = () => {};
    const r = await realFetch(`${base}/api/billing/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(subscriptionEvent(u.id, "pri_mese")),
    });
    console.warn = log;
    assert.equal(r.status, 401);
    assert.equal(await plan(u), "free");
  });
  test("webhook firmato col prezzo giusto: Premium", async () => {
    const u = await newUser();
    assert.equal((await signedWebhook(subscriptionEvent(u.id, "pri_mese"))).status, 200);
    assert.equal(await plan(u), "premium");
  });
  test("lo stesso avviso due volte si applica una volta sola", async () => {
    const e = subscriptionEvent((await newUser()).id, "pri_mese");
    await signedWebhook(e);
    assert.equal((await (await signedWebhook(e)).json()).duplicate, true);
  });
  test("un avviso più vecchio non riattiva un abbonamento disdetto", async () => {
    const u = await newUser();
    const first = subscriptionEvent(u.id, "pri_mese");
    const canceled = structuredClone(first);
    canceled.event_id += "_fine";
    canceled.event_type = "subscription.canceled";
    canceled.data.status = "canceled";
    canceled.data.updated_at = new Date(Date.now() + 60000).toISOString();
    await signedWebhook(canceled);
    await signedWebhook(first);
    assert.equal(await plan(u), "free");
  });
  test(
    "un abbonamento a un prezzo che non è Premium non dà Premium",
    async () => {
      const u = await newUser();
      assert.equal((await signedWebhook(subscriptionEvent(u.id, "pri_altro_prodotto"))).status, 200);
      assert.equal(await plan(u), "free");
    },
  );
});

describe("Premium già attivo", { skip }, () => {
  test("se cambia il listino, chi è già abbonato resta aggiornato", async () => {
    const u = await newUser();
    const e = subscriptionEvent(u.id, "pri_anno");
    assert.equal((await signedWebhook(e)).status, 200);
    const later = structuredClone(e);
    later.event_id += "_listino";
    later.event_type = "subscription.updated";
    later.data.items[0].price.id = "pri_listino_nuovo";
    later.data.status = "canceled";
    later.data.updated_at = new Date(Date.now() + 60000).toISOString();
    assert.equal((await signedWebhook(later)).status, 200);
    assert.equal((await query("SELECT status FROM subscriptions WHERE id = $1", [e.data.id])).rows[0].status, "canceled");
  });
});

describe("salvataggi in contemporanea", { skip }, () => {
  test("un lavoro segnato come fatto resta segnato", async () => {
    const u = await newUser();
    await u.c("/api/account/task-state", { method: "POST", body: { id: "potatura", action: "done" } });
    assert.ok((await u.c("/api/account")).data.settings.taskState.potatura.done);
  });
  test("impostazioni diverse salvate insieme restano tutte", async () => {
    const u = await newUser();
    const put = (body) => u.c("/api/account/settings", { method: "PUT", body });
    await Promise.all([put({ climate: "sud" }), put({ pets: ["cat"] }), put({ notify: { hour: 19 } }), put({ notify: { push: true } }), put({ artStyle: "classico" })]);
    const s = (await u.c("/api/account")).data.settings;
    assert.deepEqual([s.climate, s.pets, s.notify.hour, s.notify.push, s.artStyle, s.notify.emailWeekly], ["sud", ["cat"], 19, true, "classico", true]);
  });
  test(
    "20 lavori segnati insieme restano tutti segnati",
    async () => {
      const u = await newUser();
      await Promise.all(Array.from({ length: 20 }, (_, i) => u.c("/api/account/task-state", { method: "POST", body: { id: `t${i}`, action: "done" } })));
      assert.equal(Object.keys((await u.c("/api/account")).data.settings.taskState).length, 20);
    },
  );
});
