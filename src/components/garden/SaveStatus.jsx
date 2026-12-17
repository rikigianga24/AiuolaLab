import { Link } from "react-router-dom";
import { useSession } from "../../lib/session";

// Indicatore del salvataggio automatico, in un angolo del disegno.
// Il progetto aperto è sempre salvato nel browser; con l'account anche sul server.
export default function SaveStatus({ state, user, project, compact, onRetry }) {
  const { features } = useSession();
  // all'apertura: se il progetto è già sul server lo si dice, altrimenti è in locale
  const status = state.status === "idle" ? (user && project.remoteId ? "saved" : "local") : state.status;
  const time = state.at ? new Date(state.at).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" }) : null;

  if (status === "error") {
    return (
      <button type="button" className="save-status is-error" onClick={onRetry} title="Il server non ha risposto. Le modifiche restano in questo browser.">
        <i className="fa-solid fa-triangle-exclamation" /> <span>{compact ? "Non salvato" : "Non salvato nell'account"}</span> · Riprova
      </button>
    );
  }
  if (status === "full") {
    return (
      <span className="save-status is-error" role="status" title="Lo spazio del browser è pieno: salva il progetto dalla scheda Progetto.">
        <i className="fa-solid fa-triangle-exclamation" /> <span>Spazio del browser pieno</span>
      </span>
    );
  }
  if (status === "pending" || status === "saving") {
    return (
      <span className="save-status" role="status">
        <i className="fa-solid fa-rotate fa-spin" /> <span>Salvataggio…</span>
      </span>
    );
  }
  if (status === "saved") {
    return (
      <span className="save-status is-ok" role="status" title={time ? `Ultimo salvataggio alle ${time}` : "Il progetto è salvato nel tuo account"}>
        <i className="fa-solid fa-cloud" /> <span>{compact ? "Salvato" : "Salvato nell'account"}</span>
      </span>
    );
  }
  // solo nel browser: con gli account attivi si invita ad accedere
  return (
    <span className="save-status" role="status" title="Le modifiche restano in questo browser anche se chiudi la pagina.">
      <i className="fa-solid fa-laptop" /> <span>{compact ? "Salvato qui" : "Salvato su questo dispositivo"}</span>
      {!user && features.accounts && (
        <>
          {" · "}
          <Link to="/accedi" state={{ from: "/gardencanvas" }}>
            {compact ? "Accedi" : "Accedi per salvarlo nell'account"}
          </Link>
        </>
      )}
    </span>
  );
}
