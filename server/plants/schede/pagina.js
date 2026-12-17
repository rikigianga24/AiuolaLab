// HTML delle schede pubbliche delle piante (/piante/<slug>). Sono pagine
// statiche, scritte durante il build: niente React, niente database.
import { CATALOG } from "../catalog/index.js";
import { COLORS, CYCLE, SOIL_PH, SOIL_TEXTURE, SUNLIGHT, WATERING, floweringLabel, formatRangeCm, growthText, hardinessInfo } from "../../../src/lib/labels.js";
import { PETS, plantInfo, toxLevelLabel } from "../../../src/lib/plantInfo.js";
import { SCHEDE } from "./elenco.js";

// Generi per cui la tossicità per cani e gatti è stata controllata sulle
// liste ASPCA (dicembre 2026). Per gli altri la pagina dice che il dato non
// è verificato: meglio non scrivere niente che scrivere "sicura" a torto.
const TOX_VERIFICATA = new Set(
  "Nerium Rhododendron Hydrangea Tulipa Narcissus Hyacinthus Cyclamen Digitalis Helleborus Convallaria Cycas Kalanchoe Aloe Begonia Buxus Wisteria Hedera Delphinium Lantana Pelargonium Chrysanthemum Iris Hosta Paeonia Zantedeschia Lavandula Gladiolus Hippeastrum Laurus Ranunculus Hemerocallis".split(" "),
);
const ASPCA = "https://www.aspca.org/pet-care/animal-poison-control/toxic-and-non-toxic-plants";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const bySci = new Map(CATALOG.map((p) => [p.scientificName, p]));
const labels = (values, dict) => (values ?? []).map((v) => (typeof dict[v] === "string" ? dict[v] : dict[v]?.label ?? v)).join(", ");

export function tossicita(plant) {
  if (!TOX_VERIFICATA.has(plant.scientificName.split(" ")[0])) return null;
  const tox = plantInfo(plant).tox;
  return tox && (tox.to.includes("dog") || tox.to.includes("cat")) ? tox : null;
}

function guscio({ origin, path, title, description, jsonld, body }) {
  const url = origin + path;
  return `<!doctype html>
<html lang="it">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(url)}">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="stylesheet" href="/schede.css">
<meta property="og:type" content="article">
<meta property="og:site_name" content="AiuolaLab">
<meta property="og:locale" content="it_IT">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(origin)}/img/og-aiuolalab.jpg">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>
<script src="/schede.js" defer></script>
</head>
<body>
<header class="testa"><a class="logo" href="/">Aiuola<span>Lab</span></a><nav><a href="/piante">Piante</a><a href="/stili">Stili</a><a href="/guida">Guida</a><a class="btn" href="/gardencanvas">Progetta</a></nav></header>
<main>${body}</main>
<footer><a href="/">Home</a><a href="/piante/tutte">Tutte le schede</a><a href="/privacy">Privacy</a><a href="/cookie">Cookie</a><a href="/termini">Termini</a></footer>
</body>
</html>
`;
}

export function paginaPianta([slug, nome, sci, potatura], origin) {
  const p = bySci.get(sci);
  if (!p) throw new Error(`Scheda "${slug}": "${sci}" non è nel catalogo`);
  const tox = tossicita(p);
  const freddo = hardinessInfo(p.hardiness);
  const righe = [
    ["Esposizione", labels(p.sunlight, SUNLIGHT)],
    ["Acqua", [WATERING[p.watering]?.label, p.waterNote].filter(Boolean).join(". ")],
    ["Fioritura", p.floweringMonths?.length ? floweringLabel(p.floweringMonths) : ""],
    ["Colori", labels(p.flowerColors, COLORS)],
    ["Terreno", [labels(p.soil?.texture, SOIL_TEXTURE), labels(p.soil?.ph, SOIL_PH)].filter(Boolean).join(" · ")],
    ["Altezza", p.heightCm ? formatRangeCm(p.heightCm) : ""],
    ["Larghezza", p.spreadCm ? formatRangeCm(p.spreadCm) : ""],
    ["Crescita", p.growth ? growthText(p) : ""],
    ["Ciclo", [CYCLE[p.cycle], p.evergreen ? "sempreverde" : ""].filter(Boolean).join(" · ")],
    ["Freddo", freddo ? `${freddo.text} (${freddo.level.label})` : ""],
  ].filter(([, v]) => v);
  const sicurezza = tox
    ? `<div class="avviso pericolo"><strong>Tossica per ${esc(tox.to.map((t) => PETS[t]).join(", "))} (rischio ${esc(toxLevelLabel(tox.level))}).</strong> ${esc(tox.note)} In caso di ingestione chiama subito il veterinario o un centro antiveleni. <a href="${ASPCA}" rel="noopener" target="_blank">Fonte: ASPCA</a></div>`
    : `<div class="avviso">Per questa pianta non abbiamo ancora un dato verificato sulla tossicità per cani e gatti: non considerarla sicura. Chiedi al veterinario o controlla sul <a href="${ASPCA}" rel="noopener" target="_blank">database ASPCA</a>.</div>`;
  const simili = SCHEDE.filter((s) => s[0] !== slug && bySci.get(s[2])?.group === p.group).slice(0, 8);
  const path = `/piante/${slug}`;
  const description = `${nome}: esposizione, acqua${p.floweringMonths?.length ? ", quando fiorisce" : ""}, quando potare e sicurezza per cani e gatti. Scheda di coltivazione in italiano.`;
  return guscio({
    origin,
    path,
    title: `${nome}: coltivazione, acqua e potatura | AiuolaLab`,
    description,
    jsonld: {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        ["Home", "/"],
        ["Piante", "/piante/tutte"],
        [nome, path],
      ].map(([name, to], i) => ({ "@type": "ListItem", position: i + 1, name, item: origin + to })),
    },
    body: `
<p class="briciole"><a href="/">Home</a> › <a href="/piante/tutte">Piante</a> › ${esc(nome)}</p>
<h1>${esc(nome)}</h1>
<p class="sci">${esc(sci)}</p>
${p.description ? `<p class="intro">${esc(p.description)}</p>` : ""}
<div class="foto" data-foto="${esc(sci)}" data-nome="${esc(nome)}"><button type="button">Mostra la foto</button><small>La foto arriva da servizi esterni (iNaturalist, Wikimedia Commons o Flickr), che possono vedere il tuo indirizzo IP.</small></div>
<a class="btn grande" href="/gardencanvas?pianta=${esc(encodeURIComponent(p.commonName))}">Mettila nella tua aiuola</a>
<h2>In breve</h2>
<dl>${righe.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
<h2>Quando potare</h2>
<p>${esc(potatura)}</p>
<p class="nota">Indicazioni per il Centro Italia: al Nord anticipa o ritarda secondo il gelo.</p>
<h2>È pericolosa per cani e gatti?</h2>
${sicurezza}
${p.highlights?.length ? `<h2>Consigli di chi la coltiva</h2><ul>${p.highlights.map((h) => `<li>${esc(h)}</li>`).join("")}</ul>` : ""}
${simili.length ? `<h2>Potrebbero piacerti</h2><p class="simili">${simili.map((s) => `<a href="/piante/${s[0]}">${esc(s[1])}</a>`).join("")}</p>` : ""}
`,
  });
}

export function paginaIndice(origin) {
  const ordinate = [...SCHEDE].sort((a, b) => a[1].localeCompare(b[1], "it"));
  return guscio({
    origin,
    path: "/piante/tutte",
    title: "Schede delle piante da giardino e da balcone | AiuolaLab",
    description: `${SCHEDE.length} schede di coltivazione in italiano: esposizione, acqua, fioritura, potatura e sicurezza per cani e gatti.`,
    jsonld: { "@context": "https://schema.org", "@type": "CollectionPage", name: "Schede delle piante", url: `${origin}/piante/tutte`, inLanguage: "it-IT" },
    body: `
<h1>Le schede delle piante</h1>
<p class="intro">Le ${SCHEDE.length} piante più conosciute di giardini e balconi italiani: come si coltivano e quando si potano.</p>
<ul class="indice">${ordinate.map((s) => `<li><a href="/piante/${s[0]}">${esc(s[1])}<small>${esc(s[2])}</small></a></li>`).join("")}</ul>
`,
  });
}
