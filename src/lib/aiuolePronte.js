// Aiuole già pronte: si aprono dalla Guida (/gardencanvas?pronta=<id>) e
// vengono aggiunte al giardino aperto, accanto a quello che c'è già.
import { getPlant } from "./api.js";
import { newId } from "./ids.js";
import { autoLayout } from "./layout.js";
import { plantColor } from "./labels.js";
import { toPlaced } from "./placed.js";
import { flowerHexes, iconTypeFor } from "./plantIcons.js";

// piante: [id nel catalogo, fascia, quantità, larghezza in m]
export const AIUOLE_PRONTE = [
  {
    id: "api",
    name: "Aiuola per le api",
    text: "Fiori da giugno all'autunno, pieni di api e farfalle.",
    icon: "fa-bug",
    size: [3, 1.6],
    sunlight: "full_sun",
    piante: [
      ["echinacea-purpurea", "alta", 3, 0.45],
      ["salvia-nemorosa", "media", 4, 0.4],
      ["achillea-millefolium", "media", 3, 0.4],
      ["nepeta-x-faassenii", "bassa", 4, 0.4],
    ],
  },
  {
    id: "mediterranea",
    name: "Aiuola mediterranea",
    text: "Sole pieno e poca acqua: profumata e quasi senza pensieri.",
    icon: "fa-sun",
    size: [3.5, 2],
    sunlight: "full_sun",
    piante: [
      ["rosmarinus-officinalis", "alta", 2, 0.8],
      ["lavandula-angustifolia", "media", 4, 0.55],
      ["salvia-officinalis", "media", 2, 0.55],
      ["thymus-vulgaris", "bassa", 6, 0.3],
    ],
  },
  {
    id: "ombra",
    name: "Angolo all'ombra",
    text: "Foglie belle e fiori dove il sole arriva poco.",
    icon: "fa-cloud",
    size: [2.5, 1.6],
    sunlight: "full_shade",
    piante: [
      ["astilbe-x-arendsii", "alta", 3, 0.5],
      ["hosta-sieboldiana", "media", 3, 0.65],
      ["heuchera-micrantha", "bassa", 4, 0.35],
    ],
  },
  {
    id: "aromatiche",
    name: "Aromatiche per la cucina",
    text: "Le erbe che usi tutti i giorni, a portata di mano.",
    icon: "fa-utensils",
    size: [2, 1.2],
    sunlight: "full_sun",
    piante: [
      ["salvia-officinalis", "alta", 1, 0.55],
      ["origanum-vulgare", "media", 3, 0.3],
      ["thymus-vulgaris", "bassa", 3, 0.3],
      ["allium-schoenoprasum", "bassa", 4, 0.2],
    ],
  },
];

export const aiuolaPronta = (id) => AIUOLE_PRONTE.find((a) => a.id === id) ?? null;

/** Costruisce l'aiuola (forma e piante disposte), a destra di quelle esistenti. */
export async function creaAiuolaPronta(modello, beds) {
  const punti = beds.flatMap((b) => b.points);
  const x = punti.length ? Math.max(...punti.map((p) => p.x)) + 1 : 0;
  const y = punti.length ? Math.min(...punti.map((p) => p.y)) : 0;
  const [w, h] = modello.size;
  const points = [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
  const schede = await Promise.all(modello.piante.map(([id]) => getPlant(`catalogo:${id}`)));
  const groups = modello.piante.map(([, layer, quantity, spreadM], i) => ({ key: String(i), layer, quantity, spreadM }));
  const { placed } = autoLayout(points, groups);
  const plants = placed.map(({ key, x: px, y: py }) => {
    const p = schede[key];
    return toPlaced(p, { x: px, y: py }, {
      spreadM: groups[key].spreadM,
      color: plantColor(p),
      icon: iconTypeFor(p),
      colors: flowerHexes(p),
    });
  });
  return {
    id: newId(),
    name: modello.name,
    points,
    conditions: { sunlight: modello.sunlight },
    viewedFrom: "all",
    surface: "bark",
    edging: "stone",
    plants,
  };
}
