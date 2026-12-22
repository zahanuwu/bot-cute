const LEET_MAP = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "@": "a",
  "$": "s",
  "5": "s",
  "7": "t",
  "!": "i"
};

const HOMOGLYPH_MAP = {
  "а": "a",
  "е": "e",
  "о": "o",
  "р": "p",
  "с": "c",
  "х": "x",
  "і": "i"
};

function normalizeText(input = "") {
  let s = String(input)
    .replace(/[\u200B-\u200D\uFEFF\u202A-\u202E]/g, "")
    .toLowerCase();

  s = s.replace(/[аеорсхі]/g, (ch) => HOMOGLYPH_MAP[ch] || ch);
  s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  s = s.replace(/[0134@$57!]/g, (ch) => LEET_MAP[ch] || ch);
  s = s.replace(/(.)\1{2,}/g, "$1$1");
  return s;
}

function compactText(normalized) {
  return normalized.replace(/[^a-z0-9]/g, "");
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findAllKeywordMatches(content, keywordData) {
  if (!content) return [];
  const normContent = normalizeText(content);
  const compactContent = compactText(normContent);

  const whitelist = (keywordData.whitelistPhrases || []).map((p) =>
    compactText(normalizeText(p))
  );
  if (whitelist.some((phrase) => phrase && compactContent.includes(phrase))) {
    return [];
  }

  const hits = [];
  for (const rule of keywordData.rules || []) {
    const candidates = [rule.banned, ...(rule.aliases || [])].filter(Boolean);
    const matched = candidates.some((cand) => {
      const normCand = normalizeText(cand);
      const compactCand = compactText(normCand);
      if (!compactCand) return false;
      const re = new RegExp(`(^|[^a-z0-9])${escapeRegex(normCand)}([^a-z0-9]|$)`, "i");
      return re.test(normContent) || compactContent.includes(compactCand);
    });

    if (matched) {
      hits.push({
        banned_word: rule.banned,
        allowed_word: rule.allowed || "viết tắt / lách hợp lệ"
      });
    }
  }
  return hits;
}

function findKeywordMatch(content, keywordData) {
  const hits = findAllKeywordMatches(content, keywordData);
  return hits[0] || null;
}

module.exports = { normalizeText, findKeywordMatch, findAllKeywordMatches };
