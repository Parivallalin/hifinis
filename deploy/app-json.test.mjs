// Guard for the per-country app.json (owner 2026-12-10). Run: node deploy/app-json.test.mjs
import { appJsonFor } from "./site.js";
import { readFileSync } from "node:fs";
const text = readFileSync(new URL("../app.json", import.meta.url), "utf8");
const base = JSON.parse(text);
// Country cases only while buying is "soon" with a list (after Google opens payments everywhere, "open" for all).
const cases = base.sales !== "soon" ? [] : [["IN","open"],["DE","open"],["CZ","open"],["es","open"],["MY","soon"],["US","soon"],[undefined,"soon"],["XX","soon"]];
let fail = 0;
for (const [c, want] of cases) {
  const out = JSON.parse(appJsonFor(text, c));
  const ok = out.sales === want && out.launch === base.launch && !("salesOpenIn" in out);
  if (!ok) fail++;
  console.log(ok ? "ok  " : "FAIL", c, JSON.stringify(out));
}
// "open" for everyone stays open; broken JSON falls back
console.log(JSON.parse(appJsonFor('{"launch":"2026-12-02","sales":"open"}', "MY")).sales === "open" ? "ok   open stays open" : (fail++, "FAIL open"));
console.log(appJsonFor("not json", "IN") === null ? "ok   bad json -> null" : (fail++, "FAIL bad json"));
// the app's own regexes (Licence.kt) must still read the output
const out = appJsonFor(text, "IN");
const sales = /"sales"\s*:\s*"(open|soon)"/.exec(out)?.[1], launch = /"launch"\s*:\s*(null|"([^"]*)")/.exec(out)?.[2];
console.log(launch === base.launch && sales === JSON.parse(out).sales ? "ok   app regex reads it" : (fail++, "FAIL regex"));
process.exit(fail ? 1 : 0);
