const fs = require("fs");
const path = require("path");

const root = "C:\\dev\\collectibles-src\\discord_collectibles";
const catalogPath = "bot-pricecheck/data/catalog.json";
const dumpPath = "bot-pricecheck/data/discord-decor-dump.json";

const webmEntries = [];
const walk = (dir, group = "") => {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      walk(full, group ? `${group}/${e.name}` : e.name);
    } else if (/\.webm$/i.test(e.name)) {
      const base = path.basename(e.name, ".webm");
      const id = group ? `${group}/${base}` : base;
      webmEntries.push({
        id,
        name: base.replace(/[_-]+/g, " ").trim(),
        category: group || "webm",
        mediaType: "webm",
        tier: null,
        url: "",
        imageUrl: "",
        phash: "",
      });
    }
  }
};

walk(root);
console.log("WEBM_SCANNED:", webmEntries.length);

const cur = fs.existsSync(catalogPath)
  ? JSON.parse(fs.readFileSync(catalogPath, "utf8"))
  : {};
const baseItems = Array.isArray(cur.items) ? cur.items : [];

const map = new Map();
for (const item of baseItems) {
  const key = String(item.id);
  map.set(key, item);
}

let added = 0;
let skipped = 0;
for (const row of webmEntries) {
  const key = String(row.id);
  if (map.has(key)) {
    skipped++;
    continue;
  }
  map.set(key, row);
  added++;
}

const mergedItems = [...map.values()];
const out = {
  ...(cur && typeof cur === "object" && !Array.isArray(cur) ? cur : {}),
  updatedAt: new Date().toISOString(),
  items: mergedItems,
};

fs.writeFileSync(catalogPath, JSON.stringify(out, null, 2), "utf8");

if (fs.existsSync(dumpPath)) {
  const dump = JSON.parse(fs.readFileSync(dumpPath, "utf8"));
  if (Array.isArray(dump)) {
    const dumpMap = new Map(dump.map((x) => [String(x.id), x]));
    for (const row of webmEntries) {
      if (!dumpMap.has(String(row.id))) dumpMap.set(String(row.id), row);
    }
    fs.writeFileSync(dumpPath, JSON.stringify([...dumpMap.values()], null, 2), "utf8");
  }
}

console.log(`ADDED: ${added} | SKIPPED_EXISTING: ${skipped} | CATALOG_TOTAL: ${mergedItems.length}`);
