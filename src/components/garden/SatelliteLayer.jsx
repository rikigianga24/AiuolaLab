import { useEffect, useState } from "react";
import { Group, Image as KImage } from "react-konva";
import { tilesFor } from "../../lib/satellite";

// Tasselli già scaricati (o in arrivo), condivisi tra i rendering.
const cache = new Map();
const listeners = new Set();

function getTile(url) {
  let entry = cache.get(url);
  if (!entry) {
    const img = new window.Image();
    entry = { img, ready: false };
    img.onload = () => {
      entry.ready = true;
      listeners.forEach((l) => l());
    };
    img.src = url;
    cache.set(url, entry);
    // non tenere in memoria troppe foto
    if (cache.size > 600) cache.delete(cache.keys().next().value);
  }
  return entry.ready ? entry.img : null;
}

function useTilesVersion() {
  const [, setV] = useState(0);
  useEffect(() => {
    let t = null;
    // più tasselli arrivano insieme: un solo ridisegno
    const l = () => {
      if (!t) t = setTimeout(() => ((t = null), setV((v) => v + 1)), 40);
    };
    listeners.add(l);
    return () => {
      listeners.delete(l);
      clearTimeout(t);
    };
  }, []);
}

/**
 * Foto satellitare sotto il disegno. Il gruppo sta sull'ancoraggio, ruotato
 * come il Nord del disegno; dentro, i tasselli sono in metri con il Nord in alto.
 * Sotto il livello giusto si disegna quello più grossolano, così durante lo zoom
 * non compaiono buchi mentre arrivano le foto nuove.
 */
export default function SatelliteLayer({ anchor, northDeg, view, width, height, scale, apiKey }) {
  useTilesVersion();
  const corners = [
    { x: -view.x / scale, y: -view.y / scale },
    { x: (width - view.x) / scale, y: -view.y / scale },
    { x: (width - view.x) / scale, y: (height - view.y) / scale },
    { x: -view.x / scale, y: (height - view.y) / scale },
  ];
  const fine = tilesFor({ anchor, northDeg, corners, screenPxPerM: scale, key: apiKey });
  const coarse = fine.z > 4 ? tilesFor({ anchor, northDeg, corners, screenPxPerM: scale / 4, key: apiKey, maxTiles: 30 }) : null;
  const tiles = [...(coarse && coarse.z < fine.z ? coarse.tiles : []), ...fine.tiles];
  return (
    <Group x={anchor.x} y={anchor.y} rotation={northDeg ?? 0} listening={false}>
      {tiles.map((t) => {
        const img = getTile(t.url);
        // un filo di sovrapposizione evita le righe chiare tra i tasselli
        return img ? <KImage key={t.id} image={img} x={t.x} y={t.y} width={t.size * 1.002} height={t.size * 1.002} perfectDrawEnabled={false} /> : null;
      })}
    </Group>
  );
}
