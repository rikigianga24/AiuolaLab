import assert from "node:assert/strict";
import { test } from "node:test";
import { _resetCache, isPaddleIp, normalizeIp, paddleIps } from "../server/paddleIps.js";

const okFetch = (ips) => async () => ({ ok: true, json: async () => ({ data: { ipv4_cidrs: ips } }) });

test("indirizzi di Paddle: letti dall'elenco ufficiale e riconosciuti", async () => {
  _resetCache();
  const fetchFn = okFetch(["34.232.58.13/32", "34.195.105.136/32", "10.0.0.0/8"]);
  const ips = await paddleIps("production", { fetchFn });
  assert.deepEqual([...ips].sort(), ["34.195.105.136", "34.232.58.13"], "solo i singoli indirizzi /32");
  assert.equal(await isPaddleIp("34.232.58.13", "production", { fetchFn }), true);
  assert.equal(await isPaddleIp("::ffff:34.232.58.13", "production", { fetchFn }), true);
  assert.equal(await isPaddleIp("1.2.3.4", "production", { fetchFn }), false);
  assert.equal(normalizeIp("::ffff:1.2.3.4"), "1.2.3.4");
});

test("indirizzi di Paddle: se l'elenco non è raggiungibile non si blocca nulla", async () => {
  _resetCache();
  const fetchFn = async () => {
    throw new Error("rete assente");
  };
  assert.equal(await isPaddleIp("1.2.3.4", "sandbox", { fetchFn }), null);
});
