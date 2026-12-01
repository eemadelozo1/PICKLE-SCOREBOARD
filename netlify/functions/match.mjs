// Pickleball scoreboard API  ->  /api/match
// Stores live match state in Netlify Blobs (Netlify's built-in key-value database).
import { getStore } from "@netlify/blobs";

export const config = { path: "/api/match" };

const J = (o, s = 200) =>
  new Response(JSON.stringify(o), {
    status: s,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const sha = async (t) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

const teamName = (t) =>
  (t && String(t.n || "").trim()) || (t && (t.p || []).filter(Boolean).join(" / ")) || "Team";

export default async (req) => {
  const url = new URL(req.url);
  const code = (url.searchParams.get("code") || "").toUpperCase();
  if (!/^[A-Z0-9]{4,12}$/.test(code)) return J({ error: "Invalid match code" }, 400);

  const db = getStore({ name: "pickleball", consistency: "strong" });
  const meta = await db.get(`${code}/meta`, { type: "json" });

  // ---------- READ (anyone with the match code) ----------
  if (req.method === "GET") {
    if (url.searchParams.get("part") === "assets") {
      const a = await db.get(`${code}/assets`, { type: "json" });
      return J({ assets: a || { tl: "", l: ["", ""] } });
    }
    const cur = await db.get(`${code}/state`, { type: "json" });
    if (!cur) return J({ error: "Match not found" }, 404);
    const since = url.searchParams.get("since");
    if (since !== null && Number(since) === cur.v) return J({ unchanged: true, v: cur.v });
    return J(cur);
  }

  // ---------- everything below needs the private control key ----------
  let body = {};
  const raw = await req.text();
  if (raw.length > 1_500_000) return J({ error: "Request too large" }, 413);
  try { body = raw ? JSON.parse(raw) : {}; } catch { return J({ error: "Bad JSON" }, 400); }
  if (typeof body.key !== "string" || body.key.length < 8) return J({ error: "Missing key" }, 400);
  const h = await sha(body.key);
  if (meta && meta.h !== h) return J({ error: "Wrong key for this match code" }, 403);

  // ---------- WRITE: create or update ----------
  if (req.method === "PUT") {
    if (!body.state || typeof body.state !== "object") return J({ error: "Missing state" }, 400);
    if (JSON.stringify(body.state).length > 60_000) return J({ error: "State too large" }, 413);
    if (!meta) await db.setJSON(`${code}/meta`, { h, created: Date.now() });

    const prev = await db.get(`${code}/state`, { type: "json" });
    let av = prev?.av || 0;
    if (body.assets) {
      if (JSON.stringify(body.assets).length > 1_200_000) return J({ error: "Logos too large" }, 413);
      await db.setJSON(`${code}/assets`, body.assets);
      av += 1;
    }
    const v = (prev?.v || 0) + 1;
    await db.setJSON(`${code}/state`, { v, av, state: body.state, at: Date.now() });

    // Save a result record the moment a match finishes
    if (body.state.done && !prev?.state?.done) {
      const t = body.state.t || [];
      const g = body.state.g || [];
      const w = [0, 0];
      g.forEach((x) => w[x[0] > x[1] ? 0 : 1]++);
      await db.setJSON(`results/${code}/${Date.now()}`, {
        at: Date.now(),
        teams: [teamName(t[0]), teamName(t[1])],
        games: g,
        winner: teamName(t[w[0] > w[1] ? 0 : 1]),
      });
    }
    return J({ ok: true, v, av });
  }

  // ---------- LIST RESULTS ----------
  if (req.method === "POST" && url.searchParams.get("results")) {
    if (!meta) return J({ results: [] });
    const { blobs } = await db.list({ prefix: `results/${code}/` });
    const keys = blobs.map((b) => b.key).sort().reverse().slice(0, 30);
    const results = [];
    for (const k of keys) results.push(await db.get(k, { type: "json" }));
    return J({ results });
  }

  // ---------- DELETE everything for this match ----------
  if (req.method === "DELETE") {
    if (!meta) return J({ ok: true });
    const { blobs } = await db.list({ prefix: `results/${code}/` });
    for (const b of blobs) await db.delete(b.key);
    for (const k of ["state", "assets", "meta"]) await db.delete(`${code}/${k}`);
    return J({ ok: true });
  }

  return J({ error: "Method not allowed" }, 405);
};
