// Progetti salvati su Postgres. Se l'utente ha fatto l'accesso i progetti
// sono suoi (owner_key = "user:<id>"); altrimenti sono legati a una chiave
// anonima del dispositivo (X-Owner-Key) generata dal browser.
import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { rateLimit } from "../auth.js";
import { hasDatabase, query } from "../db.js";

const router = Router();

// Senza limiti chiunque potrebbe riempire il database. Contano solo i
// progetti nuovi: il salvataggio automatico di uno esistente non è limitato.
const createLimiter = rateLimit({ max: 30, windowMs: 60 * 60 * 1000 });
const MAX_PROJECTS = 100;

const OwnerKey = z.string().uuid();
const ProjectBody = z.object({
  name: z.string().trim().min(1).max(120),
  data: z.object({ beds: z.array(z.any()).max(300), obstacles: z.array(z.any()).max(200).optional() }).passthrough(),
});
const Id = z.string().uuid();

router.use(async (req, res, next) => {
  if (!hasDatabase()) return res.status(503).json({ error: "Database non configurato" });
  const device = OwnerKey.safeParse(req.get("X-Owner-Key"));
  if (req.user) {
    req.owner = `user:${req.user.id}`;
    // al primo accesso da un dispositivo i suoi progetti passano all'account
    if (device.success) {
      try {
        await query("UPDATE projects SET owner_key = $1 WHERE owner_key = $2", [req.owner, device.data]);
      } catch (err) {
        return next(err);
      }
    }
    return next();
  }
  if (!device.success) return res.status(401).json({ error: "Chiave proprietario mancante" });
  req.owner = device.data;
  next();
});

const toDto = (row) => ({
  id: row.id,
  name: row.name,
  data: row.data,
  shareToken: row.share_token ?? null,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

router.get("/", async (req, res, next) => {
  try {
    const { rows } = await query(
      "SELECT id, name, data->>'type' AS type, created_at, updated_at FROM projects WHERE owner_key = $1 ORDER BY updated_at DESC LIMIT 100",
      [req.owner],
    );
    res.json(rows.map((r) => ({ id: r.id, name: r.name, type: r.type ?? "garden", createdAt: r.created_at, updatedAt: r.updated_at })));
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req, res, next) => {
  if (!Id.safeParse(req.params.id).success) return res.status(404).json({ error: "Progetto non trovato" });
  try {
    const { rows } = await query("SELECT * FROM projects WHERE id = $1 AND owner_key = $2", [req.params.id, req.owner]);
    if (!rows[0]) return res.status(404).json({ error: "Progetto non trovato" });
    res.json(toDto(rows[0]));
  } catch (err) {
    next(err);
  }
});

router.post("/", createLimiter, async (req, res, next) => {
  const body = ProjectBody.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "Progetto non valido" });
  try {
    const { rows } = await query(
      `INSERT INTO projects (owner_key, name, data)
       SELECT $1, $2, $3::jsonb WHERE (SELECT count(*) FROM projects WHERE owner_key = $1) < $4
       RETURNING *`,
      [req.owner, body.data.name, JSON.stringify(body.data.data), MAX_PROJECTS],
    );
    if (!rows[0]) return res.status(409).json({ error: `Hai raggiunto il massimo di ${MAX_PROJECTS} progetti: eliminane uno per crearne altri.` });
    res.status(201).json(toDto(rows[0]));
  } catch (err) {
    next(err);
  }
});

router.put("/:id", async (req, res, next) => {
  const body = ProjectBody.safeParse(req.body);
  if (!body.success || !Id.safeParse(req.params.id).success) return res.status(400).json({ error: "Progetto non valido" });
  try {
    const { rows } = await query(
      `UPDATE projects SET name = $3, data = $4, updated_at = now()
       WHERE id = $1 AND owner_key = $2 RETURNING *`,
      [req.params.id, req.owner, body.data.name, JSON.stringify(body.data.data)],
    );
    if (!rows[0]) return res.status(404).json({ error: "Progetto non trovato" });
    res.json(toDto(rows[0]));
  } catch (err) {
    next(err);
  }
});

// Condivisione: crea (o restituisce) il link in sola lettura del progetto.
router.post("/:id/share", async (req, res, next) => {
  if (!Id.safeParse(req.params.id).success) return res.status(404).json({ error: "Progetto non trovato" });
  try {
    const token = crypto.randomBytes(12).toString("base64url");
    const { rows } = await query(
      `UPDATE projects SET share_token = COALESCE(share_token, $3)
       WHERE id = $1 AND owner_key = $2 RETURNING share_token`,
      [req.params.id, req.owner, token],
    );
    if (!rows[0]) return res.status(404).json({ error: "Progetto non trovato" });
    res.json({ shareToken: rows[0].share_token });
  } catch (err) {
    next(err);
  }
});

// Smette di condividere: il vecchio link non funziona più.
router.delete("/:id/share", async (req, res, next) => {
  if (!Id.safeParse(req.params.id).success) return res.status(404).json({ error: "Progetto non trovato" });
  try {
    const { rowCount } = await query("UPDATE projects SET share_token = NULL WHERE id = $1 AND owner_key = $2", [req.params.id, req.owner]);
    if (!rowCount) return res.status(404).json({ error: "Progetto non trovato" });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req, res, next) => {
  if (!Id.safeParse(req.params.id).success) return res.status(404).json({ error: "Progetto non trovato" });
  try {
    const { rowCount } = await query("DELETE FROM projects WHERE id = $1 AND owner_key = $2", [req.params.id, req.owner]);
    if (!rowCount) return res.status(404).json({ error: "Progetto non trovato" });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
