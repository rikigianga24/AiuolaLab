// Invito a Premium: compare solo quando si tocca qualcosa che Premium
// migliora, al massimo una volta a settimana, mai agli abbonati e mai
// mentre si sta disegnando o piantando.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { PLANS, planOf, quotaLabel } from "../../lib/plans";
import { useSession } from "../../lib/session";
import { load, save } from "../../lib/storage";

const KEY = "aiuolalab.invitoPremium";
const SETTIMANA = 7 * 24 * 3600 * 1000;
const MOLTE_PIANTE = 8;

const TESTI = {
  ia: { icon: "fa-wand-magic-sparkles", title: "Ti è piaciuta la proposta?", text: `Con Premium ne chiedi altre: ${quotaLabel(PLANS.premium.ai)}.` },
  crescita: { icon: "fa-seedling", title: "Come diventerà tra qualche anno?", text: "Con Premium vedi la previsione completa: crescita, ombra e manutenzione." },
  piante: { icon: "fa-ruler-combined", title: "Non saranno un po' strette?", text: "Con Premium ti avviso se le piante, crescendo, finiranno una sopra l'altra." },
};

export default function InvitoPremium({ tab, mode, beds, hidden }) {
  const { user, features } = useSession();
  const [motivo, setMotivo] = useState(null);
  const [visibile, setVisibile] = useState(null);
  const attivo = Boolean(features.billing) && planOf(user) !== "premium";

  // fine delle proposte gratuite dell'IA (avvisa AiAdvisor)
  useEffect(() => {
    const onQuota = () => setMotivo("ia");
    window.addEventListener("aiuolalab:quota-finita", onQuota);
    return () => window.removeEventListener("aiuolalab:quota-finita", onQuota);
  }, []);

  // confronto col valore del render precedente (senza effetti)
  const [tabPrima, setTabPrima] = useState(tab);
  if (tab !== tabPrima) {
    setTabPrima(tab);
    if (tab === "crescita") setMotivo("crescita");
  }

  // conta solo il passaggio oltre la soglia, non un progetto aperto già pieno
  const massimo = Math.max(0, ...beds.map((b) => b.plants?.length ?? 0));
  const [massimoPrima, setMassimoPrima] = useState(massimo);
  if (massimo !== massimoPrima) {
    setMassimoPrima(massimo);
    if (massimoPrima < MOLTE_PIANTE && massimo >= MOLTE_PIANTE) setMotivo((m) => m ?? "piante");
  }

  const libero = attivo && !hidden && mode === "select";
  useEffect(() => {
    if (!motivo || visibile || !libero) return;
    if (Date.now() - load(KEY, 0) < SETTIMANA) return;
    const t = setTimeout(() => {
      save(KEY, Date.now());
      setVisibile(motivo);
    }, 2500);
    return () => clearTimeout(t);
  }, [motivo, visibile, libero]);

  if (!visibile || !libero) return null;
  const t = TESTI[visibile];
  return (
    <aside className="invito-premium" role="complementary" aria-label="Premium">
      <button type="button" className="invito-chiudi" onClick={() => setVisibile(null)} aria-label="Chiudi">
        <i className="fa-solid fa-xmark" />
      </button>
      <span className="invito-icona">
        <i className={`fa-solid ${t.icon}`} aria-hidden="true" />
      </span>
      <h3>{t.title}</h3>
      <p>{t.text}</p>
      <div className="invito-azioni">
        <Link className="button is-small is-primary" to="/prezzi">
          Scopri Premium
        </Link>
        <button type="button" className="button is-small is-light" onClick={() => setVisibile(null)}>
          Non ora
        </button>
      </div>
    </aside>
  );
}
