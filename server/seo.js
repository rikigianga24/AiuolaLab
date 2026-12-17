// Titolo, descrizione e anteprima dei link scritti direttamente nell'HTML.
// Google, WhatsApp, Facebook e Telegram leggono l'HTML senza eseguire
// l'app: senza questo vedrebbero sempre e solo "AiuolaLab".
import { STYLE_BY_ID } from "../src/lib/gardenStyles.js";
import { DEFAULT_IMAGE, SITE_NAME, SITEMAP_PATHS, pageMeta, sharedMeta } from "../src/lib/seo.js";
import { config } from "./config.js";
import { SCHEDE } from "./plants/schede/elenco.js";
import { findShared } from "./routes/shared.js";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// L'indirizzo del sito: quello configurato (su Render è automatico),
// altrimenti quello della richiesta (sviluppo e test).
const configuredOrigin = process.env.APP_URL || process.env.RENDER_EXTERNAL_URL ? config.appUrl : null;
export const siteOrigin = (req) => configuredOrigin ?? `${req.protocol}://${req.get("host")}`;

/** Meta della pagina; per i progetti condivisi legge il nome dal database. */
export async function metaFor(pathname) {
  const shared = pathname.match(/^\/condiviso\/([^/]+)\/?$/);
  if (shared) {
    try {
      const row = await findShared(shared[1]);
      return sharedMeta(row?.name ?? null);
    } catch {
      return sharedMeta(null);
    }
  }
  return pageMeta(pathname);
}

// Dati strutturati (JSON-LD): aiutano Google a capire cos'è il sito e a
// mostrare il percorso di navigazione nei risultati.
export function jsonLd(meta, { origin, pathname }) {
  if (meta.noindex) return [];
  const path = pathname.replace(/\/+$/, "") || "/";
  const url = `${origin}${path}`;
  const out = [];
  if (path === "/") {
    out.push(
      { "@context": "https://schema.org", "@type": "WebSite", name: SITE_NAME, url: `${origin}/`, inLanguage: "it-IT" },
      {
        "@context": "https://schema.org",
        "@type": "WebApplication",
        name: SITE_NAME,
        url: `${origin}/`,
        description: meta.description,
        applicationCategory: "LifestyleApplication",
        operatingSystem: "Web",
        inLanguage: "it-IT",
        offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
      },
    );
    return out;
  }
  const crumbs = [{ name: "Home", url: `${origin}/` }];
  const style = path.match(/^\/stili\/([a-z]+)$/);
  if (style && STYLE_BY_ID[style[1]]) {
    crumbs.push({ name: "Stili di giardino", url: `${origin}/stili` }, { name: STYLE_BY_ID[style[1]].name, url });
    out.push({
      "@context": "https://schema.org",
      "@type": "Article",
      headline: meta.title.replace(/ · AiuolaLab$/, ""),
      description: meta.description,
      image: `${origin}${meta.image ?? DEFAULT_IMAGE}`,
      inLanguage: "it-IT",
      mainEntityOfPage: url,
      publisher: { "@type": "Organization", name: SITE_NAME, url: `${origin}/` },
    });
  } else {
    crumbs.push({ name: meta.title.replace(/ · AiuolaLab$/, ""), url });
  }
  out.push({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: c.url })),
  });
  return out;
}

// Codice di verifica di Google Search Console (variabile GOOGLE_SITE_VERIFICATION).
const verification = process.env.GOOGLE_SITE_VERIFICATION?.trim();

/** Inserisce i meta nell'index.html compilato. */
export function renderIndex(html, meta, { origin, pathname }) {
  const url = `${origin}${pathname}`;
  const image = `${origin}${meta.image ?? DEFAULT_IMAGE}`;
  const tags = [
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:locale" content="it_IT" />`,
    `<meta property="og:title" content="${esc(meta.title)}" />`,
    `<meta property="og:description" content="${esc(meta.description)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:image" content="${esc(image)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    meta.noindex ? `<meta name="robots" content="noindex" />` : `<link rel="canonical" href="${esc(url)}" />`,
    verification ? `<meta name="google-site-verification" content="${esc(verification)}" />` : null,
    // "<" protetto: un testo con "</script>" non deve chiudere il tag
    ...jsonLd(meta, { origin, pathname }).map((d) => `<script type="application/ld+json">${JSON.stringify(d).replace(/</g, "\\u003c")}</script>`),
  ]
    .filter(Boolean)
    .join("\n    ");
  // sostituzioni con una funzione: nel nome di un progetto condiviso
  // caratteri come "$&" o "$'" verrebbero altrimenti interpretati
  return html
    .replace(/<title>[^<]*<\/title>/, () => `<title>${esc(meta.title)}</title>`)
    .replace(/<meta name="description" content="[^"]*" \/>/, () => `<meta name="description" content="${esc(meta.description)}" />`)
    .replace("</head>", () => `    ${tags}\n  </head>`);
}

export function sitemapXml(origin) {
  const urls = [...SITEMAP_PATHS, "/piante/tutte", ...SCHEDE.map((s) => `/piante/${s[0]}`)].map((p) => `  <url><loc>${esc(origin + p)}</loc></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

// I progetti condivisi non si bloccano qui (i social non mostrerebbero
// l'anteprima): Google non li indicizza grazie al meta "noindex" della pagina.
export function robotsTxt(origin) {
  return ["User-agent: *", "Allow: /", "Disallow: /api/", "Disallow: /account", `Sitemap: ${origin}/sitemap.xml`, ""].join("\n");
}
