// Indirizzi da cui Paddle manda gli avvisi (webhook). L'elenco ufficiale è
// quello che Paddle pubblica: lo si scarica e lo si tiene in memoria per qualche
// ora, senza scriverlo nel codice perché può cambiare.
const URLS = { production: "https://api.paddle.com/ips", sandbox: "https://sandbox-api.paddle.com/ips" };
const TTL_MS = 6 * 60 * 60 * 1000;
const cache = new Map(); // ambiente -> { at, ips: Set }

/** "1.2.3.4/32" -> "1.2.3.4"; scarta ciò che non è un singolo indirizzo IPv4. */
function singleIp(cidr) {
  const m = /^(\d{1,3}(?:\.\d{1,3}){3})(?:\/32)?$/.exec(String(cidr).trim());
  return m ? m[1] : null;
}

/** "::ffff:1.2.3.4" -> "1.2.3.4" */
export const normalizeIp = (ip) => String(ip ?? "").replace(/^::ffff:/i, "");

/** Elenco degli indirizzi di Paddle, o null se non si riesce a leggerlo. */
export async function paddleIps(environment, { fetchFn = fetch, now = Date.now() } = {}) {
  const hit = cache.get(environment);
  if (hit && now - hit.at < TTL_MS) return hit.ips;
  try {
    const res = await fetchFn(URLS[environment] ?? URLS.sandbox, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`risposta ${res.status}`);
    const body = await res.json();
    const ips = new Set((body?.data?.ipv4_cidrs ?? []).map(singleIp).filter(Boolean));
    if (!ips.size) throw new Error("elenco vuoto");
    cache.set(environment, { at: now, ips });
    return ips;
  } catch (err) {
    console.warn(`[pagamenti] elenco degli indirizzi di Paddle non disponibile: ${err.message}`);
    // meglio l'elenco vecchio che nessuno; si riprova tra 5 minuti, non a ogni avviso
    const ips = hit?.ips ?? null;
    cache.set(environment, { at: now - TTL_MS + 5 * 60 * 1000, ips });
    return ips;
  }
}

/** true / false, oppure null se l'elenco non è disponibile (in quel caso non si può dire). */
export async function isPaddleIp(ip, environment, opts) {
  const ips = await paddleIps(environment, opts);
  return ips ? ips.has(normalizeIp(ip)) : null;
}

export const _resetCache = () => cache.clear();
