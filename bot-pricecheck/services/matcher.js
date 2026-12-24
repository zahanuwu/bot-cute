const sharp = require("sharp");

function normalizeHex64(hex) {
  const clean = String(hex || "").trim().toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]+$/.test(clean)) return "";
  return clean.padStart(16, "0").slice(-16);
}

async function computeAHash(buffer) {
  let pipeline = sharp(buffer, { animated: true, pages: 1, failOn: "none" })
    .ensureAlpha()
    .trim({ threshold: 10 })
    .resize(8, 8, { fit: "fill" })
    .grayscale()
    .raw();

  let data;
  try {
    ({ data } = await pipeline.toBuffer({ resolveWithObject: true }));
  } catch {
    ({ data } = await sharp(buffer, { animated: true, pages: 1, failOn: "none" })
      .resize(8, 8, { fit: "fill" })
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true }));
  }

  let sum = 0;
  for (let i = 0; i < data.length; i += 1) sum += data[i];
  const avg = sum / data.length;

  let bits = "";
  for (let i = 0; i < data.length; i += 1) {
    bits += data[i] >= avg ? "1" : "0";
  }
  return BigInt(`0b${bits}`).toString(16).padStart(16, "0");
}

async function computeDHash(buffer) {
  let raw;
  try {
    const res = await sharp(buffer, { animated: true, pages: 1, failOn: "none" })
      .ensureAlpha()
      .trim({ threshold: 10 })
      .resize(9, 8, { fit: "fill" })
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    raw = res.data;
  } catch {
    const res = await sharp(buffer, { animated: true, pages: 1, failOn: "none" })
      .resize(9, 8, { fit: "fill" })
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    raw = res.data;
  }

  let bits = "";
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      const left = raw[y * 9 + x];
      const right = raw[y * 9 + x + 1];
      bits += left > right ? "1" : "0";
    }
  }
  return BigInt(`0b${bits}`).toString(16).padStart(16, "0");
}

async function computeColorSignature(buffer) {
  const { data } = await sharp(buffer, { animated: true, pages: 1, failOn: "none" })
    .ensureAlpha()
    .resize(4, 4, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return data; // 48 bytes RGB
}

function colorSimilarity(a, b) {
  if (!a || !b || a.length !== b.length || a.length === 0) return 0.5;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff += Math.abs(a[i] - b[i]);
  return Math.max(0, 1 - diff / (a.length * 255));
}

function hammingDistanceHex(a, b) {
  const ha = normalizeHex64(a);
  const hb = normalizeHex64(b);
  if (!ha || !hb) return 64;
  try {
    let xor = BigInt(`0x${ha}`) ^ BigInt(`0x${hb}`);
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
    .replace(/đ/g, "d")
    .replace(/\b(static|animated|video)\b/g, " ")
    .replace(/[^a-z0-9:/#?=&._-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function dedupeBySkuOrId(matches, limit = 5) {
  const seen = new Set();
  const out = [];
  for (const entry of matches) {
    const it = entry.item;
    const key = String(it?.skuId || it?.id || it?.displayName || it?.name || "").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
    if (out.length >= limit) break;
  }
  return out;
}

function matchByName(query, items = []) {
  const q = normalizeText(query);
  if (!q) return [];
  const tokens = q.split(/\s+/).filter(Boolean);
  const scored = items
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
      if (score > 0 && item.imageUrl) score += 0.03;
      return { item, score };
    })
    
    .sort((a, b) => b.score - a.score);

  return dedupeBySkuOrId(scored, 5);
}

function matchByLink(url, items = []) {
  const raw = String(url || "").trim();
  const q = normalizeText(raw);
  if (!q) return [];
  const skuMatch = raw.match(/(?:itemSkuId|sku_id|skuId|sku)[=:/-]?(\d{15,22})|\/(\d{17,20})(?:[/?#&]|$)/i);
  const sku = (skuMatch && (skuMatch[1] || skuMatch[2])) || "";
  const hashMatch = raw.match(/[0-9a-f]{32}/i);
  const hash = hashMatch ? hashMatch[0].toLowerCase() : "";

  const scored = items
    .map((item) => {
      if (!item) return { item, score: 0 };
      const skuField = String(item.skuId || "").trim();
      const idNorm = normalizeText(item.id);
      const nameNorm = normalizeText(item.name);
      const shopUrl = normalizeText(item.url);
      const imgUrl = normalizeText(item.imageUrl);
      const urls = Array.isArray(item.urls) ? item.urls.map(normalizeText) : [];
      let score = 0;

      if (sku && (skuField === sku || shopUrl.includes(sku) || idNorm.includes(sku) || nameNorm.includes(sku))) {
        score = 0.99;
      } else if (hash && (idNorm.includes(hash) || imgUrl.includes(hash) || shopUrl.includes(hash) || urls.some((u) => u.includes(hash)))) {
        score = 0.97;
      } else if (shopUrl && (shopUrl === q || shopUrl.includes(q) || q.includes(shopUrl))) {
        score = 0.96;
      } else if (imgUrl && (imgUrl === q || imgUrl.includes(q) || q.includes(imgUrl))) {
        score = 0.95;
      } else if (urls.some((u) => u && (u === q || u.includes(q) || q.includes(u)))) {
        score = 0.95;
      }
      if (score > 0 && item.imageUrl) score += 0.005;
      return { item, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  return dedupeBySkuOrId(scored, 5);
}

async function matchByImageBuffer(buffer, items = []) {
  const [aHash, dHash, queryColor] = await Promise.all([
    computeAHash(buffer),
    computeDHash(buffer).catch(() => ""),
    computeColorSignature(buffer).catch(() => null),
  ]);

  const candidates = items
    .filter((it) => it && it.phash && it.matchable !== false && !it.isCombo)
    .map((item) => {
      const h = String(item.phash || "").toLowerCase();
      // Ph?t c?c phash b? b?t 1 m?u (qu? nhi?u f ho?c 0 li?n ti?p) g?y h?t nh?m m?i ?nh
      const ones = [...h].reduce((acc, c) => acc + (parseInt(c, 16) || 0).toString(2).replace(/0/g, "").length, 0);
      const flatPenalty = (ones <= 8 || ones >= 56) ? 14 : 0;
      const dist = hammingDistanceHex(aHash, h) + flatPenalty;
      const aScore = Math.max(0, (64 - dist) / 64);
      return { item, dist, aScore };
    })
    
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 45);

  const reranked = await Promise.all(
    candidates.map(async (c) => {
      let score = c.aScore;
      if (c.item.imageUrl && /^https?:\/\//i.test(c.item.imageUrl)) {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 2500);
          const res = await fetch(c.item.imageUrl, { signal: ctrl.signal });
          clearTimeout(timer);
          if (res.ok) {
            const buf = Buffer.from(await res.arrayBuffer());
            const [candDHash, candColor] = await Promise.all([
              computeDHash(buf).catch(() => ""),
              computeColorSignature(buf).catch(() => null),
            ]);
            const dDist = dHash && candDHash ? hammingDistanceHex(dHash, candDHash) : c.dist;
            const dScore = Math.max(0, (64 - dDist) / 64);
            const cScore = colorSimilarity(queryColor, candColor);
            score = 0.45 * c.aScore + 0.35 * dScore + 0.2 * cScore;
          }
        } catch {
          // Giữ aScore nếu fetch ảnh ứng viên timeout/lỗi
        }
      }
      return { item: c.item, score, dist: c.dist };
    })
  );

  const filtered = reranked
    
    .sort((a, b) => b.score - a.score);

    console.log('[matcher-debug] top5:', filtered.slice(0, 5).map((x) => ({
    id: x.item?.id,
    skuId: x.item?.skuId,
    dist: x.dist,
    score: Number((x.score || 0).toFixed(3)),
  })));
  return dedupeBySkuOrId(filtered, 5);
}

module.exports = {
  computeAHash,
  hammingDistanceHex,
  matchByName,
  matchByLink,
  matchByImageBuffer,
};
