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
  return items
    .map((item) => {
      const name = normalizeText(item.name);
      const id = normalizeText(item.id);
      let score = 0;
      if (id === q || name === q) score = 1;
      else if (name.includes(q) || id.includes(q)) score = 0.78;
      return { item, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}

function matchByLink(url, items = []) {
  const q = normalizeText(url);
  if (!q) return [];
  return items
    .map((item) => {
      const img = normalizeText(item.imageUrl || item.url);
      const score = img && (img === q || img.includes(q) || q.includes(img)) ? 0.95 : 0;
      return { item, score };
    })
    .filter((x) => x.score > 0)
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
