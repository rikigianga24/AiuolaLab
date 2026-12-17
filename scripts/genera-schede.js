/* global process */
// Dopo "vite build": scrive in dist/piante/ una pagina HTML per ogni pianta
// dell'elenco, più l'indice /piante/tutte.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { SCHEDE } from "../server/plants/schede/elenco.js";
import { paginaIndice, paginaPianta } from "../server/plants/schede/pagina.js";

const origin = (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || "https://aiuolalab.onrender.com").replace(/\/+$/, "");
const dir = new URL("../dist/piante/", import.meta.url);
// stessi fogli di stile dell'app (il nome cambia a ogni build): navbar, font e icone identici
const index = readFileSync(new URL("../dist/index.html", import.meta.url), "utf8");
const fogli = [...index.matchAll(/<link rel="stylesheet"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
if (!fogli.length) throw new Error("Nessun foglio di stile trovato in dist/index.html");
mkdirSync(dir, { recursive: true });
for (const scheda of SCHEDE) writeFileSync(new URL(`${scheda[0]}.html`, dir), paginaPianta(scheda, origin, fogli));
writeFileSync(new URL("tutte.html", dir), paginaIndice(origin, fogli));
console.log(`[schede] ${SCHEDE.length} pagine + indice in dist/piante/`);
