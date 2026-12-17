// Livelli del disegno per sole e ombre: ostacoli (alberi, siepi, muri, case),
// ombre all'ora scelta e mappa delle ore di sole sulle aiuole.
import { Circle, Group, Label, Line, Shape, Tag, Text } from "react-konva";
import { OBSTACLE_TYPES, hoursColor, isLine } from "../../lib/shade";
import { snap } from "../../lib/geometry";

const area = (poly) =>
  poly.reduce(
    (a, p, i) =>
      a +
      p.x * poly[(i + 1) % poly.length].y -
      poly[(i + 1) % poly.length].x * p.y,
    0,
  );

/**
 * Tutte le ombre in un solo tracciato: con i poligoni girati nello stesso verso
 * e il riempimento "nonzero" le sovrapposizioni non si scuriscono a vicenda.
 */
export function Shadows({ polys }) {
  if (!polys?.length) return null;
  const same = polys.map((p) => (area(p) < 0 ? [...p].reverse() : p));
  return (
    <Shape
      listening={false}
      fill="rgba(18, 28, 40, 0.34)"
      sceneFunc={(c, shape) => {
        c.beginPath();
        for (const poly of same) {
          c.moveTo(poly[0].x, poly[0].y);
          for (let i = 1; i < poly.length; i++) c.lineTo(poly[i].x, poly[i].y);
          c.closePath();
        }
        c.fillShape(shape);
      }}
    />
  );
}

/** Celle colorate con le ore di sole, e la media al centro di ogni aiuola. */
export function SunHeatmap({ result, beds, scale, part = "cells" }) {
  if (!result) return null;
  return (
    <Group listening={false}>
      {Object.entries(result).map(([bedId, r]) => {
        const bed = beds.find((b) => b.id === bedId);
        if (!bed) return null;
        const half = r.cell / 2;
        const cx = r.cells.reduce((a, c) => a + c.x, 0) / r.cells.length;
        const cy = r.cells.reduce((a, c) => a + c.y, 0) / r.cells.length;
        return (
          <Group key={bedId}>
            {/* le celle vengono ritagliate sul contorno dell'aiuola */}
            {part === "cells" && (
              <Group
                clipFunc={(c) => {
                  c.beginPath();
                  bed.points.forEach((p, i) =>
                    i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y),
                  );
                  c.closePath();
                }}
              >
                <Shape
                  sceneFunc={(c) => {
                    for (const cell of r.cells) {
                      c.fillStyle = hoursColor(cell.h);
                      c.fillRect(
                        cell.x - half - 0.01,
                        cell.y - half - 0.01,
                        r.cell + 0.02,
                        r.cell + 0.02,
                      );
                    }
                  }}
                />
              </Group>
            )}
            {part === "labels" && (
              <Label x={cx} y={cy} scaleX={1 / scale} scaleY={1 / scale}>
                <Tag fill="rgba(255,255,255,0.92)" cornerRadius={5} />
                <Text
                  text={`${r.avg.toFixed(1).replace(".", ",")} h di sole`}
                  fontSize={12}
                  fontStyle="700"
                  fill="#2f3e2f"
                  padding={4}
                />
              </Label>
            )}
          </Group>
        );
      })}
    </Group>
  );
}

const heightText = (o) =>
  `${String(o.height ?? OBSTACLE_TYPES[o.kind].height).replace(".", ",")} m`;

function TreeShape({ o }) {
  const r = (o.crown ?? OBSTACLE_TYPES.tree.crown) / 2;
  return (
    <>
      {/* chioma semitrasparente: sotto si vedono aiuole e mappa del sole */}
      <Circle
        radius={r}
        fill="rgba(52, 96, 44, 0.32)"
        stroke="#24451f"
        strokeWidth={2}
        dash={[6, 4]}
        strokeScaleEnabled={false}
      />
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const a = (i / 6) * Math.PI * 2 + 0.4;
        return (
          <Circle
            key={i}
            x={Math.cos(a) * r * 0.55}
            y={Math.sin(a) * r * 0.55}
            radius={r * 0.38}
            fill="rgba(78, 128, 60, 0.18)"
            listening={false}
          />
        );
      })}
      <Circle
        radius={Math.max(0.08, r * 0.08)}
        fill="#6b4a2b"
        listening={false}
      />
    </>
  );
}

/** Alberi, siepi, muri e case. Si selezionano con un tocco e si trascinano. */
export function Obstacles({
  obstacles,
  selectedId,
  mode,
  scale,
  snapStep,
  onMove,
}) {
  if (!obstacles?.length) return null;
  return obstacles.map((o) => {
    const sel = selectedId === o.id;
    const line = isLine(o);
    const anchor = o.kind === "tree" ? o : o.points[0];
    const labelAt =
      o.kind === "tree"
        ? { x: 0, y: 0 }
        : {
            x:
              o.points.reduce((a, p) => a + p.x, 0) / o.points.length -
              anchor.x,
            y:
              o.points.reduce((a, p) => a + p.y, 0) / o.points.length -
              anchor.y,
          };
    const local =
      o.kind === "tree"
        ? null
        : o.points.flatMap((p) => [p.x - anchor.x, p.y - anchor.y]);
    return (
      <Group
        key={o.id}
        id={o.id}
        kind="obstacle"
        x={anchor.x}
        y={anchor.y}
        draggable={mode === "select"}
        onDragMove={(e) => (e.cancelBubble = true)}
        onDragEnd={(e) => {
          e.cancelBubble = true;
          const dx = snap(e.target.x() - anchor.x, snapStep);
          const dy = snap(e.target.y() - anchor.y, snapStep);
          e.target.position({ x: anchor.x, y: anchor.y });
          if (dx || dy) onMove(o.id, { x: dx, y: dy });
        }}
      >
        {o.kind === "tree" && <TreeShape o={o} />}
        {line && (
          <Line
            points={local}
            stroke={o.kind === "hedge" ? "#3d6b33" : "#8d8478"}
            strokeWidth={o.width ?? OBSTACLE_TYPES[o.kind].width}
            lineCap={o.kind === "hedge" ? "round" : "butt"}
            lineJoin="round"
            hitStrokeWidth={Math.max(o.width ?? 0.3, 24 / scale)}
            shadowColor="black"
            shadowOpacity={0.35}
            shadowBlur={3}
          />
        )}
        {o.kind === "building" && (
          <Line
            points={local}
            closed
            fill="#c9c1b3"
            stroke="#6f665a"
            strokeWidth={2}
            strokeScaleEnabled={false}
          />
        )}
        {sel &&
          (o.kind === "tree" ? (
            <Circle
              radius={(o.crown ?? OBSTACLE_TYPES.tree.crown) / 2 + 0.1}
              stroke="#ff9f1c"
              strokeWidth={2}
              dash={[10, 6]}
              strokeScaleEnabled={false}
              listening={false}
            />
          ) : (
            <Line
              points={local}
              closed={!line}
              stroke="#ff9f1c"
              strokeWidth={2}
              dash={[10, 6]}
              strokeScaleEnabled={false}
              listening={false}
            />
          ))}
        <Label
          x={labelAt.x}
          y={labelAt.y}
          scaleX={1 / scale}
          scaleY={1 / scale}
          listening={false}
        >
          <Tag fill="rgba(255,255,255,0.9)" cornerRadius={4} />
          <Text
            text={`${o.kind === "tree" ? "↑" : OBSTACLE_TYPES[o.kind].label.split(" ")[0] + " "}${heightText(o)}`}
            fontSize={11}
            fontStyle="600"
            fill="#2f3e2f"
            padding={3}
          />
        </Label>
      </Group>
    );
  });
}
