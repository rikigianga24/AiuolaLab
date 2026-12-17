// Posizione del sole (algoritmo NOAA semplificato, errore < 1°: più che
// sufficiente per le ombre di un giardino). Modulo puro, usabile anche dal server.

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/**
 * Altezza e azimut del sole in un istante.
 * @param date  Date (istante assoluto)
 * @returns {{ altitude: number, azimuth: number }} gradi; azimut da Nord in senso orario
 */
export function sunPosition(date, lat, lon) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const t = (jd - 2451545) / 36525; // secoli giuliani dal 2000
  const l0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const c =
    Math.sin(m * RAD) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * m * RAD) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * m * RAD) * 0.000289;
  const trueLong = l0 + c;
  const omega = 125.04 - 1934.136 * t;
  const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * RAD);
  const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD));

  // equazione del tempo (minuti)
  const y = Math.tan((eps / 2) * RAD) ** 2;
  const eqTime =
    4 *
    DEG *
    (y * Math.sin(2 * l0 * RAD) -
      2 * e * Math.sin(m * RAD) +
      4 * e * y * Math.sin(m * RAD) * Math.cos(2 * l0 * RAD) -
      0.5 * y * y * Math.sin(4 * l0 * RAD) -
      1.25 * e * e * Math.sin(2 * m * RAD));

  const utcMin = (((date.getTime() / 60000) % 1440) + 1440) % 1440;
  const solarMin = (((utcMin + eqTime + 4 * lon) % 1440) + 1440) % 1440;
  const hourAngle = (solarMin / 4 - 180) * RAD;

  const phi = lat * RAD;
  const cosZen = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(hourAngle);
  const zen = Math.acos(Math.max(-1, Math.min(1, cosZen)));
  const altitude = 90 - zen * DEG;
  // azimut da Nord, in senso orario
  const az = Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi));
  const azimuth = (az * DEG + 180 + 360) % 360;
  return { altitude, azimuth };
}

// ---- ora italiana ----

const ROME = "Europe/Rome";
const offsetFmt = typeof Intl !== "undefined" ? new Intl.DateTimeFormat("en-US", { timeZone: ROME, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }) : null;

// Differenza (minuti) tra l'ora di Roma e UTC in quell'istante: 60 o 120.
function romeOffsetMin(date) {
  if (!offsetFmt) return 60;
  const p = Object.fromEntries(offsetFmt.formatToParts(date).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return Math.round((asUtc - Math.floor(date.getTime() / 60000) * 60000) / 60000);
}

/** L'istante corrispondente a un'ora dell'orologio italiano (con l'ora legale). */
export function romeTime(year, month, day, minutesOfDay) {
  const guess = new Date(Date.UTC(year, month - 1, day) + minutesOfDay * 60000);
  return new Date(guess.getTime() - romeOffsetMin(guess) * 60000);
}

/** "14:30" */
export const clock = (minutesOfDay) => `${String(Math.floor(minutesOfDay / 60)).padStart(2, "0")}:${String(Math.round(minutesOfDay % 60)).padStart(2, "0")}`;

/** Punti cardinali in italiano per un azimut. */
export function compassName(azimuth) {
  const names = ["nord", "nord-est", "est", "sud-est", "sud", "sud-ovest", "ovest", "nord-ovest"];
  return names[Math.round((((azimuth % 360) + 360) % 360) / 45) % 8];
}

/**
 * Il sole lungo una giornata, a passi di `stepMin` minuti (ora italiana).
 * Restituisce solo i momenti con il sole sopra l'orizzonte, più alba e tramonto.
 */
export function sunDay({ lat, lon, year, month, day = 21, stepMin = 30 }) {
  const samples = [];
  for (let min = 0; min < 1440; min += stepMin) {
    const pos = sunPosition(romeTime(year, month, day, min), lat, lon);
    if (pos.altitude > 0) samples.push({ min, ...pos });
  }
  // alba e tramonto al minuto (ricerca sui passi da 5 minuti)
  let sunrise = null, sunset = null;
  for (let min = 0; min < 1440; min += 5) {
    const up = sunPosition(romeTime(year, month, day, min), lat, lon).altitude > -0.83;
    if (up && sunrise == null) sunrise = min;
    if (up) sunset = min;
  }
  return { samples, sunrise, sunset };
}

// Coordinate approssimate per zona climatica, quando la località non è indicata.
export const CLIMATE_LOCATION = {
  nord: { lat: 45.5, lon: 9.2, name: "Nord Italia" },
  centro: { lat: 42.5, lon: 12.5, name: "Centro Italia" },
  sud: { lat: 39.5, lon: 16.0, name: "Sud Italia" },
};
