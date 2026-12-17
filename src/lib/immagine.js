// "Scarica l'immagine": il disegno su un cartoncino color crema, con la firma
// AiuolaLab in piccolo. Sul telefono si apre il menu Condividi.
export async function salvaImmagine(disegno, nome) {
  const bordo = 32;
  const piede = 56;
  const c = document.createElement("canvas");
  c.width = disegno.width + bordo * 2;
  c.height = disegno.height + bordo + piede;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#f7f1e3";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(disegno, bordo, bordo);
  ctx.textBaseline = "middle";
  ctx.font = "600 22px system-ui, sans-serif";
  ctx.fillStyle = "#56653b";
  ctx.textAlign = "right";
  ctx.fillText("Fatto con AiuolaLab", c.width - bordo, c.height - piede / 2);

  const blob = await new Promise((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error("immagine vuota"))), "image/png"));
  const pulito = String(nome || "aiuola").replace(/[\\/:*?"<>|]+/g, " ").trim() || "aiuola";
  const file = new File([blob], `${pulito}.png`, { type: "image/png" });
  if (window.matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (err) {
      if (err.name === "AbortError") return;
      // condivisione non riuscita: si ripiega sul download
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
