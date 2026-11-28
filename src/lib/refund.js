// Recesso entro 14 giorni dal primo pagamento: l'abbonamento inizia subito (lo
// chiede chi acquista) e si restituisce la parte di periodo non ancora goduta.
// Modulo condiviso: lo usano il server (rimborso) e la pagina Account (stima).

/**
 * Divide l'importo pagato tra la parte goduta (che si trattiene) e quella da rimborsare,
 * in proporzione al tempo trascorso dall'inizio alla fine del periodo pagato.
 * Importi in centesimi; la parte trattenuta si arrotonda per eccesso.
 */
export function splitRefund(totalCents, startMs, endMs, nowMs) {
  const span = endMs - startMs;
  const fraction = span > 0 ? Math.min(1, Math.max(0, (nowMs - startMs) / span)) : 1;
  const keptCents = Math.min(totalCents, Math.ceil(totalCents * fraction - 1e-9));
  return { fraction, keptCents, refundCents: totalCents - keptCents };
}

/** Ripartisce un rimborso tra più voci della transazione, in proporzione ai loro totali (l'ultima prende il resto). */
export function shareRefund(refundCents, itemTotals) {
  const sum = itemTotals.reduce((s, t) => s + t, 0);
  if (!sum) return itemTotals.map(() => 0);
  let left = refundCents;
  return itemTotals.map((t, i) => {
    const part = i === itemTotals.length - 1 ? left : Math.min(left, Math.floor((refundCents * t) / sum));
    left -= part;
    return part;
  });
}
