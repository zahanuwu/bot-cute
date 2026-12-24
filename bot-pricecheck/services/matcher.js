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


const VISION_COOLDOWN_MS = 5 * 60 * 1000;
const visionCooldown = new Map();

function isCooling(slot) {
  const until = visionCooldown.get(slot) || 0;
  return Date.now() < until;
}
function markCool(slot) {
  visionCooldown.set(slot, Date.now() + VISION_COOLDOWN_MS);
}

async function fetchWithTimeout(url, opts = {}, ms = 5000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

function scoreCandidatesByText(candidates, text) {
  const tokens = String(text || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(w => w.length >= 3);
  if (!tokens.length) return null;
  let best = null;
  let bestScore = 0;
  for (const c of candidates) {
    const item = c?.item || c;
    const hay = ((item?.displayName || item?.name || "") + " " + (item?.category || "")).toLowerCase();
    let sc = 0;
    for (const tok of tokens) {
      if (hay.includes(tok)) sc += 1;
    }
    if (sc > bestScore) { bestScore = sc; best = c; }
  }
  return bestScore >= 2 ? { candidate: best, confidence: Math.min(0.9, bestScore / Math.max(tokens.length, 3)), provider: "keyword-match" } : null;
}

async function visionPickCandidateMulti(buffer, candidates = []) {
  if (!Buffer.isBuffer(buffer) || !candidates.length) return null;
  const b64 = buffer.toString("base64");
  const top = candidates.slice(0, 8);
  const listText = top.map((c, i) => {
    const it = c?.item || c;
    return (i + 1) + ". " + (it?.displayName || it?.name || it?.id || "item") + " (" + (it?.category || "") + ")";
  }).join("\n");
  const prompt = "Identify the Discord collectible in the image. Reply ONLY JSON: {\"index\":1..8,\"keywords\":\"3-6 english visual words\",\"confidence\":0..1}. Candidates:\n" + listText;

  const geminiKeys = String(process.env.GEMINI_API_KEYS || "").split(",").map(s => s.trim()).filter(Boolean);
  for (let i = 0; i < geminiKeys.length; i++) {
    const slot = "gemini:" + i;
    if (isCooling(slot)) continue;
    try {
      const url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + encodeURIComponent(geminiKeys[i]);
      const r = await fetchWithTimeout(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: "image/png", data: b64 } }] }] })
      }, 5000);
      if (r.status === 429 || r.status === 403 || r.status === 402) { markCool(slot); continue; }
      if (!r.ok) continue;
      const j = await r.json();
      const rawText = j?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      const m = rawText.match(/\{[\s\S]*\}/);
      if (m) {
        const parsed = JSON.parse(m[0]);
        const idx = Number(parsed.index) - 1;
        if (idx >= 0 && idx < top.length) {
          console.log("[vision-debug] picked:", slot, top[idx]?.item?.id || top[idx]?.id);
          return { candidate: top[idx], confidence: Number(parsed.confidence || 0.7), provider: slot };
        }
        const kwPick = scoreCandidatesByText(candidates, parsed.keywords);
        if (kwPick) return kwPick;
      }
    } catch {}
  }

  const orKeys = String(process.env.OPENROUTER_API_KEYS || "").split(",").map(s => s.trim()).filter(Boolean);
  const orModel = process.env.OPENROUTER_VISION_MODEL || "openrouter/free";
  for (let i = 0; i < orKeys.length; i++) {
    const slot = "openrouter:" + i;
    if (isCooling(slot)) continue;
    try {
      const r = await fetchWithTimeout("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { "Authorization": "Bearer " + orKeys[i], "Content-Type": "application/json" },
        body: JSON.stringify({
          model: orModel,
          messages: [{ role: "user", content: [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: "data:image/png;base64," + b64 } }] }]
        })
      }, 5000);
      if (r.status === 429 || r.status === 403 || r.status === 402) { markCool(slot); continue; }
      if (!r.ok) continue;
      const j = await r.json();
      const rawText = j?.choices?.[0]?.message?.content || "";
      const m = rawText.match(/\{[\s\S]*\}/);
      if (m) {
        const parsed = JSON.parse(m[0]);
        const idx = Number(parsed.index) - 1;
        if (idx >= 0 && idx < top.length) {
          console.log("[vision-debug] picked:", slot, top[idx]?.item?.id || top[idx]?.id);
          return { candidate: top[idx], confidence: Number(parsed.confidence || 0.65), provider: slot };
        }
        const kwPick = scoreCandidatesByText(candidates, parsed.keywords);
        if (kwPick) return kwPick;
      }
    } catch {}
  }

  console.log("[vision-debug] no provider returned pick");
  return null;
}

module.exports = {computeAHash,
  hammingDistanceHex,
  matchByName,
  matchByLink,
  matchByImageBuffer,

  visionPickCandidateMulti

};
