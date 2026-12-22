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

// app.json, read by the Hifinis app every 6 h: {"launch":"yyyy-MM-dd","sales":"soon"|"open",...}.
// Buying by country (owner 2026-12-10): until Google finishes our merchant verification, Play takes
// payments in some countries (Europe, India) and shows every payment method as "unavailable" in
// others (Malaysia). The file keeps "sales":"soon" for everyone and lists the countries that can
// pay in "salesOpenIn"; a phone in one of them gets "sales":"open". The country is the one
// Cloudflare sees for the request (the phone's network). The list itself is never sent to phones.
export function appJsonFor(text, country) {
  let cfg;
  try { cfg = JSON.parse(text); } catch { return null; }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return null;
  const open = Array.isArray(cfg.salesOpenIn) ? cfg.salesOpenIn.map(c => String(c).toUpperCase()) : [];
  delete cfg.salesOpenIn;
  const here = !!country && open.includes(String(country).toUpperCase());
  if (cfg.sales === "soon" && here) cfg.sales = "open";
  // Trial end by country (owner 2026-12-21: "the trial end should be based on country, which country
  // payment unavailable"): "launch" is the later date for countries that can't pay yet (waiting for
  // the merchant verification); a country that can pay gets "launchWhereOpen" instead.
  if (typeof cfg.launchWhereOpen === "string" && here) cfg.launch = cfg.launchWhereOpen;
  delete cfg.launchWhereOpen;
  // Trial of phones WITHOUT Google Play (owner 2026-12-22: "don't end the trial, use app.json, because if PayPal
  // doesn't work we need to extend"): "noPlayTrial" is "on" (goes on), "yyyy-MM-dd" (at least to the end of
  // that day) or "normal" (14 days); or one per country, {"IN": "normal", "*": "on"}. Anything else: left out = 14 days.
  if (cfg.noPlayTrial && typeof cfg.noPlayTrial === "object") cfg.noPlayTrial = cfg.noPlayTrial[String(country || "").toUpperCase()] ?? cfg.noPlayTrial["*"];
  if (!/^(on|normal|\d{4}-\d{2}-\d{2})$/.test(String(cfg.noPlayTrial ?? ""))) delete cfg.noPlayTrial;
  // The country itself (owner 2026-12-21): a phone without Google Play shows ONE pay button,
  // rupees (Razorpay) in India and PayPal anywhere else.
  if (country && /^[A-Za-z]{2}$/.test(String(country))) cfg.country = String(country).toUpperCase();
  return JSON.stringify(cfg);
}

// support.html (owner 2026-12-22): one QR code, Razorpay for a visitor in India, PayPal anywhere else.
// ?pay=in / ?pay=world (the small link under the card) picks the other one. Country unknown = both cards.
export function supportHtmlFor(html, country, pick) {
  const c = String(country || "").toUpperCase();
  const pay = pick === "in" || pick === "world" ? pick : /^[A-Z]{2}$/.test(c) && c !== "XX" ? (c === "IN" ? "in" : "world") : "";
  return pay ? html.replace("<html", `<html data-pay="${pay}"`) : html;
}

async function supportPage(request, env, url) {
  const clean = new URL(url); clean.search = "";
  // Always the whole page: a "not modified" answer has no text to change.
  const asset = await env.ASSETS.fetch(new Request(clean.toString()));
  if (!asset.ok) return asset;
  const html = supportHtmlFor(await asset.text(), request.cf && request.cf.country, url.searchParams.get("pay"));
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

async function appJson(request, env, url) {
  const asset = await env.ASSETS.fetch(new Request(url.toString(), request));
  if (!asset.ok) return asset;
  const body = appJsonFor(await asset.text(), request.cf && request.cf.country);
  if (body === null) return env.ASSETS.fetch(new Request(url.toString(), request));
  // Different answer per country: never cached anywhere.
  return new Response(body, { headers: { "content-type": "application/json", "cache-control": "no-store" } });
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
    // APK downloads (owner 2026-12-10): the files live on the newest GitHub release of the site's
    // repo (Cloudflare's 25 MB file limit is too small; GitHub costs nothing and needs no card).
    // Fixed names on every release, so these links never change. Only the no-Play APK's name
    // carries "arm64": the no-Play build's self-updater takes the first APK with its ABI in the name.
    const APKS = { "/download/hifinis-play.apk": "Hifinis-GooglePlay.apk", "/download/hifinis-noplay.apk": "Hifinis-noplay-arm64.apk" };
    if (APKS[url.pathname]) {
      return Response.redirect("https://github.com/Parivallalin/hifinis/releases/latest/download/" + APKS[url.pathname], 302);
    }
    if (url.pathname === "/app.json") {
      try { return await appJson(request, env, url); }
      catch (e) { return env.ASSETS.fetch(new Request(url.toString(), request)); }
    }
    if (url.pathname === "/support.html" && request.method === "GET") {
      try { return await supportPage(request, env, url); }
      catch (e) { return env.ASSETS.fetch(new Request(url.toString(), request)); }
    }
    if (url.pathname === "/" || url.pathname === "") url.pathname = "/index.html";
    return env.ASSETS.fetch(new Request(url.toString(), request));
  },
};
