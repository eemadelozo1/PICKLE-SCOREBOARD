// Live updates  ->  /api/stream?code=XXXX&since=N
// Server-Sent Events: holds the connection open and pushes the match state the
// moment it changes in Netlify Blobs. The browser's EventSource reconnects
// automatically when the stream ends, so viewers stay live indefinitely.
import { getStore } from "@netlify/blobs";

export const config = { path: "/api/stream" };

const LIFETIME_MS = 25_000; // close well before the function time limit; client reconnects
const CHECK_MS = 400; // how often the store is checked for a new version

export default async (req) => {
  const url = new URL(req.url);
  const code = (url.searchParams.get("code") || "").toUpperCase();
  if (!/^[A-Z0-9]{4,12}$/.test(code)) return new Response("Invalid match code", { status: 400 });

  // EventSource sends Last-Event-ID on reconnect; fall back to ?since=
  let last = Number(req.headers.get("last-event-id") ?? url.searchParams.get("since") ?? -1);
  if (!Number.isFinite(last)) last = -1;

  const db = getStore({ name: "pickleball", consistency: "strong" });
  const enc = new TextEncoder();
  const started = Date.now();

  const stream = new ReadableStream({
    async start(ctrl) {
      const send = (s) => {
        try { ctrl.enqueue(enc.encode(s)); return true; } catch { return false; }
      };
      send("retry: 1000\n\n");
      let lastPing = Date.now();
      let missingSent = false;
      while (Date.now() - started < LIFETIME_MS && !req.signal?.aborted) {
        try {
          const cur = await db.get(`${code}/state`, { type: "json" });
          if (!cur) {
            if (!missingSent && !send(`event: missing\ndata: {}\n\n`)) break;
            missingSent = true;
          } else if (cur.v !== last) {
            last = cur.v;
            missingSent = false;
            if (!send(`id: ${cur.v}\nevent: state\ndata: ${JSON.stringify(cur)}\n\n`)) break;
            lastPing = Date.now();
          }
        } catch {
          // transient store error: keep trying until the stream ends
        }
        if (Date.now() - lastPing > 10_000) {
          if (!send(": ping\n\n")) break;
          lastPing = Date.now();
        }
        await new Promise((r) => setTimeout(r, CHECK_MS));
      }
      try { ctrl.close(); } catch {}
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-store, no-transform",
      connection: "keep-alive",
    },
  });
};
