// Regressioni sui pagamenti e sul furto di account: ogni test ripete un attacco
// e controlla che non riesca. Postgres vero in un database tutto suo; Paddle,
// Brevo e Google sono finti, nessuna chiamata esce dal computer.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import pg from "pg";

const DB = process.env.TEST_DATABASE_URL;
const skip = DB ? false : "serve TEST_DATABASE_URL";
const DB_NAME = `aiuolalab_pagamenti_${process.pid}`;
const SECRET = crypto.randomBytes(16).toString("hex");
const pw = () => crypto.randomBytes(12).toString("hex");
const randomEmail = () => `${crypto.randomUUID()}@test.invalid`;
const realFetch = globalThis.fetch;
const silent = { ...console };
let admin, server, base, query, appPool, runBillingJobs;
const paddle = { calls: [], txFail: false, subs: new Map(), customers: new Map(), refunds: [] };
const mails = [];
let google = null;
let n = 1;

function client() {
  const jar = new Map();
  const ip = `10.7.${Math.floor(n / 250)}.${n++ % 250}`;
  return async (path, { method = "GET", body, headers = {} } = {}) => {
    const res = await realFetch(base + path, {
      method,
      redirect: "manual",
      headers: {
        "X-Forwarded-For": ip,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(jar.size ? { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      if (i === pair.length - 1) jar.delete(pair.slice(0, i));
      else jar.set(pair.slice(0, i), pair.slice(i + 1));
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
}

const lastLink = async (to, key) => {
  // le email partono senza far aspettare la risposta
  for (let i = 0; i < 50; i++) {
    const m = mails.filter((x) => x.includes(to) && x.includes(`${key}=`)).at(-1);
    if (m) return decodeURIComponent(m.match(new RegExp(`${key}=([A-Za-z0-9_%-]+)`))[1]);
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`nessuna email con ${key} per ${to}`);
};

async function newUser({ email = randomEmail(), verified = true } = {}) {
  const c = client();
  const password = pw();
  const r = await c("/api/auth/register", { method: "POST", body: { email, password, privacy: true } });
  assert.equal(r.status, 201);
  if (verified) assert.equal((await c("/api/auth/verify", { method: "POST", body: { token: await lastLink(email, "verifica") } })).status, 200);
  return { c, email, password, id: r.data.user.id };
}
const checkout = (u) => u.c("/api/billing/checkout", { method: "POST", body: { interval: "month", acceptTerms: true } });
/** Utente con il suo cliente Paddle, come dopo aver premuto «Abbonati». */
async function payer() {
  const u = await newUser();
  assert.equal((await checkout(u)).status, 200);
  u.customer = paddle.calls.at(-1).body.customer_id;
  return u;
}

async function webhook(data, type = "subscription.created") {
  const body = JSON.stringify({ event_id: `evt_${crypto.randomUUID()}`, event_type: type, data });
  const ts = Math.floor(Date.now() / 1000);
  const h1 = crypto.createHmac("sha256", SECRET).update(`${ts}:${body}`).digest("hex");
  const r = await realFetch(`${base}/api/billing/webhook`, { method: "POST", headers: { "Paddle-Signature": `ts=${ts};h1=${h1}` }, body });
  assert.equal(r.status, 200);
  await runBillingJobs();
}
function sub(userId, customer, price = "pri_mese") {
  const s = {
    id: `sub_${crypto.randomUUID()}`,
    customer_id: customer,
    status: "active",
    custom_data: { user_id: userId },
    started_at: new Date().toISOString(),
    items: [{ price: { id: price, billing_cycle: { interval: "month" } } }],
    current_billing_period: { ends_at: new Date(Date.now() + 30 * 864e5).toISOString() },
    updated_at: new Date().toISOString(),
  };
  paddle.subs.set(s.id, s);
  return s;
}
const refundsFor = (s) => paddle.refunds.filter((id) => id === `txn_di_${s.id}`).length;
const plan = async (u) => (await u.c("/api/billing")).data.plan;
const portal = (u) => u.c("/api/billing/portal", { method: "POST", body: {} });
const withdraw = (u) => u.c("/api/billing/withdraw", { method: "POST", body: {} });

function fakePaddle(url, init) {
  const u = new URL(url);
  const method = init.method ?? "GET";
  const body = init.body ? JSON.parse(init.body) : null;
  paddle.calls.push({ method, path: u.pathname, body });
  let m;
  if (u.pathname === "/customers") {
    if (method === "GET") return Response.json({ data: [...paddle.customers.values()].filter((c) => c.email === u.searchParams.get("email")) });
    if ([...paddle.customers.values()].some((c) => c.email === body.email)) return Response.json({ error: { code: "customer_already_exists" } }, { status: 409 });
    const c = { id: `ctm_${crypto.randomUUID()}`, email: body.email, status: "active" };
    paddle.customers.set(c.id, c);
    return Response.json({ data: c }, { status: 201 });
  }
  if (method === "GET" && (m = u.pathname.match(/^\/customers\/([^/]+)$/))) return Response.json({ data: paddle.customers.get(m[1]) });
  if (method === "POST" && u.pathname === "/transactions") return Response.json({ data: { id: `txn_${crypto.randomUUID()}` } });
  if ((m = u.pathname.match(/^\/customers\/([^/]+)\/portal-sessions$/))) return Response.json({ data: { urls: { general: { overview: `https://portale.finto/${m[1]}` } } } });
  if ((m = u.pathname.match(/^\/subscriptions\/([^/]+)(\/cancel)?$/))) {
    const s = paddle.subs.get(m[1]);
    if (method === "GET") return Response.json({ data: s });
    if (s.status === "canceled") return Response.json({ error: { code: "subscription_update_when_canceled" } }, { status: 400 });
    if (body.effective_from === "immediately") s.status = "canceled";
    else s.scheduled_change = { action: "cancel", effective_at: s.current_billing_period.ends_at };
    s.updated_at = new Date().toISOString();
    return Response.json({ data: s });
  }
  if (method === "GET" && u.pathname === "/transactions") {
    if (paddle.txFail) return Response.json({ error: { detail: "timeout" } }, { status: 500 });
    return Response.json({ data: [{ id: `txn_di_${u.searchParams.get("subscription_id")}` }] });
  }
  if (u.pathname === "/adjustments") {
    if (method === "GET") return Response.json({ data: paddle.refunds.filter((id) => id === u.searchParams.get("transaction_id")).map(() => ({ status: "pending_approval" })) });
    paddle.refunds.push(body.transaction_id);
    return Response.json({ data: { id: "adj" } });
  }
  throw new Error(`Paddle finto: ${method} ${url}`);
}

async function googleLogin(email, gsub) {
  const c = client();
  const start = await c("/api/auth/google");
  const loc = new URL(start.headers.get("location"));
  const claims = { iss: "https://accounts.google.com", aud: "client-finto", exp: Date.now() / 1000 + 600, nonce: loc.searchParams.get("nonce"), sub: gsub, email, email_verified: true };
  google = `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.x`;
  const cb = await c(`/api/auth/google/callback?code=abc&state=${loc.searchParams.get("state")}`);
  assert.equal(cb.status, 302);
  return c;
}

async function resetToken(u) {
  await client()("/api/auth/forgot", { method: "POST", body: { email: u.email } });
  return lastLink(u.email, "reset");
}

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
    PADDLE_API_KEY: "chiave-finta-per-i-test",
    PADDLE_CLIENT_TOKEN: "token-finto-per-i-test",
    PADDLE_WEBHOOK_SECRET: SECRET,
    PADDLE_PRICE_MONTHLY: "pri_mese",
    PADDLE_PRICE_YEARLY: "pri_anno",
    PADDLE_ENV: "",
    BREVO_API_KEY: "chiave-finta-per-i-test",
    SMTP_HOST: "",
    SENTRY_DSN: "",
    APP_URL: "http://localhost:5173",
    GOOGLE_CLIENT_ID: "client-finto",
    GOOGLE_CLIENT_SECRET: "finto-per-i-test",
  });
  globalThis.fetch = async (input, init = {}) => {
    const s = String(input);
    if (s.startsWith("https://sandbox-api.paddle.com/")) return fakePaddle(s, init);
    if (s.startsWith("https://api.brevo.com/")) {
      mails.push(String(init.body));
      return Response.json({ messageId: "x" }, { status: 201 });
    }
    if (s === "https://oauth2.googleapis.com/token") return Response.json({ id_token: google });
    throw new Error(`chiamata esterna non prevista nei test: ${s}`);
  };
  console.log = console.warn = console.error = () => {};
  const poolQuery = pg.Pool.prototype.query;
  pg.Pool.prototype.query = function (...args) {
    appPool = this;
    return poolQuery.apply(this, args);
  };
  const db = await import("../server/db.js");
  await db.initDatabase();
  query = db.query;
  ({ runBillingJobs } = await import("../server/billing.js"));
  const { createApp } = await import("../server/app.js");
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (!DB) return;
  Object.assign(console, silent);
  server?.close();
  await appPool?.end();
  await admin.query(`DROP DATABASE ${DB_NAME}`);
  await admin.end();
  globalThis.fetch = realFetch;
});

describe("pagamenti", { skip }, () => {
  test("pagare scrivendo l'email di un altro non dà il suo portale pagamenti", async () => {
    const vittima = await payer();
    const ladro = await payer();
    assert.notEqual(ladro.customer, vittima.customer);
    const s = sub(ladro.id, vittima.customer);
    await webhook(s);
    assert.equal(await plan(ladro), "free");
    assert.equal((await portal(ladro)).status, 404);
    assert.equal(s.status, "canceled");
    assert.equal(refundsFor(s), 1, "chi ha pagato viene rimborsato");
  });

  test("il portale si apre solo sul proprio cliente, con la propria email", async () => {
    const u = await payer();
    await webhook(sub(u.id, u.customer));
    assert.equal((await portal(u)).data.url, `https://portale.finto/${u.customer}`);
    paddle.customers.get(u.customer).email = randomEmail();
    assert.equal((await portal(u)).status, 403);
  });

  test("senza email confermata non si arriva al checkout", async () => {
    const u = await newUser({ verified: false });
    assert.equal((await checkout(u)).status, 403);
  });

  test("un cliente Paddle già legato a un altro account non si collega", async () => {
    const a = await payer();
    const b = await newUser();
    paddle.customers.get(a.customer).email = b.email;
    assert.equal((await checkout(b)).status, 409);
  });

  test("abbonati, recedi, riabbonati: il rimborso automatico vale una volta sola", async () => {
    const u = await payer();
    const primo = sub(u.id, u.customer);
    await webhook(primo);
    assert.equal((await withdraw(u)).status, 200);
    assert.equal(refundsFor(primo), 1);
    const secondo = sub(u.id, u.customer);
    await webhook(secondo);
    assert.equal(await plan(u), "premium");
    const { data } = await u.c("/api/billing");
    assert.equal(data.subscription.canWithdraw, false);
    assert.equal(data.subscription.withdrawByContact, true);
    assert.equal((await withdraw(u)).status, 400);
    assert.equal(refundsFor(secondo), 0);
  });

  test("due checkout pagati entrambi: il secondo viene disdetto e rimborsato", async () => {
    const u = await payer();
    const a = sub(u.id, u.customer);
    const b = sub(u.id, u.customer);
    await webhook(a);
    await webhook(b);
    assert.deepEqual([a.status, b.status], ["active", "canceled"]);
    assert.deepEqual([refundsFor(a), refundsFor(b)], [0, 1]);
    assert.equal(await plan(u), "premium");
  });

  test("Paddle cade durante il recesso: il rimborso riparte da solo, una volta sola", async () => {
    const u = await payer();
    const s = sub(u.id, u.customer);
    await webhook(s);
    paddle.txFail = true;
    const r = await withdraw(u);
    assert.equal(r.status, 200);
    assert.equal(r.data.refundRequested, false);
    assert.equal(s.status, "canceled");
    assert.equal(refundsFor(s), 0);
    paddle.txFail = false;
    await runBillingJobs();
    assert.equal(refundsFor(s), 1);
    await runBillingJobs();
    assert.equal(refundsFor(s), 1);
  });

  test("rimborso già chiesto ma non registrato: non se ne chiede un secondo", async () => {
    const u = await payer();
    const s = sub(u.id, u.customer);
    await webhook(s);
    assert.equal((await withdraw(u)).status, 200);
    await query("UPDATE billing_jobs SET stage = 'rimborso' WHERE subscription_id = $1", [s.id]);
    await runBillingJobs();
    assert.equal(refundsFor(s), 1);
  });

  test("account cancellato col checkout aperto: il pagamento viene disdetto e rimborsato", async () => {
    const u = await payer();
    assert.equal((await u.c("/api/account", { method: "DELETE", body: { password: u.password } })).status, 200);
    const s = sub(u.id, u.customer, "pri_anno");
    await webhook(s);
    assert.equal(s.status, "canceled");
    assert.equal(refundsFor(s), 1);
  });

  test("un avviso in ritardo per un abbonamento chiuso cancellando l'account non rimborsa", async () => {
    const u = await payer();
    const s = sub(u.id, u.customer);
    await webhook(s);
    assert.equal((await u.c("/api/account", { method: "DELETE", body: { password: u.password } })).status, 200);
    await webhook(s, "subscription.canceled");
    assert.equal(refundsFor(s), 0);
  });

  test("abbonamento passato a un prezzo da pochi centesimi: niente più Premium", async () => {
    const u = await payer();
    const s = sub(u.id, u.customer);
    await webhook(s);
    assert.equal(await plan(u), "premium");
    await webhook({ ...s, items: [{ price: { id: "pri_adesivo" } }], updated_at: new Date(Date.now() + 5000).toISOString() }, "subscription.updated");
    assert.equal(await plan(u), "free");
    await webhook({ ...s, updated_at: new Date(Date.now() + 10000).toISOString() }, "subscription.updated");
    assert.equal(await plan(u), "premium");
  });
});

describe("account", { skip }, () => {
  test("il link di conferma non vale se non lo apre chi ha creato l'account", async () => {
    const ladro = await newUser({ verified: false });
    const token = await lastLink(ladro.email, "verifica");
    const verify = (c) => c("/api/auth/verify", { method: "POST", body: { token } });
    assert.equal((await verify(client())).status, 401);
    assert.equal((await verify((await newUser()).c)).status, 401);
    assert.equal((await query("SELECT email_verified_at FROM users WHERE id = $1", [ladro.id])).rows[0].email_verified_at, null);
    // la vittima poi entra con Google: la password scelta dal ladro non vale più
    await googleLogin(ladro.email, "google-della-vittima");
    assert.equal((await client()("/api/auth/login", { method: "POST", body: { email: ladro.email, password: ladro.password } })).status, 401);
    assert.equal((await verify(ladro.c)).status, 400, "il link è stato annullato");
  });

  test("chi ha creato l'account conferma normalmente, col link di prima", async () => {
    const u = await newUser({ verified: false });
    const token = await lastLink(u.email, "verifica");
    assert.equal((await client()("/api/auth/verify", { method: "POST", body: { token } })).status, 401);
    assert.equal((await u.c("/api/auth/verify", { method: "POST", body: { token } })).status, 200);
  });

  test("scegliere la password da un link di reset non fa entrare nell'account", async () => {
    const chiave = crypto.randomUUID();
    const h = { "X-Owner-Key": chiave };
    const vittima = client();
    const p = await vittima("/api/projects", { method: "POST", headers: h, body: { name: "Casa mia", data: { beds: [] } } });
    assert.equal(p.status, 201);
    const ladro = await newUser();
    const token = await resetToken(ladro);
    assert.deepEqual((await vittima("/api/auth/reset/info", { method: "POST", body: { token } })).data, { email: ladro.email });
    assert.equal((await vittima("/api/auth/reset", { method: "POST", body: { token, password: pw() } })).status, 200);
    assert.equal((await vittima("/api/auth/me")).data.user, null);
    assert.equal((await vittima("/api/projects", { headers: h })).status, 200);
    const { rows } = await query("SELECT owner_key FROM projects WHERE id = $1", [p.data.id]);
    assert.notEqual(rows[0].owner_key, `user:${ladro.id}`);
  });

  test("un link di condivisione creato prima del recupero con Google si spegne", async () => {
    const ladro = await newUser({ verified: false });
    const p = await ladro.c("/api/projects", { method: "POST", body: { name: "Il mio giardino", data: { beds: [] } } });
    const { data } = await ladro.c(`/api/projects/${p.data.id}/share`, { method: "POST", body: {} });
    assert.equal((await client()(`/api/shared/${data.shareToken}`)).status, 200);
    await googleLogin(ladro.email, "google-condivisione");
    assert.equal((await client()(`/api/shared/${data.shareToken}`)).status, 404);
  });

  test("il reset della password stacca notifiche, link di condivisione e sessioni", async () => {
    const u = await newUser();
    const p = await u.c("/api/projects", { method: "POST", body: { name: "Orto", data: { beds: [] } } });
    const { data } = await u.c(`/api/projects/${p.data.id}/share`, { method: "POST", body: {} });
    await query("INSERT INTO push_subscriptions VALUES ('https://fcm.googleapis.com/fcm/send/telefono-del-ladro', $1, '{}')", [u.id]);
    assert.equal((await client()("/api/auth/reset", { method: "POST", body: { token: await resetToken(u), password: pw() } })).status, 200);
    assert.equal((await query("SELECT 1 FROM push_subscriptions WHERE user_id = $1", [u.id])).rowCount, 0);
    assert.equal((await client()(`/api/shared/${data.shareToken}`)).status, 404);
    assert.equal((await u.c("/api/account")).status, 401);
  });
});
