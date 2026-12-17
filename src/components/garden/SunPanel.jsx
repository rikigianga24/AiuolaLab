import { useState } from "react";
import { OBSTACLE_TYPES, exposureFor, hoursColor, isLine } from "../../lib/shade";
import { clock, compassName } from "../../lib/sun";
import { SUNLIGHT } from "../../lib/labels";
import { describeOrientation } from "../../lib/orientation";
import LocationPicker from "../LocationPicker";

const MONTHS = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const hours = (h) => `${h.toFixed(1).replace(".", ",")} h`;

function NumberField({ label, value, min, max, step = 0.1, onChange }) {
  return (
    <label className="sun-num">
      <span>{label}</span>
      <input
        className="input is-small"
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v) && v >= min && v <= max) onChange(v);
        }}
      />
      <span>m</span>
    </label>
  );
}

// Scheda "Sole": dove va il sole, che ombre fanno alberi, siepi e muri,
// quante ore di sole prende ogni aiuola e quali piante ci stanno bene.
export default function SunPanel({
  project,
  where,
  onLocation,
  onOpenOrientation,
  sunView,
  onSunView,
  dayInfo,
  minute,
  sun,
  season,
  obstacles,
  selectedId,
  onSelect,
  onAdd,
  onUpdate,
  onDelete,
  onUpdateBed,
  onShowPlants,
}) {
  const [pickLocation, setPickLocation] = useState(false);
  const beds = project.beds.filter((b) => b.kind !== "floor");

  return (
    <div className="sun-panel">
      <p className="panel-note">
        Disegna alberi, siepi, muri e case vicino alle aiuole con la loro altezza: calcolo le ombre durante il giorno e quante ore di sole diretto prende
        ogni aiuola.
      </p>

      <div className="sun-setup">
        {project.northDeg == null ? (
          <div className="sun-warn">
            <i className="fa-solid fa-compass" />
            <span>Non hai ancora indicato dove sorge il sole: per ora calcolo con il Nord in alto nel disegno.</span>
            <button className="button is-small is-warning is-light" onClick={onOpenOrientation}>
              Indica l'orientamento
            </button>
          </div>
        ) : (
          <p>
            <i className="fa-solid fa-compass" /> Orientamento: {describeOrientation(project.northDeg)}.{" "}
            <button className="link-btn" onClick={onOpenOrientation}>
              cambia
            </button>
          </p>
        )}
        <p>
          <i className="fa-solid fa-location-dot" /> Località: <strong>{where.name}</strong>
          {where.approx && " (approssimata)"}{" "}
          {!where.fromMap && (
            <button className="link-btn" onClick={() => setPickLocation((v) => !v)}>
              {pickLocation ? "chiudi" : where.approx ? "indica la tua città" : "cambia"}
            </button>
          )}
        </p>
        {pickLocation && !where.fromMap && (
          <LocationPicker
            value={where.approx ? null : { name: where.name }}
            onChange={(loc) => {
              onLocation(loc);
              if (loc) setPickLocation(false);
            }}
          />
        )}
      </div>

      <h3 className="gp-heading">Sul disegno</h3>
      <div className="fav-switch" role="group" aria-label="Cosa mostrare sul disegno">
        <button type="button" className={sunView.view === "shadows" ? "is-active" : ""} onClick={() => onSunView({ view: "shadows" })}>
          <i className="fa-solid fa-clock" /> Ombre a un'ora
        </button>
        <button type="button" className={sunView.view === "hours" ? "is-active" : ""} onClick={() => onSunView({ view: "hours" })}>
          <i className="fa-solid fa-sun" /> Ore di sole
        </button>
      </div>
      <label className="mini-select">
        <span>Giorno</span>
        <select value={sunView.month} onChange={(e) => onSunView({ month: Number(e.target.value) })}>
          {MONTHS.map((m, i) => (
            <option key={m} value={i + 1}>
              21 {m}
            </option>
          ))}
        </select>
      </label>
      {dayInfo && (
        <p className="sun-day">
          Alba {clock(dayInfo.sunrise)} · tramonto {clock(dayInfo.sunset)}
        </p>
      )}
      {sunView.view === "shadows" && dayInfo && (
        <div className="sun-time">
          <input
            type="range"
            min={Math.ceil(dayInfo.sunrise / 15) * 15}
            max={Math.floor(dayInfo.sunset / 15) * 15}
            step={15}
            value={minute}
            onChange={(e) => onSunView({ minute: Number(e.target.value) })}
            aria-label="Ora del giorno"
          />
          <p>
            <strong>Ore {clock(minute)}</strong>
            {sun && (sun.altitude > 4 ? ` · sole alto ${Math.round(sun.altitude)}°, da ${compassName(sun.azimuth)}` : " · sole quasi all'orizzonte")}
          </p>
        </div>
      )}
      {sunView.view === "hours" && (
        <div className="sun-legend" aria-label="Legenda ore di sole">
          <span className="sun-legend-bar" style={{ background: `linear-gradient(90deg, ${[0, 2, 3.5, 4.5, 6, 8].map((h) => hoursColor(h, 1)).join(", ")})` }} />
          <span className="sun-legend-labels">
            <span>ombra</span>
            <span>3 h</span>
            <span>6 h e più</span>
          </span>
        </div>
      )}

      <h3 className="gp-heading">Alberi, siepi e muri</h3>
      <div className="sun-add">
        {Object.entries(OBSTACLE_TYPES).map(([k, t]) => (
          <button key={k} className="button is-small is-light" onClick={() => onAdd(k)}>
            <i className={`fa-solid ${t.icon}`} />
            &nbsp; {t.label}
          </button>
        ))}
      </div>
      {obstacles.length ? (
        <ul className="sun-obstacles">
          {obstacles.map((o) => {
            const t = OBSTACLE_TYPES[o.kind];
            const sel = o.id === selectedId;
            return (
              <li key={o.id} className={sel ? "is-selected" : ""}>
                <button className="sun-ob-head" onClick={() => onSelect(o.id)} aria-expanded={sel}>
                  <i className={`fa-solid ${t.icon}`} /> {t.label}
                  <small>{String(o.height ?? t.height).replace(".", ",")} m</small>
                </button>
                {sel && (
                  <div className="sun-ob-edit">
                    <NumberField label="Altezza" value={o.height ?? t.height} min={0.2} max={60} onChange={(v) => onUpdate(o.id, { height: v })} />
                    {o.kind === "tree" && <NumberField label="Larghezza chioma" value={o.crown ?? t.crown} min={0.5} max={30} onChange={(v) => onUpdate(o.id, { crown: v })} />}
                    {isLine(o) && <NumberField label="Spessore" value={o.width ?? t.width} min={0.1} max={3} step={0.05} onChange={(v) => onUpdate(o.id, { width: v })} />}
                    <p className="panel-note">Trascinalo sul disegno per spostarlo.</p>
                    <button className="button is-small is-danger is-light" onClick={() => onDelete(o.id)}>
                      <i className="fa-solid fa-trash-can" />
                      &nbsp; Elimina
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="panel-note">Nessun ostacolo: ogni aiuola risulta al sole tutto il giorno.</p>
      )}

      <h3 className="gp-heading">Sole sulle aiuole</h3>
      {!beds.length && <p className="panel-note">Disegna un'aiuola per vedere quante ore di sole prende.</p>}
      {season && beds.length > 0 && (
        <>
          <p className="panel-note">Media delle ore di sole diretto da aprile a settembre (21 aprile, giugno e agosto).</p>
          <ul className="sun-beds">
            {beds.map((b) => {
              const r = season[b.id];
              if (!r) return null;
              const exp = exposureFor(r.avg);
              const set = b.conditions?.sunlight;
              return (
                <li key={b.id}>
                  <div className="sun-bed-row">
                    <strong>{b.name}</strong>
                    <span className="sun-badge" style={{ background: hoursColor(r.avg, 1), color: r.avg < 4 ? "#fff" : "#1f2a1f" }}>
                      <i className={`fa-solid ${SUNLIGHT[exp].icon}`} /> {SUNLIGHT[exp].label}
                    </span>
                  </div>
                  <p className="sun-bed-hours">
                    {hours(r.avg)} di sole al giorno · aprile {hours(r.byDay[0])}, giugno {hours(r.byDay[1])}, agosto {hours(r.byDay[2])}
                  </p>
                  {set && set !== exp && (
                    <p className="sun-mismatch">
                      Nell'aiuola hai indicato «{SUNLIGHT[set]?.label ?? set}».{" "}
                      <button className="link-btn" onClick={() => onUpdateBed(b.id, { conditions: { ...b.conditions, sunlight: exp } })}>
                        Imposta «{SUNLIGHT[exp].label}»
                      </button>
                    </p>
                  )}
                  <button className="button is-small is-primary is-light" onClick={() => onShowPlants(exp)}>
                    <i className="fa-solid fa-seedling" />
                    &nbsp; Piante adatte ({SUNLIGHT[exp].label.toLowerCase()})
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="panel-note">Conto solo gli ostacoli disegnati: le piante dentro le aiuole e gli edifici fuori dal disegno non fanno ombra nel calcolo.</p>
        </>
      )}
    </div>
  );
}
