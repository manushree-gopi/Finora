// client/src/utils/aiReader.js
// Sends a bill photo to the MyMoney AI server (which keeps the Gemini key safe)
// and mixes the answer with what the normal reader (Tesseract) already found.
//
// Rule: a printed English bill that Tesseract read well stays with Tesseract.
// A Tamil, handwritten or unclear bill goes to the AI automatically.
import { getAuthToken } from './accountTypes';

const API_URL = (
  (import.meta.env && import.meta.env.VITE_API_URL) ||
  'http://localhost:5000'
).replace(/\/$/, '');

const MAX_SIDE = 2000; // the picture is made smaller before it is sent
const JPEG_QUALITY = 0.85;
const AI_TIMEOUT = 100000; // 100 seconds

// Below this confidence the picture is "hard to read"
export const LOW_CONFIDENCE = 60;

// Puts the shop name at the top of the saved text, so searching the shop
// name (for example "saravana") finds the bill.
const withVendor = (vendor, text) => {
  const name = String(vendor || '').trim();
  const body = String(text || '').trim();

  if (!name) return body;

  return body.toLowerCase().includes(name.toLowerCase())
    ? body
    : `${name}\n${body}`;
};

// Only photos can be sent (PDFs are read directly by the normal reader)
export const canReadWithAI = (file) =>
  /^image\//.test(file.type || '') || /\.(jpe?g|png)$/i.test(file.name || '');

// Should the AI read this bill? details = what Tesseract found.
export const shouldUseAI = (details) => {
  if (!details) return true;

  // Tamil (or Tamil + English) bills
  if (details.language && details.language.includes('Tamil')) return true;

  // No amount, or the amount is not certain
  if (!(details.amount > 0) || !details.confident) return true;

  // A blurry, dark or handwritten photo
  if (details.confidence > 0 && details.confidence < LOW_CONFIDENCE) return true;

  return false;
};

const loadPicture = async (file) => {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch (error) {
      // fall through to the older way
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };

    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not open the picture.'));
    };

    image.src = url;
  });
};

const blobToBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(new Error('Could not read the picture.'));
    reader.readAsDataURL(blob);
  });

// Smaller JPEG (faster, and the server accepts it easily)
export const preparePictureForAI = async (file) => {
  const picture = await loadPicture(file);
  const width = picture.width || picture.naturalWidth;
  const height = picture.height || picture.naturalHeight;
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));

  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);

  if (picture.close) picture.close();

  const blob = await new Promise((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY)
  );

  if (!blob) throw new Error('Could not prepare the picture.');

  return { image: await blobToBase64(blob), mimeType: 'image/jpeg' };
};

// Asks the AI server. Returns { amount, language, vendor, date, billNumber,
// handwritten, confidence, text } or throws an Error with a short message.
export const readBillWithAI = async (file) => {
  const picture = await preparePictureForAI(file);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT);

  try {
    const response = await fetch(`${API_URL}/api/read-bill`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}),
      },
      body: JSON.stringify(picture),
      signal: controller.signal,
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.bill) {
      throw new Error(data.error || 'The AI reader is not available.');
    }

    return data.bill;
  } catch (error) {
    if (error && error.name === 'AbortError') {
      throw new Error('The AI took too long.');
    }

    if (error instanceof TypeError) {
      throw new Error('The AI reader is not running.');
    }

    throw error;
  } finally {
    clearTimeout(timer);
  }
};

// Mixes the normal reading (tesseract) with the AI answer.
// The AI amount wins when it found one; the old amounts stay as "other amounts".
export const mergeAIResult = (tesseract, bill) => {
  const old = tesseract.details || {};
  const aiAmount = bill.amount > 0 ? bill.amount : 0;
  const amount = aiAmount || old.amount || 0;

  const others = [old.amount, ...(old.candidates || [])].filter(
    (value) => value > 0 && value !== amount
  );

  return {
    text: withVendor(bill.vendor, bill.text || tesseract.text || ''),
    details: {
      ...old,
      amount,
      confident: aiAmount
        ? bill.confidence >= LOW_CONFIDENCE
        : Boolean(old.confident),
      candidates: [...new Set(others)].slice(0, 4),
      billNumber: bill.billNumber || old.billNumber || '',
      date: bill.date || old.date || '',
      language: bill.language || old.language || '',
      vendor: bill.vendor || '',
      handwritten: bill.handwritten === true,
      confidence: aiAmount ? bill.confidence : old.confidence || 0,
      readBy: 'ai',
    },
  };
};