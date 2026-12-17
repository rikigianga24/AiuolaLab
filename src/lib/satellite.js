// Sfondo satellitare: dal disegno (metri) ai tasselli della mappa (Web Mercator).
//
// Il progetto ha un "ancoraggio" project.map = { lat, lon, x, y }: il punto
// (x, y) del disegno si trova alle coordinate lat/lon. Il Nord del disegno è
// project.northDeg (gradi in senso orario dall'alto dello schermo).
// "Riferimento mappa" = metri attorno all'ancoraggio, x verso est e y verso sud.

const RAD = Math.PI / 180;
export const TILE = 256;
// Dettaglio massimo chiesto al servizio (circa 30 cm per pixel in Italia):
// oltre, le foto non hanno più dettaglio e molte zone non lo coprono.
export const MAX_Z = 19;
const EARTH = 2 * Math.PI * 6378137;

export const ATTRIBUTION = "Powered by Esri · Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community";

export const metersPerPixel = (lat, z) => (EARTH * Math.cos(lat * RAD)) / (TILE * 2 ** z);

/** Coordinate in pixel "globali" al livello z. */
export function project(lat, lon, z) {
  const s = TILE * 2 ** z;
  const sin = Math.sin(lat * RAD);
  return { x: ((lon + 180) / 360) * s, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s };
}

export function unproject(px, py, z) {
  const s = TILE * 2 ** z;
  const lon = (px / s) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * py) / s;
  return { lat: Math.atan(Math.sinh(n)) / RAD, lon };
}

function rotate(p, deg) {
  const a = deg * RAD, c = Math.cos(a), s = Math.sin(a);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

/** Punto del disegno -> riferimento mappa (metri, Nord in alto). */
export const toMapFrame = (anchor, northDeg, p) => rotate({ x: p.x - anchor.x, y: p.y - anchor.y }, -(northDeg ?? 0));

/** Coordinate geografiche di un punto del disegno. */
export function drawingToLatLon(anchor, northDeg, p) {
  const m = toMapFrame(anchor, northDeg, p);
  const z = 20;
  const a = project(anchor.lat, anchor.lon, z);
  const mpp = metersPerPixel(anchor.lat, z);
  return unproject(a.x + m.x / mpp, a.y + m.y / mpp, z);
}

export const tileUrl = (key, z, x, y) =>
  `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}?token=${encodeURIComponent(key)}`;

/**
 * Tasselli che coprono la parte di disegno visibile.
 * @param corners       i 4 angoli dello schermo in coordinate del disegno
 * @param screenPxPerM  pixel dello schermo per metro (zoom attuale)
 * @returns { z, tiles: [{ id, x, y, size, url }] } con x, y, size in metri nel riferimento mappa
 */
export function tilesFor({ anchor, northDeg, corners, screenPxPerM, key, maxTiles = 80 }) {
  const m = corners.map((p) => toMapFrame(anchor, northDeg, p));
  const minX = Math.min(...m.map((p) => p.x)), maxX = Math.max(...m.map((p) => p.x));
  const minY = Math.min(...m.map((p) => p.y)), maxY = Math.max(...m.map((p) => p.y));
  // il livello più basso con almeno un pixel di foto per pixel di schermo
  let z = MAX_Z;
  for (let k = 3; k <= MAX_Z; k++) {
    if (1 / metersPerPixel(anchor.lat, k) >= screenPxPerM) {
      z = k;
      break;
    }
  }
  for (;;) {
    const mpp = metersPerPixel(anchor.lat, z);
    const a = project(anchor.lat, anchor.lon, z);
    const n = 2 ** z;
    const tx0 = Math.max(0, Math.floor((a.x + minX / mpp) / TILE)), tx1 = Math.min(n - 1, Math.floor((a.x + maxX / mpp) / TILE));
    const ty0 = Math.max(0, Math.floor((a.y + minY / mpp) / TILE)), ty1 = Math.min(n - 1, Math.floor((a.y + maxY / mpp) / TILE));
    const count = (tx1 - tx0 + 1) * (ty1 - ty0 + 1);
    // troppi tasselli (zoom molto indietro): si scende di livello
    if (count > maxTiles && z > 3) {
      z--;
      continue;
    }
    const size = TILE * mpp;
    const tiles = [];
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        tiles.push({ id: `${z}/${tx}/${ty}`, x: (tx * TILE - a.x) * mpp, y: (ty * TILE - a.y) * mpp, size, url: tileUrl(key, z, tx, ty) });
      }
    }
    return { z, tiles };
  }
}
