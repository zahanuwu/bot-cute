const fs = require("fs");
const path = require("path");

const INPUT_PATH = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(__dirname, "..", "data", "raw-collectibles.json");
const OUTPUT_PATH = path.join(__dirname, "..", "data", "discord-decor-dump.json");

function collectRecords(node, group = "", out = []) {
  if (!node) return out;

  if (Array.isArray(node)) {
    for (const item of node) {
      if (item && typeof item === "object" && (item.id || item.sku || item.sku_id || item.name || item.label)) {
        out.push({ ...item, _group: group });
      } else {
        collectRecords(item, group, out);
      }
    }
    return out;
  }

  if (typeof node === "object") {
    for (const [key, val] of Object.entries(node)) {
      const nextGroup = group ? `${group}/${key}` : key;
      collectRecords(val, nextGroup, out);
    }
  }
  return out;
}

function main() {
  if (!fs.existsSync(INPUT_PATH)) {
    console.error("Không tìm thấy file nguồn:", INPUT_PATH);
    process.exit(1);
  }

  const raw = JSON.parse(fs.readFileSync(INPUT_PATH, "utf8"));
  const rows = collectRecords(raw);
  const seen = new Set();
  const normalized = [];

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const rawId = row.id ?? row.sku_id ?? row.sku ?? row.asset ?? row.name ?? `item-${i}`;
    const id = String(rawId).trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const imageUrl = String(
      row.imageUrl || row.url || row.asset_url || row.icon_url || row.thumbnail || ""
    ).trim();

    normalized.push({
      id,
      name: String(row.name || row.label || row.title || id).trim(),
      category: String(row.type || row.category || row._group || "collectible").trim(),
      tier: typeof row.tier === "number" ? row.tier : null,
      url: imageUrl,
      imageUrl,
      phash: String(row.phash || "").trim(),
    });
  }

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(normalized, null, 2), "utf8");
  console.log(`Đã xuất ${normalized.length} món -> ${OUTPUT_PATH}`);
}

main();
