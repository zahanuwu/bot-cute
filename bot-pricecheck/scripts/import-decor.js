const fs = require("fs");
const path = require("path");
const { computeAHash } = require("../services/matcher");

const SEED_PATH = path.join(__dirname, "..", "data", "decor-seed.json");
const CATALOG_PATH = path.join(__dirname, "..", "data", "catalog.json");
const BACKUP_PATH = path.join(__dirname, "..", "data", `catalog.backup.${Date.now()}.json`);

async function main() {
  if (!fs.existsSync(SEED_PATH)) {
    console.error("Thiếu bot-pricecheck/data/decor-seed.json");
    process.exit(1);
  }

  const seed = JSON.parse(fs.readFileSync(SEED_PATH, "utf8"));
  const catalog = fs.existsSync(CATALOG_PATH)
    ? JSON.parse(fs.readFileSync(CATALOG_PATH, "utf8"))
    : { items: [] };

  fs.writeFileSync(BACKUP_PATH, JSON.stringify(catalog, null, 2), "utf8");
  console.log("Đã backup catalog tại:", BACKUP_PATH);

  const mapById = new Map((catalog.items || []).map((it) => [it.id, it]));

  for (const row of seed) {
    let phash = row.phash || "";
    if (!phash && row.imageUrl) {
      try {
        const res = await fetch(row.imageUrl);
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          phash = await computeAHash(buf);
        }
      } catch (err) {
        console.warn(`Bỏ qua hash ${row.id}:`, err.message);
      }
    }

    const prev = mapById.get(row.id) || {};
    mapById.set(row.id, {
      ...prev,
      id: row.id,
      name: row.name,
      tier: row.tier,
      imageUrl: row.imageUrl || prev.imageUrl || "",
      phash: phash || prev.phash || "",
      prices: {
        logNitro: row.prices?.logNitro ?? prev.prices?.logNitro ?? null,
        logNoNitro: row.prices?.logNoNitro ?? prev.prices?.logNoNitro ?? null,
        giftAccount: row.prices?.giftAccount ?? prev.prices?.giftAccount ?? null,
        giftLink: row.prices?.giftLink ?? prev.prices?.giftLink ?? null,
      },
    });
  }

  catalog.items = Array.from(mapById.values());
  fs.writeFileSync(CATALOG_PATH, JSON.stringify(catalog, null, 2), "utf8");
  console.log(`Xong! Tổng số món trong catalog.json: ${catalog.items.length}`);
}

main();
