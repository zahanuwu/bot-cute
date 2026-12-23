const sharp = require('sharp');

function normalizeText(str = '') {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function computeAHash(buffer) {
  const { data } = await sharp(buffer)
    .resize(8, 8, { fit: 'fill' })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const avg = data.reduce((sum, v) => sum + v, 0) / data.length;
  let bits = '';
  for (let i = 0; i < data.length; i++) {
    bits += data[i] >= avg ? '1' : '0';
  }
  return BigInt('0b' + bits).toString(16).padStart(16, '0');
}

function hammingDistanceHex(a = '', b = '') {
  if (!a || !b || a.length !== b.length) return 64;
  const xor = BigInt('0x' + a) ^ BigInt('0x' + b);
  let dist = 0;
  let v = xor;
  while (v > 0n) {
    dist += Number(v & 1n);
    v >>= 1n;
  }
  return dist;
}

function matchByName(query, items) {
  const q = normalizeText(query);
  if (!q) return [];
  const qTokens = new Set(q.split(' '));

  return items
    .map((item) => {
      const hay = [item.name, item.id, ...(item.aliases || [])]
        .map(normalizeText)
        .join(' ');
      let score = 0;
      if (hay.includes(q)) score += 60;
      for (const t of qTokens) {
        if (t.length > 1 && hay.includes(t)) score += 20;
      }
      score += Math.min(item.trustScore || 0, 15);
      return { item, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}

function matchByLink(url, items) {
  const clean = (url || '').trim().toLowerCase();
  if (!clean) return [];

  return items
    .map((item) => {
      const urls = [item.imageUrl, ...(item.urls || [])]
        .filter(Boolean)
        .map((u) => u.toLowerCase());
      let score = 0;
      if (urls.some((u) => u === clean || clean.includes(u) || u.includes(clean))) {
        score += 90;
      }
      const slug = normalizeText(item.id).replace(/\s+/g, '-');
      if (slug && clean.includes(slug)) score += 50;
      return { item, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}

async function matchByImageBuffer(buffer, items) {
  const hash = await computeAHash(buffer);
  return items
    .map((item) => {
      const dist = hammingDistanceHex(hash, item.phash || '');
      const similarity = Math.max(0, Math.round(((64 - dist) / 64) * 100));
      const score = similarity + Math.min(item.trustScore || 0, 10);
      return { item, score, similarity, hash };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}

module.exports = {
  computeAHash,
  matchByName,
  matchByLink,
  matchByImageBuffer,
};
