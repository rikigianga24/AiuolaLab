/* global process */
// Test end-to-end: compila l'app, la avvia con un database di prova e la usa
// con un browser vero. Serve E2E_DATABASE_URL, che deve puntare a un database
// usa e getta: i test ci creano utenti e progetti.
import { defineConfig } from "@playwright/test";

const db = process.env.E2E_DATABASE_URL;
if (!db) throw new Error("Imposta E2E_DATABASE_URL con un Postgres di prova (mai quello di Supabase in produzione)");

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 45_000,
  use: {
    baseURL: "http://localhost:3177",
    channel: process.env.E2E_CHANNEL || "chrome",
    serviceWorkers: "block",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npm run build && node server/index.js",
    url: "http://localhost:3177/api/uptime",
    timeout: 120_000,
    env: {
      PORT: "3177",
      APP_URL: "http://localhost:3177",
      DATABASE_URL: db,
      DATABASE_SSL: "false",
      SCHEDULER: "off",
      PHOTO_WARMUP: "off",
      // spenti anche se c'è un .env sul computer: niente email, IA o pagamenti veri
      BREVO_API_KEY: "",
      SMTP_HOST: "",
      GEMINI_API_KEY: "",
      PADDLE_API_KEY: "",
      SENTRY_DSN: "",
      UMAMI_WEBSITE_ID: "",
      ESRI_API_KEY: "",
    },
  },
});
