import React, { useEffect, useRef, useState } from 'react';
import { readBill, BILL_LANGUAGES } from '../utils/billReader';
import {
  checkFile,
  formatSize,
  getFileFingerprint,
  findExactDuplicate,
  findSimilarBill,
  planBillVersion,
} from '../utils/fileHelpers';
import { formatDisplayDate } from '../utils/dateUtils';
import {
  canReadWithAI,
  shouldUseAI,
  readBillWithAI,
  mergeAIResult,
} from '../utils/aiReader';

const formatCurrency = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(value);

// Phones and tablets get a "Take Photo" button that opens the camera
const hasTouchScreen = () =>
  typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;

const ACCEPT_ALL =
  '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';

// The language found in the bill -> the value of the "Bill language" box
const LANGUAGE_VALUES = {
  English: 'eng',
  Tamil: 'tam',
  'English + Tamil': 'eng+tam',
};

// Choose a bill (camera, gallery or files), check it is not already saved,
// read the amount from it, and tell the parent form what was found.
//
// documents      -> bills already saved (to find duplicates)
// amount         -> the amount typed in the form (it is only filled when empty)
// onAmountFound  -> called with the amount read from the bill (form was empty)
// onPickAmount   -> called when the user taps one of the amounts found
// onChange       -> called with { file, hash, details, text, similar } or null
// resetKey       -> change this number to clear the picker after saving
function BillAttach({
  documents = [],
  amount = '',
  onAmountFound,
  onPickAmount,
  onChange,
  resetKey = 0,
}) {
  const [file, setFile] = useState(null);
  const [hash, setHash] = useState('');
  const [language, setLanguage] = useState('auto');
  const [status, setStatus] = useState('idle'); // idle, checking, reading, done, error
  const [progress, setProgress] = useState(0);
  const [details, setDetails] = useState(null);
  const [filledAmount, setFilledAmount] = useState(0);
  const [similar, setSimilar] = useState(null);
  const [error, setError] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [aiProblem, setAiProblem] = useState('');

  // Always hold the latest values for the async work below
  const runRef = useRef(0);
  const amountRef = useRef(amount);
  const documentsRef = useRef(documents);

  amountRef.current = amount;
  documentsRef.current = documents;

  const clearAll = () => {
    setFile(null);
    setHash('');
    setStatus('idle');
    setProgress(0);
    setDetails(null);
    setFilledAmount(0);
    setSimilar(null);
    setAiProblem('');
    setLanguage('auto');
  };

  // The parent asks us to clear (after saving)
  const firstRender = useRef(true);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }

    runRef.current += 1;
    clearAll();
    setError('');
  }, [resetKey]);

  // Read the bill and report what we found
  const scan = async (chosen, chosenHash, chosenLanguage, runId) => {
    setStatus('reading');
    setProgress(0);
    setStatusNote('');
    setDetails(null);
    setFilledAmount(0);
    setSimilar(null);
    setAiProblem('');

    try {
      let result = await readBill(chosen, {
        language: chosenLanguage,
        onProgress: (percent) => {
          if (runRef.current === runId) setProgress(percent);
        },
        onStatus: (note) => {
          if (runRef.current === runId) {
            setStatusNote(note);
            setProgress(0);
          }
        },
      });

      if (runRef.current !== runId) return;

      // Tamil, handwritten or unclear bills are read by the AI automatically.
      // Printed English bills that were read well stay with the normal reader.
      if (canReadWithAI(chosen) && shouldUseAI(result.details)) {
        setStatusNote('Tamil, handwritten or unclear bill: reading it with AI...');
        setProgress(0);

        try {
          const bill = await readBillWithAI(chosen);

          if (runRef.current !== runId) return;

          result = mergeAIResult(result, bill);
        } catch (aiError) {
          if (runRef.current !== runId) return;

          setAiProblem(aiError.message || 'The AI reader is not available.');
        }
      }

      const found = findSimilarBill(result.details, documentsRef.current);

      setDetails(result.details);
      setSimilar(
        found
          ? {
              ...planBillVersion(found, documentsRef.current),
              existingTitle: found.doc.title,
            }
          : null
      );

      // Fill the "Bill language" box with the language found (like the amount)
      if (chosenLanguage === 'auto') {
        const foundLanguage = LANGUAGE_VALUES[result.details.language];

        if (foundLanguage) setLanguage(foundLanguage);
      }

      setStatus('done');

      // Fill the amount only when the user has not typed one
      if (result.details.amount > 0 && String(amountRef.current) === '') {
        setFilledAmount(result.details.amount);

        if (onAmountFound) onAmountFound(String(result.details.amount));
      }

      if (onChange) {
        onChange({
          file: chosen,
          hash: chosenHash,
          details: result.details,
          text: result.text,
          similar: found,
        });
      }
    } catch (scanError) {
      if (runRef.current !== runId) return;

      setStatus('error');

      if (onChange) {
        onChange({
          file: chosen,
          hash: chosenHash,
          details: null,
          text: '',
          similar: null,
        });
      }
    }
  };

  const handleChosen = async (event) => {
    const chosen = event.target.files && event.target.files[0];

    // Clear the input so the same file can be picked again later
    event.target.value = '';

    if (!chosen) return;

    const runId = ++runRef.current;

    setError('');
    clearAll();

    const problem = checkFile(chosen);

    if (problem) {
      setError(problem);
      if (onChange) onChange(null);
      return;
    }

    setStatus('checking');

    let chosenHash = '';

    try {
      chosenHash = await getFileFingerprint(chosen);
    } catch (hashError) {
      chosenHash = '';
    }

    if (runRef.current !== runId) return;

    // The exact same file is already saved: do not allow it again
    const duplicate = chosenHash
      ? findExactDuplicate(chosenHash, documentsRef.current)
      : null;

    if (duplicate) {
      clearAll();
      setError(
        `Unable to upload: this bill is already saved as "${duplicate.title}" (added ${formatDisplayDate(
          duplicate.uploadedAt
        )}).`
      );
      if (onChange) onChange(null);
      return;
    }

    setFile(chosen);
    setHash(chosenHash);

    if (onChange) {
      onChange({
        file: chosen,
        hash: chosenHash,
        details: null,
        text: '',
        similar: null,
      });
    }

    // A new bill always starts with Auto detect
    await scan(chosen, chosenHash, 'auto', runId);
  };

  const removeFile = () => {
    runRef.current += 1;
    clearAll();
    setError('');
    if (onChange) onChange(null);
  };

  const readAgain = () => {
    if (!file) return;

    const runId = ++runRef.current;

    scan(file, hash, language, runId);
  };

  const touch = hasTouchScreen();

  return (
    <div className="bill-attach">
      <div className="bill-attach-buttons">
        {touch && (
          <label className="bill-attach-btn">
            📷 Take Photo
            <input
              type="file"
              accept="image/*"
              capture="environment"
              style={{ display: 'none' }}
              onChange={handleChosen}
            />
          </label>
        )}

        <label className="bill-attach-btn">
          {touch ? '🖼 Gallery / Files' : '📁 Choose File'}
          <input
            type="file"
            accept={ACCEPT_ALL}
            style={{ display: 'none' }}
            onChange={handleChosen}
          />
        </label>
      </div>

      <small className="bill-attach-hint">
        PDF, JPG or PNG up to 50 MB. The amount is read from the bill
        automatically. Tamil, handwritten or unclear photos are read with AI
        (the photo is sent to Google Gemini).
      </small>

      {error && <p className="bill-attach-error">{error}</p>}

      {status === 'checking' && (
        <p className="bill-attach-status">Checking the file...</p>
      )}

      {file && (
        <div className="bill-attach-file">
          <span>
            📎 {file.name} ({formatSize(file.size)})
          </span>

          <button type="button" onClick={removeFile}>
            ✕ Remove
          </button>
        </div>
      )}

      {file && (
        <div className="bill-attach-language">
          <label>Bill language</label>

          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
          >
            {BILL_LANGUAGES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={readAgain}
            disabled={status === 'reading' || status === 'checking'}
          >
            🔍 Read again
          </button>
        </div>
      )}

      {status === 'reading' && (
        <p className="bill-attach-status">
          🔍 Reading the bill... {progress > 0 ? `${progress}%` : ''}
          {statusNote && <small>{statusNote}</small>}
          <small>
            The first time can take a little longer. An internet connection
            is needed to load the reader.
          </small>
        </p>
      )}

      {status === 'error' && (
        <p className="bill-attach-warn">
          Could not read this bill automatically. Please enter the amount
          yourself.
        </p>
      )}

      {status === 'done' && details && (
        <div className="bill-attach-result">
          {details.readBy === 'ai' && (
            <p className="bill-attach-status">
              🤖 Read with AI{details.handwritten ? ' (handwritten bill)' : ''}.
              Please check the amount, bill number and date.
            </p>
          )}

          {aiProblem && (
            <p className="bill-attach-warn">
              The AI reader could not be used ({aiProblem}). The normal reader
              result is shown. Please check the amount.
            </p>
          )}

          {details.amount > 0 ? (
            filledAmount === details.amount ? (
              <p className="bill-attach-good">
                ✓ Amount read from the bill: {formatCurrency(details.amount)}
                {details.confident ? '' : ' (not sure)'}. It is filled in
                below. Please check it and change it if needed.
              </p>
            ) : (
              <p className="bill-attach-status">
                ℹ Amount found in the bill: {formatCurrency(details.amount)}
                {details.confident ? '' : ' (not sure)'}. The amount you
                entered was not changed.{' '}
                <button
                  type="button"
                  className="bill-attach-chip"
                  onClick={() =>
                    onPickAmount && onPickAmount(String(details.amount))
                  }
                >
                  Use {formatCurrency(details.amount)}
                </button>
              </p>
            )
          ) : (
            <p className="bill-attach-warn">
              Could not find the amount in this bill. Please enter it
              yourself.
            </p>
          )}

          {details.confidence > 0 && details.confidence < 60 && (
            <p className="bill-attach-warn">
              ⚠ This picture was hard to read (it may be blurry, dark or
              handwritten). Please check the amount carefully.
            </p>
          )}

          {details.candidates.length > 0 && (
            <div className="bill-attach-others">
              <span>Other amounts found:</span>

              {details.candidates.map((value) => (
                <button
                  type="button"
                  key={value}
                  className="bill-attach-chip"
                  onClick={() => onPickAmount && onPickAmount(String(value))}
                >
                  {formatCurrency(value)}
                </button>
              ))}
            </div>
          )}

          {(details.billNumber || details.date || details.language) && (
            <small className="bill-attach-hint">
              Found in the bill:
              {details.language ? ` Language ${details.language}` : ''}
              {details.language && (details.billNumber || details.date)
                ? ' •'
                : ''}
              {details.billNumber ? ` Bill no. ${details.billNumber}` : ''}
              {details.billNumber && details.date ? ' •' : ''}
              {details.date
                ? ` Date ${formatDisplayDate(details.date)}`
                : ''}
            </small>
          )}

          {similar && (
            <p className="bill-attach-warn">
              ℹ This looks like another copy of "{similar.existingTitle}"
              (same {similar.reason}). It will be saved as a new version:
              "{similar.title}".
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export default BillAttach;