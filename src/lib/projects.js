// Archivio progetti: sul server (Postgres) se disponibile, altrimenti nel
// browser. Il progetto aperto viene comunque salvato in locale ad ogni modifica.
import { getHealth, projectsApi } from "./api.js";
import { newId } from "./ids.js";
import { load, save } from "./storage.js";

// Un progetto aperto per ciascun ambiente: giardino e balcone/terrazzo.
const CURRENT_KEY = "aiuolalab.current";
const currentKey = (type) => (type === "balcony" || type === "vegetable" ? `${CURRENT_KEY}.${type}` : CURRENT_KEY);

export const ENVIRONMENTS = {
  garden: { label: "Giardino", icon: "fa-tree", defaultName: "Il mio giardino" },
  balcony: { label: "Balcone / terrazzo", short: "Balcone", icon: "fa-building", defaultName: "Il mio terrazzo" },
  vegetable: { label: "Orto", icon: "fa-carrot", defaultName: "Il mio orto" },
};
const LOCAL_LIST_KEY = "aiuolalab.projects";
const OWNER_KEY = "aiuolalab.ownerKey";

export const emptyProject = (type = "garden") => ({
  id: newId(),
  remoteId: null,
  type,
  name: ENVIRONMENTS[type]?.defaultName ?? "Il mio giardino",
  beds: [],
  updatedAt: new Date().toISOString(),
});

export const loadCurrent = (type = "garden") => {
  const p = load(currentKey(type), null);
  return p && Array.isArray(p.beds) ? { ...p, type: p.type ?? type } : emptyProject(type);
};
export const saveCurrent = (project) => save(currentKey(project.type), project);
export const lastEnvironment = () => load(`${CURRENT_KEY}.env`, "garden");
export const saveLastEnvironment = (type) => save(`${CURRENT_KEY}.env`, type);

function ownerKey() {
  let key = load(OWNER_KEY, null);
  if (!key) {
    key = newId();
    save(OWNER_KEY, key);
  }
  return key;
}

const localStore = {
  kind: "local",
  async list() {
    const all = load(LOCAL_LIST_KEY, {});
    return Object.values(all)
      .map(({ id, name, updatedAt }) => ({ id, name, updatedAt }))
      .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  },
  async open(id) {
    return load(LOCAL_LIST_KEY, {})[id] ?? null;
  },
  async save(project) {
    const all = load(LOCAL_LIST_KEY, {});
    const saved = { ...project, updatedAt: new Date().toISOString() };
    all[saved.id] = saved;
    if (!save(LOCAL_LIST_KEY, all)) throw new Error("Spazio del browser esaurito");
    return saved;
  },
  async remove(id) {
    const all = load(LOCAL_LIST_KEY, {});
    delete all[id];
    save(LOCAL_LIST_KEY, all);
  },
};

function remoteStore() {
  const api = projectsApi(ownerKey());
  return {
    kind: "cloud",
    async list() {
      return api.list();
    },
    async open(id) {
      const r = await api.get(id);
      return { ...r.data, id: r.data.localId ?? newId(), type: r.data.type ?? "garden", remoteId: r.id, name: r.name, shareToken: r.shareToken ?? null, updatedAt: r.updatedAt };
    },
    async save(project) {
      const data = {
        beds: project.beds,
        localId: project.id,
        type: project.type,
        faucet: project.faucet ?? null,
        irrigation: project.irrigation ?? null,
        budget: project.budget ?? null,
        // orientamento, punto di vista e ostacoli (alberi, siepi, muri) per sole e ombre
        northDeg: project.northDeg ?? null,
        viewer: project.viewer ?? null,
        obstacles: project.obstacles ?? [],
        // posizione sulla mappa satellitare (mai mostrata nei link condivisi)
        map: project.map ?? null,
      };
      const r = project.remoteId
        ? await api.update(project.remoteId, project.name, data).catch((err) => {
            if (err.status === 404) return api.create(project.name, data);
            throw err;
          })
        : await api.create(project.name, data);
      return { ...project, remoteId: r.id, shareToken: r.shareToken ?? project.shareToken ?? null, updatedAt: r.updatedAt };
    },
    async remove(id) {
      await api.remove(id);
    },
  };
}

// Con l'account attivo il progetto aperto viene salvato anche sul server
// (serve alle notifiche). Restituisce il progetto con l'id remoto.
export async function syncProject(project) {
  const health = await getHealth();
  if (!health.database) return project;
  return remoteStore().save(project);
}

export async function getProjectStore() {
  const health = await getHealth();
  return health.database ? remoteStore() : localStore;
}

// ---- entrata e uscita dall'account ----

const TYPES = Object.keys(ENVIRONMENTS);
const RESTORED_KEY = "aiuolalab.ripristinatoPer";
// di quale account sono i progetti e le impostazioni in questo browser
const DATA_OF_KEY = "aiuolalab.datiDi";
const dirtyKey = (type) => `${currentKey(type)}.daSalvare`;
const personalKeys = () => [RESTORED_KEY, "aiuolalab.settings", `${CURRENT_KEY}.env`, ...TYPES.flatMap((t) => [currentKey(t), dirtyKey(t)])];

/**
 * Da chiamare ogni volta che si sa chi è collegato (null = nessuno). Se i dati
 * nel browser sono di un altro account, per esempio perché la sua sessione è
 * scaduta, li mette da parte per quando tornerà lui. Restituisce true se la
 * pagina va ricaricata, perché ha in memoria i dati di prima.
 */
export function claimLocalData(userId) {
  const owner = load(DATA_OF_KEY, null);
  if (owner === userId) return false;
  let changed = false;
  try {
    if (owner) {
      const aside = {};
      for (const k of personalKeys()) {
        const v = localStorage.getItem(k);
        if (v !== null) aside[k] = v;
        localStorage.removeItem(k);
      }
      localStorage.setItem(`aiuolalab.sospeso.${owner}`, JSON.stringify(aside));
      localStorage.removeItem(DATA_OF_KEY);
      changed = true;
    }
    if (userId) {
      const stashKey = `aiuolalab.sospeso.${userId}`;
      const mine = load(stashKey, null);
      const inUse = TYPES.some((t) => loadCurrent(t).beds.length > 0);
      if (mine && !inUse) {
        // niente ricaricamento: si è appena fatto l'accesso, e ricaricando si
        // perderebbe la pagina a cui si stava andando
        for (const [k, v] of Object.entries(mine)) localStorage.setItem(k, v);
      }
      localStorage.removeItem(stashKey);
      save(DATA_OF_KEY, userId);
    }
  } catch {
    /* memoria del browser non disponibile */
  }
  return changed;
}

/** Segna se il progetto aperto ha modifiche che il server non ha ancora. */
export const setDirty = (type, dirty) => save(dirtyKey(type), dirty);

/**
 * Prima di uscire: porta sul server quello che c'è solo in questo browser.
 * Lancia un errore se non ci riesce. I progetti già salvati e non toccati
 * non si rimandano, per non coprire modifiche fatte da un altro dispositivo.
 */
export async function saveBeforeLogout() {
  for (const type of TYPES) {
    const p = loadCurrent(type);
    const onlyHere = p.remoteId ? load(dirtyKey(type), false) : p.beds.length > 0;
    if (onlyHere) await syncProject(p);
  }
}

/** Toglie dal browser i progetti e le impostazioni di chi è uscito. */
export function forgetLocalData() {
  // ownerKey resta: è del dispositivo, serve ai progetti salvati senza account
  const keys = [...personalKeys(), DATA_OF_KEY];
  try {
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* memoria del browser non disponibile: non c'è niente da togliere */
  }
}

/**
 * Dopo l'accesso, una volta sola: per ogni ambiente vuoto si riapre il progetto
 * più recente dell'account. Non a ogni caricamento, o un progetto nuovo ancora
 * vuoto verrebbe sostituito da quello vecchio.
 */
export async function restoreFromAccount(userId) {
  if (load(RESTORED_KEY, null) === userId) return;
  const empty = TYPES.filter((t) => {
    const p = loadCurrent(t);
    return !p.beds.length && !p.remoteId;
  });
  if (!empty.length) return void save(RESTORED_KEY, userId);
  const store = remoteStore();
  const list = await store.list();
  for (const type of empty) {
    const latest = list.find((x) => x.type === type);
    if (latest) saveCurrent(await store.open(latest.id));
  }
  save(RESTORED_KEY, userId);
}

// ---- condivisione con un link ----

export const shareUrl = (token) => `${window.location.origin}/condiviso/${token}`;

/** Salva il progetto sul server e crea il link in sola lettura. */
export async function shareProject(project) {
  const health = await getHealth();
  if (!health.database) throw new Error("Per condividere serve il salvataggio sul server, che ora non è attivo.");
  const store = remoteStore();
  const saved = await store.save(project);
  const { shareToken } = await projectsApi(ownerKey()).share(saved.remoteId);
  return { ...saved, shareToken };
}

/** Il link smette di funzionare. */
export async function unshareProject(project) {
  if (project.remoteId) await projectsApi(ownerKey()).unshare(project.remoteId);
  return { ...project, shareToken: null };
}
