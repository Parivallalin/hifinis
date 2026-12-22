// Guard for the per-country app.json (owner 2026-12-10). Run: node deploy/app-json.test.mjs
import { appJsonFor, supportHtmlFor } from "./site.js";
import { readFileSync } from "node:fs";
const text = readFileSync(new URL("../app.json", import.meta.url), "utf8");
const base = JSON.parse(text);
// Country cases only while buying is "soon" with a list (after Google opens payments everywhere, "open" for all).
const cases = base.sales !== "soon" ? [] : [["IN","open"],["DE","open"],["CZ","open"],["es","open"],["MY","soon"],["US","soon"],[undefined,"soon"],["XX","soon"]];
let fail = 0;
for (const [c, want] of cases) {
  const out = JSON.parse(appJsonFor(text, c));
  // Trial end by country (owner 2026-12-21): a country that can pay gets launchWhereOpen, the rest keep launch.
  const wantLaunch = want === "open" && base.launchWhereOpen ? base.launchWhereOpen : base.launch;
  const ok = out.sales === want && out.launch === wantLaunch && !("salesOpenIn" in out) && !("launchWhereOpen" in out);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", c, JSON.stringify(out));
}
// "open" for everyone stays open; broken JSON falls back
console.log(JSON.parse(appJsonFor('{"launch":"2026-12-02","sales":"open"}', "MY")).sales === "open" ? "ok   open stays open" : (fail++, "FAIL open"));
const t2 = '{"launch":"2026-12-12","launchWhereOpen":"2026-12-08","sales":"soon","salesOpenIn":["IN"]}';
console.log(JSON.parse(appJsonFor(t2, "IN")).launch === "2026-12-08" && JSON.parse(appJsonFor(t2, "US")).launch === "2026-12-12" && !("launchWhereOpen" in JSON.parse(appJsonFor(t2, "US"))) ? "ok   trial date by country" : (fail++, "FAIL trial date by country"));
console.log(JSON.parse(appJsonFor(t2, "in")).country === "IN" && JSON.parse(appJsonFor(t2, "US")).country === "US" && !("country" in JSON.parse(appJsonFor(t2, undefined))) && !("country" in JSON.parse(appJsonFor(t2, "T1"))) ? "ok   country for the pay button" : (fail++, "FAIL country"));
const np = (v, c) => JSON.parse(appJsonFor(JSON.stringify({ launch: "2026-12-12", sales: "open", noPlayTrial: v }), c)).noPlayTrial;
console.log(np("on", "IN") === "on" && np("2027-01-15", "US") === "2027-01-15" && np({ IN: "normal", "*": "on" }, "IN") === "normal" && np({ IN: "normal", "*": "on" }, "US") === "on" &&
  np({ IN: "normal" }, "US") === undefined && np("forever", "US") === undefined && np(undefined, "US") === undefined ? "ok   no-Play trial, also by country" : (fail++, "FAIL no-Play trial"));
console.log(appJsonFor("not json", "IN") === null ? "ok   bad json -> null" : (fail++, "FAIL bad json"));
// the app's own regexes (Licence.kt) must still read the output
const out = appJsonFor(text, "IN");
const sales = /"sales"\s*:\s*"(open|soon)"/.exec(out)?.[1], launch = /"launch"\s*:\s*(null|"([^"]*)")/.exec(out)?.[2];
console.log(launch === (base.launchWhereOpen || base.launch) && sales === JSON.parse(out).sales ? "ok   app regex reads it" : (fail++, "FAIL regex"));
const page = readFileSync(new URL("../support.html", import.meta.url), "utf8");
const pay = (c, p) => (/<html data-pay="(\w+)"/.exec(supportHtmlFor(page, c, p)) || [])[1];
console.log(pay("IN") === "in" && pay("in") === "in" && pay("US") === "world" && pay("RU") === "world" && pay(undefined) === "world" && pay("T1") === "world" && pay("XX") === "world" &&
  pay("IN", "world") === "world" && pay("US", "in") === "in" && pay("IN", "junk") === "in" ? "ok   support page: Razorpay in India, PayPal elsewhere" : (fail++, "FAIL support page"));
console.log(!/india/i.test(page) ? "ok   the page names no country" : (fail++, "FAIL the page names a country"));
console.log(/pay-in">\s*<div class="qr"><img src="support-qr\.png"[\s\S]*razorpay\.me/.test(page) && /pay-world">\s*<div class="qr"><img src="support-qr-paypal\.png"[\s\S]*paypal\.com\/ncp/.test(page) ? "ok   each card has its own QR code" : (fail++, "FAIL QR cards"));
process.exit(fail ? 1 : 0);
