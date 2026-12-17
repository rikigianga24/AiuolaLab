import { useCallback, useEffect, useRef, useState } from "react";

// Trascinamento di una pianta dal catalogo al disegno.
//
// Si usano i pointer events del browser e non il drag & drop HTML5, che sui
// telefoni non funziona. Come si comincia a trascinare:
// - mouse: si preme sulla riga e ci si sposta di qualche pixel;
// - dito: si trascina l'icona della pianta (subito) oppure si tiene premuta la
//   riga per un attimo (così scorrere la lista resta possibile).

const MOVE_PX = 6; // sotto questa distanza è un clic, non un trascinamento
const SCROLL_PX = 10; // il dito che si muove prima della pressione lunga sta scorrendo
const LONG_PRESS_MS = 350;

/**
 * Lato catalogo: restituisce le props da mettere sulla riga della pianta.
 * `onStart(item, pos)` parte quando il gesto diventa un trascinamento.
 */
export function useDragSource(onStart) {
  const pending = useRef(null);
  const dragged = useRef(false);

  const clear = () => {
    const p = pending.current;
    if (!p) return;
    clearTimeout(p.timer);
    window.removeEventListener("pointermove", p.move);
    window.removeEventListener("pointerup", p.end);
    window.removeEventListener("pointercancel", p.end);
    pending.current = null;
  };
  useEffect(() => clear, []);

  return (getItem) => ({
    onPointerDown(e) {
      if (!onStart || (e.pointerType === "mouse" && e.button !== 0)) return;
      clear();
      dragged.current = false;
      const touch = e.pointerType !== "mouse";
      // sull'icona il dito trascina subito (l'icona ha touch-action: none)
      const onHandle = !!e.target.closest?.(".plant-icon");
      const x0 = e.clientX, y0 = e.clientY;
      const begin = (ev) => {
        clear();
        dragged.current = true;
        onStart(getItem(), { pointerId: e.pointerId, x: ev?.clientX ?? x0, y: ev?.clientY ?? y0 });
      };
      const p = { id: e.pointerId };
      p.move = (ev) => {
        if (ev.pointerId !== p.id) return;
        const d = Math.hypot(ev.clientX - x0, ev.clientY - y0);
        if (!touch || onHandle) {
          if (d > MOVE_PX) begin(ev);
        } else if (d > SCROLL_PX) clear(); // sta scorrendo la lista
      };
      p.end = (ev) => ev.pointerId === p.id && clear();
      if (touch && !onHandle) p.timer = setTimeout(() => begin(null), LONG_PRESS_MS);
      window.addEventListener("pointermove", p.move);
      window.addEventListener("pointerup", p.end);
      window.addEventListener("pointercancel", p.end);
      pending.current = p;
    },
    // dopo un trascinamento il rilascio non deve aprire la scheda della pianta
    onClickCapture(e) {
      if (dragged.current) {
        dragged.current = false;
        e.preventDefault();
        e.stopPropagation();
      }
    },
    // la pressione lunga non deve aprire il menu del browser
    onContextMenu(e) {
      if (e.nativeEvent.pointerType !== "mouse") e.preventDefault();
    },
  });
}

/**
 * Lato disegno: segue il dito/mouse e al rilascio chiama `onDrop(item, target)`.
 * `resolve(x, y)` dice cosa c'è sotto il puntatore (coordinate dello schermo):
 * un oggetto qualsiasi oppure null se lì non si può rilasciare.
 */
export function usePlantDrag({ resolve, onDrop }) {
  const [drag, setDrag] = useState(null);
  const cbs = useRef({ resolve, onDrop });
  useEffect(() => {
    cbs.current = { resolve, onDrop };
  });
  const stopRef = useRef(null);

  const start = useCallback((item, { pointerId, x, y }) => {
    stopRef.current?.();
    const find = (cx, cy) => cbs.current.resolve(cx, cy);
    setDrag({ item, x, y, target: find(x, y) });
    const move = (e) => {
      if (e.pointerId !== pointerId) return;
      setDrag((d) => d && { ...d, x: e.clientX, y: e.clientY, target: find(e.clientX, e.clientY) });
    };
    const up = (e) => {
      if (e.pointerId !== pointerId) return;
      stop();
      cbs.current.onDrop(item, find(e.clientX, e.clientY), { x: e.clientX, y: e.clientY });
    };
    const cancel = (e) => {
      if (e.type === "keydown" ? e.key === "Escape" : e.pointerId === pointerId) stop();
    };
    // mentre si trascina col dito la pagina non deve scorrere
    const noScroll = (e) => e.cancelable && e.preventDefault();
    function stop() {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", cancel);
      window.removeEventListener("touchmove", noScroll);
      stopRef.current = null;
      setDrag(null);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", cancel);
    window.addEventListener("touchmove", noScroll, { passive: false });
    stopRef.current = stop;
  }, []);

  useEffect(() => () => stopRef.current?.(), []);
  return { drag, start };
}
