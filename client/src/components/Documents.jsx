import React, { useMemo, useRef, useState } from 'react';
import { Thumbnail, PreviewModal, downloadStoredFile } from './FilePreview';
import { saveFile, deleteFile } from '../utils/fileStore';
import {
  DOCUMENT_CATEGORIES,
  checkFile,
  formatSize,
  getFileType,
  getFileFingerprint,
  findExactDuplicate,
  newId,
} from '../utils/fileHelpers';
import { formatDisplayDate, getTodayISO } from '../utils/dateUtils';

// Link types saved in doc.link.type
const LINK_EXPENSE = 'expense';
const LINK_LOAN = 'loan';

const formatCurrency = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

const styles = `
.docsx-page { display:flex; flex-direction:column; gap:18px; color:#e5e7eb; }
.docsx-head { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap; }
.docsx-head h2 { margin:0 0 4px; font-size:24px; color:#fff; }
.docsx-head p { margin:0; color:#9ca3af; font-size:14px; }
.docsx-btn { background:#8b5cf6; color:#fff; border:none; border-radius:10px; padding:10px 16px; font-size:14px; font-weight:600; cursor:pointer; }
.docsx-btn:disabled { opacity:.5; cursor:not-allowed; }
.docsx-btn-ghost { background:rgba(255,255,255,0.08); color:#e5e7eb; }
.docsx-panel { background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); border-radius:16px; padding:18px; }
.docsx-form { display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:14px; }
.docsx-field { display:flex; flex-direction:column; gap:6px; }
.docsx-field label { font-size:13px; color:#9ca3af; }
.docsx-field input, .docsx-field select, .docsx-field textarea, .docsx-filters input, .docsx-filters select {
  background:#111827; color:#fff; border:1px solid rgba(255,255,255,0.15); border-radius:10px; padding:10px 12px; font-size:14px; font-family:inherit;
}
.docsx-field-wide { grid-column:1 / -1; }
.docsx-pick-row { display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
.docsx-pick { display:inline-flex; align-items:center; gap:8px; cursor:pointer; background:#111827; color:#fff; border:1px dashed rgba(255,255,255,0.35); border-radius:10px; padding:10px 16px; font-size:14px; font-weight:600; }
.docsx-pick:hover { border-color:#8b5cf6; }
.docsx-file-name { color:#9ca3af; font-size:14px; word-break:break-all; }
.docsx-remove { background:rgba(248,113,113,0.15); color:#f87171; border:none; border-radius:8px; padding:6px 10px; font-size:13px; cursor:pointer; }
.docsx-error { color:#f87171; font-size:14px; margin:10px 0 0; }
.docsx-note { color:#9ca3af; font-size:13px; }
.docsx-actions { display:flex; gap:10px; margin-top:14px; flex-wrap:wrap; }
.docsx-filters { display:flex; gap:10px; flex-wrap:wrap; }
.docsx-filters input { flex:1; min-width:200px; }
.docsx-list { display:grid; grid-template-columns:repeat(auto-fill,minmax(300px,1fr)); gap:14px; }
.docsx-card { background:rgba(255,255,255,0.05); border:1px solid rgba(255,255,255,0.1); border-radius:16px; padding:14px; display:flex; gap:12px; }
.docsx-card-body { flex:1; min-width:0; display:flex; flex-direction:column; gap:4px; }
.docsx-card-body strong { color:#fff; word-break:break-word; }
.docsx-card-body small { color:#9ca3af; }
.docsx-tag { display:inline-block; background:rgba(139,92,246,0.2); color:#c4b5fd; border-radius:999px; padding:2px 10px; font-size:12px; width:fit-content; }
.docsx-link { color:#38bdf8; font-size:12px; }
.docsx-card-actions { display:flex; gap:8px; margin-top:8px; flex-wrap:wrap; }
.docsx-card-actions button { background:rgba(255,255,255,0.08); color:#e5e7eb; border:none; border-radius:8px; padding:6px 10px; font-size:13px; cursor:pointer; }
.docsx-card-actions .docsx-del { background:rgba(248,113,113,0.15); color:#f87171; }
.docsx-empty { text-align:center; padding:40px 12px; color:#9ca3af; }
.docsx-empty span { font-size:36px; display:block; margin-bottom:8px; }
`;

function Documents({
  documents = [],
  setDocuments = () => {},
  expenses = [],
  loans = [],
}) {
  // Always work with safe arrays (never crash on bad data)
  const docList = useMemo(
    () => (Array.isArray(documents) ? documents.filter(Boolean) : []),
    [documents]
  );
  const expenseList = Array.isArray(expenses) ? expenses.filter(Boolean) : [];
  const loanList = Array.isArray(loans) ? loans.filter(Boolean) : [];

  // List controls
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [previewDoc, setPreviewDoc] = useState(null);

  // Upload form
  const [showForm, setShowForm] = useState(false);
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(DOCUMENT_CATEGORIES[0]);
  const [docDate, setDocDate] = useState(getTodayISO());
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [linkType, setLinkType] = useState('none'); // none | expense | loan
  const [linkId, setLinkId] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [inputKey, setInputKey] = useState(0);

  const savingRef = useRef(false);

  const resetForm = () => {
    setFile(null);
    setTitle('');
    setCategory(DOCUMENT_CATEGORIES[0]);
    setDocDate(getTodayISO());
    setAmount('');
    setNotes('');
    setLinkType('none');
    setLinkId('');
    setError('');
    setInputKey((key) => key + 1);
  };

  const closeForm = () => {
    resetForm();
    setShowForm(false);
  };

  const removeChosenFile = () => {
    setFile(null);
    setError('');
    setInputKey((key) => key + 1);
  };

  const handleFileChosen = (event) => {
    const chosen = event.target.files && event.target.files[0];

    if (!chosen) return;

    const problem = checkFile(chosen);

    if (problem) {
      setFile(null);
      setError(problem);
      setInputKey((key) => key + 1);
      return;
    }

    setError('');
    setFile(chosen);

    // Use the file name as the title when the title is empty
    if (!title.trim()) {
      setTitle((chosen.name || '').replace(/\.[^.]+$/, ''));
    }
  };

  const handleLinkTypeChange = (value) => {
    setLinkType(value);
    setLinkId('');
  };

  const handleSave = async () => {
    if (savingRef.current) return;

    if (!file) {
      setError('Please choose a file (PDF, JPG or PNG).');
      return;
    }

    if (!title.trim()) {
      setError('Please enter a title for the document.');
      return;
    }

    if (amount !== '' && (Number.isNaN(Number(amount)) || Number(amount) < 0)) {
      setError('Please enter a valid amount, or leave it empty.');
      return;
    }

    if (linkType !== 'none' && !linkId) {
      setError(
        `Please choose the ${linkType === 'expense' ? 'expense' : 'loan'} to link, or select "No link".`
      );
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setError('');

    try {
      // Same file (even renamed) is not allowed twice
      let hash = '';

      try {
        hash = await getFileFingerprint(file);
      } catch (hashError) {
        hash = '';
      }

      const duplicate = hash ? findExactDuplicate(hash, docList) : null;

      if (duplicate) {
        setError(
          `Unable to upload: this file is already saved as "${duplicate.title}".`
        );
        return;
      }

      const documentId = newId();

      // The file goes to IndexedDB, only the details go to localStorage
      await saveFile(documentId, file);

      // Keep the original id type (expense ids are numbers) so links match everywhere
      const linkSource = linkType === 'expense' ? expenseList : loanList;
      const linkedItem = linkSource.find(
        (item) => String(item.id) === String(linkId)
      );

      const record = {
        id: documentId,
        title: title.trim(),
        category,
        date: docDate || getTodayISO(),
        amount: amount === '' ? 0 : Number(amount),
        notes: notes.trim(),
        fileName: file.name || title.trim(),
        fileType: getFileType(file) || file.type || '',
        fileSize: file.size || 0,
        uploadedAt: getTodayISO(),
        link:
          linkType === 'none'
            ? null
            : {
                type: linkType === 'expense' ? LINK_EXPENSE : LINK_LOAN,
                id: linkedItem ? linkedItem.id : linkId,
              },
        hash,
        billNumber: '',
        billDate: '',
        billAmount: 0,
        language: '',
        vendor: '',
        extractedText: '',
        versionOf: null,
      };

      setDocuments((prev) => [record, ...(Array.isArray(prev) ? prev : [])]);
      closeForm();
    } catch (saveError) {
      setError(
        'The file could not be stored. Your browser storage may be full or blocked.'
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleDownload = async (doc) => {
    const problem = await downloadStoredFile(doc);

    if (problem) alert(problem);
  };

  const handleDelete = async (doc) => {
    if (!window.confirm(`Delete "${doc.title}"? This cannot be undone.`)) {
      return;
    }

    try {
      await deleteFile(doc.id);
    } catch (deleteError) {
      // The file may already be missing. The details are still removed below.
    }

    setDocuments((prev) =>
      (Array.isArray(prev) ? prev : []).filter((item) => item.id !== doc.id)
    );

    if (previewDoc && previewDoc.id === doc.id) setPreviewDoc(null);
  };

  // Text shown for the expense / loan a document is linked to
  const linkLabel = (doc) => {
    const link = doc && doc.link;

    if (!link || !link.type) return '';

    if (link.type === LINK_EXPENSE) {
      const expense = expenseList.find((item) => String(item.id) === String(link.id));

      return expense
        ? `🧾 Expense: ${expense.description || 'Expense'} (${formatCurrency(expense.amount)})`
        : '🧾 Linked expense (deleted)';
    }

    if (link.type === LINK_LOAN) {
      const loan = loanList.find((item) => String(item.id) === String(link.id));

      return loan
        ? `🤝 Loan: ${loan.person || 'Person'} (${formatCurrency(loan.amount)})`
        : '🤝 Linked loan (deleted)';
    }

    return '';
  };

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();

    return docList.filter((doc) => {
      if (categoryFilter !== 'All' && doc.category !== categoryFilter) {
        return false;
      }

      if (!term) return true;

      return [doc.title, doc.fileName, doc.category, doc.notes, doc.vendor, doc.extractedText]
        .filter(Boolean)
        .some((text) => String(text).toLowerCase().includes(term));
    });
  }, [docList, search, categoryFilter]);

  return (
    <div className="docsx-page">
      <style>{styles}</style>

      <div className="docsx-head">
        <div>
          <h2>Documents</h2>
          <p>
            Keep your bills, receipts and important papers in one place.
            {' '}({docList.length} saved)
          </p>
        </div>

        {!showForm && (
          <button className="docsx-btn" onClick={() => setShowForm(true)}>
            + Upload Document
          </button>
        )}
      </div>

      {showForm && (
        <div className="docsx-panel">
          <div className="docsx-form">
            <div className="docsx-field docsx-field-wide">
              <label>File (PDF, JPG or PNG, max 50 MB)</label>

              <div className="docsx-pick-row">
                {/* Only this button opens the file window. The file name is plain text. */}
                <label className="docsx-pick">
                  📁 {file ? 'Change File' : 'Choose File'}
                  <input
                    key={inputKey}
                    type="file"
                    style={{ display: 'none' }}
                    accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                    onChange={handleFileChosen}
                  />
                </label>

                <span className="docsx-file-name">
                  {file
                    ? `📎 ${file.name} (${formatSize(file.size)})`
                    : 'No file chosen'}
                </span>

                {file && (
                  <button
                    type="button"
                    className="docsx-remove"
                    onClick={removeChosenFile}
                  >
                    ✕ Remove
                  </button>
                )}
              </div>
            </div>

            <div className="docsx-field">
              <label>Title</label>
              <input
                type="text"
                placeholder="e.g. House rent receipt"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="docsx-field">
              <label>Category</label>
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                {DOCUMENT_CATEGORIES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>

            <div className="docsx-field">
              <label>Document date</label>
              <input
                type="date"
                value={docDate}
                onChange={(e) => setDocDate(e.target.value)}
              />
            </div>

            <div className="docsx-field">
              <label>Amount (₹, optional)</label>
              <input
                type="number"
                min="0"
                placeholder="Leave empty if not needed"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>

            <div className="docsx-field">
              <label>Link to</label>
              <select
                value={linkType}
                onChange={(e) => handleLinkTypeChange(e.target.value)}
              >
                <option value="none">No link</option>
                <option value="expense">An expense</option>
                <option value="loan">A borrow / lend record</option>
              </select>
            </div>

            {linkType === 'expense' && (
              <div className="docsx-field">
                <label>Choose expense</label>
                <select value={linkId} onChange={(e) => setLinkId(e.target.value)}>
                  <option value="">-- Select --</option>
                  {expenseList
                    .slice()
                    .reverse()
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.description || 'Expense'} • {formatCurrency(item.amount)} •{' '}
                        {formatDisplayDate(item.date)}
                      </option>
                    ))}
                </select>
                {expenseList.length === 0 && (
                  <span className="docsx-note">No expenses saved yet.</span>
                )}
              </div>
            )}

            {linkType === 'loan' && (
              <div className="docsx-field">
                <label>Choose record</label>
                <select value={linkId} onChange={(e) => setLinkId(e.target.value)}>
                  <option value="">-- Select --</option>
                  {loanList.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.person || 'Person'} • {formatCurrency(item.amount)} •{' '}
                      {item.type === 'borrowed' ? 'Borrowed' : 'Lent'}
                    </option>
                  ))}
                </select>
                {loanList.length === 0 && (
                  <span className="docsx-note">No borrow / lend records yet.</span>
                )}
              </div>
            )}

            <div className="docsx-field docsx-field-wide">
              <label>Notes (optional)</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </div>

          {error && <p className="docsx-error">{error}</p>}

          <div className="docsx-actions">
            <button className="docsx-btn" onClick={handleSave} disabled={saving}>
              {saving ? 'Saving...' : '✓ Save Document'}
            </button>
            <button
              className="docsx-btn docsx-btn-ghost"
              onClick={closeForm}
              disabled={saving}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="docsx-filters">
        <input
          type="text"
          placeholder="🔍 Search documents..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
        >
          <option value="All">All Categories</option>
          {DOCUMENT_CATEGORIES.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="docsx-empty">
          <span>📁</span>
          <p>
            {docList.length === 0
              ? 'No documents yet. Upload your first one!'
              : 'No documents match your search or filter.'}
          </p>
        </div>
      ) : (
        <div className="docsx-list">
          {filtered.map((doc) => {
            // fileType can be missing in very old records, so give it a safe value
            const safeDoc = { ...doc, fileType: doc.fileType || '' };
            const label = linkLabel(doc);

            return (
              <div className="docsx-card" key={doc.id}>
                <Thumbnail doc={safeDoc} />

                <div className="docsx-card-body">
                  <strong>{doc.title || 'Untitled'}</strong>
                  <span className="docsx-tag">{doc.category || 'Other documents'}</span>

                  <small>
                    {doc.date ? formatDisplayDate(doc.date) : '-'}
                    {Number(doc.amount) > 0 ? ` • ${formatCurrency(doc.amount)}` : ''}
                    {doc.fileSize ? ` • ${formatSize(doc.fileSize)}` : ''}
                  </small>

                  {label && <span className="docsx-link">{label}</span>}
                  {doc.notes && <small>📝 {doc.notes}</small>}

                  <div className="docsx-card-actions">
                    <button onClick={() => setPreviewDoc(safeDoc)}>👁 Preview</button>
                    <button onClick={() => handleDownload(doc)}>⬇ Download</button>
                    <button className="docsx-del" onClick={() => handleDelete(doc)}>
                      🗑 Delete
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {previewDoc && (
        <PreviewModal
          doc={previewDoc}
          onClose={() => setPreviewDoc(null)}
          onDownload={handleDownload}
        />
      )}
    </div>
  );
}

export default Documents;