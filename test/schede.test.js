// Schede pubbliche delle piante (/piante/<slug>).
import { test } from "node:test";
import assert from "node:assert/strict";
import { CATALOG } from "../server/plants/catalog/index.js";
import { SCHEDE } from "../server/plants/schede/elenco.js";
import { paginaPianta, tossicita } from "../server/plants/schede/pagina.js";

const origin = "https://esempio.test";
const trova = (slug) => SCHEDE.find((s) => s[0] === slug);

test("ogni scheda ha un indirizzo unico e una pianta nel catalogo", () => {
  assert.equal(new Set(SCHEDE.map((s) => s[0])).size, SCHEDE.length);
  for (const s of SCHEDE) {
    assert.match(s[0], /^[a-z0-9-]+$/);
    assert.ok(s[3], `${s[0]}: manca la potatura`);
    assert.doesNotThrow(() => paginaPianta(s, origin));
  }
  assert.ok(!SCHEDE.some((s) => s[0] === "tutte"));
});

test("la pagina ha titolo, canonica e il bottone verso l'editor", () => {
  const html = paginaPianta(trova("lavanda"), origin);
  assert.match(html, /<title>Lavanda: coltivazione/);
  assert.match(html, /<link rel="canonical" href="https:\/\/esempio.test\/piante\/lavanda">/);
  assert.match(html, /\/gardencanvas\?pianta=Lavanda/);
});

test("tossicità solo dove verificata, mai «sicura» per esclusione", () => {
  assert.match(paginaPianta(trova("oleandro"), origin), /Tossica per/);
  const rosa = paginaPianta(trova("rosa-peace"), origin);
  assert.doesNotMatch(rosa, /Tossica per/);
  assert.match(rosa, /non considerarla sicura/);
  // un genere fuori dalla lista controllata non mostra il dato
  assert.equal(tossicita(CATALOG.find((p) => p.scientificName === "Agave americana")), null);
});

test("le foto esterne non si caricano senza clic o consenso", () => {
  const html = paginaPianta(trova("tulipano"), origin);
  assert.doesNotMatch(html, /<img[^>]+src="(?!\/icons\/)/);
});
