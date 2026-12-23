const fs = require("fs");
const catalogPath = "bot-pricecheck/data/catalog.json";
const dumpPath = "bot-pricecheck/data/discord-decor-dump.json";

const dump = JSON.parse(fs.readFileSync(dumpPath, "utf8"));
const cur = fs.existsSync(catalogPath)
  ? JSON.parse(fs.readFileSync(catalogPath, "utf8"))
  : {};

const baseItems = Array.isArray(cur.items) ? cur.items : [];
const map = new Map(baseItems.map((x) => [String(x.id), x]));

for (const row of dump) {
  const id = String(row.id);
  const old = map.get(id) || {};
  map.set(id, { ...old, ...row, id });
}

const out = {
  ...(cur && typeof cur === "object" && !Array.isArray(cur) ? cur : {}),
  updatedAt: new Date().toISOString(),
  items: [...map.values()],
};

fs.writeFileSync(catalogPath, JSON.stringify(out, null, 2), "utf8");
console.log("CATALOG_TOTAL:", out.items.length);
