/* global process */
// I percorsi che, se si rompono, fanno perdere utenti o dati.
import { expect, test } from "@playwright/test";
import pg from "pg";
import crypto from "node:crypto";

const password = crypto.randomBytes(12).toString("hex");
let n = 0;

test.beforeEach(async ({ context }) => {
  // un IP diverso per test, altrimenti scatta il limite sui tentativi di accesso
  await context.setExtraHTTPHeaders({ "X-Forwarded-For": `10.7.0.${++n}` });
  await context.addInitScript(() => {
    localStorage.setItem("aiuolalab.tourDone", "true");
    localStorage.setItem("aiuolalab.consent", JSON.stringify({ version: 2, necessary: true, external: false }));
  });
});

async function register(page) {
  const email = `${crypto.randomUUID()}@test.invalid`;
  await page.goto("/registrati");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.getByRole("checkbox", { name: /Accetto/ }).check();
  await page.locator(".auth-submit").click();
  await expect(page).toHaveURL(/\/account/);
  return email;
}

async function logout(page) {
  await page.getByRole("button", { name: "Esci", exact: true }).click();
  await expect(page.locator(".nav-login")).toBeAttached();
}

const beds = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("aiuolalab.current") || "{}").beds?.length ?? 0);

async function openEditor(page) {
  await page.goto("/gardencanvas");
  // chiude il tour e la scelta dello stile, se compaiono
  for (const name of [/Salta/, /Inizia da zero|Foglio bianco|Parti da zero/]) {
    const b = page.getByRole("button", { name }).first();
    if (await b.isVisible({ timeout: 1500 }).catch(() => false)) await b.click();
  }
}

async function drawBed(page) {
  await page.getByRole("button", { name: /Disegna aiuola/ }).first().click();
  const box = await page.locator(".konvajs-content").boundingBox();
  const at = (fx, fy) => page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
  for (const [x, y] of [[0.3, 0.3], [0.6, 0.3], [0.6, 0.6], [0.3, 0.6]]) {
    await at(x, y);
    await page.waitForTimeout(450);
  }
  await page.locator(".garden-toolbar .tool-btn.is-primary").click();
  await expect.poll(() => beds(page)).toBe(1);
}

test.describe("pagine pubbliche", () => {
  for (const path of ["/", "/piante", "/stili", "/guida", "/gardencanvas", "/accedi", "/registrati", "/privacy", "/cookie", "/termini", "/prezzi", "/contatti"]) {
    test(`${path} si apre senza errori JavaScript`, async ({ page }) => {
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const res = await page.goto(path);
      expect(res.status()).toBeLessThan(400);
      await expect(page.locator("main")).not.toBeEmpty();
      await page.waitForTimeout(500);
      expect(errors).toEqual([]);
    });
  }
  test("un indirizzo inesistente risponde 404", async ({ page }) => {
    expect((await page.goto("/questa-non-esiste")).status()).toBe(404);
  });
});

test.describe("account", () => {
  test("registrazione, uscita e nuovo accesso", async ({ page }) => {
    const email = await register(page);
    await logout(page);
    await page.goto("/accedi");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator(".auth-submit").click();
    await expect(page.locator(".user-chip")).toBeAttached();
  });
  test("dopo l'accesso si arriva sul calendario", async ({ page }) => {
    const email = await register(page);
    await logout(page);
    await page.goto("/accedi");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator(".auth-submit").click();
    await expect(page.locator(".user-chip")).toBeAttached();
    await page.waitForTimeout(1500);
    expect(new URL(page.url()).pathname).toBe("/calendario");
  });
  test("password sbagliata: messaggio di errore", async ({ page }) => {
    await page.goto("/accedi");
    await page.locator("#email").fill("nessuno@test.invalid");
    await page.locator("#password").fill("sbagliatissima");
    await page.locator(".auth-submit").click();
    await expect(page.getByText("Email o password non corrette.")).toBeVisible();
  });
});

test.describe("editor", () => {
  test("l'aiuola disegnata c'è ancora dopo aver ricaricato", async ({ page }) => {
    await openEditor(page);
    await drawBed(page);
    await page.reload();
    await expect.poll(() => beds(page)).toBe(1);
  });
  test("con l'account il progetto arriva sul server", async ({ page }) => {
    await register(page);
    await openEditor(page);
    await drawBed(page);
    await expect
      .poll(async () => (await (await page.request.get("/api/projects")).json()).length, { timeout: 15_000 })
      .toBeGreaterThan(0);
  });
  test("il link condiviso si apre da un altro browser e la revoca lo spegne", async ({ page, browser }) => {
    await register(page);
    const created = await (await page.request.post("/api/projects", {
      data: { name: "Bordura di prova", data: { beds: [] } },
    })).json();
    const { shareToken } = await (await page.request.post(`/api/projects/${created.id}/share`)).json();
    const other = await browser.newContext();
    const guest = await other.newPage();
    await guest.goto(`/condiviso/${shareToken}`);
    await expect(guest.getByText("Bordura di prova").first()).toBeVisible();
    expect((await page.request.delete(`/api/projects/${created.id}/share`)).status()).toBe(204);
    expect((await guest.request.get(`/api/shared/${shareToken}`)).status()).toBe(404);
    await other.close();
  });
  test("dopo il logout chi usa lo stesso PC non vede il giardino di prima", async ({ page }) => {
    await register(page);
    await openEditor(page);
    await drawBed(page);
    await expect
      .poll(async () => (await (await page.request.get("/api/projects")).json()).length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    await page.goto("/account");
    await logout(page);
    expect(await beds(page)).toBe(0);
  });
});

test.describe("uscita senza perdere lavoro", () => {
  test("uscendo subito dopo aver disegnato, rientrando il giardino c'è", async ({ page }) => {
    const email = await register(page);
    await openEditor(page);
    await drawBed(page);
    // meno dei 2,5 secondi del salvataggio automatico: deve salvare il logout
    await page.locator(".user-chip").click();
    await page.getByRole("menuitem", { name: "Esci" }).click();
    await expect(page.locator(".nav-login")).toBeAttached();
    expect(await beds(page)).toBe(0);
    await page.goto("/accedi");
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    await page.locator(".auth-submit").click();
    await expect.poll(() => beds(page)).toBe(1);
  });
  test("un progetto nuovo ancora vuoto non viene sostituito da quello vecchio ricaricando", async ({ page }) => {
    await register(page);
    await openEditor(page);
    await drawBed(page);
    await expect.poll(async () => (await (await page.request.get("/api/projects")).json()).length).toBe(1);
    await page.goto("/privacy");
    await page.evaluate(() => localStorage.removeItem("aiuolalab.current"));
    await page.reload();
    await expect(page.locator(".user-chip")).toBeAttached();
    expect(await beds(page)).toBe(0);
  });
  test("se il salvataggio non riesce chiede conferma, e annullando non si perde nulla", async ({ page }) => {
    await register(page);
    await openEditor(page);
    await drawBed(page);
    await page.route("**/api/projects**", (route) => route.abort());
    let asked = "";
    page.once("dialog", (d) => {
      asked = d.message();
      d.dismiss();
    });
    await page.locator(".user-chip").click();
    await page.getByRole("menuitem", { name: "Esci" }).click();
    await expect.poll(() => asked).toContain("Non riesco a salvare");
    expect(await beds(page)).toBe(1);
    expect((await page.request.get("/api/account")).status()).toBe(200);
  });
});

test.describe("sessione scaduta su un computer condiviso", () => {
  // scaduta la sessione, l'app mette da parte i dati e ricarica la pagina una volta
  async function expireSession(page, context) {
    await context.clearCookies();
    let loads = 0;
    const count = () => loads++;
    page.on("load", count);
    await page.goto("/privacy");
    await expect.poll(() => loads).toBeGreaterThanOrEqual(2);
    page.off("load", count);
    await expect(page.locator(".nav-login")).toBeAttached();
  }

  test("chi arriva dopo non vede il giardino di prima, e chi l'ha disegnato lo ritrova", async ({ page, context }) => {
    const first = await register(page);
    await openEditor(page);
    await drawBed(page);
    await expect.poll(async () => (await (await page.request.get("/api/projects")).json()).length).toBe(1);
    await expireSession(page, context);
    expect(await beds(page)).toBe(0);

    await register(page);
    await openEditor(page);
    expect(await beds(page)).toBe(0);
    expect(await (await page.request.get("/api/projects")).json()).toEqual([]);

    await expireSession(page, context);
    await page.goto("/accedi");
    await page.locator("#email").fill(first);
    await page.locator("#password").fill(password);
    await page.locator(".auth-submit").click();
    await expect.poll(() => beds(page)).toBe(1);
  });
});

test.describe("link ricevuti per email", () => {
  // in questi test le email sono spente: il link lo creo direttamente nel database
  async function linkToken(email, purpose) {
    const db = new pg.Client({ connectionString: process.env.E2E_DATABASE_URL });
    await db.connect();
    const token = crypto.randomUUID();
    await db.query("INSERT INTO auth_tokens SELECT $1, id, $3, now() + interval '1 hour' FROM users WHERE email = $2", [
      crypto.createHash("sha256").update(token).digest("hex"), email, purpose,
    ]);
    await db.end();
    return token;
  }

  test("la conferma dell'indirizzo chiede di accedere, poi si completa", async ({ page, context }) => {
    const email = await register(page);
    const token = await linkToken(email, "verify");
    await context.clearCookies();
    await page.goto(`/account?verifica=${token}`);
    await expect(page.getByText(/Per confermare l'indirizzo accedi/)).toBeVisible();
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    const confirmed = page.waitForResponse((r) => r.url().endsWith("/api/auth/verify") && r.status() === 200);
    await page.locator(".auth-submit").click();
    await confirmed;
  });

  test("il reset mostra di chi è l'account e dopo chiede di accedere", async ({ page, context }) => {
    const email = await register(page);
    const token = await linkToken(email, "reset");
    await context.clearCookies();
    await page.goto(`/account?reset=${token}`);
    await expect(page.getByText(/Stai scegliendo la password dell'account/)).toContainText(email);
    await page.locator("#password").fill(`${password}-nuova`);
    await page.locator(".auth-submit").click();
    await expect(page.getByText(/Password salvata: ora accedi/)).toBeVisible();
    expect((await (await page.request.get("/api/auth/me")).json()).user).toBeNull();
  });
});

test.describe("telefono", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  for (const path of ["/", "/piante", "/gardencanvas", "/registrati", "/prezzi"]) {
    test(`${path} non scorre in orizzontale`, async ({ page }) => {
      await page.goto(path);
      await page.waitForTimeout(800);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    });
  }
});
