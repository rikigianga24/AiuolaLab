/* global process */
// Dopo "vite build": scrive in dist/piante/ una pagina HTML per ogni pianta
// dell'elenco, più l'indice /piante/tutte.
import { mkdirSync, writeFileSync } from "node:fs";
import { SCHEDE } from "../server/plants/schede/elenco.js";
import { paginaIndice, paginaPianta } from "../server/plants/schede/pagina.js";

const origin = (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || "https://aiuolalab.onrender.com").replace(/\/+$/, "");
const dir = new URL("../dist/piante/", import.meta.url);
mkdirSync(dir, { recursive: true });
for (const scheda of SCHEDE) writeFileSync(new URL(`${scheda[0]}.html`, dir), paginaPianta(scheda, origin));
writeFileSync(new URL("tutte.html", dir), paginaIndice(origin));
console.log(`[schede] ${SCHEDE.length} pagine + indice in dist/piante/`);
