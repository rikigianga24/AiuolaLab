import { useState } from "react";
import { load, save } from "../../lib/storage";

const KEY = "aiuolalab.dragTipSeen";
const COARSE = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

// Suggerimento sul trascinamento, finché non lo si chiude.
export default function DragTip() {
  const [hidden, setHidden] = useState(() => load(KEY, false));
  if (hidden) return null;
  return (
    <p className="drag-tip">
      <i className="fa-solid fa-hand-pointer" />
      <span>
        {COARSE
          ? "Trascina l'icona di una pianta (o tieni premuta la riga) e lasciala nell'aiuola."
          : "Trascina una pianta sul disegno e lasciala nell'aiuola."}
      </span>
      <button
        type="button"
        className="delete is-small"
        aria-label="Chiudi suggerimento"
        onClick={() => {
          save(KEY, true);
          setHidden(true);
        }}
      />
    </p>
  );
}
