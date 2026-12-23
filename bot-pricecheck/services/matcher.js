const sharp = require("sharp");

async function computeAHash(buffer) {
  const { data } = await sharp(buffer, { animated: true, pages: 1 })
    .resize(8, 8, { fit: "fill" })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  let sum = 0;
  for (let i = 0; i < data.length; i += 1) sum += data[i];
  const avg = sum / data.length;

  let bits = "";
  for (let i = 0; i < data.length; i += 1) {
    bits += data[i] >= avg ? "1" : "0";
  }
  return BigInt(`0b${bits}`).toString(16).padStart(16, "0");
}

function hammingDistanceHex(a, b) {
  if (!a || !b) return 64;
  try {
    let xor = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
    let dist = 0;
    while (xor > 0n) {
      dist += Number(xor & 1n);
      xor >>= 1n;
    }
    return dist;
  } catch {
    return 64;
  }
}

function normalizeText(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

function matchByName(query, items = []) {
  const q = normalizeText(query);
  if (!q) return [];
  const tokens = q.split(/\s+/).filter(Boolean);
  return items
    .map((item) => {
      if (!item) return { item, score: 0 };
      const pool = [
        item.displayName,
        item.name,
        item.id,
        item.skuId,
        ...(Array.isArray(item.aliases) ? item.aliases : []),
      ]
        .map((v) => normalizeText(v))
        .filter(Boolean);
      if (!pool.length) return { item, score: 0 };
      let score = 0;
      if (pool.some((s) => s === q)) score = 1;
      else if (pool.some((s) => s.includes(q))) score = 0.85;
      else {
        const hits = tokens.filter((t) => pool.some((s) => s.includes(t))).length;
        score = tokens.length ? hits / tokens.length : 0;
      }
      return { item, score };
    })
    .filter((x) => x.score >= 0.6)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}

function matchByLink(url, items = []) {
  const raw = String(url || "").trim();
  const q = normalizeText(raw);
  if (!q) return [];
  const skuMatch = raw.match(/(?:itemSkuId|sku_id|skuId|sku)[=:/-]?(\d{15,22})|\/(\d{17,20})(?:[/?#&]|$)/i);
  const sku = (skuMatch && (skuMatch[1] || skuMatch[2])) || "";
  const hashMatch = raw.match(/[0-9a-f]{32}/i);
  const hash = hashMatch ? hashMatch[0].toLowerCase() : "";
  return items
    .map((item) => {
      if (!item) return { item, score: 0 };
      const idNorm = normalizeText(item.id);
      const nameNorm = normalizeText(item.name);
      const img = normalizeText(item.imageUrl || item.url);
      const urls = Array.isArray(item.urls) ? item.urls.map(normalizeText) : [];
      let score = 0;
      if (sku && (idNorm.includes(sku) || nameNorm.includes(sku))) score = 0.98;
      else if (hash && (idNorm.includes(hash) || img.includes(hash) || urls.some((u) => u.includes(hash)))) score = 0.96;
      else if (img && (img === q || img.includes(q) || q.includes(img))) score = 0.95;
      else if (urls.some((u) => u && (u === q || u.includes(q) || q.includes(u)))) score = 0.95;
      return { item, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}

async function matchByImageBuffer(buffer, items = []) {
  const hash = await computeAHash(buffer);
  return items
    .filter((it) => it.phash)
    .map((item) => {
      const dist = hammingDistanceHex(hash, item.phash);
      const score = Math.max(0, (64 - dist) / 64);
      return { item, score, dist };
    })
    .filter((x) => x.score >= 0.65)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}

module.exports = {
  computeAHash,
  hammingDistanceHex,
  matchByName,
  matchByLink,
  matchByImageBuffer,
};
