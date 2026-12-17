import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { salvaImmagine } from "../../lib/immagine";
import { aiuolaPronta, creaAiuolaPronta } from "../../lib/aiuolePronte";
import { useElementSize } from "../../hooks/useElementSize";
import { useHistory } from "../../hooks/useHistory";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useBloomMonths } from "../../hooks/useBloomMonths";
import { usePlantDrag } from "../../hooks/usePlantDrag";
import { bloomSummary, monthsInRange, periodLabel } from "../../lib/bloom";
import { autoLayout } from "../../lib/layout";
import { pointInPolygon, polygonArea, segmentsCross } from "../../lib/geometry";
import { newId } from "../../lib/ids";
import { plantColor, plantSpreadM } from "../../lib/labels";
import { toPlaced } from "../../lib/placed";
import { flowerHexes, getIconUrl, iconTypeFor } from "../../lib/plantIcons";
import { computeIrrigation } from "../../lib/irrigation";
import { useSession } from "../../lib/session";
import { ENVIRONMENTS, setDirty, syncProject, emptyProject, lastEnvironment, loadCurrent, saveCurrent, saveLastEnvironment } from "../../lib/projects";
import { POT_TYPES, createPot, isFloor, isPot } from "../../lib/containers";
import { CROP_BY_ID, cropAsPlant } from "../../lib/crops";
import { fillRows } from "../../lib/rows";
import "../../styles/garden.css";
import ConfirmDialog from "../ConfirmDialog";
import GardenStage from "./GardenStage";
import SidePanel from "./SidePanel";
import Tour from "./Tour";
import InvitoPremium from "./InvitoPremium";
import PrintDialog from "./PrintDialog";
import { Blossom } from "./PlanSymbols";
import { Compass, OrientationDialog } from "./Orientation";
import { analyzeBed } from "../../lib/forecast";
import StylePicker from "../StylePicker";
import { tourDone } from "../../lib/tour";
import { useConsent } from "../../lib/consent";
import SaveStatus from "./SaveStatus";
import { OBSTACLE_TYPES, isLine, seasonSunHours, shadowsAt, sunHours } from "../../lib/shade";
import { CLIMATE_LOCATION, romeTime, sunDay, sunPosition } from "../../lib/sun";
import { ATTRIBUTION, drawingToLatLon } from "../../lib/satellite";
import { lazyPage } from "../../lib/lazyPage";

// Leaflet serve solo nel dialogo della mappa: si scarica quando lo si apre
const MapPicker = lazyPage(() => import("./MapPicker"));

const SNAP_STEP = 0.05; // 5 cm

const HINTS_MOBILE = {
  select: "Un dito per spostarti · due dita per lo zoom",
  draw: "Tocca per i vertici · tocca il primo punto per chiudere",
  place: "Tocca dentro un'aiuola per piantare",
  faucet: "Tocca dove si trova il rubinetto",
  pot: "Tocca dove mettere il vaso",
  viewer: "Tocca il punto da cui guardi l'aiuola",
  tree: "Tocca dove si trova il tronco",
  hedge: "Tocca i punti della siepe · «Fine» per terminare",
  wall: "Tocca i punti del muro · «Fine» per terminare",
  building: "Tocca gli angoli dell'edificio · tocca il primo per chiudere",
};

const HINTS = {
  select: "Trascina per spostarti · rotella o due dita per lo zoom · tocca un'aiuola per selezionarla",
  draw: "Tocca per aggiungere i vertici · tocca il primo punto (o «Chiudi») per completare l'aiuola",
  place: "Tocca dentro un'aiuola per piantare · «Fine» per smettere",
  faucet: "Tocca il punto del disegno dove si trova il rubinetto",
  pot: "Tocca il punto dove mettere il vaso (sul terrazzo o in giardino)",
  viewer: "Tocca il punto da cui guardi di solito l'aiuola: la finestra, la terrazza, il vialetto...",
  tree: "Tocca il punto dove si trova il tronco dell'albero",
  hedge: "Tocca i punti lungo la siepe · «Fine» per terminare",
  wall: "Tocca i punti lungo il muro o la recinzione · «Fine» per terminare",
  building: "Tocca gli angoli dell'edificio · tocca il primo punto (o «Chiudi») per completare",
};

// Stesso contenuto, a parte gli identificativi assegnati dal server.
const SERVER_KEYS = new Set(["remoteId", "shareToken", "updatedAt"]);
function sameContent(a, b) {
  if (a === b) return true;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (!SERVER_KEYS.has(k) && a[k] !== b[k]) return false;
  return true;
}

function isSelfIntersecting(points) {
  const n = points.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (Math.abs(i - j) <= 1 || (i === 0 && j === n - 1)) continue;
      if (segmentsCross(points[i], points[(i + 1) % n], points[j], points[(j + 1) % n])) return true;
    }
  }
  return false;
}

export default function GardenPage() {
  const history = useHistory(loadCurrent(lastEnvironment()));
  const project = history.state;
  const { set: setProject, commit, cancel } = history;

  const [mode, setMode] = useState("select");
  const [draft, setDraft] = useState([]);
  // cosa si sta disegnando in modalità "draw": un'aiuola o un ostacolo
  const [drawKind, setDrawKind] = useState("bed");
  const [placing, setPlacing] = useState(null);
  const [selection, setSelection] = useState(null);
  const [tab, setTab] = useState("piante");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [showGrid, setShowGrid] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [styleOpen, setStyleOpen] = useState(false);
  const [showIrrigation, setShowIrrigation] = useState(true);
  const [placingPot, setPlacingPot] = useState(null);
  const [tourOpen, setTourOpen] = useState(() => !tourDone());
  const consent = useConsent();
  const [potMenu, setPotMenu] = useState(false);
  const environment = project.type ?? "garden";
  const balcony = environment === "balcony";

  const isMobile = useMediaQuery("(max-width: 900px)");
  const canvasRef = useRef(null);
  const stageApi = useRef(null);
  const size = useElementSize(canvasRef);

  const notify = useCallback((message, kind = "info") => {
    setToast({ message, kind, at: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Salvataggio automatico del progetto aperto nel browser e, con l'account,
  // anche sul server. `saveState` alimenta l'indicatore sul disegno, così si
  // vede che il lavoro è al sicuro (prima avveniva senza dirlo).
  const { user, settings, updateSettings, features } = useSession();
  const { patchAll } = history;
  const [saveState, setSaveState] = useState({ status: "idle" });
  // ultimo stato del progetto già al sicuro (caricato o salvato sul server)
  const baseline = useRef(project);
  const syncSeq = useRef(0);
  const latest = useRef(project);
  // si sincronizza con l'account oppure se il progetto è condiviso con un link
  // (così chi ha il link vede sempre l'ultima versione)
  const wantsSync = Boolean((user || project.shareToken) && (project.beds.length || project.remoteId));

  useEffect(() => {
    const t = setTimeout(() => {
      const ok = saveCurrent(project);
      if (sameContent(project, baseline.current)) return;
      setDirty(project.type, true);
      if (!ok) setSaveState({ status: "full" });
      else setSaveState((s) => (wantsSync ? (s.status === "saving" ? s : { status: "pending" }) : { status: "local" }));
    }, 400);
    return () => clearTimeout(t);
  }, [project, wantsSync]);

  const syncNow = useCallback(
    (p) => {
      const seq = ++syncSeq.current;
      setSaveState({ status: "saving" });
      syncProject(p)
        .then((saved) => {
          // prima di patchAll: il remoteId appena arrivato non è una modifica da salvare
          baseline.current = p;
          if (sameContent(p, latest.current)) setDirty(p.type, false);
          if (saved.remoteId && saved.remoteId !== p.remoteId) patchAll((x) => ({ ...x, remoteId: saved.remoteId }));
          // risponde solo l'ultimo salvataggio partito: uno più vecchio non deve
          // dire "salvato" mentre ce n'è uno nuovo in corso
          if (seq === syncSeq.current) setSaveState(saved.remoteId ? { status: "saved", at: Date.now() } : { status: "local" });
        })
        .catch(() => {
          if (seq === syncSeq.current) setSaveState({ status: "error" });
        });
    },
    [patchAll],
  );

  useEffect(() => {
    // senza modifiche si salva solo un progetto che sul server non c'è ancora
    // (per esempio disegnato prima di accedere)
    if (!wantsSync || (project.remoteId && sameContent(project, baseline.current))) return;
    const t = setTimeout(() => syncNow(project), 2500);
    return () => clearTimeout(t);
  }, [project, wantsSync, syncNow]);

  // salvataggio fallito: si riprova appena torna la connessione
  useEffect(() => {
    latest.current = project;
  });
  useEffect(() => {
    if (saveState.status !== "error") return;
    const retry = () => syncNow(latest.current);
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [saveState.status, syncNow]);

  const irrigation = useMemo(() => computeIrrigation(project), [project]);

  const placeFaucet = (p) => {
    setProject((pr) => ({ ...pr, faucet: p }));
    setMode("select");
    setShowIrrigation(true);
    setTab("irrigazione");
    notify("Rubinetto posizionato: impianto calcolato.", "success");
  };

  // ---- previsione di crescita ----
  const [forecastYear, setForecastYear] = useState(3);
  // calendario di fioritura: solo visualizzazione, il progetto non cambia
  const [bloom, setBloomState] = useState({ on: false, from: new Date().getMonth() + 1, to: new Date().getMonth() + 1, picking: false });
  const setBloom = (patch) => setBloomState((b) => ({ ...b, ...patch }));
  const [printOpen, setPrintOpen] = useState(false);
  const { monthsOf, loading: bloomLoading } = useBloomMonths(project.beds, bloom.on || tab === "fioritura" || printOpen);
  const bloomIds = useMemo(
    () => (bloom.on ? bloomSummary(project.beds, monthsInRange(bloom.from, bloom.to), monthsOf).bloomingIds : null),
    [bloom.on, bloom.from, bloom.to, project.beds, monthsOf],
  );
  const [orientOpen, setOrientOpen] = useState(false);
  const placeViewer = (p) => {
    setProject((pr) => ({ ...pr, viewer: p }));
    setMode("select");
    setTab("crescita");
    if (isMobile) setSheetOpen(true);
    notify("Punto di vista segnato: puoi trascinarlo quando vuoi.", "success");
  };
  const startViewer = () => {
    setMode("viewer");
    setDraft([]);
    setPlacing(null);
    if (isMobile) setSheetOpen(false);
  };

  const startFaucet = () => {
    setMode("faucet");
    setDraft([]);
    setPlacing(null);
    setSelection(null);
    if (isMobile) setSheetOpen(false);
  };

  const selectedBed = useMemo(
    () => project.beds.find((b) => b.id === selection?.bedId) ?? null,
    [project.beds, selection],
  );

  const forecast = useMemo(
    () => (tab === "crescita" && selectedBed && !isFloor(selectedBed) ? analyzeBed(selectedBed, { viewer: project.viewer ?? null, northDeg: project.northDeg ?? null, climate: settings.climate }) : null),
    [tab, selectedBed, project.viewer, project.northDeg, settings.climate],
  );
  const growthMarks = useMemo(() => {
    const y = forecast?.ok && forecastYear > 0 ? forecast.years[forecastYear] : null;
    if (!y) return null;
    const marks = {};
    for (const p of y.dominant) marks[p.id] = "dominant";
    return marks;
  }, [forecast, forecastYear]);

  const updateBeds = useCallback(
    (fn, opts) => setProject((p) => ({ ...p, beds: fn(p.beds), updatedAt: new Date().toISOString() }), opts),
    [setProject],
  );

  const updateBed = useCallback(
    (bedId, fn, opts) => updateBeds((beds) => beds.map((b) => (b.id === bedId ? fn(b) : b)), opts),
    [updateBeds],
  );

  // ---- modalità ----

  const startDraw = (kind = "bed") => {
    setDrawKind(kind);
    setMode("draw");
    setPlacing(null);
    setSelection(null);
    setDraft([]);
    if (isMobile) setSheetOpen(false);
  };

  const stopMode = useCallback(() => {
    setMode("select");
    setDraft([]);
    setPlacing(null);
    setPlacingPot(null);
    setPotMenu(false);
  }, []);

  const startPlacing = (plant) => {
    setPlacing({
      plant,
      spreadM: plantSpreadM(plant),
      color: plantColor(plant),
      icon: { type: iconTypeFor(plant), colors: flowerHexes(plant) },
    });
    setMode("place");
    setDraft([]);
    if (isMobile) setSheetOpen(false);
    if (!project.beds.length) notify("Disegna prima un'aiuola, poi potrai piantare.", "warning");
  };

  // ---- disegno aiuola ----

  const addDraftPoint = (p) => {
    if (draft.length >= 2) {
      const last = draft.at(-1);
      for (let i = 0; i < draft.length - 2; i++) {
        if (segmentsCross(draft[i], draft[i + 1], last, p)) {
          notify("I lati dell'aiuola non possono incrociarsi.", "warning");
          return;
        }
      }
    }
    if (draft.length && Math.hypot(p.x - draft.at(-1).x, p.y - draft.at(-1).y) < 0.05) return;
    setDraft((d) => [...d, p]);
  };

  const closeDraft = () => {
    if (drawKind !== "bed") return finishObstacleDraft();
    if (draft.length < 3) return notify("Servono almeno 3 vertici.", "warning");
    if (isSelfIntersecting(draft)) return notify("Chiudendo così i lati si incrocerebbero.", "warning");
    if (polygonArea(draft) < 0.05) return notify(balcony ? "Il terrazzo è troppo piccolo." : "L'aiuola è troppo piccola.", "warning");
    const veg = environment === "vegetable";
    const bed = veg
      ? {
          id: newId(),
          kind: "veg",
          name: `Orto ${project.beds.filter((b) => b.kind === "veg").length + 1}`,
          points: draft,
          conditions: { sunlight: "full_sun", texture: "loamy" },
          viewedFrom: "all",
          surface: "soil",
          edging: "wood",
          plants: [],
          history: [],
        }
      : balcony
      ? {
          id: newId(),
          kind: "floor",
          name: `Terrazzo ${project.beds.filter(isFloor).length + 1}`,
          points: draft,
          floor: "cotto",
          railing: "metal",
          conditions: { sunlight: "full_sun" },
          plants: [],
        }
      : {
          id: newId(),
          name: `Aiuola ${project.beds.length + 1}`,
          points: draft,
          conditions: { sunlight: "full_sun" },
          viewedFrom: "all",
          surface: "bark",
          edging: "stone",
          plants: [],
        };
    updateBeds((beds) => [...beds, bed]);
    setDraft([]);
    setMode("select");
    setSelection({ bedId: bed.id, plantId: null });
    setTab("aiuola");
    if (isMobile) setSheetOpen(true);
    notify(
      veg
        ? "Aiuola dell'orto creata. Scegli un ortaggio e usa «Riempi a file»."
        : balcony
          ? "Terrazzo creato. Ora aggiungi i vasi con «Aggiungi vaso»."
          : "Aiuola creata. Imposta esposizione e terreno, poi scegli le piante.",
    );
    if (veg) setTab("piante");
  };

  // ---- sole e ombre: alberi, siepi, muri, case ----

  const obstacles = useMemo(() => project.obstacles ?? [], [project.obstacles]);
  const setObstacles = (fn) => setProject((p) => ({ ...p, obstacles: fn(p.obstacles ?? []), updatedAt: new Date().toISOString() }));

  const addObstacle = (o) => {
    setObstacles((list) => [...list, o]);
    setSelection({ obstacleId: o.id });
    setMode("select");
    setDraft([]);
    setTab("sole");
    // sul telefono il pannello si apre dopo il "click" che il browser genera
    // alla fine del tocco: altrimenti quel click finirebbe su una scheda
    if (isMobile) setTimeout(() => setSheetOpen(true), 450);
    notify(`${OBSTACLE_TYPES[o.kind].label} ${OBSTACLE_TYPES[o.kind].fem ? "aggiunta" : "aggiunto"}: indica l'altezza nella scheda Sole.`, "success");
  };

  const startObstacle = (kind) => {
    if (kind === "tree") {
      setMode("tree");
      setDraft([]);
      setPlacing(null);
      setSelection(null);
      if (isMobile) setSheetOpen(false);
    } else startDraw(kind);
  };

  const placeTree = (p) => addObstacle({ id: newId(), kind: "tree", x: p.x, y: p.y, height: OBSTACLE_TYPES.tree.height, crown: OBSTACLE_TYPES.tree.crown });

  function finishObstacleDraft() {
    const t = OBSTACLE_TYPES[drawKind];
    if (t.line) {
      if (draft.length < 2) return notify("Servono almeno 2 punti.", "warning");
      return addObstacle({ id: newId(), kind: drawKind, points: draft, height: t.height, width: t.width });
    }
    if (draft.length < 3) return notify("Servono almeno 3 angoli.", "warning");
    if (isSelfIntersecting(draft)) return notify("Chiudendo così i lati si incrocerebbero.", "warning");
    addObstacle({ id: newId(), kind: drawKind, points: draft, height: t.height });
  }

  const moveObstacle = (id, d) =>
    setObstacles((list) =>
      list.map((o) => (o.id !== id ? o : o.kind === "tree" ? { ...o, x: o.x + d.x, y: o.y + d.y } : { ...o, points: o.points.map((q) => ({ x: q.x + d.x, y: q.y + d.y })) })),
    );
  const updateObstacle = (id, patch) => setObstacles((list) => list.map((o) => (o.id === id ? { ...o, ...patch } : o)));
  const deleteObstacle = (id) => {
    setObstacles((list) => list.filter((o) => o.id !== id));
    setSelection((s) => (s?.obstacleId === id ? null : s));
  };

  // Calcoli del sole: solo con la scheda Sole aperta.
  const sunTab = tab === "sole";
  const sunWhere = useMemo(() => {
    // con il disegno sulla mappa si usa la posizione esatta del giardino
    if (project.map) return { lat: project.map.lat, lon: project.map.lon, name: "il tuo giardino (dalla mappa)", approx: false, fromMap: true };
    const loc = settings.location ?? CLIMATE_LOCATION[settings.climate] ?? CLIMATE_LOCATION.centro;
    return { lat: loc.lat, lon: loc.lon, name: loc.name, approx: !settings.location };
  }, [project.map, settings.location, settings.climate]);
  const [sunView, setSunView] = useState(() => {
    const now = new Date();
    const min = now.getHours() * 60 + now.getMinutes();
    return { view: "shadows", month: now.getMonth() + 1, minute: Math.round(min / 15) * 15 };
  });
  const year = new Date().getFullYear();
  const sunDayInfo = useMemo(() => (sunTab ? sunDay({ lat: sunWhere.lat, lon: sunWhere.lon, year, month: sunView.month }) : null), [sunTab, sunWhere, year, sunView.month]);
  // l'ora scelta resta tra alba e tramonto del mese
  const sunMinute = sunDayInfo ? Math.min(Math.max(sunView.minute, Math.ceil(sunDayInfo.sunrise / 15) * 15), Math.floor(sunDayInfo.sunset / 15) * 15) : sunView.minute;
  const sunNow = useMemo(
    () => (sunTab ? sunPosition(romeTime(year, sunView.month, 21, sunMinute), sunWhere.lat, sunWhere.lon) : null),
    [sunTab, year, sunView.month, sunMinute, sunWhere],
  );
  const northDeg = project.northDeg ?? 0;
  // solo la forma delle aiuole conta: spostare una pianta non rifà i calcoli
  const bedShapesKey = project.beds.map((b) => `${b.id}:${b.kind ?? ""}:${b.points.map((q) => `${q.x},${q.y}`).join(";")}`).join("|");
  const bedShapes = useMemo(
    () => project.beds.map((b) => ({ id: b.id, kind: b.kind, points: b.points })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bedShapesKey],
  );
  const shadowPolys = useMemo(
    () => (sunTab && sunView.view === "shadows" ? shadowsAt(obstacles, sunNow, northDeg).map((s) => s.poly) : null),
    [sunTab, sunView.view, obstacles, sunNow, northDeg],
  );
  const sunMap = useMemo(
    () => (sunTab && sunView.view === "hours" ? sunHours(bedShapes, obstacles, northDeg, { lat: sunWhere.lat, lon: sunWhere.lon, year, month: sunView.month, day: 21 }).beds : null),
    [sunTab, sunView.view, sunView.month, bedShapes, obstacles, northDeg, sunWhere, year],
  );
  const sunSeason = useMemo(
    () => (sunTab ? seasonSunHours(bedShapes, obstacles, northDeg, { lat: sunWhere.lat, lon: sunWhere.lon, year }) : null),
    [sunTab, bedShapes, obstacles, northDeg, sunWhere, year],
  );

  // "Mostra piante adatte": il catalogo si apre filtrato per esposizione
  const [catalogPreset, setCatalogPreset] = useState(null);
  const showPlantsFor = (sunlight) => {
    setCatalogPreset((p) => ({ sunlight, n: (p?.n ?? 0) + 1 }));
    setTab("piante");
    if (isMobile) setSheetOpen(true);
  };

  // ---- sfondo satellitare ----

  const [mapOpen, setMapOpen] = useState(null); // punto di partenza del dialogo
  const [satMenu, setSatMenu] = useState(false);
  const satellite =
    features.satellite && project.map && project.map.visible !== false
      ? { anchor: project.map, northDeg: project.northDeg ?? 0, apiKey: features.satellite.key }
      : null;

  const openMapPicker = () => {
    setSatMenu(false);
    const center = stageApi.current?.viewCenter() ?? { x: 0, y: 0 };
    let start = { lat: 42.5, lon: 12.5, zoom: 6 };
    if (project.map) start = { ...drawingToLatLon(project.map, project.northDeg ?? 0, center), zoom: 19 };
    else if (settings.location) start = { lat: settings.location.lat, lon: settings.location.lon, zoom: 15 };
    setMapOpen(start);
  };

  const placeOnMap = ({ lat, lon }) => {
    // il punto al centro dello schermo va dove c'è il mirino
    const c = stageApi.current?.viewCenter() ?? { x: 0, y: 0 };
    setProject((p) => ({ ...p, map: { lat, lon, x: c.x, y: c.y, visible: true }, northDeg: p.northDeg ?? 0 }));
    setMapOpen(null);
    // la foto ha circa 30 cm per pixel: da vicino si vedrebbero solo quadretti
    stageApi.current?.zoomTo(0.2);
    notify(project.beds.length ? "Disegno sulla mappa: se serve, sposta le aiuole sulla foto." : "Ora disegna le aiuole sopra la foto satellitare.", "success");
  };

  // ---- orto ----

  const fillBedRows = (bedId, crop, variety = null) => {
    const bed = project.beds.find((b) => b.id === bedId);
    if (!bed) return;
    const occupied = (bed.plants ?? []).map((p) => ({ x: p.x, y: p.y, r: p.spreadM / 2 }));
    const spots = fillRows(bed.points, crop.spacing, { occupied, margin: bed.kind === "pot" ? 0.03 : undefined });
    if (!spots.length) return notify("Non c'è più spazio libero in questa aiuola.", "warning");
    const asPlant = cropAsPlant(crop, variety);
    const spreadM = Math.min(crop.spacing.row, crop.spacing.plant) / 100;
    const plants = spots.map((s) => toPlaced(asPlant, s, { spreadM, row: s.row }));
    updateBed(bedId, (b) => ({ ...b, plants: [...(b.plants ?? []), ...plants] }));
    setSelection({ bedId, plantId: null });
    if (isMobile) setSheetOpen(false);
    const rows = new Set(spots.map((s) => s.row)).size;
    notify(`${asPlant.commonName}: ${plants.length} piante su ${rows} ${rows === 1 ? "fila" : "file"}.`, "success");
  };

  const endSeason = (bedId, clear) => {
    const year = new Date().getFullYear();
    updateBed(bedId, (b) => {
      const families = [...new Set((b.plants ?? []).map((p) => CROP_BY_ID[p.cropId]?.family).filter(Boolean))];
      const history = [...(b.history ?? []).filter((h) => h.year !== year), { year, families }];
      return { ...b, history, plants: clear ? [] : b.plants };
    });
    notify("Stagione registrata: l'anno prossimo ti avviserò se ripianti la stessa famiglia.", "success");
  };

  // ---- vasi ----

  const startPot = (type) => {
    setPotMenu(false);
    setPlacingPot(type);
    setMode("pot");
    setDraft([]);
    setPlacing(null);
    setSelection(null);
    if (isMobile) setSheetOpen(false);
  };

  const placePot = (point) => {
    const count = project.beds.filter(isPot).length + 1;
    // sul terrazzo il vaso prende l'esposizione del pavimento sotto
    const floor = project.beds.find((b) => isFloor(b) && pointInPolygon(point, b.points));
    const pot = createPot(placingPot, point, { id: newId(), name: `${POT_TYPES[placingPot].label} ${count}` });
    if (floor?.conditions?.sunlight) pot.conditions = { ...pot.conditions, sunlight: floor.conditions.sunlight };
    updateBeds((beds) => [...beds, pot]);
    setMode("select");
    setPlacingPot(null);
    setSelection({ bedId: pot.id, plantId: null });
    setTab("aiuola");
    if (isMobile) setSheetOpen(true);
    notify("Vaso aggiunto: scegli le piante dal catalogo o chiedi un consiglio all'IA.");
  };

  // ---- piante ----

  // Mette una pianta in un'aiuola o in un vaso; false se lì non si può.
  const plantInBed = (plant, bedId, point, verb = "Tocca") => {
    if (!bedId) {
      notify(balcony ? `${verb} dentro un vaso.` : `${verb} dentro un'aiuola o un vaso.`, "warning");
      return false;
    }
    if (isFloor(project.beds.find((b) => b.id === bedId))) {
      notify("Sul terrazzo le piante vanno nei vasi: aggiungi un vaso.", "warning");
      return false;
    }
    const placed = toPlaced(plant, point);
    updateBed(bedId, (b) => ({ ...b, plants: [...(b.plants || []), placed] }));
    return true;
  };

  const placePlant = (bedId, point) => {
    if (placing) plantInBed(placing.plant, bedId, point);
  };

  // Trascinamento dal catalogo: la pianta va dove la si lascia.
  const plantDrag = usePlantDrag({
    resolve: (x, y) => stageApi.current?.locate(x, y) ?? null,
    onDrop: (plant, target) => {
      if (!target) return; // rilasciata fuori dal disegno: non succede niente
      if (!project.beds.length) return notify(balcony ? "Aggiungi prima un vaso, poi trascinaci le piante." : "Disegna prima un'aiuola, poi trascinaci le piante.", "warning");
      const bed = project.beds.find((b) => b.id === target.bedId);
      if (plantInBed(plant, target.bedId, target.point, "Lasciala")) {
        notify(`${plant.commonName} piantata in «${bed.name}».`, "success");
      }
    },
  });
  const startPlantDrag = (plant, pos) => {
    setMode("select");
    setPlacing(null);
    setDraft([]);
    plantDrag.start(plant, pos);
  };
  const dragging = plantDrag.drag;
  const dropBed = dragging?.target?.bedId ? project.beds.find((b) => b.id === dragging.target.bedId) : null;
  const dropOk = dropBed && !isFloor(dropBed);

  const dragPlant = (bedId, plantId, pos) =>
    updateBed(
      bedId,
      (b) => ({ ...b, plants: b.plants.map((p) => (p.id === plantId ? { ...p, x: pos.x, y: pos.y } : p)) }),
      { transient: true },
    );

  const dropPlant = (bedId, plantId, pos) => {
    const bed = project.beds.find((b) => b.id === bedId);
    if (bed && pointInPolygon(pos, bed.points)) commit();
    else {
      cancel();
      notify("La pianta deve restare dentro l'aiuola.", "warning");
    }
  };

  // ---- vertici e spostamento aiuola ----

  const dragVertex = (bedId, index, pos) =>
    updateBed(bedId, (b) => ({ ...b, points: b.points.map((p, i) => (i === index ? pos : p)) }), {
      transient: true,
    });

  const dropVertex = (bedId) => {
    const bed = project.beds.find((b) => b.id === bedId);
    if (!bed || isSelfIntersecting(bed.points) || polygonArea(bed.points) < 0.05) {
      cancel();
      notify("Forma non valida: i lati si incrocerebbero.", "warning");
      return;
    }
    // Le piante rimaste fuori dalla nuova forma vengono rimosse.
    const outside = bed.plants.filter((p) => !pointInPolygon(p, bed.points)).length;
    if (outside) {
      updateBed(bedId, (b) => ({ ...b, plants: b.plants.filter((p) => pointInPolygon(p, b.points)) }));
      notify(`${outside} piante fuori dalla nuova forma sono state rimosse.`, "warning");
    } else commit();
  };

  const moveBed = (bedId, delta) =>
    updateBed(bedId, (b) => ({
      ...b,
      points: b.points.map((p) => ({ x: p.x + delta.x, y: p.y + delta.y })),
      plants: b.plants.map((p) => ({ ...p, x: p.x + delta.x, y: p.y + delta.y })),
    }));

  // ---- selezione ed eliminazione ----

  const handleSelect = (sel) => {
    setSelection(sel);
    if (sel?.obstacleId) return setTab("sole");
    // nella scheda Crescita si resta lì: toccare un'aiuola la analizza
    if (sel?.bedId && tab !== "crescita") setTab("aiuola");
  };

  const deleteBed = useCallback(
    (bedId) =>
      setConfirm({
        title: "Eliminare l'aiuola?",
        message: "Verranno eliminate anche tutte le piante al suo interno.",
        confirmLabel: "Elimina",
        onConfirm: () => {
          updateBeds((beds) => beds.filter((b) => b.id !== bedId));
          setSelection(null);
        },
      }),
    [updateBeds],
  );

  const deleteSelection = useCallback(() => {
    if (!selection) return;
    if (selection.obstacleId) {
      setProject((p) => ({ ...p, obstacles: (p.obstacles ?? []).filter((o) => o.id !== selection.obstacleId) }));
      setSelection(null);
    } else if (selection.plantId) {
      updateBed(selection.bedId, (b) => ({ ...b, plants: b.plants.filter((p) => p.id !== selection.plantId) }));
      setSelection({ bedId: selection.bedId, plantId: null });
    } else deleteBed(selection.bedId);
  }, [selection, updateBed, deleteBed, setProject]);

  const handleUndo = useCallback(() => {
    if (mode === "draw" && draft.length) setDraft((d) => d.slice(0, -1));
    else history.undo();
  }, [mode, draft.length, history]);

  // ---- consigli IA ----

  const applySuggestion = (bedId, proposal, { replace }) => {
    const bed = project.beds.find((b) => b.id === bedId);
    if (!bed) return;
    const groups = proposal.plants.map((p, i) => {
      const source = p.plant ?? {
        commonName: p.common_name,
        scientificName: p.scientific_name,
        flowerColors: [],
      };
      // in piena terra si usa la chioma prevista a 5 anni; nei vasi e nell'orto la distanza di impianto
      const useCanopy = !isPot(bed) && bed.kind !== "veg" && p.spread_5y_cm;
      const spreadM = Math.min(3, Math.max(0.1, (useCanopy ? p.spread_5y_cm : p.spacing_cm || 40) / 100));
      const colorCodes = source.flowerColors?.length ? source.flowerColors : mapColorNames(p.flower_colors);
      const iconSource = { ...source, commonName: p.common_name, scientificName: p.scientific_name, flowerColors: colorCodes };
      return {
        key: String(i),
        layer: p.layer,
        quantity: p.quantity,
        spreadM,
        source,
        name: p.common_name || source.commonName,
        heightCm: p.height_cm,
        color: plantColor({ flowerColors: colorCodes }),
        icon: iconTypeFor(iconSource),
        colors: flowerHexes(iconSource),
      };
    });
    const others = replace ? [] : bed.plants;
    const blocked = others.map((p) => ({ x: p.x, y: p.y, r: p.spreadM / 2 }));
    const { placed, skipped, substituted } = autoLayout(bed.points, groups, {
      viewedFrom: bed.viewedFrom,
      blocked,
      container: isPot(bed),
    });
    const byKey = Object.fromEntries(groups.map((g) => [g.key, g]));
    const newPlants = placed.map(({ key, x, y }) => {
      const g = byKey[key];
      return toPlaced(g.source, { x, y }, {
        name: g.name,
        spreadM: g.spreadM,
        heightCm: g.heightCm,
        color: g.color,
        icon: g.icon,
        colors: g.colors,
      });
    });
    updateBed(bedId, (b) => ({ ...b, plants: [...others, ...newPlants], suggestion: proposal.title }));
    setSelection({ bedId, plantId: null });
    if (isMobile) setSheetOpen(false);
    const extra = [
      substituted ? `${substituted} sostituiti con piante più piccole che entravano` : null,
      skipped ? `${skipped} non entravano nello spazio` : null,
    ].filter(Boolean);
    notify(
      extra.length ? `Piantati ${newPlants.length} esemplari: ${extra.join(", ")}.` : `Piantati ${newPlants.length} esemplari secondo il progetto.`,
      skipped || substituted ? "warning" : "success",
    );
  };

  // ---- progetti ----

  // Cambio ambiente: ogni ambiente ha il suo progetto aperto, niente si perde.
  const switchEnvironment = (type) => {
    if (type === environment) return;
    saveCurrent(project);
    saveLastEnvironment(type);
    openProject(loadCurrent(type));
    setTab(type === "balcony" ? "aiuola" : "piante");
  };

  const openProject = (p) => {
    history.reset(p);
    setSelection(null);
    stopMode();
    setTimeout(() => stageApi.current?.fit(), 0);
  };

  const newProject = () =>
    setConfirm({
      title: "Nuovo progetto?",
      message: "Il progetto aperto resta salvato solo se l'hai salvato nell'archivio.",
      confirmLabel: "Nuovo progetto",
      onConfirm: () => openProject(emptyProject(environment)),
    });

  const renameProject = (name) => setProject((p) => ({ ...p, name }));

  // ---- scarica l'immagine del disegno ----

  const [exporting, setExporting] = useState(false);
  const downloadImage = () => {
    stopMode();
    setSelection(null);
    setExporting(true);
    stageApi.current?.fit();
  };
  useEffect(() => {
    if (!exporting) return;
    // un attimo perché il disegno si ridisegni inquadrato, senza griglia né selezione
    const t = setTimeout(async () => {
      try {
        const canvas = stageApi.current?.snapshot();
        if (!canvas) throw new Error("niente da salvare");
        await salvaImmagine(canvas, project.name);
      } catch {
        notify(satellite ? "Con la foto satellitare accesa l'immagine non si può salvare: spegnila e riprova." : "Non sono riuscito a creare l'immagine, riprova.", "warning");
      } finally {
        setExporting(false);
      }
    }, 450);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exporting]);

  // ---- aiuole pronte (dalla Guida: /gardencanvas?pronta=<id>) ----

  const [params, setParams] = useSearchParams();
  const prontaId = params.get("pronta");
  const prontaInCorso = useRef(false);
  useEffect(() => {
    // il blocco si libera solo quando il parametro è sparito dall'indirizzo, altrimenti si aggiungerebbe due volte
    if (!prontaId) {
      prontaInCorso.current = false;
      return;
    }
    if (prontaInCorso.current) return;
    const togli = () =>
      setParams(
        (p) => {
          p.delete("pronta");
          return p;
        },
        { replace: true },
      );
    const modello = aiuolaPronta(prontaId);
    if (!modello) return togli();
    if (environment !== "garden") return switchEnvironment("garden");
    prontaInCorso.current = true;
    creaAiuolaPronta(modello, latest.current.beds)
      .then((bed) => {
        updateBeds((beds) => [...beds, bed]);
        setSelection({ bedId: bed.id, plantId: null });
        setTab("aiuola");
        setTimeout(() => stageApi.current?.fit(), 50);
        notify(`«${modello.name}» aggiunta: sposta, togli o cambia quello che vuoi.`, "success");
      })
      .catch(() => notify("Non sono riuscito ad aprire l'aiuola pronta: controlla la connessione e riprova.", "warning"))
      .finally(togli);
  });

  // ---- tastiera ----

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest?.("input, textarea, select")) return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === "Escape") stopMode();
      else if (e.key === "Enter" && mode === "draw") closeDraft();
      else if ((e.key === "Delete" || e.key === "Backspace") && selection) deleteSelection();
      else if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (mod && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) {
        e.preventDefault();
        history.redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const canUndo = (mode === "draw" && draft.length > 0) || history.canUndo;

  return (
    <div className={`garden-app ${isMobile ? "is-mobile" : ""} ${isMobile && sheetOpen ? "sheet-open" : ""} ${dragging ? "is-dragging-plant" : ""} ${satellite ? "has-satellite" : ""}`}>
      <div className="garden-canvas" ref={canvasRef}>
        {size.width > 0 && (
          <GardenStage
            ref={stageApi}
            width={size.width}
            height={size.height}
            beds={project.beds}
            draft={draft}
            mode={mode}
            placing={placing}
            selection={selection}
            snapStep={SNAP_STEP}
            showGrid={showGrid && !exporting}
            showLabels={showLabels}
            irrigation={showIrrigation ? irrigation : null}
            faucet={project.faucet}
            onPlaceFaucet={placeFaucet}
            environment={environment}
            placingPot={placingPot}
            onPlacePot={placePot}
            onFaucetMove={(p) => setProject((pr) => ({ ...pr, faucet: p }))}
            viewer={project.viewer}
            onPlaceViewer={placeViewer}
            onViewerMove={(p) => setProject((pr) => ({ ...pr, viewer: p }))}
            growthYear={tab === "crescita" ? forecastYear : null}
            growthMarks={growthMarks}
            bloomIds={bloomIds}
            dropBedId={dropOk ? dropBed.id : null}
            obstacles={obstacles}
            shadows={shadowPolys}
            sunMap={sunMap}
            draftClosable={!(drawKind !== "bed" && isLine({ kind: drawKind }))}
            onPlaceTree={placeTree}
            onObstacleMove={moveObstacle}
            satellite={satellite}
            onDraftPoint={addDraftPoint}
            onDraftClose={closeDraft}
            onSelect={handleSelect}
            onPlace={placePlant}
            onPlantDrag={dragPlant}
            onPlantDragEnd={dropPlant}
            onVertexDrag={dragVertex}
            onVertexDragEnd={dropVertex}
            onBedMove={moveBed}
          />
        )}

        <div className="garden-toolbar" role="toolbar" aria-label="Strumenti">
          {mode === "draw" ? (
            <>
              <button className="tool-btn is-primary" onClick={closeDraft} disabled={draft.length < (isLine({ kind: drawKind }) ? 2 : 3)}>
                <i className="fa-solid fa-check" />{" "}
                <span>
                  {drawKind === "bed"
                    ? balcony
                      ? "Chiudi terrazzo"
                      : "Chiudi aiuola"
                    : isLine({ kind: drawKind })
                      ? `Fine ${OBSTACLE_TYPES[drawKind].label.split(" ")[0].toLowerCase()}`
                      : "Chiudi edificio"}
                </span>
              </button>
              <button className="tool-btn" onClick={stopMode}>
                <i className="fa-solid fa-xmark" /> <span>Annulla disegno</span>
              </button>
            </>
          ) : mode === "tree" ? (
            <>
              <span className="tool-chip">
                <i className="fa-solid fa-tree" /> Dove si trova l'albero?
              </span>
              <button className="tool-btn" onClick={stopMode}>
                <i className="fa-solid fa-xmark" /> <span>Annulla</span>
              </button>
            </>
          ) : mode === "pot" ? (
            <>
              <span className="tool-chip">
                <i className="fa-solid fa-bucket" /> {POT_TYPES[placingPot]?.label}
              </span>
              <button className="tool-btn" onClick={stopMode}>
                <i className="fa-solid fa-xmark" /> <span>Annulla</span>
              </button>
            </>
          ) : mode === "viewer" ? (
            <>
              <span className="tool-chip">
                <i className="fa-solid fa-eye" /> Da dove guardi l'aiuola?
              </span>
              <button className="tool-btn" onClick={stopMode}>
                <i className="fa-solid fa-xmark" /> <span>Annulla</span>
              </button>
            </>
          ) : mode === "faucet" ? (
            <>
              <span className="tool-chip">
                <i className="fa-solid fa-faucet-drip" /> Posiziona il rubinetto
              </span>
              <button className="tool-btn" onClick={stopMode}>
                <i className="fa-solid fa-xmark" /> <span>Annulla</span>
              </button>
            </>
          ) : mode === "place" ? (
            <>
              <span className="tool-chip" title={placing?.plant.commonName}>
                {placing && <img src={getIconUrl(placing.icon.type, placing.icon.colors, 64, placing.plant.commonName)} alt="" width="26" height="26" />}
                {placing?.plant.commonName}
              </span>
              <button className="tool-btn is-primary" onClick={stopMode}>
                <i className="fa-solid fa-check" /> <span>Fine</span>
              </button>
            </>
          ) : (
            <>
              <button className="tool-btn is-primary" onClick={() => startDraw()}>
                <i className="fa-solid fa-draw-polygon" /> <span>{balcony ? "Disegna terrazzo" : "Disegna aiuola"}</span>
              </button>
              <span className="pot-menu-wrap">
                <button className="tool-btn" onClick={() => setPotMenu((v) => !v)} aria-expanded={potMenu}>
                  <i className="fa-solid fa-bucket" /> <span>Aggiungi vaso</span>
                </button>
                {potMenu && (
                  <div className="pot-menu" role="menu">
                    {Object.entries(POT_TYPES).map(([k, v]) => (
                      <button key={k} role="menuitem" onClick={() => startPot(k)}>
                        <span className={`pot-glyph ${v.shape} ${k}`} />
                        <span>
                          {v.label}
                          <small>
                            {v.shape === "round" ? `Ø ${v.w * 100} cm` : `${v.w * 100} × ${v.d * 100} cm`}
                          </small>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </span>
            </>
          )}
          <span className="tool-sep" />
          <button className="tool-btn icon" onClick={handleUndo} disabled={!canUndo} title="Annulla (Ctrl+Z)" aria-label="Annulla">
            <i className="fa-solid fa-rotate-left" />
          </button>
          <button className="tool-btn icon" onClick={history.redo} disabled={!history.canRedo} title="Ripeti (Ctrl+Y)" aria-label="Ripeti">
            <i className="fa-solid fa-rotate-right" />
          </button>
          {selection && mode === "select" && (
            <button className="tool-btn icon is-danger" onClick={deleteSelection} title="Elimina selezione" aria-label="Elimina selezione">
              <i className="fa-solid fa-trash-can" />
            </button>
          )}
        </div>

        <div className="zoom-controls">
          <button className="tool-btn icon zoom-step" onClick={() => stageApi.current?.zoomIn()} aria-label="Ingrandisci">
            <i className="fa-solid fa-plus" />
          </button>
          <button className="tool-btn icon zoom-step" onClick={() => stageApi.current?.zoomOut()} aria-label="Riduci">
            <i className="fa-solid fa-minus" />
          </button>
          <button className="tool-btn icon" onClick={() => stageApi.current?.fit()} aria-label="Inquadra tutto" title="Inquadra tutto">
            <i className="fa-solid fa-expand" />
          </button>
          {features.satellite && (
            <div className="style-menu-wrap">
              <button
                className={`tool-btn icon ${satellite ? "is-on" : ""}`}
                onClick={() => (project.map ? setSatMenu((v) => !v) : openMapPicker())}
                aria-expanded={project.map ? satMenu : undefined}
                aria-label="Foto satellitare"
                title="Foto satellitare"
              >
                <i className="fa-solid fa-satellite" />
              </button>
              {satMenu && project.map && (
                <div className="style-pop sat-pop">
                  <p className="style-pop-title">Foto satellitare</p>
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={project.map.visible !== false}
                      onChange={(e) => setProject((p) => ({ ...p, map: { ...p.map, visible: e.target.checked } }))}
                    />{" "}
                    Mostra sotto il disegno
                  </label>
                  <button className="button is-small is-light is-fullwidth" onClick={openMapPicker}>
                    <i className="fa-solid fa-map-location-dot" />
                    &nbsp; Sposta sulla mappa
                  </button>
                </div>
              )}
            </div>
          )}
          <button
            className={`tool-btn icon ${showGrid ? "is-on" : ""}`}
            onClick={() => setShowGrid((v) => !v)}
            aria-pressed={showGrid}
            aria-label="Griglia"
            title="Griglia di 1 m"
          >
            <i className="fa-solid fa-border-all" />
          </button>
          <button
            className={`tool-btn icon ${showLabels ? "is-on" : ""}`}
            onClick={() => setShowLabels((v) => !v)}
            aria-pressed={showLabels}
            aria-label="Nomi delle piante"
            title="Nomi delle piante"
          >
            <i className="fa-solid fa-tag" />
          </button>
          <div className="style-menu-wrap">
            <button
              className={`tool-btn icon ${styleOpen ? "is-on" : ""}`}
              onClick={() => setStyleOpen((v) => !v)}
              aria-expanded={styleOpen}
              aria-label="Stile del disegno"
              title="Stile del disegno"
            >
              <i className="fa-solid fa-palette" />
            </button>
            {styleOpen && (
              <div className="style-pop">
                <p className="style-pop-title">Stile del disegno</p>
                <StylePicker onChange={() => setStyleOpen(false)} />
              </div>
            )}
          </div>
          <button
            className={`tool-btn icon ${bloom.on ? "is-on" : ""}`}
            onClick={() => {
              setBloom({ on: !bloom.on });
              if (!bloom.on) {
                setTab("fioritura");
                if (isMobile) setSheetOpen(true);
              }
            }}
            aria-pressed={bloom.on}
            aria-label="Calendario di fioritura"
            title="Calendario di fioritura"
          >
            <Blossom size={18} />
          </button>
          <button className="tool-btn icon" onClick={() => setPrintOpen(true)} disabled={!project.beds.length} title="Stampa progetto" aria-label="Stampa progetto">
            <i className="fa-solid fa-print" />
          </button>
          <button className="tool-btn icon" onClick={downloadImage} disabled={!project.beds.length || exporting} title="Scarica l'immagine" aria-label="Scarica l'immagine">
            <i className="fa-solid fa-camera" />
          </button>
          <button className="tool-btn icon" onClick={() => setTourOpen(true)} aria-label="Guida" title="Guida">
            <i className="fa-solid fa-question" />
          </button>
          {project.faucet && (
            <button
              className={`tool-btn icon ${showIrrigation ? "is-on" : ""}`}
              onClick={() => setShowIrrigation((v) => !v)}
              aria-pressed={showIrrigation}
              aria-label="Impianto di irrigazione"
              title="Impianto di irrigazione"
            >
              <i className="fa-solid fa-droplet" />
            </button>
          )}
        </div>

        {(project.northDeg != null || tab === "crescita") && (
          <div className="compass-wrap">
            <Compass northDeg={project.northDeg ?? null} onClick={() => setOrientOpen(true)} size={isMobile ? 52 : 64} />
          </div>
        )}

        {bloom.on && (
          <div className="bloom-legend" role="note">
            <strong>{periodLabel(bloom)}</strong>
            <span>
              <Blossom size={15} /> In fioritura
            </span>
            <span className="bloom-legend-off">Nessun simbolo: fuori periodo</span>
          </div>
        )}

        {satellite && <div className="sat-attribution">{ATTRIBUTION}</div>}

        <SaveStatus state={saveState} user={user} project={project} compact={isMobile} onRetry={() => syncNow(project)} />

        {!(isMobile && sheetOpen) && <div className="garden-hint">{(isMobile ? HINTS_MOBILE : HINTS)[mode === "draw" && drawKind !== "bed" ? drawKind : mode]}</div>}

        {toast && (
          <div key={toast.at} className={`garden-toast is-${toast.kind}`} role="status">
            {toast.message}
          </div>
        )}
      </div>

      <SidePanel
        isMobile={isMobile}
        environment={environment}
        onEnvironmentChange={switchEnvironment}
        onFillRows={fillBedRows}
        onEndSeason={endSeason}
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        tab={tab}
        onTabChange={setTab}
        project={project}
        selectedBed={selectedBed}
        selection={selection}
        onSelect={handleSelect}
        onPickPlant={startPlacing}
        onDragPlant={startPlantDrag}
        catalogPreset={catalogPreset}
        sun={{
          where: sunWhere,
          onLocation: (location) => updateSettings({ location }),
          sunView,
          onSunView: (patch) => setSunView((v) => ({ ...v, ...patch })),
          dayInfo: sunDayInfo,
          minute: sunMinute,
          sun: sunNow,
          season: sunSeason,
          obstacles,
          selectedId: selection?.obstacleId ?? null,
          onSelect: (id) => setSelection((s) => (s?.obstacleId === id ? null : { obstacleId: id })),
          onAdd: startObstacle,
          onUpdate: updateObstacle,
          onDelete: deleteObstacle,
          onShowPlants: showPlantsFor,
        }}
        onUpdateBed={(bedId, patch) => updateBed(bedId, (b) => ({ ...b, ...patch }))}
        onReplaceBed={(next) =>
          updateBed(next.id, () => ({
            ...next,
            // le piante rimaste fuori dal vaso ridimensionato vengono tolte
            plants: next.plants.filter((p) => pointInPolygon(p, next.points)),
          }))
        }
        onDeleteSelection={deleteSelection}
        onDeleteBed={deleteBed}
        irrigation={irrigation}
        mode={mode}
        onStartFaucet={startFaucet}
        onRemoveFaucet={() => setProject((pr) => ({ ...pr, faucet: null }))}
        onIrrigationSettings={(patch) => setProject((pr) => ({ ...pr, irrigation: { ...pr.irrigation, ...patch } }))}
        showIrrigation={showIrrigation}
        onToggleIrrigation={setShowIrrigation}
        onProjectSaved={(remoteId) => history.patchAll((p) => ({ ...p, remoteId }))}
        onProjectShared={(shared) => history.patchAll((p) => ({ ...p, remoteId: shared.remoteId, shareToken: shared.shareToken }))}
        onRemovePlants={(bedId, plantIds) =>
          updateBed(bedId, (b) => ({ ...b, plants: b.plants.filter((p) => !plantIds.includes(p.id)) }))
        }
        onApplySuggestion={applySuggestion}
        onOpenProject={openProject}
        onNewProject={newProject}
        onRenameProject={renameProject}
        onBudgetSettings={(patch) => setProject((pr) => ({ ...pr, budget: { ...pr.budget, ...patch } }))}
        notify={notify}
        forecast={forecast}
        forecastYear={forecastYear}
        onForecastYear={setForecastYear}
        onStartViewer={startViewer}
        onOpenOrientation={() => setOrientOpen(true)}
        onSelectForecastBed={(bedId) => setSelection({ bedId, plantId: null })}
        bloom={bloom}
        onBloomChange={setBloom}
        monthsOf={monthsOf}
        bloomLoading={bloomLoading}
      />

      {dragging && (
        <div className={`plant-drag-ghost ${dropOk ? "is-ok" : ""}`} style={{ left: dragging.x, top: dragging.y }} aria-hidden="true">
          <img
            src={getIconUrl(iconTypeFor(dragging.item), flowerHexes(dragging.item), 96, dragging.item.commonName)}
            alt=""
          />
          <span>{dropOk ? `In «${dropBed.name}»` : dragging.target ? (balcony ? "Su un vaso" : "Su un'aiuola") : dragging.item.commonName}</span>
        </div>
      )}

      {mapOpen && features.satellite && (
        <Suspense fallback={null}>
          <MapPicker
            apiKey={features.satellite.key}
            start={mapOpen}
            hasAnchor={Boolean(project.map)}
            onConfirm={placeOnMap}
            onRemove={() => {
              setProject((p) => ({ ...p, map: null }));
              setMapOpen(null);
            }}
            onClose={() => setMapOpen(null)}
          />
        </Suspense>
      )}

      {printOpen && <PrintDialog project={project} monthsOf={monthsOf} bloom={bloom} onClose={() => setPrintOpen(false)} />}

      {orientOpen && (
        <OrientationDialog northDeg={project.northDeg ?? null} onSave={(deg) => setProject((pr) => ({ ...pr, northDeg: deg }))} onClose={() => setOrientOpen(false)} />
      )}

      {/* la guida parte dopo la scelta sui cookie, per non sovrapporsi al banner */}
      <Tour open={tourOpen && Boolean(consent)} onClose={() => setTourOpen(false)} />

      <InvitoPremium tab={tab} mode={mode} beds={project.beds} hidden={(tourOpen && Boolean(consent)) || !consent || printOpen || Boolean(confirm) || (isMobile && sheetOpen)} />

      {confirm && (
        <ConfirmDialog
          {...confirm}
          onCancel={() => setConfirm(null)}
          onConfirm={() => {
            confirm.onConfirm();
            setConfirm(null);
          }}
        />
      )}
    </div>
  );
}

const COLOR_NAME_MAP = [
  ["white", /bianc|white|crema/i],
  ["yellow", /giall|yellow|oro/i],
  ["orange", /aranc|orange/i],
  ["red", /ross|red|cremisi/i],
  ["pink", /rosa|pink|fucsia/i],
  ["purple", /viol|lilla|lavanda|porpora|purple/i],
  ["blue", /blu|azzurr|blue|celest/i],
];

function mapColorNames(names = []) {
  return names.flatMap((n) => COLOR_NAME_MAP.filter(([, re]) => re.test(n)).map(([code]) => code));
}
