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

function findKeywordMatch(content, keywordData) {
  if (!content) return null;
  const normContent = normalizeText(content);
  const compactContent = compactText(normContent);

  const whitelist = (keywordData.whitelistPhrases || []).map((p) =>
    compactText(normalizeText(p))
  );
  if (whitelist.some((phrase) => phrase && compactContent.includes(phrase))) {
    return null;
  }

  for (const rule of keywordData.rules || []) {
    const candidates = [rule.banned, ...(rule.aliases || [])].filter(Boolean);
    for (const cand of candidates) {
      const normCand = normalizeText(cand);
      const compactCand = compactText(normCand);
      if (!compactCand) continue;

      const wordBoundaryRegex = new RegExp(
        `(^|[^a-z0-9])${escapeRegex(normCand)}([^a-z0-9]|$)`,
        "i"
      );
      if (wordBoundaryRegex.test(normContent) || compactContent.includes(compactCand)) {
        return {
          banned_word: rule.banned,
          allowed_word: rule.allowed || "viết tắt / lách hợp lệ",
          matched_raw: cand
        };
      }
    }
  }
  return null;
}

module.exports = { normalizeText, findKeywordMatch };
