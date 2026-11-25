// client/src/utils/billReader.js
// Reads a bill (photo or PDF) and finds the final amount, the bill number
// and the bill date.
//
// - Photos are read with OCR (tesseract.js). English and Tamil are supported.
// - PDFs that contain real text are read directly (pdfjs-dist). Scanned PDFs
//   are drawn to a picture and read with OCR.
// - The libraries are loaded only when a bill is read, so the rest of the app
//   stays fast.
//
// OCR is never 100% exact, so the app always lets the user check and change
// what was read.

// Bills larger than this are not read automatically (they can still be saved)
const MAX_READ_SIZE = 25 * 1024 * 1024;

export const BILL_LANGUAGES = [
  { value: 'auto', label: 'Auto detect (recommended)' },
  { value: 'eng', label: 'English' },
  { value: 'tam', label: 'Tamil' },
  { value: 'eng+tam', label: 'English + Tamil' },
];

// ---------------------------------------------------------------------------
// 1. Finding details in the text
// ---------------------------------------------------------------------------

// Words that usually sit next to the final amount. A higher score means it is
// more likely to be the amount the user paid.
const AMOUNT_WORDS = [
  [
    100,
    [
      'grand total',
      'net payable',
      'net amount payable',
      'net amount',
      'total payable',
      'amount payable',
      'payable amount',
      'amount due',
      'total due',
      'balance due',
      'amount to pay',
      'final amount',
      'invoice total',
      'bill total',
      'மொத்த தொகை',
      'செலுத்த வேண்டிய தொகை',
      'செலுத்த வேண்டியது',
    ],
  ],
  [
    80,
    [
      'total amount',
      'bill amount',
      'amount paid',
      'total paid',
      'paid amount',
      'amount received',
      'rent amount',
      'மொத்தம்',
    ],
  ],
  [60, ['total', 'amount', 'தொகை']],
];

// "total" words that do NOT mean the final amount
const NOT_FINAL = [
  'sub total',
  'subtotal',
  'sub-total',
  'total tax',
  'total qty',
  'total quantity',
  'total items',
  'total discount',
  'total savings',
  'total gst',
  'total cgst',
  'total sgst',
];

// Reads numbers like 1,234.50 or 1,23,456 or 8500 from a piece of text
const parseNumbers = (line) => {
  const found = [];
  const pattern = /(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/g;
  let match = pattern.exec(line);

  while (match) {
    const raw = match[1];
    const before = line.slice(Math.max(0, match.index - 4), match.index);
    const next = line.charAt(match.index + raw.length);
    const digits = raw.replace(/[^\d]/g, '');

    // Skip percentages (18%) and very long numbers (phone or account numbers)
    if (next !== '%' && digits.length <= 9) {
      const value = parseFloat(raw.replace(/,/g, ''));

      if (value > 0) {
        found.push({
          value,
          hasDecimals: /\.\d{1,2}$/.test(raw),
          hasComma: raw.includes(','),
          hasCurrency: /(₹|rs\.?|inr)\s*$/i.test(before),
        });
      }
    }

    match = pattern.exec(line);
  }

  return found;
};

// A number that clearly looks like money (₹ / Rs before it, commas or decimals)
const isMoneyLike = (item) =>
  item.hasCurrency || item.hasDecimals || item.hasComma;

// A line that is only an amount, like "₹26,200" or "26,200" (payment apps show
// the amount alone in big letters). OCR often drops or misreads the ₹ sign.
const standaloneAmount = (line) => {
  // Remove noise OCR adds around a number: | [ ] ( ) _ quotes and spaces
  const text = line
    .replace(/^[\s|[\]{}()_~'"‘’“”!:;]+|[\s|[\]{}()_~'"‘’“”!:;]+$/g, '')
    .trim();

  // Phone numbers start with +
  if (text.startsWith('+')) return null;

  const match = /^(?:₹|rs\.?|inr|[$€£¥%*<>?zZrRtT])?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d{1,9}(?:\.\d{1,2})?)\s*[/\-]?$/i.exec(
    text
  );

  if (!match) return null;

  const value = parseFloat(match[1].replace(/,/g, ''));

  return value > 0 ? value : null;
};

// Words that show the picture is a payment app screenshot (GPay, PhonePe ...)
const PAYMENT_SIGNALS = /(upi|google\s*pay|gpay|phonepe|paytm|bhim|payment\s+(?:successful|completed)|transaction\s+(?:successful|id)|successful|completed|pay again|paid to|debited|sent to)/i;

// Words for payment messages and screenshots. The amount can be before or
// after the word, and must look like money (so dates are not mistaken).
const PAYMENT_WORDS =
  /\b(?:you paid|paid to|paid|payment of|debited|sent|transferred|received)\b/i;

// Tamil and English words for "rupees" (bus and train tickets: "60 ரூபாய்")
const RUPEE_WORD = /ரூபாய்|ருபாய்|ரூபா|\brupees?\b/i;

// The short form is written before the number: "ரூ. 120"
const RUPEE_SIGN = /ரூ(?![\u0B80-\u0BFF])\.?/;

const findAmount = (text) => {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const candidates = [];

  // 1. Lines with words like "Grand Total", "Net Payable", "Amount Due"
  lines.forEach((line, index) => {
    const lower = line.toLowerCase();

    if (NOT_FINAL.some((word) => lower.includes(word))) return;

    let best = null;

    AMOUNT_WORDS.forEach(([score, words]) => {
      words.forEach((word) => {
        const position = lower.indexOf(word);

        if (position === -1) return;
        if (!best || score > best.score) best = { score, position, word };
      });
    });

    if (!best) return;

    // Numbers after the keyword on the same line
    let numbers = parseNumbers(line.slice(best.position + best.word.length));

    // Else a line below that holds only an amount
    if (numbers.length === 0 && lines[index + 1]) {
      const below = standaloneAmount(lines[index + 1]);

      if (below) numbers = [{ value: below }];
    }

    if (numbers.length === 0) return;

    // When several numbers are on the line, the last one is usually the total
    const chosen = numbers[numbers.length - 1];

    candidates.push({ value: chosen.value, score: best.score, index });
  });

  // 2. Payment words ("Paid ₹500", "Rs. 320 debited")
  lines.forEach((line, index) => {
    const lower = line.toLowerCase();

    if (!PAYMENT_WORDS.test(lower)) return;

    const money = parseNumbers(line).filter(isMoneyLike);

    if (money.length > 0) {
      candidates.push({ value: money[0].value, score: 70, index });
    }
  });

  // 3. A rupee word ("60 ரூபாய்"): the amount is next to it or on the line above
  lines.forEach((line, index) => {
    const hit = RUPEE_WORD.exec(line);

    if (!hit) return;

    // The amount comes BEFORE the word ("60 ரூபாய்") or on the line above.
    // (A number after it is often something else, like a seat number.)
    const before = parseNumbers(line.slice(0, hit.index));

    if (before.length > 0) {
      candidates.push({
        value: before[before.length - 1].value,
        score: 85,
        index,
      });
    } else if (index > 0) {
      const alone = standaloneAmount(lines[index - 1]);

      if (alone) {
        candidates.push({ value: alone, score: 85, index });
      } else {
        // Several numbers on the line above: take the biggest, but we are not sure
        const above = parseNumbers(lines[index - 1]);

        if (above.length > 0) {
          candidates.push({
            value: Math.max(...above.map((item) => item.value)),
            score: 85,
            index,
            unsure: true,
          });
        }
      }
    }
  });

  // 3b. The short rupee sign ("ரூ. 120"): the amount comes after it
  lines.forEach((line, index) => {
    const sign = RUPEE_SIGN.exec(line);

    if (!sign || RUPEE_WORD.test(line)) return;

    const after = parseNumbers(line.slice(sign.index + sign[0].length));

    if (after.length > 0) {
      candidates.push({ value: after[0].value, score: 85, index });
    }
  });

  // 4. Payment app screenshot: the amount stands alone near the top
  if (candidates.length === 0 && PAYMENT_SIGNALS.test(text)) {
    for (let index = 0; index < Math.min(lines.length, 15); index++) {
      const value = standaloneAmount(lines[index]);

      if (value) {
        candidates.push({ value, score: 75, index });
        break;
      }
    }
  }

  if (candidates.length > 0) {
    // Best score first. When scores are equal, the lower one on the page wins.
    candidates.sort((a, b) => b.score - a.score || b.index - a.index);

    return {
      amount: candidates[0].value,
      confident: !candidates[0].unsure,
      others: candidates.slice(1).map((item) => item.value),
    };
  }

  // 5. No keyword found: use amounts that look like money (₹, Rs or decimals)
  const money = [];

  lines.forEach((line) => {
    const hasCurrency = /(₹|rs\.?|inr)/i.test(line);

    parseNumbers(line).forEach((item) => {
      if (hasCurrency || item.hasDecimals) money.push(item.value);
    });
  });

  if (money.length === 0) return { amount: 0, confident: false, others: [] };

  const sorted = [...new Set(money)].sort((a, b) => b - a);

  return { amount: sorted[0], confident: false, others: sorted.slice(1) };
};

const MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];

const toISO = (year, month, day) => {
  if (year < 100) year += 2000;

  if (year < 2000 || year > 2100 || month < 1 || month > 12) return '';

  const date = new Date(year, month - 1, day);

  if (date.getMonth() !== month - 1 || date.getDate() !== day) return '';

  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

// First date found in the text, as YYYY-MM-DD (day first, like Indian bills)
const findDate = (text) => {
  const numeric = /\b(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})\b/.exec(text);

  if (numeric) {
    const iso = toISO(
      Number(numeric[3]),
      Number(numeric[2]),
      Number(numeric[1])
    );

    if (iso) return iso;
  }

  const named = /\b(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s*(\d{4})\b/i.exec(
    text
  );

  if (named) {
    return toISO(
      Number(named[3]),
      MONTHS.indexOf(named[2].toLowerCase()) + 1,
      Number(named[1])
    );
  }

  return '';
};

// Invoice / bill / receipt number
const findBillNumber = (text) => {
  const patterns = [
    // English: "Invoice No: INV-2026-0457"
    /(?:invoice|inv|bill|receipt|reference|ref|order|consumer|account)\s*(?:no|number|num|#|id)\b\.?\s*[:#.\-]?\s*([A-Z0-9][A-Z0-9/-]{3,})/gi,
    // UPI payment: "UPI transaction ID 433523669496", "UTR: ..."
    /(?:transaction|txn|utr|upi\s*ref(?:erence)?)\s*(?:id|no\.?|number)?\s*[:#.\-]?\s*([A-Z0-9]{9,})/gi,
    // Tamil: "பில் எண்: 4521" (OCR may add invisible joiner characters)
    /(?:பில்|ரசீது|இன்வாய்ஸ்)[\s\u200c\u200d]*எண்[\s\u200c\u200d:.\-]*([A-Z0-9][A-Z0-9/-]{2,})/gi,
  ];

  for (const pattern of patterns) {
    let match = pattern.exec(text);

    while (match) {
      // A real number has at least one digit (avoids words like "DATE")
      if (/\d/.test(match[1])) return match[1].toUpperCase();

      match = pattern.exec(text);
    }
  }

  return '';
};

// Everything we can find in the text of a bill
export const parseBillDetails = (text) => {
  const clean = text || '';
  const result = findAmount(clean);

  return {
    amount: result.amount,
    confident: result.confident,
    candidates: [...new Set(result.others)]
      .filter((value) => value !== result.amount)
      .slice(0, 4),
    billNumber: findBillNumber(clean),
    date: findDate(clean),
  };
};

// ---------------------------------------------------------------------------
// 2. Reading photos and PDFs
// ---------------------------------------------------------------------------

// Makes the picture easy to read: gray, strong contrast, dark text on white.
// mode "green" uses only the green channel. It works very well for coloured ink
// on coloured paper (for example purple ink on a pink ticket).
// Works on the pixel list of a canvas (RGBA, four numbers per pixel).
export const enhancePixels = (data, mode = 'gray') => {
  const count = data.length / 4;
  const gray = new Uint8Array(count);
  let total = 0;

  for (let i = 0; i < count; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const value = mode === 'green' ? g : Math.round(0.299 * r + 0.587 * g + 0.114 * b);

    gray[i] = value;
    total += value;
  }

  // Mostly dark picture (white text on black): flip it
  const flip = count > 0 && total / count < 110;

  const histogram = new Uint32Array(256);

  for (let i = 0; i < count; i++) {
    histogram[flip ? 255 - gray[i] : gray[i]] += 1;
  }

  // Ignore the darkest and brightest 2% so one dirty spot does not matter
  const cut = Math.floor(count * 0.02);
  let low = 0;
  let sum = 0;

  while (low < 255 && sum + histogram[low] <= cut) {
    sum += histogram[low];
    low += 1;
  }

  let high = 255;

  sum = 0;

  while (high > 0 && sum + histogram[high] <= cut) {
    sum += histogram[high];
    high -= 1;
  }

  const range = Math.max(high - low, 1);

  for (let i = 0; i < count; i++) {
    const value = flip ? 255 - gray[i] : gray[i];
    const stretched = Math.max(0, Math.min(255, Math.round(((value - low) * 255) / range)));

    data[i * 4] = stretched;
    data[i * 4 + 1] = stretched;
    data[i * 4 + 2] = stretched;
    data[i * 4 + 3] = 255;
  }

  return data;
};

const canvasToBlob = (canvas) =>
  new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

// Gets a photo or screenshot ready for reading. Returns several versions of the
// same picture. The first one is tried first. The others are used when the
// amount could not be read clearly.
// - version 1: the picture as it is (turned the right way up, only made
//   smaller if it is huge)
// - version 2: green channel + strong contrast (good for coloured ink and paper)
// - version 3: normal gray + strong contrast
const prepareImageVariants = async (file) => {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    // Outside a browser (tests) the OCR library wants the raw bytes
    return [
      typeof Buffer !== 'undefined' ? Buffer.from(await file.arrayBuffer()) : file,
    ];
  }

  try {
    const bitmap = await createImageBitmap(file, {
      imageOrientation: 'from-image',
    });

    const longSide = Math.max(bitmap.width, bitmap.height);

    // Version 1 keeps the size (huge phone photos are made smaller: faster)
    const plainScale = Math.min(1, 2200 / longSide);

    // Versions 2 and 3: small pictures are doubled in size
    const enhancedScale = longSide < 1000 ? 2 : plainScale;

    const draw = (scale) => {
      const canvas = document.createElement('canvas');

      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));

      const context = canvas.getContext('2d');

      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      return { canvas, context };
    };

    const plain = draw(plainScale);
    const enhanced = draw(enhancedScale);

    if (bitmap.close) bitmap.close();

    const pixels = enhanced.context.getImageData(
      0,
      0,
      enhanced.canvas.width,
      enhanced.canvas.height
    );

    const makeEnhanced = async (mode) => {
      const copy = new ImageData(
        new Uint8ClampedArray(pixels.data),
        enhanced.canvas.width,
        enhanced.canvas.height
      );

      enhancePixels(copy.data, mode);

      const other = document.createElement('canvas');

      other.width = enhanced.canvas.width;
      other.height = enhanced.canvas.height;
      other.getContext('2d').putImageData(copy, 0, 0);

      return canvasToBlob(other);
    };

    const versions = [
      await canvasToBlob(plain.canvas),
      await makeEnhanced('green'),
      await makeEnhanced('gray'),
    ];

    return versions.filter(Boolean);
  } catch (error) {
    return [file];
  }
};

// One OCR pass.
// Returns { text, confidence, words } where confidence is 0 to 100 and words
// lists every word with its confidence and height (big letters = big height).
const recognizeOnce = async (image, language, onProgress, ocrOptions) => {
  const tesseract = await import('tesseract.js');
  const createWorker = tesseract.createWorker || tesseract.default.createWorker;

  const worker = await createWorker(language, 1, {
    ...ocrOptions,
    logger: (message) => {
      if (onProgress && message.status === 'recognizing text') {
        onProgress(Math.round(message.progress * 100));
      }
    },
  });

  try {
    const { data } = await worker.recognize(image, {}, { blocks: true });
    const words = [];

    (data.blocks || []).forEach((block) =>
      block.paragraphs.forEach((paragraph) =>
        paragraph.lines.forEach((line) =>
          line.words.forEach((word) =>
            words.push({
              text: word.text,
              confidence: word.confidence,
              height: word.bbox.y1 - word.bbox.y0,
            })
          )
        )
      )
    );

    return {
      text: data.text || '',
      confidence: Math.round(data.confidence || 0),
      words,
    };
  } finally {
    await worker.terminate();
  }
};

// Below this confidence the English-only reading is probably wrong
// (for example a Tamil bill read as English), so Tamil is tried as well.
const GOOD_CONFIDENCE = 70;

// "auto": read as English first. If the result looks poor, read again with
// English + Tamil and keep the better one. Other languages: one pass.
// Returns { text, confidence, language } (language is what was used).
const recognize = async (image, language, onProgress, ocrOptions, onStatus) => {
  if (language !== 'auto') {
    return {
      ...(await recognizeOnce(image, language, onProgress, ocrOptions)),
      language,
    };
  }

  const first = await recognizeOnce(image, 'eng', onProgress, ocrOptions);

  if (first.confidence >= GOOD_CONFIDENCE) return { ...first, language: 'eng' };

  if (onStatus) onStatus('Checking for Tamil text...');

  const second = await recognizeOnce(
    image,
    'eng+tam',
    onProgress,
    ocrOptions
  );

  return second.confidence > first.confidence
    ? { ...second, language: 'eng+tam' }
    : { ...first, language: 'eng' };
};

// Which language is the text in? (counts Tamil and English letters)
export const detectLanguage = (text) => {
  const tamil = (text.match(/[\u0B80-\u0BFF]/g) || []).length;
  const english = (text.match(/[A-Za-z]/g) || []).length;
  const letters = tamil + english;

  if (letters < 10) return '';
  if (tamil / letters >= 0.6) return 'Tamil';
  if (tamil / letters >= 0.1) return 'English + Tamil';

  return 'English';
};

// How sure are we about the amount? Looks at the word that holds the amount:
// a clearly read word (high confidence) written in big letters scores high.
// Small numbers (seat numbers, dates) score low.
const amountScore = (amount, words, overallConfidence) => {
  const heights = words
    .map((word) => word.height)
    .filter((height) => height > 0)
    .sort((a, b) => a - b);

  const median = heights.length > 0 ? heights[Math.floor(heights.length / 2)] : 0;

  let best = 0;

  words.forEach((word) => {
    if (!parseNumbers(word.text).some((item) => item.value === amount)) return;

    const sizeFactor = median > 0 ? Math.max(0.5, Math.min(3, word.height / median)) : 1;

    best = Math.max(best, word.confidence * sizeFactor);
  });

  return best > 0 ? best : overallConfidence * 0.4;
};

// Reads the picture. If the first version gives a clear result, we stop.
// Otherwise the other versions are tried and the amount that most versions
// agree on is used.
export const readImageVersions = async (
  images,
  language,
  onProgress,
  ocrOptions,
  onStatus
) => {
  const results = [];
  let useLanguage = language;

  for (let index = 0; index < images.length; index++) {
    if (index > 0 && onStatus) {
      onStatus(`Trying another way to read the picture (${index + 1} of ${images.length})...`);
    }

    const result = await recognize(
      images[index],
      useLanguage,
      onProgress,
      ocrOptions,
      onStatus
    );

    // Once Tamil was needed, the next versions go straight to English + Tamil
    if (language === 'auto' && result.language === 'eng+tam') {
      useLanguage = 'eng+tam';
    }

    const details = parseBillDetails(result.text);

    results.push({
      ...result,
      details,
      score: amountScore(details.amount, result.words || [], result.confidence),
    });

    if (details.amount > 0 && result.confidence >= GOOD_CONFIDENCE) break;
  }

  const found = results.filter((item) => item.details.amount > 0);

  // Nothing found anywhere: use the most confident reading
  if (found.length === 0) {
    return results.sort((a, b) => b.confidence - a.confidence)[0];
  }

  // The amount most versions agree on wins (confidence breaks a tie)
  const votes = {};

  found.forEach((item) => {
    const key = item.details.amount;

    votes[key] = votes[key] || { count: 0, score: 0 };
    votes[key].count += 1;
    votes[key].score += item.score;
  });

  // The amount with the highest total score wins
  const winner = Object.keys(votes)
    .map(Number)
    .sort(
      (a, b) => votes[b].score - votes[a].score || votes[b].count - votes[a].count
    )[0];

  const best = found
    .filter((item) => item.details.amount === winner)
    .sort((a, b) => b.score - a.score)[0];

  // Other amounts seen in any version are offered as choices
  const others = [
    ...new Set(
      found.flatMap((item) => [item.details.amount, ...item.details.candidates])
    ),
  ]
    .filter((value) => value !== winner)
    .slice(0, 4);

  return {
    ...best,
    details: { ...best.details, candidates: others },
  };
};

// Text that is already inside a PDF (first 5 pages)
export const extractPdfText = async (pdfjs, data, maxPages = 5) => {
  const pdf = await pdfjs.getDocument({ data }).promise;
  let text = '';

  for (let page = 1; page <= Math.min(pdf.numPages, maxPages); page++) {
    const content = await (await pdf.getPage(page)).getTextContent();

    content.items.forEach((item) => {
      text += item.str + (item.hasEOL ? '\n' : ' ');
    });

    text += '\n';
  }

  return text;
};

const loadPdfJs = async () => {
  const pdfjs = await import('pdfjs-dist');

  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');

    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  }

  return pdfjs;
};

// A scanned PDF has no text, so draw its first pages and read them with OCR
const readScannedPdf = async (
  pdfjs,
  data,
  language,
  onProgress,
  ocrOptions,
  onStatus
) => {
  const pdf = await pdfjs.getDocument({ data }).promise;
  const pages = Math.min(pdf.numPages, 2);
  let text = '';
  let confidence = 0;

  for (let number = 1; number <= pages; number++) {
    const page = await pdf.getPage(number);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');

    canvas.width = viewport.width;
    canvas.height = viewport.height;

    await page.render({
      canvasContext: canvas.getContext('2d'),
      viewport,
    }).promise;

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

    const pageResult = await recognize(
      blob,
      language,
      (percent) =>
        onProgress &&
        onProgress(Math.round(((number - 1) * 100 + percent) / pages)),
      ocrOptions,
      onStatus
    );

    text += pageResult.text + '\n';
    confidence = Math.max(confidence, pageResult.confidence);
  }

  return { text, confidence };
};

const readPdf = async (file, language, onProgress, ocrOptions, onStatus) => {
  const pdfjs = await loadPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  const text = await extractPdfText(pdfjs, data.slice());

  // Enough real text: no OCR needed (the text is exact)
  if (text.replace(/\s/g, '').length >= 30) return { text, confidence: 100 };

  return readScannedPdf(
    pdfjs,
    data.slice(),
    language,
    onProgress,
    ocrOptions,
    onStatus
  );
};

// Reads a bill file.
// Returns { text, details } or throws an Error with a friendly message.
// details also has: language (what was detected) and confidence (0 to 100).
export const readBill = async (
  file,
  { language = 'auto', onProgress, onStatus, ocrOptions = {} } = {}
) => {
  if (file.size > MAX_READ_SIZE) {
    throw new Error('This file is too large to be read automatically.');
  }

  const isPdf =
    file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');

  // A photo: try several versions of it. A PDF: read it directly.
  if (!isPdf) {
    const best = await readImageVersions(
      await prepareImageVariants(file),
      language,
      onProgress,
      ocrOptions,
      onStatus
    );

    return {
      text: best.text,
      details: {
        ...best.details,
        language: detectLanguage(best.text),
        confidence: best.confidence,
      },
    };
  }

  const { text, confidence } = await readPdf(
    file,
    language,
    onProgress,
    ocrOptions,
    onStatus
  );

  return {
    text,
    details: {
      ...parseBillDetails(text),
      language: detectLanguage(text),
      confidence,
    },
  };
};