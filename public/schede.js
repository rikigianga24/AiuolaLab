// Schede delle piante: foto esterna solo col consenso (o dopo un clic) e
// statistiche di visita senza cookie, come nel resto del sito.
(() => {
  // menu a tendina sul telefono
  const burger = document.querySelector(".navbar-burger");
  burger?.addEventListener("click", () => {
    const aperto = burger.classList.toggle("is-active");
    burger.setAttribute("aria-expanded", String(aperto));
    document.querySelector(".navbar-menu")?.classList.toggle("is-active", aperto);
    document.querySelector(".app-navbar")?.classList.toggle("is-open", aperto);
  });
  // chi ha già fatto l'accesso non deve vedere "Accedi" e "Registrati"
  fetch("/api/auth/me")
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (!d?.user) return;
      const a = document.createElement("a");
      a.className = "navbar-item nav-login";
      a.href = "/account";
      a.textContent = "Il mio account";
      document.querySelector(".nav-auth")?.replaceChildren(a);
    })
    .catch(() => {});

  const box = document.querySelector("[data-foto]");
  if (box) {
    const mostra = async () => {
      const bottone = box.querySelector("button");
      if (bottone) bottone.disabled = true;
      try {
        const res = await fetch(`/api/plants/photos?name=${encodeURIComponent(box.dataset.foto)}`);
        const photo = res.ok ? (await res.json()).photos?.[0] : null;
        if (!photo) throw new Error("nessuna foto");
        const img = new Image();
        img.loading = "lazy";
        img.alt = box.dataset.nome;
        img.src = photo.medium;
        const credito = document.createElement("small");
        credito.textContent = photo.attribution || "";
        box.replaceChildren(img, credito);
        box.classList.add("piena");
      } catch {
        box.textContent = "Foto non disponibile al momento.";
      }
    };
    box.querySelector("button")?.addEventListener("click", mostra);
    try {
      const c = JSON.parse(localStorage.getItem("aiuolalab.consent"));
      if (c?.version === 2 && c.external) mostra();
    } catch {
      /* nessun consenso salvato: resta il bottone */
    }
  }

  fetch("/api/health")
    .then((r) => r.json())
    .then(({ analytics }) => {
      if (!analytics?.websiteId) return;
      window.aiuolaBeforeSend = (type, payload) => {
        // solo l'indirizzo della pagina e il sito di provenienza
        if (payload?.url) payload.url = location.pathname;
        if (payload?.referrer) {
          try {
            payload.referrer = new URL(payload.referrer, location.origin).origin;
          } catch {
            payload.referrer = "";
          }
        }
        return payload;
      };
      const s = document.createElement("script");
      s.defer = true;
      s.src = analytics.scriptUrl;
      Object.assign(s.dataset, { websiteId: analytics.websiteId, excludeSearch: "true", excludeHash: "true", doNotTrack: "true", beforeSend: "aiuolaBeforeSend" });
      document.head.appendChild(s);
    })
    .catch(() => {});
})();
