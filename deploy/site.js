// hifinis.com: serve the static site exactly as written (/page.html stays /page.html, so the Play
// privacy URL and every old link keep working). Only "/" needs mapping to index.html.
// Plus one small API: the Hifinis for Windows waiting list (Cloudflare D1, binding DB).
const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });

const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/;

async function count(env) {
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM waitlist WHERE platform = 'windows'").first();
  return row ? row.n : 0;
}

async function waitlist(request, env, url) {
  if (!env.DB) return json({ error: "unavailable" }, 503);
  if (url.pathname === "/api/waitlist/leave") {
    // The link in the one email we send: removes that address, nothing else.
    const t = url.searchParams.get("t") || "";
    let removed = false;
    if (/^[a-f0-9]{32}$/.test(t)) {
      const r = await env.DB.prepare("DELETE FROM waitlist WHERE token = ?").bind(t).run();
      removed = (r.meta && r.meta.changes) > 0;
    }
    const text = removed ? "You're off the Hifinis for Windows list. We won't email you." : "That link is no longer on the list.";
    return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hifinis</title>` +
      `<body style="font-family:system-ui;background:#f7f7fb;color:#141625;display:grid;place-items:center;min-height:90vh;margin:0">` +
      `<p style="font-size:1.15em;padding:24px;text-align:center">${text}<br><br><a href="/">hifinis.com</a></p></body>`,
      { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  }
  if (request.method === "GET") return json({ count: await count(env) }, 200, { "cache-control": "public, max-age=60" });
  if (request.method !== "POST") return json({ error: "method" }, 405);

  // Only our own page may post (keeps casual spam scripts out).
  const origin = request.headers.get("origin") || "";
  if (origin && origin !== "https://hifinis.com") return json({ error: "origin" }, 403);
  const raw = await request.text();
  if (raw.length > 1024) return json({ error: "too long" }, 413);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: "bad request" }, 400); }
  // The hidden "website" field: people never fill it, bots usually do. Answer as if it worked.
  if (body.website) return json({ ok: true, already: false, count: await count(env) });
  const email = String(body.email || "").trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) return json({ error: "email" }, 400);

  const token = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join("");
  const r = await env.DB.prepare(
    "INSERT OR IGNORE INTO waitlist (email, platform, created, token) VALUES (?, 'windows', ?, ?)",
  ).bind(email, Math.floor(Date.now() / 1000), token).run();
  const already = !((r.meta && r.meta.changes) > 0);
  return json({ ok: true, already, count: await count(env) });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // One address only: https://hifinis.com (www and plain http are sent there).
    const local = env.PREVIEW === "1"; // `wrangler dev --var PREVIEW:1` only; never set in production
    if (!local && (url.hostname === "www.hifinis.com" || url.protocol === "http:")) {
      url.hostname = "hifinis.com";
      url.protocol = "https:";
      return Response.redirect(url.toString(), 301);
    }
    if (url.pathname === "/api/waitlist" || url.pathname === "/api/waitlist/leave") {
      try { return await waitlist(request, env, url); }
      catch (e) { return json({ error: "server" }, 500); }
    }
    if (url.pathname === "/" || url.pathname === "") url.pathname = "/index.html";
    return env.ASSETS.fetch(new Request(url.toString(), request));
  },
};
