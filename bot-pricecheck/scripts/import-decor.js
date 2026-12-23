const fs = require("fs");
const path = require("path");
const { computeAHash } = require("../services/matcher");

const DATA_DIR = path.join(__dirname, "..", "data");
const DUMP_PATH = path.join(DATA_DIR, "discord-decor-dump.json");
const CATALOG_PATH = path.join(DATA_DIR, "catalog.json");
const PENDING_PATH = path.join(DATA_DIR, "pending-hash.json");

const CONCURRENCY = Math.max(1, Number(process.env.IMPORT_CONCURRENCY || 6));
const LIMIT = Math.max(0, Number(process.env.IMPORT_LIMIT || 0));
const HASH_ON_IMPORT = process.env.HASH_ON_IMPORT === "true";

function loadJsonSafe(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

async function runPool(items, worker) {
  let idx = 0;
  const runners = Array.from({ length: CONCURRENCY }, async () => {
    while (idx < items.length) {
      const i = idx++;
      await worker(items[i], i);
    }
  });
  await Promise.all(runners);
}

async function main() {
  const rawDump = loadJsonSafe(DUMP_PATH, []);
  const sourceList = Array.isArray(rawDump) ? rawDump : rawDump.items || [];
  const catalog = loadJsonSafe(CATALOG_PATH, { items: [] });
  const pending = loadJsonSafe(PENDING_PATH, []);

  const byId = new Map((catalog.items || []).map((it) => [String(it.id), it]));
  const targets = LIMIT > 0 ? sourceList.slice(0, LIMIT) : sourceList;

  let added = 0;
  let updated = 0;
  let hashed = 0;

  await runPool(targets, async (row) => {
    const id = String(row.id ?? row.sku ?? "").trim();
    if (!id) return;

    const existed = byId.has(id);
    const prev = byId.get(id) || {};
    const imageUrl = String(row.imageUrl || row.url || prev.imageUrl || "").trim();
    const url = String(row.url || row.link || prev.url || imageUrl).trim();
    let phash = String(prev.phash || row.phash || "").trim();

    if (!phash && imageUrl && HASH_ON_IMPORT) {
      try {
        const res = await fetch(imageUrl);
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          phash = await computeAHash(buf);
          hashed += 1;
        }
      } catch {}
    }

    const tier =
      typeof row.tier === "number"
        ? row.tier
        : typeof prev.tier === "number"
          ? prev.tier
          : null;

    const srcPrices = row.prices || prev.prices || {};
    byId.set(id, {
      ...prev,
      id,
      name: String(row.name || prev.name || id).trim(),
      tier,
      url,
      imageUrl,
      phash,
      prices: {
        logNitro: srcPrices.logNitro ?? null,
        logNoNitro: srcPrices.logNoNitro ?? null,
        giftAccount: srcPrices.giftAccount ?? null,
        giftLink: srcPrices.giftLink ?? null,
      },
    });

    if (existed) updated += 1;
    else added += 1;
  });

  // Tự gộp thêm các mẫu ảnh đã được gom từ thread vào catalog nếu có hash
  const remainingPending = [];
  for (const entry of Array.isArray(pending) ? pending : []) {
    if (entry?.id && entry?.phash && !byId.has(String(entry.id))) {
      byId.set(String(entry.id), {
        id: String(entry.id),
        name: entry.name || String(entry.id),
        tier: entry.tier ?? null,
        url: entry.url || entry.imageUrl || "",
        imageUrl: entry.imageUrl || "",
        phash: entry.phash,
        prices: entry.prices || {
          logNitro: null,
          logNoNitro: null,
          giftAccount: null,
          giftLink: null,
        },
      });
      added += 1;
    } else {
      remainingPending.push(entry);
    }
  }

  catalog.items = Array.from(byId.values());
  fs.writeFileSync(CATALOG_PATH, JSON.stringify(catalog, null, 2), "utf8");
  fs.writeFileSync(PENDING_PATH, JSON.stringify(remainingPending, null, 2), "utf8");

  console.log(
    `[import-decor] total=${catalog.items.length}, added=${added}, updated=${updated}, hashed=${hashed}`
  );
}

main().catch((err) => {
  console.error("[import-decor] fatal:", err);
  process.exit(1);
});
