import Konva from "konva";
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import { Circle, Group, Image as KImage, Label, Layer, Line, Rect, Shape, Stage, Tag, Text } from "react-konva";
import { bbox, dist, formatM, pointInPolygon, snap } from "../../lib/geometry";
import { ICON_FILL, getIconCanvas, iconForPlaced } from "../../lib/plantIcons";
import { POT_TYPES, isFloor, isPot } from "../../lib/containers";
import { cityTexture, lawnTexture } from "../../lib/textures";
import { BedBase, HangingChains, PotGhost } from "./BedShapes";
import { companionReport } from "../../lib/crops";
import { sizeAt } from "../../lib/growth";
import { Obstacles, Shadows, SunHeatmap } from "./SunLayer";
import SatelliteLayer from "./SatelliteLayer";

export const PX_PER_M = 60;
const MIN_ZOOM = 0.15;
const MAX_ZOOM = 6;
// Schermi touch: il dito è meno preciso del mouse.
const COARSE = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;
const CLOSE_RADIUS_PX = COARSE ? 30 : 16;
// Un dito che trema di pochi pixel è un tocco, non un trascinamento.
Konva.dragDistance = COARSE ? 8 : 3;

const COLORS = {
  gridMinor: "rgba(255, 255, 255, 0.10)",
  gridMajor: "rgba(255, 255, 255, 0.22)",
  supply: "#1d2b33",
  drip: "#2b2b2b",
  dripper: "#38a6e8",
  faucet: "#2f80ed",
  edgeSelected: "#f2a23a",
  draft: "#fdf8ec",
  draftShadow: "rgba(30, 30, 20, 0.6)",
  label: "#1f2a1a",
};

// Scala delle texture: lato della piastrella in metri.
const LAWN_TILE_M = 2.5;

// Rotazione stabile per ogni esemplare: le piante uguali non sembrano timbri.
const rotationFor = (id) => {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(h) % 360;
};

// Barra della scala con una lunghezza "tonda" tra 60 e 160 px.
// Fiore rosa che segnala una pianta in fioritura. Sta in un gruppo con scala 1/zoom:
// misura sempre lo stesso in pixel e resta ancorato alla pianta durante zoom e pan.
// Non ascolta gli eventi, quindi non interferisce con selezione e trascinamento.
const PETAL_ANGLES = [0, 1, 2, 3, 4].map((i) => ((i * 72 - 90) * Math.PI) / 180);
function BloomMark({ x, y, scale }) {
  return (
    <Group x={x} y={y} scaleX={1 / scale} scaleY={1 / scale} listening={false}>
      <Circle radius={9.5} fill="rgba(255,255,255,0.92)" />
      {PETAL_ANGLES.map((a, i) => (
        <Circle key={i} x={Math.cos(a) * 4.6} y={Math.sin(a) * 4.6} radius={3.9} fill="#f08cb0" stroke="#cf5e89" strokeWidth={0.7} />
      ))}
      <Circle radius={2.3} fill="#f7d154" stroke="#c9a227" strokeWidth={0.5} />
    </Group>
  );
}

function scaleBar(scale) {
  const steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50];
  const m = steps.find((s) => s * scale >= 60) ?? 50;
  return { m, px: m * scale, label: m < 1 ? `${Math.round(m * 100)} cm` : `${m} m` };
}

const clampZoom = (z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

function Grid({ width, height, view }) {
  const scale = view.zoom * PX_PER_M;
  return (
    <Shape
      listening={false}
      sceneFunc={(ctx) => {
        const x0 = -view.x / scale, y0 = -view.y / scale;
        const x1 = x0 + width / scale, y1 = y0 + height / scale;
        const minorStep = scale > 90 ? 0.5 : scale > 12 ? 1 : 5;
        const majorStep = minorStep < 1 ? 1 : minorStep * 5;
        ctx.lineWidth = 1 / scale;
        for (const [step, color] of [[minorStep, COLORS.gridMinor], [majorStep, COLORS.gridMajor]]) {
          ctx.beginPath();
          for (let x = Math.floor(x0 / step) * step; x <= x1; x += step) {
            ctx.moveTo(x, y0);
            ctx.lineTo(x, y1);
          }
          for (let y = Math.floor(y0 / step) * step; y <= y1; y += step) {
            ctx.moveTo(x0, y);
            ctx.lineTo(x1, y);
          }
          ctx.strokeStyle = color;
          ctx.stroke();
        }
      }}
    />
  );
}

function EdgeLabels({ points, closed, scale }) {
  const count = closed ? points.length : points.length - 1;
  const fontSize = 12;
  return Array.from({ length: Math.max(0, count) }, (_, i) => {
    const a = points[i], b = points[(i + 1) % points.length];
    const len = dist(a, b);
    if (len * scale < 36) return null; // troppo corto per l'etichetta
    const text = formatM(len);
    // Etichetta parallela al lato, sempre leggibile (mai capovolta).
    let angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    if (angle > 90 || angle < -90) angle += 180;
    const width = text.length * fontSize * 0.62;
    return (
      <Group
        key={i}
        x={(a.x + b.x) / 2}
        y={(a.y + b.y) / 2}
        rotation={angle}
        scaleX={1 / scale}
        scaleY={1 / scale}
        listening={false}
      >
        <Text
          text={text}
          fontSize={fontSize}
          fontStyle="600"
          fill="#fff"
          shadowColor="black"
          shadowOpacity={0.9}
          shadowBlur={3}
          width={width}
          align="center"
          offsetX={width / 2}
          offsetY={fontSize * 1.6}
        />
      </Group>
    );
  });
}

export default function GardenStage({
  ref,
  showGrid = true,
  environment = "garden",
  placingPot,
  onPlacePot,
  showLabels = true,
  width,
  height,
  beds,
  draft,
  mode,
  placing,
  selection,
  snapStep,
  onDraftPoint,
  onDraftClose,
  onSelect,
  onPlace,
  onPlantDrag,
  onPlantDragEnd,
  onVertexDrag,
  onVertexDragEnd,
  onBedMove,
  irrigation,
  faucet,
  onPlaceFaucet,
  onFaucetMove,
  viewer,
  onPlaceViewer,
  onViewerMove,
  growthYear = null,
  growthMarks = null,
  bloomIds = null,
  dropBedId = null,
  obstacles = [],
  shadows = null,
  sunMap = null,
  draftClosable = true,
  onPlaceTree,
  onObstacleMove,
  // sfondo satellitare: { anchor: {lat, lon, x, y}, northDeg, apiKey } oppure null
  satellite = null,
}) {
  const stageRef = useRef(null);
  const layerRef = useRef(null);
  // gesto a due dita in corso (o appena finito): i tocchi vanno ignorati
  const gesture = useRef({ active: false, blockUntil: 0 });
  const lastTap = useRef({ t: 0, x: 0, y: 0 });
  const [panLocked, setPanLocked] = useState(false);
  const [view, setView] = useState({ x: 40, y: 40, zoom: 1 });
  const [hover, setHover] = useState(null);
  const scale = view.zoom * PX_PER_M;

  // Inquadra tutte le aiuole (o un'area di 8×6 m se il progetto è vuoto).
  const fit = () => {
    if (!width || !height) return;
    // anche alberi, siepi e case rientrano nell'inquadratura
    const pts = [...beds.flatMap((b) => b.points), ...obstacles.flatMap((o) => (o.kind === "tree" ? [o] : o.points))];
    const box = pts.length ? bbox(pts) : { minX: 0, minY: 0, width: 8, height: 6 };
    const pad = 48;
    const zoom = clampZoom(
      Math.min((width - pad * 2) / Math.max(box.width, 1), (height - pad * 2) / Math.max(box.height, 1)) / PX_PER_M,
    );
    const s = zoom * PX_PER_M;
    setView({
      zoom,
      x: width / 2 - (box.minX + box.width / 2) * s,
      y: height / 2 - (box.minY + box.height / 2) * s,
    });
  };

  const zoomAt = (factor, center = { x: width / 2, y: height / 2 }) => {
    setView((v) => {
      const zoom = clampZoom(v.zoom * factor);
      const s0 = v.zoom * PX_PER_M, s1 = zoom * PX_PER_M;
      const wx = (center.x - v.x) / s0, wy = (center.y - v.y) / s0;
      return { zoom, x: center.x - wx * s1, y: center.y - wy * s1 };
    });
  };

  // Cosa c'è sotto un punto dello schermo (serve al trascinamento dal catalogo):
  // null se il punto non è sul disegno o è coperto da un pulsante o dal pannello.
  const locate = (clientX, clientY) => {
    const stage = stageRef.current;
    if (!stage) return null;
    const el = stage.container();
    const top = document.elementFromPoint(clientX, clientY);
    if (!top || !el.contains(top)) return null;
    const r = el.getBoundingClientRect();
    const p = stage.getAbsoluteTransform().copy().invert().point({ x: clientX - r.left, y: clientY - r.top });
    return { point: { x: p.x, y: p.y }, bedId: bedAt(p)?.id ?? null };
  };

  // punto del disegno al centro dello schermo (per ancorarlo alla mappa)
  const viewCenter = () => ({ x: (width / 2 - view.x) / scale, y: (height / 2 - view.y) / scale });

  // Il disegno (solo aiuole, con un po' di margine) come canvas, per scaricarlo.
  const snapshot = () => {
    const stage = stageRef.current;
    const pts = beds.flatMap((b) => b.points);
    if (!stage || !pts.length) return null;
    const box = bbox(pts);
    const pad = 36;
    const x = Math.max(0, view.x + box.minX * scale - pad);
    const y = Math.max(0, view.y + box.minY * scale - pad);
    const w = Math.min(width, view.x + (box.minX + box.width) * scale + pad) - x;
    const h = Math.min(height, view.y + (box.minY + box.height) * scale + pad) - y;
    return stage.toCanvas({ x, y, width: w, height: h, pixelRatio: 2 });
  };

  useImperativeHandle(ref, () => ({ snapshot, fit, zoomIn: () => zoomAt(1.25), zoomOut: () => zoomAt(0.8), zoomTo: (z) => zoomAt(z / view.zoom), locate, viewCenter }));

  // Inquadratura iniziale, appena si conosce la dimensione del canvas.
  const didFit = useRef(false);
  useEffect(() => {
    if (!didFit.current && width && height) {
      didFit.current = true;
      fit();
    }
  });

  const pointer = () => {
    const p = layerRef.current?.getRelativePointerPosition();
    return p ? { x: p.x, y: p.y } : null;
  };

  // Ordine di disegno: pavimenti, aiuole, vasi (i vasi stanno sopra).
  const ordered = [...beds.filter(isFloor), ...beds.filter((b) => !isFloor(b) && !isPot(b)), ...beds.filter(isPot)];
  const bedAt = (p) => [...ordered].reverse().find((b) => pointInPolygon(p, b.points));

  const handleTap = (e) => {
    const now = performance.now();
    if (gesture.current.active || now < gesture.current.blockUntil) return;
    // sul telefono lo stesso tocco arriva sia come "tap" sia come "click":
    // lo si conta una volta sola
    const sp = stageRef.current?.getPointerPosition();
    if (sp && now - lastTap.current.t < 450 && Math.hypot(sp.x - lastTap.current.x, sp.y - lastTap.current.y) < 14) return;
    if (sp) lastTap.current = { t: now, x: sp.x, y: sp.y };
    const p = pointer();
    if (!p) return;
    if (mode === "draw") {
      if (draftClosable && draft.length >= 3 && dist(p, draft[0]) * scale < CLOSE_RADIUS_PX) {
        onDraftClose();
        return;
      }
      onDraftPoint({ x: snap(p.x, snapStep), y: snap(p.y, snapStep) });
      return;
    }
    if (mode === "pot") {
      onPlacePot({ x: snap(p.x, snapStep), y: snap(p.y, snapStep) });
      return;
    }
    if (mode === "tree") {
      onPlaceTree?.({ x: snap(p.x, snapStep), y: snap(p.y, snapStep) });
      return;
    }
    if (mode === "faucet") {
      onPlaceFaucet({ x: snap(p.x, snapStep), y: snap(p.y, snapStep) });
      return;
    }
    if (mode === "viewer") {
      onPlaceViewer?.({ x: snap(p.x, snapStep), y: snap(p.y, snapStep) });
      return;
    }
    if (mode === "place") {
      const bed = bedAt(p);
      onPlace(bed?.id ?? null, p);
      return;
    }
    // Modalità selezione: cosa è stato toccato?
    let node = e.target;
    while (node && node !== stageRef.current) {
      const kind = node.getAttr("kind");
      if (kind === "plant") return onSelect({ bedId: node.getAttr("bedId"), plantId: node.id() });
      if (kind === "obstacle") return onSelect({ obstacleId: node.id() });
      if (kind === "bed") return onSelect({ bedId: node.id(), plantId: null });
      node = node.getParent();
    }
    onSelect(null);
  };

  const handleWheel = (e) => {
    e.evt.preventDefault();
    const p = stageRef.current.getPointerPosition();
    // Trackpad: ctrlKey indica il pinch; altrimenti la rotella zooma.
    const factor = Math.exp(-e.evt.deltaY * (e.evt.ctrlKey ? 0.01 : 0.0015));
    zoomAt(factor, p);
  };

  // Zoom e spostamento con due dita, seguendo ogni dito con i pointer
  // events del browser (Konva da solo li leggerebbe come trascinamento).
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const el = stage.container();
    const fingers = new Map();
    let pinchStart = null;
    const rel = (e) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const two = () => {
      const [a, b] = [...fingers.values()];
      return { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), c: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    };
    const onDown = (e) => {
      if (e.pointerType !== "touch") return;
      fingers.set(e.pointerId, rel(e));
      if (fingers.size === 2) {
        // ferma qualsiasi trascinamento iniziato dal primo dito
        if (stage.isDragging()) stage.stopDrag();
        stage.find((n) => n.isDragging?.()).forEach((n) => n.stopDrag());
        const { d, c } = two();
        pinchStart = { d, c, view: viewRef.current };
        gesture.current.active = true;
        setPanLocked(true);
        setHover(null);
      }
    };
    const onMove = (e) => {
      if (!fingers.has(e.pointerId)) return;
      fingers.set(e.pointerId, rel(e));
      if (!pinchStart || fingers.size < 2) return;
      e.preventDefault();
      const { d, c } = two();
      const v0 = pinchStart.view;
      const zoom = clampZoom(v0.zoom * (d / pinchStart.d));
      const s0 = v0.zoom * PX_PER_M, s1 = zoom * PX_PER_M;
      // il punto del disegno sotto le dita resta sotto le dita
      const wx = (pinchStart.c.x - v0.x) / s0, wy = (pinchStart.c.y - v0.y) / s0;
      setView({ zoom, x: c.x - wx * s1, y: c.y - wy * s1 });
    };
    const onUp = (e) => {
      if (!fingers.has(e.pointerId)) return;
      fingers.delete(e.pointerId);
      if (pinchStart && fingers.size < 2) {
        pinchStart = null;
        gesture.current.blockUntil = performance.now() + 350;
      }
      if (fingers.size === 0 && gesture.current.active) {
        gesture.current.active = false;
        setPanLocked(false);
      }
    };
    // Safari su iPhone: niente zoom della pagina dentro il disegno
    const noGesture = (e) => e.preventDefault();
    el.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMove, { capture: true, passive: false });
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
    el.addEventListener("gesturestart", noGesture);
    return () => {
      el.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointermove", onMove, { capture: true });
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
      el.removeEventListener("gesturestart", noGesture);
    };
  }, []);

  const draftTail = draft.at(-1);
  const hoverSnapped = hover && { x: snap(hover.x, snapStep), y: snap(hover.y, snapStep) };
  const closing = mode === "draw" && draftClosable && hover && draft.length >= 3 && dist(hover, draft[0]) * scale < CLOSE_RADIUS_PX;
  const handleR = (COARSE ? 11 : 7) / scale;

  const bar = scaleBar(scale);

  return (
    <>
    <Stage
      ref={stageRef}
      width={width}
      height={height}
      x={view.x}
      y={view.y}
      scaleX={scale}
      scaleY={scale}
      draggable={!panLocked}
      onDragMove={(e) => e.target === stageRef.current && setView((v) => ({ ...v, x: e.target.x(), y: e.target.y() }))}
      onDragEnd={(e) => e.target === stageRef.current && setView((v) => ({ ...v, x: e.target.x(), y: e.target.y() }))}
      onClick={(e) => e.evt.button === 0 && handleTap(e)}
      onTap={handleTap}
      onWheel={handleWheel}
      onPointerMove={() => !gesture.current.active && setHover(pointer())}
      onMouseLeave={() => setHover(null)}
      style={{ cursor: mode === "select" ? "grab" : "crosshair" }}
    >
      <Layer ref={layerRef}>
        {satellite && <SatelliteLayer anchor={satellite.anchor} northDeg={satellite.northDeg} apiKey={satellite.apiKey} view={view} width={width} height={height} scale={scale} />}
        <Rect
          visible={!satellite}
          x={-500}
          y={-500}
          width={1000}
          height={1000}
          fillPatternImage={environment === "balcony" ? cityTexture() : lawnTexture()}
          fillPatternScale={
            environment === "balcony" ? { x: 2 / 256, y: 2 / 256 } : { x: LAWN_TILE_M / 512, y: LAWN_TILE_M / 512 }
          }
          fillPatternOffset={{ x: 0, y: 0 }}
          listening={false}
          perfectDrawEnabled={false}
        />
        {showGrid && <Grid width={width} height={height} view={view} />}

        {ordered.map((bed) => {
          const selected = selection?.bedId === bed.id;
          const flat = bed.points.flatMap((p) => [p.x, p.y]);
          const pot = isPot(bed);
          return (
            <Group
              key={bed.id}
              draggable={mode === "select" && selected && !selection?.plantId}
              onDragEnd={(e) => {
                if (e.target !== e.currentTarget) return;
                const { x, y } = e.target.position();
                e.target.position({ x: 0, y: 0 });
                if (x || y) onBedMove(bed.id, { x: snap(x, snapStep), y: snap(y, snapStep) });
              }}
            >
              <BedBase bed={bed} />
              {dropBedId === bed.id && (
                <Line
                  points={flat}
                  closed
                  fill="rgba(255, 255, 255, 0.18)"
                  stroke="#fff"
                  strokeWidth={3}
                  strokeScaleEnabled={false}
                  listening={false}
                />
              )}
              {selected && (
                <Line
                  points={flat}
                  closed
                  stroke={COLORS.edgeSelected}
                  strokeWidth={2}
                  dash={[10, 6]}
                  strokeScaleEnabled={false}
                  listening={false}
                />
              )}
              {(bed.plants || []).map((pl) => {
                const isSel = selection?.plantId === pl.id;
                // previsione: misura della pianta nell'anno scelto
                const grown = growthYear != null ? sizeAt(pl, growthYear) : null;
                const spreadNow = grown ? grown.spread : pl.spreadM;
                const r = spreadNow / 2;
                const size = spreadNow / ICON_FILL;
                const mark = growthMarks?.[pl.id];
                const icon = iconForPlaced(pl);
                return (
                  <Group
                    key={pl.id}
                    kind="plant"
                    id={pl.id}
                    bedId={bed.id}
                    x={pl.x}
                    y={pl.y}
                    draggable={mode === "select"}
                    onDragMove={(e) => {
                      e.cancelBubble = true;
                      onPlantDrag(bed.id, pl.id, e.target.position());
                    }}
                    onDragEnd={(e) => {
                      e.cancelBubble = true;
                      onPlantDragEnd(bed.id, pl.id, e.target.position());
                    }}
                  >
                    <KImage
                      image={getIconCanvas(icon.type, icon.colors, 320, pl.name)}
                      width={size}
                      height={size}
                      offsetX={size / 2}
                      offsetY={size / 2}
                      rotation={rotationFor(pl.id)}
                      opacity={grown && !grown.alive ? 0.35 : 1}
                      listening={false}
                      perfectDrawEnabled={false}
                    />
                    {growthYear != null && (mark === "dominant" || (grown && !grown.alive)) && (
                      <Circle
                        radius={r * 1.02}
                        stroke={grown && !grown.alive ? "#6b6b6b" : "#e0a526"}
                        strokeWidth={3}
                        dash={grown && !grown.alive ? [8, 5] : undefined}
                        strokeScaleEnabled={false}
                        listening={false}
                      />
                    )}
                    {/* area di tocco */}
                    <Circle radius={Math.max(r, 14 / scale)} fill="rgba(0,0,0,0.001)" />
                    {isSel && (
                      <Circle
                        radius={r * 1.06}
                        stroke={COLORS.edgeSelected}
                        strokeWidth={2.5}
                        dash={[6, 4]}
                        strokeScaleEnabled={false}
                        listening={false}
                      />
                    )}
                    {bloomIds?.has(pl.id) && <BloomMark x={r * 0.74} y={-r * 0.74} scale={scale} />}
                    {(isSel || (showLabels && r * scale > 26)) && (
                      // Etichetta in pixel: resta nitida a qualsiasi zoom.
                      <Group y={r} scaleX={1 / scale} scaleY={1 / scale} listening={false}>
                        <Label y={4}>
                          <Tag
                            fill="rgba(255, 255, 255, 0.9)"
                            cornerRadius={4}
                            pointerDirection="up"
                            pointerWidth={8}
                            pointerHeight={4}
                            shadowColor="black"
                            shadowOpacity={0.2}
                            shadowBlur={3}
                          />
                          <Text text={pl.name} fontSize={11} fontStyle="600" fill={COLORS.label} padding={3} />
                        </Label>
                      </Group>
                    )}
                  </Group>
                );
              })}
              <HangingChains bed={bed} scale={scale} />
              {bed.kind === "veg" &&
                companionReport(bed.plants ?? []).bad.flatMap((pair, i) =>
                  pair.segments.slice(0, 12).map(([a, b], j) => (
                    <Line
                      key={`bad-${i}-${j}`}
                      points={[a.x, a.y, b.x, b.y]}
                      stroke="#e53935"
                      strokeWidth={2}
                      dash={[5, 4]}
                      strokeScaleEnabled={false}
                      listening={false}
                    />
                  )),
                )}
              {selected && !pot && <EdgeLabels points={bed.points} closed scale={scale} />}
              {selected &&
                !pot &&
                mode === "select" &&
                !selection?.plantId &&
                bed.points.map((p, i) => (
                  <Circle
                    key={i}
                    x={p.x}
                    y={p.y}
                    radius={handleR}
                    fill="#fff"
                    stroke={COLORS.edgeSelected}
                    strokeWidth={2}
                    strokeScaleEnabled={false}
                    hitStrokeWidth={24}
                    draggable
                    onDragMove={(e) => {
                      e.cancelBubble = true;
                      const pos = { x: snap(e.target.x(), snapStep), y: snap(e.target.y(), snapStep) };
                      e.target.position(pos);
                      onVertexDrag(bed.id, i, pos);
                    }}
                    onDragEnd={(e) => {
                      e.cancelBubble = true;
                      onVertexDragEnd(bed.id, i);
                    }}
                  />
                ))}
            </Group>
          );
        })}

        {/* Sole: ore di sole sulle aiuole oppure ombre all'ora scelta */}
        <SunHeatmap result={sunMap} beds={beds} scale={scale} />
        <Shadows polys={shadows} />
        <Obstacles obstacles={obstacles} selectedId={selection?.obstacleId ?? null} mode={mode} scale={scale} snapStep={snapStep} onMove={onObstacleMove} />
        <SunHeatmap result={sunMap} beds={beds} scale={scale} part="labels" />

        {/* Impianto a goccia */}
        {irrigation?.ready && (
          <Group listening={false}>
            {irrigation.pipes.map((pp, i) => (
              <Line
                key={`p${i}`}
                points={pp.points.flatMap((q) => [q.x, q.y])}
                stroke={pp.kind === "supply" ? COLORS.supply : COLORS.drip}
                strokeWidth={pp.kind === "supply" ? 4 : 2.5}
                dash={pp.kind === "supply" ? undefined : [10, 4]}
                lineCap="round"
                lineJoin="round"
                strokeScaleEnabled={false}
                shadowColor="white"
                shadowOpacity={0.7}
                shadowBlur={2}
                opacity={0.9}
              />
            ))}
            {irrigation.stubs.map((st, i) => (
              <Line key={`s${i}`} points={[st.a.x, st.a.y, st.b.x, st.b.y]} stroke={COLORS.dripper} strokeWidth={1.5} lineCap="round" strokeScaleEnabled={false} opacity={0.9} />
            ))}
            {irrigation.drippers.flatMap((d) =>
              Array.from({ length: d.count }, (_, k) => {
                const a = (k / d.count) * Math.PI * 2 + 0.6;
                const off = d.count > 1 ? Math.min(d.r * 0.45, 0.25) : 0;
                return (
                  <Circle
                    key={`${d.plantId}-${k}`}
                    x={d.x + Math.cos(a) * off}
                    y={d.y + Math.sin(a) * off}
                    radius={4 / scale}
                    fill={COLORS.dripper}
                    stroke="#fff"
                    strokeWidth={1.5}
                    strokeScaleEnabled={false}
                  />
                );
              }),
            )}
          </Group>
        )}

        {faucet && (
          <Group
            x={faucet.x}
            y={faucet.y}
            draggable={mode === "select"}
            onDragEnd={(e) => {
              e.cancelBubble = true;
              onFaucetMove({ x: snap(e.target.x(), snapStep), y: snap(e.target.y(), snapStep) });
            }}
            onDragMove={(e) => (e.cancelBubble = true)}
          >
            <Group scaleX={1 / scale} scaleY={1 / scale}>
              <Circle radius={13} fill={COLORS.faucet} stroke="#fff" strokeWidth={3} shadowColor="black" shadowOpacity={0.4} shadowBlur={4} />
              {/* rubinetto stilizzato */}
              <Line points={[-6, -2, 3, -2, 3, 5]} stroke="#fff" strokeWidth={3} lineCap="round" lineJoin="round" />
              <Line points={[-2, -7, 2, -7]} stroke="#fff" strokeWidth={3} lineCap="round" />
              <Line points={[0, -7, 0, -2]} stroke="#fff" strokeWidth={2} />
              <Circle y={8} x={3} radius={1.6} fill="#bfe3ff" />
              <Label y={16} listening={false}>
                <Tag fill="rgba(255,255,255,0.9)" cornerRadius={4} pointerDirection="up" pointerWidth={8} pointerHeight={4} />
                <Text text="Rubinetto" fontSize={11} fontStyle="600" fill={COLORS.label} padding={3} />
              </Label>
            </Group>
          </Group>
        )}

        {viewer && (
          <Group
            x={viewer.x}
            y={viewer.y}
            draggable={mode === "select"}
            onDragEnd={(e) => {
              e.cancelBubble = true;
              onViewerMove?.({ x: snap(e.target.x(), snapStep), y: snap(e.target.y(), snapStep) });
            }}
            onDragMove={(e) => (e.cancelBubble = true)}
          >
            <Group scaleX={1 / scale} scaleY={1 / scale}>
              <Circle radius={15} fill="#c0643b" stroke="#fff" strokeWidth={3} shadowColor="black" shadowOpacity={0.4} shadowBlur={4} />
              {/* occhio stilizzato */}
              <Shape
                sceneFunc={(c, shape) => {
                  c.beginPath();
                  c.moveTo(-9, 0);
                  c.quadraticCurveTo(0, -9, 9, 0);
                  c.quadraticCurveTo(0, 9, -9, 0);
                  c.closePath();
                  c.fillStrokeShape(shape);
                }}
                fill="#fffaf0"
              />
              <Circle radius={3.6} fill="#3a3226" />
              <Circle x={-1.2} y={-1.2} radius={1.1} fill="#fffaf0" />
              <Label y={18} listening={false}>
                <Tag fill="rgba(255,255,255,0.92)" cornerRadius={4} pointerDirection="up" pointerWidth={8} pointerHeight={4} />
                <Text text="Da qui guardi" fontSize={11} fontStyle="600" fill={COLORS.label} padding={3} />
              </Label>
            </Group>
          </Group>
        )}

        {/* Aiuola in costruzione */}
        {draft.length > 0 && (
          <>
            <Line
              points={draft.flatMap((p) => [p.x, p.y])}
              stroke={COLORS.draft}
              strokeWidth={3}
              strokeScaleEnabled={false}
              lineJoin="round"
              shadowColor="black"
              shadowOpacity={0.6}
              shadowBlur={3}
              listening={false}
            />
            <EdgeLabels points={draft} closed={false} scale={scale} />
            {hoverSnapped && mode === "draw" && (
              <>
                <Line
                  points={[draftTail.x, draftTail.y, closing ? draft[0].x : hoverSnapped.x, closing ? draft[0].y : hoverSnapped.y]}
                  stroke={COLORS.draft}
                  strokeWidth={2}
                  dash={[8, 6]}
                  shadowColor="black"
                  shadowOpacity={0.5}
                  shadowBlur={2}
                  strokeScaleEnabled={false}
                  listening={false}
                />
                {!closing && dist(draftTail, hoverSnapped) >= 0.05 && (
                  <Text
                    x={hoverSnapped.x + 10 / scale}
                    y={hoverSnapped.y + 10 / scale}
                    scaleX={1 / scale}
                    scaleY={1 / scale}
                    text={formatM(dist(draftTail, hoverSnapped))}
                    fontSize={12}
                    fill="#fff"
                    shadowColor="black"
                    shadowOpacity={0.9}
                    shadowBlur={3}
                    listening={false}
                  />
                )}
              </>
            )}
            {draft.map((p, i) => (
              <Circle
                key={i}
                x={p.x}
                y={p.y}
                radius={(i === 0 && draft.length >= 3 ? (COARSE ? 13 : 9) : 6) / scale}
                fill={i === 0 && closing ? COLORS.edgeSelected : "#3b4a32"}
                stroke="#fff"
                strokeWidth={2}
                strokeScaleEnabled={false}
                listening={false}
              />
            ))}
          </>
        )}

        {/* Anteprima della pianta da posizionare */}
        {mode === "pot" && placingPot && hover && <PotGhost type={placingPot} def={POT_TYPES[placingPot]} at={hover} />}
        {mode === "place" && placing && hover && (
          <KImage
            image={getIconCanvas(placing.icon.type, placing.icon.colors, 320, placing.plant.commonName)}
            x={hover.x}
            y={hover.y}
            width={placing.spreadM / ICON_FILL}
            height={placing.spreadM / ICON_FILL}
            offsetX={placing.spreadM / ICON_FILL / 2}
            offsetY={placing.spreadM / ICON_FILL / 2}
            opacity={0.65}
            listening={false}
          />
        )}
      </Layer>
    </Stage>
    <div className="scale-bar" aria-label={`Scala: ${bar.label}`}>
      <span className="scale-bar-ruler" style={{ width: bar.px }} />
      <span>{bar.label}</span>
    </div>
    </>
  );
}
