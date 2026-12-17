// Ombre proiettate da alberi, siepi e muri/edifici, e ore di sole sulle aiuole.
// Modulo puro: coordinate del disegno in metri (x a destra, y in basso);
// northDeg è l'angolo del Nord rispetto all'alto dello schermo, in senso orario.
import { bbox, pointInPolygon } from "./geometry.js";
import { sunDay } from "./sun.js";

export const OBSTACLE_TYPES = {
  tree: { label: "Albero", icon: "fa-tree", height: 6, crown: 4 },
  hedge: { label: "Siepe", icon: "fa-grip-lines", height: 1.8, width: 0.7, line: true, fem: true },
  wall: { label: "Muro o recinzione", icon: "fa-bars-staggered", height: 2, width: 0.3, line: true },
  building: { label: "Casa o edificio", icon: "fa-house", height: 6, fem: true },
};

// Siepi e muri si disegnano come linee spezzate con uno spessore.
export const isLine = (o) => Boolean(OBSTACLE_TYPES[o?.kind]?.line);

// La chioma di un albero comincia a circa un terzo dell'altezza: sotto passa luce.
const CROWN_BASE = 0.35;
// Sotto questi gradi il sole è così basso che lo coprono comunque case e colline.
export const MIN_ALTITUDE = 4;

// Soglie usate dai vivai: pieno sole almeno 6 ore dirette, mezz'ombra 3-6.
export function exposureFor(hours) {
  if (hours >= 6) return "full_sun";
  if (hours >= 3) return "part_shade";
  return "full_shade";
}

/**
 * Spostamento dell'ombra per ogni metro di altezza, nelle coordinate del
 * disegno. null se il sole è troppo basso.
 */
export function shadowStep(sun, northDeg = 0) {
  if (!sun || sun.altitude < MIN_ALTITUDE) return null;
  const len = 1 / Math.tan((sun.altitude * Math.PI) / 180);
  // direzione del sole sullo schermo (0 = in alto, senso orario); l'ombra va dall'altra parte
  const a = (((northDeg ?? 0) + sun.azimuth) * Math.PI) / 180;
  return { x: -Math.sin(a) * len, y: Math.cos(a) * len };
}

function hull(points) {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [], upper = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), q) <= 0) lower.pop();
    lower.push(q);
  }
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

const shift = (pts, d, h) => pts.map((q) => ({ x: q.x + d.x * h, y: q.y + d.y * h }));

function circle(c, r, n = 16) {
  return Array.from({ length: n }, (_, i) => ({ x: c.x + Math.cos((i / n) * Math.PI * 2) * r, y: c.y + Math.sin((i / n) * Math.PI * 2) * r }));
}

// Rettangolo attorno a un segmento (pianta di un tratto di siepe).
function band(a, b, w) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * (w / 2), ny = (dx / len) * (w / 2);
  return [
    { x: a.x + nx, y: a.y + ny },
    { x: b.x + nx, y: b.y + ny },
    { x: b.x - nx, y: b.y - ny },
    { x: a.x - nx, y: a.y - ny },
  ];
}

/** Pianta (vista dall'alto) di un ostacolo: lista di poligoni. */
export function footprint(o) {
  if (o.kind === "tree") return [circle(o, (o.crown ?? OBSTACLE_TYPES.tree.crown) / 2)];
  if (isLine(o)) {
    const w = o.width ?? OBSTACLE_TYPES[o.kind].width;
    return o.points.slice(1).map((b, i) => band(o.points[i], b, w));
  }
  return [o.points];
}

/**
 * Ombra di un ostacolo con il sole dato: lista di poligoni (un punto è in
 * ombra se sta dentro almeno uno). [] se il sole è troppo basso.
 */
export function obstacleShadow(o, step) {
  if (!step) return [];
  const h = Math.max(0, o.height ?? OBSTACLE_TYPES[o.kind]?.height ?? 0);
  if (!h) return [];
  if (o.kind === "tree") {
    // la chioma è un cilindro sospeso: dalla base della chioma alla cima
    const c = circle(o, (o.crown ?? OBSTACLE_TYPES.tree.crown) / 2);
    return [hull([...shift(c, step, h * CROWN_BASE), ...shift(c, step, h)])];
  }
  if (isLine(o)) {
    return footprint(o).map((r) => hull([...r, ...shift(r, step, h)]));
  }
  // muro o casa: il poligono può essere concavo, quindi ombra = pianta,
  // pianta spostata e un quadrilatero per ogni lato
  const pts = o.points;
  const top = shift(pts, step, h);
  return [pts, top, ...pts.map((a, i) => [a, pts[(i + 1) % pts.length], top[(i + 1) % pts.length], top[i]])];
}

export function shadowsAt(obstacles = [], sun, northDeg) {
  const step = shadowStep(sun, northDeg);
  return obstacles.flatMap((o) => obstacleShadow(o, step).map((poly) => ({ id: o.id, poly })));
}

// Riquadro di ogni poligono, per scartare in fretta quelli lontani.
function indexed(polys) {
  return polys.map((poly) => ({ poly, box: bbox(poly) }));
}
function inAny(p, list) {
  for (const { poly, box } of list) {
    if (p.x < box.minX || p.x > box.minX + box.width || p.y < box.minY || p.y > box.minY + box.height) continue;
    if (pointInPolygon(p, poly)) return true;
  }
  return false;
}

/** Punti di campionamento dentro un poligono (al massimo ~maxCells). */
export function sampleGrid(points, maxCells = 400) {
  const box = bbox(points);
  const area = Math.max(box.width * box.height, 0.01);
  const cell = Math.max(0.2, Math.sqrt(area / maxCells));
  const cells = [];
  for (let y = box.minY + cell / 2; y < box.minY + box.height; y += cell) {
    for (let x = box.minX + cell / 2; x < box.minX + box.width; x += cell) {
      if (pointInPolygon({ x, y }, points)) cells.push({ x, y });
    }
  }
  // aiuola più piccola di una cella: si usa il baricentro
  if (!cells.length) cells.push({ x: box.minX + box.width / 2, y: box.minY + box.height / 2 });
  return { cells, cell };
}

/**
 * Ore di sole diretto su ogni aiuola in un giorno.
 * @param beds       aiuole del progetto (i pavimenti del terrazzo si saltano)
 * @param obstacles  alberi, siepi, muri
 * @param where      { lat, lon, year, month, day }
 * @returns { [bedId]: { avg, min, max, cells: [{x, y, h}], cell } }
 */
export function sunHours(beds, obstacles, northDeg, where, { stepMin = 30 } = {}) {
  const day = sunDay({ ...where, stepMin });
  const moments = day.samples
    .filter((s) => s.altitude >= MIN_ALTITUDE)
    .map((s) => indexed(shadowsAt(obstacles, s, northDeg).map((x) => x.poly)));
  const out = {};
  for (const bed of beds) {
    if (bed.kind === "floor" || !bed.points?.length) continue;
    const { cells, cell } = sampleGrid(bed.points);
    const res = cells.map((c) => {
      let n = 0;
      for (const m of moments) if (!inAny(c, m)) n++;
      return { ...c, h: (n * stepMin) / 60 };
    });
    const hs = res.map((r) => r.h);
    out[bed.id] = {
      avg: hs.reduce((a, b) => a + b, 0) / hs.length,
      min: Math.min(...hs),
      max: Math.max(...hs),
      cells: res,
      cell,
    };
  }
  return { beds: out, sunrise: day.sunrise, sunset: day.sunset, daylight: (moments.length * stepMin) / 60 };
}

// Tre giorni rappresentativi della stagione di crescita (aprile-settembre).
export const SEASON_DAYS = [
  { month: 4, day: 21 },
  { month: 6, day: 21 },
  { month: 8, day: 21 },
];

/** Media delle ore di sole nella stagione di crescita, per aiuola. */
export function seasonSunHours(beds, obstacles, northDeg, { lat, lon, year }) {
  const runs = SEASON_DAYS.map((d) => sunHours(beds, obstacles, northDeg, { lat, lon, year, ...d }));
  const out = {};
  for (const id of Object.keys(runs[0].beds)) {
    const avg = runs.reduce((a, r) => a + r.beds[id].avg, 0) / runs.length;
    out[id] = { avg, exposure: exposureFor(avg), byDay: runs.map((r) => r.beds[id].avg) };
  }
  return out;
}

// Colore per ore di sole: blu (ombra) -> ambra (mezz'ombra) -> giallo (pieno sole).
const STOPS = [
  [0, [54, 80, 122]],
  [3, [92, 128, 150]],
  [4.5, [240, 166, 58]],
  [7, [255, 222, 80]],
];
export function hoursColor(h, alpha = 0.62) {
  let i = STOPS.findIndex(([v]) => h < v);
  if (i === -1) i = STOPS.length;
  const [v0, c0] = STOPS[Math.max(0, i - 1)];
  const [v1, c1] = STOPS[Math.min(STOPS.length - 1, i)];
  const t = v1 === v0 ? 0 : Math.min(1, Math.max(0, (h - v0) / (v1 - v0)));
  const c = c0.map((x, k) => Math.round(x + (c1[k] - x) * t));
  return `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alpha})`;
}
