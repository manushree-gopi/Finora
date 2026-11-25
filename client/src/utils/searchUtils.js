// client/src/utils/searchUtils.js
// Search helpers for text read from bills.
//
// OCR is never perfect: a letter can be wrong ("electricty"), and Tamil text
// often has invisible joiner characters inside words. So the search:
//   1. cleans both the typed words and the saved text the same way, and
//   2. allows a small spelling mistake (fuzzy match) for longer words.

// Invisible characters OCR and keyboards add inside words
const INVISIBLE = /[\u200b\u200c\u200d\u2060\ufeff\u00ad]/g;

// Everything that is not a letter, a number or a Tamil character becomes a space
const NOT_WORD = /[^\p{L}\p{N}\p{M}]+/gu;

// "Électricity  Bill," -> "electricity bill"
export const normalizeText = (text) =>
  String(text || '')
    .normalize('NFC')
    .replace(INVISIBLE, '')
    .toLowerCase()
    .replace(/(\d),(?=\d)/g, '$1') // 1,250 -> 1250
    .replace(NOT_WORD, ' ')
    .trim();

// Splits what the user typed into clean words
export const toSearchWords = (text) =>
  normalizeText(text).split(' ').filter(Boolean);

// Number of changes (add, remove or change one letter) to turn a into b.
// Stops early and returns max + 1 when the answer is bigger than max.
export const editDistance = (a, b, max) => {
  const first = Array.from(a);
  const second = Array.from(b);

  if (Math.abs(first.length - second.length) > max) return max + 1;

  let previous = Array.from({ length: second.length + 1 }, (_, i) => i);

  for (let i = 1; i <= first.length; i++) {
    const current = [i];
    let rowMin = i;

    for (let j = 1; j <= second.length; j++) {
      const cost = first[i - 1] === second[j - 1] ? 0 : 1;

      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + cost
      );

      if (current[j] < rowMin) rowMin = current[j];
    }

    if (rowMin > max) return max + 1;

    previous = current;
  }

  return previous[second.length];
};

// How many mistakes are allowed in a typed word. Short words must be exact,
// so "rent" does not match "rant".
const allowedMistakes = (word) => {
  const length = Array.from(word).length;

  if (length >= 9) return 2;
  if (length >= 5) return 1;

  return 0;
};

// Does one typed word appear in the text?
const wordInText = (word, cleanText, textWords, fuzzy) => {
  // Exact (the word, or the start of a longer word, or part of it)
  if (cleanText.includes(word)) return true;

  if (!fuzzy) return false;

  const allowed = allowedMistakes(word);

  if (allowed === 0) return false;

  return textWords.some((candidate) => {
    if (editDistance(word, candidate, allowed) <= allowed) return true;

    // The user typed the start of a long word with a small mistake
    // ("electrcity" for "electricity bill" is handled above; this handles
    // "electrici" typed with a mistake)
    const length = Array.from(word).length;
    const start = Array.from(candidate).slice(0, length).join('');

    return (
      Array.from(candidate).length > length &&
      editDistance(word, start, allowed) <= allowed
    );
  });
};

// Every typed word must be found in the text.
// words: from toSearchWords(). fuzzy: allow small spelling mistakes.
export const matchesSearch = (words, text, fuzzy = false) => {
  if (words.length === 0) return true;

  const cleanText = normalizeText(text);
  const textWords = fuzzy ? [...new Set(cleanText.split(' '))] : [];

  return words.every((word) => wordInText(word, cleanText, textWords, fuzzy));
};