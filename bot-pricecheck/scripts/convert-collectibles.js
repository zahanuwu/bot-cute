const fs = require("fs");
const path = require("path");
const IN = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, "..", "data", "raw-collectibles.json");
const OUT = path.join(__dirname, "..", "data", "discord-decor-dump.json");
const walk = (n, g = "", o = []) => {
  if (!n) return o;
  if (Array.isArray(n)) { for (const x of n) (x && typeof x === "object" && (x.id || x.sku || x.sku_id || x.name || x.label)) ? o.push({ ...x, _group: g }) : walk(x, g, o); return o; }
  if (typeof n === "object") for (const [k, v] of Object.entries(n)) walk(v, g ? `${g}/${k}` : k, o);
  return o;
};
const raw = JSON.parse(fs.readFileSync(IN, "utf8"));
const seen = new Set(), items = [];
walk(raw).forEach((r, i) => {
  const id = String(r.id ?? r.sku_id ?? r.sku ?? r.asset ?? r.name ?? `item-${i}`).trim();
  if (!id || seen.has(id)) return; seen.add(id);
  const url = String(r.imageUrl || r.url || r.asset_url || r.icon_url || r.thumbnail || "").trim();
  items.push({ id, name: String(r.name || r.label || r.title || id).trim(), category: String(r.type || r.category || r._group || "collectible").trim(), tier: typeof r.tier === "number" ? r.tier : null, url, imageUrl: url, phash: String(r.phash || "").trim() });
});
fs.writeFileSync(OUT, JSON.stringify(items, null, 2), "utf8");
console.log("EXPORTED:", items.length);
