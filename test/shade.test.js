import { test } from "node:test";
import assert from "node:assert/strict";
import { romeTime, sunDay, sunPosition } from "../src/lib/sun.js";
import { exposureFor, obstacleShadow, seasonSunHours, shadowStep, sunHours } from "../src/lib/shade.js";
import { pointInPolygon } from "../src/lib/geometry.js";

const ROMA = { lat: 41.9, lon: 12.5 };
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} non è vicino a ${b} (±${tol})`);

test("sole: altezza a mezzogiorno ai solstizi e orari di alba/tramonto a Roma", () => {
  const estate = sunPosition(romeTime(2026, 6, 21, 13 * 60 + 20), ROMA.lat, ROMA.lon);
  near(estate.altitude, 90 - 41.9 + 23.44, 1);
  near(estate.azimuth, 180, 8);
  const inverno = sunPosition(romeTime(2026, 12, 21, 12 * 60 + 20), ROMA.lat, ROMA.lon);
  near(inverno.altitude, 90 - 41.9 - 23.44, 1);
  const g = sunDay({ ...ROMA, year: 2026, month: 6 });
  near(g.sunrise, 5 * 60 + 35, 10); // ora legale
  near(g.sunset, 20 * 60 + 48, 10);
  const d = sunDay({ ...ROMA, year: 2026, month: 12 });
  near(d.sunrise, 7 * 60 + 34, 10); // ora solare
  near(d.sunset, 16 * 60 + 42, 10);
});

test("sole: la mattina è a est, la sera a ovest", () => {
  near(sunPosition(romeTime(2026, 3, 21, 8 * 60), ROMA.lat, ROMA.lon).azimuth, 110, 20);
  near(sunPosition(romeTime(2026, 3, 21, 17 * 60), ROMA.lat, ROMA.lon).azimuth, 250, 20);
});

test("ombre: con il Nord in alto il sole a sud fa ombra verso l'alto del disegno", () => {
  const step = shadowStep({ altitude: 45, azimuth: 180 }, 0);
  near(step.x, 0, 1e-9);
  near(step.y, -1, 1e-9); // 1 m di ombra per metro di altezza, verso nord (in alto)
  // disegno ruotato: Nord a destra -> l'ombra di mezzogiorno va a destra
  const r = shadowStep({ altitude: 45, azimuth: 180 }, 90);
  near(r.x, 1, 1e-9);
  near(r.y, 0, 1e-9);
  assert.equal(shadowStep({ altitude: 2, azimuth: 180 }, 0), null);
});

test("ombre: un muro alto 2 m con sole a 45° copre 2 m dietro di sé", () => {
  const muro = { id: "m", kind: "building", height: 2, points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 0.2 }, { x: 0, y: 0.2 }] };
  const polys = obstacleShadow(muro, shadowStep({ altitude: 45, azimuth: 180 }, 0));
  const inShadow = (p) => polys.some((poly) => pointInPolygon(p, poly));
  assert.ok(inShadow({ x: 2, y: -1.5 }));
  assert.ok(!inShadow({ x: 2, y: -2.5 }));
  assert.ok(!inShadow({ x: 2, y: 1 })); // davanti al muro, lato sole
});

test("ombre: sotto un albero alto la chioma lascia passare il sole basso", () => {
  const albero = { id: "a", kind: "tree", x: 0, y: 0, height: 10, crown: 2 };
  const polys = obstacleShadow(albero, shadowStep({ altitude: 30, azimuth: 180 }, 0));
  const inShadow = (p) => polys.some((poly) => pointInPolygon(p, poly));
  assert.ok(!inShadow({ x: 0, y: 0 })); // ai piedi dell'albero
  assert.ok(inShadow({ x: 0, y: -10 })); // ombra della chioma, lontana
});

test("ore di sole: un'aiuola libera è in pieno sole, una dietro un muro alto è in ombra", () => {
  const aperta = { id: "a", points: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 1 }, { x: 0, y: 1 }] };
  // aiuola a nord di un muro alto 4 m (Nord in alto)
  const nascosta = { id: "b", points: [{ x: 10, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 1 }, { x: 10, y: 1 }] };
  const muro = { id: "m", kind: "building", height: 4, points: [{ x: 8, y: 1.1 }, { x: 14, y: 1.1 }, { x: 14, y: 1.4 }, { x: 8, y: 1.4 }] };
  const res = sunHours([aperta, nascosta], [muro], 0, { ...ROMA, year: 2026, month: 6, day: 21 });
  assert.ok(res.beds.a.avg > 12, `aperta: ${res.beds.a.avg}`);
  assert.ok(res.beds.b.avg < res.beds.a.avg - 5, `nascosta: ${res.beds.b.avg}`);
  const season = seasonSunHours([aperta, nascosta], [muro], 0, { ...ROMA, year: 2026 });
  assert.equal(season.a.exposure, "full_sun");
  assert.notEqual(season.b.exposure, "full_sun");
});

test("esposizione: soglie 6 e 3 ore", () => {
  assert.equal(exposureFor(6), "full_sun");
  assert.equal(exposureFor(5.9), "part_shade");
  assert.equal(exposureFor(3), "part_shade");
  assert.equal(exposureFor(2.5), "full_shade");
});
