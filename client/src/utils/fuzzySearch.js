// client/src/utils/fuzzySearch.js
// Search that forgives small spelling mistakes.
// OCR (reading text from a photo) often gets one letter wrong, for example
// "grocary" instead of "grocery". This lets a search still find that bill.

// How many letters may be wrong. Short words must match exactly, so a search
// for "rent" does not find "rest".
const allowedMistakes = (length) => {
  if (length <= 4) return 0;
  if (length <= 7) return 1;

  return 2;
};

// Number of single-letter changes between two words.
// Stops early when the answer is already above the limit (faster).
const editDistance = (a, b, limit) => {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;

  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);

  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    let smallest = i;

    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;

      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + cost
      );

      smallest = Math.min(smallest, current[j]);
    }

    if (smallest > limit) return limit + 1;

    previous = current;
  }

  return previous[b.length];
};

// Splits text into words (works for English and Tamil)
export const splitWords = (text) =>
  String(text || '')
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);

// True when EVERY searched word is found in the text,
// exactly, or (when fuzzy is on) with a small spelling mistake.
export const matchesAllWords = (searchWords, text, fuzzy = true) => {
  const lower = String(text || '').toLowerCase();
  let tokens = null;

  return searchWords.every((word) => {
    if (lower.includes(word)) return true;

    if (!fuzzy) return false;

    const allowed = allowedMistakes(word.length);

    // Numbers must match exactly
    if (allowed === 0 || /\d/.test(word)) return false;

    if (!tokens) tokens = splitWords(lower);

    return tokens.some((token) => {
      // The whole word is nearly the same
      if (
        Math.abs(token.length - word.length) <= allowed &&
        editDistance(word, token, allowed) <= allowed
      ) {
        return true;
      }

      // Or the search word is nearly the beginning of a longer word
      // (Tamil words often have extra endings)
      return (
        token.length > word.length &&
        editDistance(word, token.slice(0, word.length), allowed) <= allowed
      );
    });
  });
};