import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { weatherApi } from "../../lib/api";
import { ATTRIBUTION, MAX_Z, tileUrl } from "../../lib/satellite";

// Dialogo per mettere il disegno sulla mappa: si cerca l'indirizzo, si sposta
// la foto satellitare finché il mirino è sul giardino e si conferma.
// Caricato solo quando si apre (Leaflet pesa e serve solo qui).
export default function MapPicker({ apiKey, start, hasAnchor, onConfirm, onRemove, onClose }) {
  const box = useRef(null);
  const map = useRef(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const m = L.map(box.current, { zoomControl: true, attributionControl: true, maxZoom: 21 }).setView([start.lat, start.lon], start.zoom);
    L.tileLayer(tileUrl(apiKey, "{z}", "{x}", "{y}"), { maxNativeZoom: MAX_Z, maxZoom: 21, attribution: ATTRIBUTION }).addTo(m);
    m.attributionControl.setPrefix(false);
    map.current = m;
    return () => m.remove();
    // la mappa si crea una volta sola, all'apertura
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const goTo = (lat, lon) => {
    map.current?.setView([lat, lon], 19);
    setResults([]);
  };

  const search = async (e) => {
    e.preventDefault();
    if (query.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      const r = await weatherApi.geocode(query.trim());
      if (r.items.length === 1) goTo(r.items[0].lat, r.items[0].lon);
      else setResults(r.items);
      if (!r.items.length) setError("Indirizzo non trovato: prova con via, numero e comune.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const useDevice = () => {
    if (!navigator.geolocation) return setError("Il browser non fornisce la posizione.");
    setBusy(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBusy(false);
        goTo(pos.coords.latitude, pos.coords.longitude);
      },
      () => {
        setBusy(false);
        setError("Posizione non disponibile: cerca l'indirizzo.");
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  const confirm = () => {
    const c = map.current.getCenter();
    onConfirm({ lat: Number(c.lat.toFixed(7)), lon: Number(c.lng.toFixed(7)) });
  };

  return (
    <div className="orient-backdrop" onClick={onClose}>
      <div className="orient-dialog map-dialog" role="dialog" aria-modal="true" aria-labelledby="map-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="map-title">Il tuo giardino sulla mappa</h2>
        <p className="orient-help">
          Cerca l'indirizzo, poi sposta la foto finché il <strong>mirino</strong> è sul punto che vuoi al centro del disegno. Il Nord della mappa diventa il Nord
          del disegno.
        </p>
        <form className="location-form" onSubmit={search}>
          <input className="input is-small" placeholder="Via, numero e comune" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Indirizzo" />
          <button className={`button is-small ${busy ? "is-loading" : ""}`} type="submit">
            Cerca
          </button>
          <button className="button is-small is-light" type="button" onClick={useDevice} title="Usa la posizione del dispositivo" aria-label="Usa la mia posizione">
            <i className="fa-solid fa-location-crosshairs" />
          </button>
        </form>
        {error && <p className="panel-error">{error}</p>}
        {results.length > 0 && (
          <ul className="map-results">
            {results.map((r) => (
              <li key={`${r.lat},${r.lon}`}>
                <button className="link-btn" onClick={() => goTo(r.lat, r.lon)}>
                  {r.name}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="map-box">
          <div ref={box} className="map-leaflet" />
          <span className="map-crosshair" aria-hidden="true" />
        </div>
        <p className="map-note">
          Le foto arrivano dai server di Esri (Stati Uniti): il tuo browser si collega a loro. Indirizzi: © OpenStreetMap contributors.
        </p>
        <div className="map-actions">
          {hasAnchor && (
            <button className="button is-small is-danger is-light" onClick={onRemove}>
              Togli la mappa
            </button>
          )}
          <span className="grow" />
          <button className="button is-small is-light" onClick={onClose}>
            Annulla
          </button>
          <button className="button is-small is-primary" onClick={confirm}>
            <i className="fa-solid fa-check" />
            &nbsp; Metti qui il disegno
          </button>
        </div>
      </div>
    </div>
  );
}
