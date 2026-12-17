import { test } from "node:test";
import assert from "node:assert/strict";
import { drawingToLatLon, metersPerPixel, project, tilesFor, toMapFrame, unproject } from "../src/lib/satellite.js";

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} non è vicino a ${b} (±${tol})`);
const anchor = { lat: 41.9, lon: 12.5, x: 10, y: 5 };

test("mappa: proiezione e ritorno", () => {
  const p = project(41.9, 12.5, 19);
  const q = unproject(p.x, p.y, 19);
  near(q.lat, 41.9, 1e-9);
  near(q.lon, 12.5, 1e-9);
  // all'equatore, livello 0: un tassello copre la Terra
  near(metersPerPixel(0, 0) * 256, 40075016.686, 1);
});

test("mappa: 100 m a est e a nord del punto di ancoraggio", () => {
  // Nord in alto: est = +x, nord = -y
  const est = drawingToLatLon(anchor, 0, { x: 110, y: 5 });
  near(est.lat, 41.9, 1e-6);
  near((est.lon - 12.5) * 111320 * Math.cos((41.9 * Math.PI) / 180), 100, 0.5);
  const nord = drawingToLatLon(anchor, 0, { x: 10, y: -95 });
  near((nord.lat - 41.9) * 111132, 100, 1);
});

test("mappa: con il Nord a destra, un punto a destra del disegno è a nord", () => {
  const m = toMapFrame(anchor, 90, { x: 20, y: 5 }); // 10 m a destra
  near(m.x, 0, 1e-9);
  near(m.y, -10, 1e-9);
});

test("mappa: i tasselli coprono la vista e scendono di livello se sono troppi", () => {
  const corners = [{ x: -10, y: -10 }, { x: 30, y: -10 }, { x: 30, y: 20 }, { x: -10, y: 20 }];
  const vicino = tilesFor({ anchor, northDeg: 0, corners, screenPxPerM: 60, key: "k" });
  assert.equal(vicino.z, 19);
  // ogni angolo cade dentro un tassello
  for (const c of corners) {
    const m = toMapFrame(anchor, 0, c);
    assert.ok(vicino.tiles.some((t) => m.x >= t.x && m.x <= t.x + t.size && m.y >= t.y && m.y <= t.y + t.size));
  }
  assert.match(vicino.tiles[0].url, /World_Imagery\/MapServer\/tile\/19\/\d+\/\d+\?token=k$/);
  const lontano = tilesFor({ anchor, northDeg: 0, corners: corners.map((c) => ({ x: c.x * 100, y: c.y * 100 })), screenPxPerM: 0.5, key: "k", maxTiles: 40 });
  assert.ok(lontano.z < 19);
  assert.ok(lontano.tiles.length <= 40);
});
