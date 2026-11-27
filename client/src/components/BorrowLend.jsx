import React, { useEffect, useMemo, useState } from 'react';
import DatePicker, { isFutureDate } from './DatePicker';
import BillAttach from './BillAttach';
import { PreviewModal, downloadStoredFile } from './FilePreview';
import { saveFile } from '../utils/fileStore';
import { useTrashSync } from '../utils/trashSync';
import {
  getFileType,
  newId as newDocId,
  findExactDuplicate,
  planBillVersion,
} from '../utils/fileHelpers';
import {
  parseExpenseDate,
  formatDisplayDate,
  getTodayISO,
} from '../utils/dateUtils';

// A loan is "due soon" when its due date is within this many days
const DUE_SOON_DAYS = 7;

const formatCurrency = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(value);

const newId = () =>
  `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

const toISO = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;

const startOfToday = () => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
};

const daysBetween = (from, to) =>
  Math.round((to.getTime() - from.getTime()) / 86400000);

const round2 = (value) => Math.round(value * 100) / 100;

// ---------- Interest (simple interest, fixed from loan date to due date) ----------
// Interest = Principal x Rate% x Time
//   per year  -> Time = days / 365
//   per month -> Time = days / 30
const getInterestInfo = (record) => {
  const principal = Number(record.amount || 0);
  const rate = Number(record.rate || 0);
  const start = parseExpenseDate(record.date);
  const end = parseExpenseDate(record.dueDate);

  if (
    record.interestType !== 'simple' ||
    !rate ||
    !start ||
    !end ||
    end <= start
  ) {
    return { interest: 0, days: 0, divisor: 365 };
  }

  const days = daysBetween(start, end);
  const divisor = record.ratePeriod === 'month' ? 30 : 365;

  return {
    interest: round2((principal * rate * (days / divisor)) / 100),
    days,
    divisor,
  };
};

// ---------- Everything we show for one record ----------
const getDetails = (record, today) => {
  const principal = Number(record.amount || 0);
  const { interest, days, divisor } = getInterestInfo(record);
  const total = round2(principal + interest);

  const repaid = round2(
    (record.repayments || []).reduce(
      (sum, item) => sum + Number(item.amount || 0),
      0
    )
  );

  const remaining = round2(total - repaid);
  const due = parseExpenseDate(record.dueDate);
  const dueInDays = due ? daysBetween(today, due) : null;

  let status = 'pending';

  if (remaining <= 0.005) {
    status = 'completed';
  } else if (dueInDays !== null && dueInDays < 0) {
    status = 'overdue';
  } else if (dueInDays !== null && dueInDays <= DUE_SOON_DAYS) {
    status = 'due-soon';
  }

  return {
    principal,
    interest,
    days,
    divisor,
    total,
    repaid,
    remaining: Math.max(remaining, 0),
    dueInDays,
    status,
  };
};

const STATUS_LABEL = {
  pending: 'Pending',
  'due-soon': 'Due soon',
  overdue: 'Overdue',
  completed: 'Completed',
};

const STATUS_RANK = { overdue: 0, 'due-soon': 1, pending: 2, completed: 3 };

// Deleted records are kept here, so they can be restored
const TRASH_KEY = 'borrowLendTrash';
const TRASH_DAYS = 30;

const REP_TRASH_KEY = 'borrowLendRepTrash';

// Reads a trash list from localStorage (only entries newer than TRASH_DAYS)
const loadTrash = (key = TRASH_KEY, field = 'record') => {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]');
    const oldest = Date.now() - TRASH_DAYS * 86400000;

    return Array.isArray(saved)
      ? saved.filter(
          (entry) => entry && entry[field] && entry.deletedAt > oldest
        )
      : [];
  } catch (error) {
    return [];
  }
};

// documents + setDocuments: proofs (agreement photo, UPI screenshot, receipt)
// are saved in Documents and linked to the record: link { type: 'loan', id }
function BorrowLend({
  records = [],
  setRecords,
  documents = [],
  setDocuments = () => {},
}) {
  const today = startOfToday();

  // ---------- Loan form ----------
  const defaultDue = (() => {
    const date = new Date();
    date.setDate(date.getDate() + 30);
    return toISO(date);
  })();

  const [type, setType] = useState('borrowed');
  const [person, setPerson] = useState('');
  const [amount, setAmount] = useState('');
  const [loanDate, setLoanDate] = useState(getTodayISO());
  const [hasDue, setHasDue] = useState(false);
  const [dueDate, setDueDate] = useState(defaultDue);
  const [interestType, setInterestType] = useState('none');
  const [rate, setRate] = useState('');
  const [ratePeriod, setRatePeriod] = useState('year');
  const [description, setDescription] = useState('');
  const [editId, setEditId] = useState(null);
  const [formError, setFormError] = useState('');
  const [formMessage, setFormMessage] = useState('');

  const isEditing = editId !== null;

  // ---------- Proof (bill) chosen in the loan form ----------
  const [billPayload, setBillPayload] = useState(null);
  const [billKey, setBillKey] = useState(0);
  const [saving, setSaving] = useState(false);

  // ---------- Proof added later from a record ----------
  const [proofPayload, setProofPayload] = useState(null);
  const [proofKey, setProofKey] = useState(0);
  const [proofAmount, setProofAmount] = useState('');

  // ---------- Proof chosen in the Add Repayment panel ----------
  const [repProofPayload, setRepProofPayload] = useState(null);
  const [repProofKey, setRepProofKey] = useState(0);

  // ---------- Proof shown in the preview window ----------
  const [previewDoc, setPreviewDoc] = useState(null);

  // ---------- Recently deleted records (can be restored) ----------
  const [trash, setTrash] = useState(() => loadTrash());

  // Deleted payments (repayments) of a record, can be restored too
  const [repTrash, setRepTrash] = useState(() =>
    loadTrash(REP_TRASH_KEY, 'repayment')
  );

    // Server sync for the two trash lists (does nothing for a local account or when the server is off)
  useTrashSync(TRASH_KEY, 'record', trash, setTrash);
  useTrashSync(REP_TRASH_KEY, 'repayment', repTrash, setRepTrash);

  useEffect(() => {
    try {
      localStorage.setItem(REP_TRASH_KEY, JSON.stringify(repTrash));
    } catch (error) {
      // storage full or blocked: restoring will not work after a refresh
    }
  }, [repTrash]);

  useEffect(() => {
    try {
      localStorage.setItem(TRASH_KEY, JSON.stringify(trash));
    } catch (error) {
      // storage full or blocked: restoring will not work after a refresh
    }
  }, [trash]);

  // ---------- Filters ----------
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');

  // ---------- Repayment panel ----------
  const [panel, setPanel] = useState(null); // { recordId, mode }
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState(getTodayISO());
  const [txNote, setTxNote] = useState('');
  const [panelError, setPanelError] = useState('');
  const [recordMessage, setRecordMessage] = useState(null); // { recordId, text }

  // ---------- Editing a repayment ----------
  const [editRep, setEditRep] = useState(null); // { recordId, id }
  const [editAmount, setEditAmount] = useState('');
  const [editDate, setEditDate] = useState(getTodayISO());
  const [editNote, setEditNote] = useState('');
  const [editError, setEditError] = useState('');

  // ---------- Proofs of one record ----------
  // Proofs of the whole record (not tied to one repayment)
  const docsFor = (recordId) =>
    documents
      .filter(
        (item) =>
          item.link &&
          item.link.type === 'loan' &&
          item.link.id === recordId &&
          !item.link.repaymentId
      )
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));

  // Proofs of one repayment (received / returned proofs)
  const docsForRepayment = (recordId, repaymentId) =>
    documents
      .filter(
        (item) =>
          item.link &&
          item.link.type === 'loan' &&
          item.link.id === recordId &&
          item.link.repaymentId === repaymentId
      )
      .sort((a, b) => String(a.id).localeCompare(String(b.id)));

  const downloadProof = async (doc) => {
    const problem = await downloadStoredFile(doc);

    if (problem) alert(problem);
  };

  // Checks a chosen proof before saving.
  // Returns { error } or { cancelled } or { title, versionOf }
  const checkProof = (payload, baseTitle) => {
    const duplicate = payload.hash
      ? findExactDuplicate(payload.hash, documents)
      : null;

    if (duplicate) {
      return {
        error: `Unable to upload: this file is already saved as "${duplicate.title}".`,
      };
    }

    if (payload.similar) {
      const plan = planBillVersion(payload.similar, documents);

      if (
        !window.confirm(
          `A bill with the same ${plan.reason} is already saved ("${payload.similar.doc.title}"). Save this one as "${plan.title}"?`
        )
      ) {
        return { cancelled: true };
      }

      return { title: plan.title, versionOf: plan.versionOf };
    }

    return { title: baseTitle, versionOf: null };
  };

  // Saves the file (IndexedDB) and its details (Documents), linked to the record
  // extra (optional): { repaymentId, notes } for a proof of one repayment
  const storeProof = async (
    payload,
    record,
    check,
    proofAmountValue,
    extra = {}
  ) => {
    const id = newDocId();

    await saveFile(id, payload.file);

    const read = payload.details;

    setDocuments((prev) => [
      {
        id,
        title: check.title,
        category: 'Loan Agreements',
        date: record.date,
        amount: proofAmountValue || 0,
        notes:
          extra.notes ||
          (record.type === 'borrowed'
            ? `Borrowed from ${record.person}`
            : `Lent to ${record.person}`),
        fileName: payload.file.name,
        fileType: getFileType(payload.file),
        fileSize: payload.file.size,
        uploadedAt: getTodayISO(),
        link: extra.repaymentId
          ? { type: 'loan', id: record.id, repaymentId: extra.repaymentId }
          : { type: 'loan', id: record.id },
        hash: payload.hash,
        billNumber: read ? read.billNumber : '',
        billDate: read ? read.date : '',
        billAmount: read ? read.amount : 0,
        language: read ? read.language || '' : '',
        vendor: read ? read.vendor || '' : '',
        extractedText: (payload.text || '').trim().slice(0, 4000),
        versionOf: check.versionOf,
      },
      ...prev,
    ]);
  };

  // ---------- Live interest preview for the form ----------
  const preview = useMemo(() => {
    const principal = Number(amount);

    if (interestType !== 'simple' || !principal || principal <= 0) return null;

    if (!hasDue || !Number(rate)) {
      return { ready: false };
    }

    const info = getInterestInfo({
      amount: principal,
      rate,
      ratePeriod,
      interestType,
      date: loanDate,
      dueDate,
    });

    if (!info.days) return { ready: false };

    return {
      ready: true,
      principal,
      ...info,
      total: round2(principal + info.interest),
    };
  }, [amount, interestType, hasDue, rate, ratePeriod, loanDate, dueDate]);

  // ---------- Details for every record ----------
  const detailed = useMemo(
    () =>
      records.map((record) => ({
        record,
        details: getDetails(record, startOfToday()),
      })),
    [records]
  );

  // ---------- Summary ----------
  const summary = useMemo(() => {
    let owe = 0;
    let oweCount = 0;
    let receive = 0;
    let receiveCount = 0;
    let overdueCount = 0;
    let overdueAmount = 0;

    detailed.forEach(({ record, details }) => {
      if (details.status === 'completed') return;

      if (record.type === 'borrowed') {
        owe += details.remaining;
        oweCount += 1;
      } else {
        receive += details.remaining;
        receiveCount += 1;
      }

      if (details.status === 'overdue') {
        overdueCount += 1;
        overdueAmount += details.remaining;
      }
    });

    return {
      owe,
      oweCount,
      receive,
      receiveCount,
      overdueCount,
      overdueAmount,
    };
  }, [detailed]);

  // ---------- Due reminders (overdue and due soon) ----------
  const reminders = useMemo(
    () =>
      detailed
        .filter(
          ({ details }) =>
            details.status === 'overdue' || details.status === 'due-soon'
        )
        .sort(
          (a, b) =>
            (a.details.dueInDays ?? 0) - (b.details.dueInDays ?? 0)
        ),
    [detailed]
  );

  // ---------- Filtered list ----------
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();

    return detailed
      .filter(({ record, details }) => {
        if (typeFilter !== 'all' && record.type !== typeFilter) return false;

        if (statusFilter === 'active') {
          if (details.status === 'completed' || details.status === 'overdue') {
            return false;
          }
        } else if (statusFilter !== 'all' && details.status !== statusFilter) {
          return false;
        }

        if (term && !(record.person || '').toLowerCase().includes(term)) {
          return false;
        }

        return true;
      })
      .sort((a, b) => {
        const rank = STATUS_RANK[a.details.status] - STATUS_RANK[b.details.status];

        if (rank !== 0) return rank;

        const aDue = a.details.dueInDays ?? Infinity;
        const bDue = b.details.dueInDays ?? Infinity;

        if (aDue !== bDue) return aDue - bDue;

        return String(b.record.id).localeCompare(String(a.record.id));
      });
  }, [detailed, typeFilter, statusFilter, search]);

  // ---------- Loan form handlers ----------
  const resetForm = () => {
    setType('borrowed');
    setPerson('');
    setAmount('');
    setLoanDate(getTodayISO());
    setHasDue(false);
    setDueDate(defaultDue);
    setInterestType('none');
    setRate('');
    setRatePeriod('year');
    setDescription('');
    setEditId(null);
    setFormError('');
    setBillPayload(null);
    setBillKey((key) => key + 1);
  };

  const saveRecord = async () => {
    const principal = Number(amount);
    const rateNumber = Number(rate || 0);

    setFormMessage('');

    if (!person.trim()) {
      setFormError("Please enter the person's name.");
      return;
    }

    if (!principal || principal <= 0) {
      setFormError('Please enter an amount greater than 0.');
      return;
    }

    if (hasDue) {
      const start = parseExpenseDate(loanDate);
      const end = parseExpenseDate(dueDate);

      if (start && end && end < start) {
        setFormError('The due date cannot be before the loan date.');
        return;
      }
    }

    if (interestType === 'simple') {
      if (!rateNumber || rateNumber <= 0) {
        setFormError('Please enter the interest percentage.');
        return;
      }

      if (!hasDue) {
        setFormError(
          'Please set a due date. Simple interest is calculated from the loan date to the due date.'
        );
        return;
      }

      if (parseExpenseDate(dueDate) <= parseExpenseDate(loanDate)) {
        setFormError(
          'For simple interest the due date must be after the loan date.'
        );
        return;
      }
    }

    if (
      isFutureDate(loanDate) &&
      !window.confirm(
        `The loan date ${formatDisplayDate(loanDate)} is in the future. Do you want to save it anyway?`
      )
    ) {
      return;
    }

    const draft = {
      type,
      person: person.trim(),
      amount: principal,
      date: loanDate,
      dueDate: hasDue ? dueDate : '',
      description: description.trim(),
      interestType,
      rate: interestType === 'simple' ? rateNumber : 0,
      ratePeriod,
    };

    // The proof is checked BEFORE anything is saved
    const recordId = isEditing ? editId : newId();
    const proof = billPayload;
    let proofCheck = null;

    if (proof) {
      proofCheck = checkProof(proof, `${draft.person} - loan proof`);

      if (proofCheck.error) {
        setFormError(proofCheck.error);
        return;
      }

      if (proofCheck.cancelled) return;
    }

    if (isEditing) {
      const existing = records.find((item) => item.id === editId);
      const newTotal = getDetails(
        { ...existing, ...draft },
        startOfToday()
      ).total;
      const repaid = getDetails(existing, startOfToday()).repaid;

      if (newTotal + 0.005 < repaid) {
        setFormError(
          `The total ${formatCurrency(newTotal)} cannot be less than the ${formatCurrency(
            repaid
          )} already repaid.`
        );
        return;
      }

      setRecords((prev) =>
        prev.map((item) => (item.id === editId ? { ...item, ...draft } : item))
      );
    } else {
      setRecords((prev) => [
        ...prev,
        { id: recordId, ...draft, repayments: [], createdAt: getTodayISO() },
      ]);
    }

    const message = isEditing
      ? 'Record updated successfully.'
      : 'Record added successfully.';

    resetForm();

    if (!proof) {
      setFormMessage(message);
      return;
    }

    // Save the proof (file in IndexedDB, details in Documents)
    setSaving(true);

    try {
      await storeProof(
        proof,
        {
          id: recordId,
          person: draft.person,
          type: draft.type,
          date: draft.date,
        },
        proofCheck,
        0
      );

      setFormMessage(`${message} The proof was saved in Documents.`);
    } catch (error) {
      setFormError(
        'The record was saved, but the proof could not be stored. Your browser storage may be full or blocked.'
      );
    } finally {
      setSaving(false);
    }
  };

  const startEditRecord = (record) => {
    setEditId(record.id);
    setType(record.type);
    setPerson(record.person);
    setAmount(String(record.amount));
    setLoanDate(record.date);
    setHasDue(Boolean(record.dueDate));
    setDueDate(record.dueDate || defaultDue);
    setInterestType(record.interestType || 'none');
    setRate(record.rate ? String(record.rate) : '');
    setRatePeriod(record.ratePeriod || 'year');
    setDescription(record.description || '');
    setFormError('');
    setFormMessage('');
    setBillPayload(null);
    setBillKey((key) => key + 1);

    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const deleteRecord = (record) => {
    // Every proof of this record (the record's own and its payments')
    const linked = documents.filter(
      (item) =>
        item.link && item.link.type === 'loan' && item.link.id === record.id
    );

    if (
      !window.confirm(
        `Delete the record with ${record.person}? Its repayment history will also be deleted.${
          linked.length > 0
            ? ' The attached proofs will stay in Documents.'
            : ''
        } You can restore it from "Recently Deleted" for ${TRASH_DAYS} days.`
      )
    ) {
      return;
    }

    // Keep the record (and which proofs belonged to it) so it can be restored
    setTrash((prev) => [
      {
        record,
        proofLinks: linked.map((item) => ({
          docId: item.id,
          repaymentId: item.link.repaymentId || null,
        })),
        deletedAt: Date.now(),
      },
      ...prev.filter((entry) => entry.record.id !== record.id),
    ]);

    setRecords((prev) => prev.filter((item) => item.id !== record.id));

    // Proofs stay in Documents, but are no longer linked to this record
    setDocuments((prev) =>
      prev.map((item) =>
        item.link && item.link.type === 'loan' && item.link.id === record.id
          ? { ...item, link: null }
          : item
      )
    );

    if (editId === record.id) resetForm();
    if (panel?.recordId === record.id) setPanel(null);

    setFormMessage(
      `Record deleted. You can restore it from "Recently Deleted" below.`
    );
  };

  // Brings back a deleted record with its repayments, and links its proofs again
  const restoreRecord = (entry) => {
    if (records.some((item) => item.id === entry.record.id)) {
      setTrash((prev) =>
        prev.filter((item) => item.record.id !== entry.record.id)
      );
      return;
    }

    setRecords((prev) => [...prev, entry.record]);

    // Only proofs that still exist in Documents and are not linked elsewhere
    setDocuments((prev) =>
      prev.map((item) => {
        const found = (entry.proofLinks || []).find(
          (proof) => proof.docId === item.id
        );

        if (!found || item.link) return item;

        return {
          ...item,
          link: found.repaymentId
            ? {
                type: 'loan',
                id: entry.record.id,
                repaymentId: found.repaymentId,
              }
            : { type: 'loan', id: entry.record.id },
        };
      })
    );

    setTrash((prev) =>
      prev.filter((item) => item.record.id !== entry.record.id)
    );

    setFormMessage(`The record with ${entry.record.person} was restored.`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const deleteForever = (entry) => {
    if (
      !window.confirm(
        `Delete the record with ${entry.record.person} forever? It cannot be restored after this. Its proofs stay in Documents.`
      )
    ) {
      return;
    }

    setTrash((prev) =>
      prev.filter((item) => item.record.id !== entry.record.id)
    );

    // Its deleted payments cannot be restored any more either
    setRepTrash((prev) =>
      prev.filter((item) => item.recordId !== entry.record.id)
    );
  };

  // ---------- Repayment handlers ----------
  const openPanel = (recordId, mode) => {
    if (panel?.recordId === recordId && panel.mode === mode) {
      setPanel(null);
      return;
    }

    setPanel({ recordId, mode });
    setEditRep(null);
    setTxAmount('');
    setTxDate(getTodayISO());
    setTxNote('');
    setPanelError('');
    setRecordMessage(null);
    setProofPayload(null);
    setProofKey((key) => key + 1);
    setProofAmount('');
    setRepProofPayload(null);
    setRepProofKey((key) => key + 1);
  };

  // Saves a proof chosen in the "Add Proof" panel of a record
  const saveProofFromPanel = async (record) => {
    if (!proofPayload) {
      setPanelError('Please choose a file first.');
      return;
    }

    const amountValue = proofAmount === '' ? 0 : Number(proofAmount);

    if (Number.isNaN(amountValue) || amountValue < 0) {
      setPanelError('Amount cannot be negative.');
      return;
    }

    const check = checkProof(proofPayload, `${record.person} - loan proof`);

    if (check.error) {
      setPanelError(check.error);
      return;
    }

    if (check.cancelled) return;

    setSaving(true);
    setPanelError('');

    try {
      await storeProof(
        proofPayload,
        {
          id: record.id,
          person: record.person,
          type: record.type,
          date: getTodayISO(),
        },
        check,
        amountValue
      );

      setRecordMessage({
        recordId: record.id,
        text: 'Proof saved. You can also see it in Documents.',
      });
      setPanel(null);
    } catch (error) {
      setPanelError(
        'The proof could not be saved. Your browser storage may be full or blocked.'
      );
    } finally {
      setSaving(false);
    }
  };

  const addRepayment = async (record, details) => {
    const value = Number(txAmount);

    if (!value || value <= 0) {
      setPanelError('Please enter an amount greater than 0.');
      return;
    }

    if (value > details.remaining + 0.005) {
      setPanelError(
        `The amount cannot be more than the remaining balance of ${formatCurrency(
          details.remaining
        )}.`
      );
      return;
    }

    if (
      isFutureDate(txDate) &&
      !window.confirm(
        `The date ${formatDisplayDate(txDate)} is in the future. Do you want to save it anyway?`
      )
    ) {
      return;
    }

    // The proof is checked BEFORE the payment is saved
    const repaymentId = newId();
    const proof = repProofPayload;
    const proofLabel =
      record.type === 'borrowed' ? 'repayment proof' : 'payment received proof';
    let proofCheck = null;

    if (proof) {
      proofCheck = checkProof(proof, `${record.person} - ${proofLabel}`);

      if (proofCheck.error) {
        setPanelError(proofCheck.error);
        return;
      }

      if (proofCheck.cancelled) return;
    }

    setRecords((prev) =>
      prev.map((item) =>
        item.id === record.id
          ? {
              ...item,
              repayments: [
                ...(item.repayments || []),
                {
                  id: repaymentId,
                  amount: value,
                  date: txDate,
                  note: txNote.trim(),
                },
              ],
            }
          : item
      )
    );

    const left = round2(details.remaining - value);

    const text =
      left <= 0.005
        ? `${formatCurrency(value)} recorded. This loan is now fully settled.`
        : `${formatCurrency(value)} recorded. ${formatCurrency(left)} is still remaining.`;

    setPanel(null);

    if (!proof) {
      setRecordMessage({ recordId: record.id, text });
      return;
    }

    // Save the proof (file in IndexedDB, details in Documents)
    setSaving(true);

    try {
      await storeProof(
        proof,
        {
          id: record.id,
          person: record.person,
          type: record.type,
          date: txDate,
        },
        proofCheck,
        0,
        {
          repaymentId,
          notes:
            record.type === 'borrowed'
              ? `Repayment to ${record.person}`
              : `Payment received from ${record.person}`,
        }
      );

      setRecordMessage({
        recordId: record.id,
        text: `${text} The proof was saved in Documents.`,
      });
    } catch (error) {
      setRecordMessage({
        recordId: record.id,
        text: `${text} But the proof could not be stored. Your browser storage may be full or blocked.`,
      });
    } finally {
      setSaving(false);
    }
  };

  const startEditRepayment = (record, repayment) => {
    setEditRep({ recordId: record.id, id: repayment.id });
    setEditAmount(String(repayment.amount));
    setEditDate(repayment.date || getTodayISO());
    setEditNote(repayment.note || '');
    setEditError('');
    setRecordMessage(null);
  };

  const saveRepaymentEdit = (record, details, repayment) => {
    const value = Number(editAmount);

    if (!value || value <= 0) {
      setEditError('Please enter an amount greater than 0.');
      return;
    }

    // Total repaid after this change must not pass the total amount
    const otherRepaid = round2(details.repaid - Number(repayment.amount));

    if (otherRepaid + value > details.total + 0.005) {
      setEditError(
        `The total repaid cannot be more than ${formatCurrency(details.total)}.`
      );
      return;
    }

    if (
      isFutureDate(editDate) &&
      !window.confirm(
        `The date ${formatDisplayDate(editDate)} is in the future. Do you want to save it anyway?`
      )
    ) {
      return;
    }

    setRecords((prev) =>
      prev.map((item) =>
        item.id === record.id
          ? {
              ...item,
              repayments: (item.repayments || []).map((entry) =>
                entry.id === repayment.id
                  ? {
                      ...entry,
                      amount: value,
                      date: editDate,
                      note: editNote.trim(),
                    }
                  : entry
              ),
            }
          : item
      )
    );

    setRecordMessage({ recordId: record.id, text: 'Repayment updated.' });
    setEditRep(null);
  };

  const deleteRepayment = (record, repayment) => {
    const proofCount = docsForRepayment(record.id, repayment.id).length;

    if (
      !window.confirm(
        `Delete this repayment from the history?${
          proofCount > 0 ? ' Its proof will stay in Documents.' : ''
        }`
      )
    ) {
      return;
    }

    // Remember the payment (and its proofs) so it can be restored
    setRepTrash((prev) => [
      {
        recordId: record.id,
        repayment,
        proofIds: docsForRepayment(record.id, repayment.id).map(
          (item) => item.id
        ),
        deletedAt: Date.now(),
      },
      ...prev.filter((entry) => entry.repayment.id !== repayment.id),
    ]);

    // The proof stays in Documents (still linked to the loan, not to this payment)
    setDocuments((prev) =>
      prev.map((item) =>
        item.link &&
        item.link.type === 'loan' &&
        item.link.repaymentId === repayment.id
          ? { ...item, link: { type: 'loan', id: record.id } }
          : item
      )
    );

    setRecords((prev) =>
      prev.map((item) =>
        item.id === record.id
          ? {
              ...item,
              repayments: (item.repayments || []).filter(
                (entry) => entry.id !== repayment.id
              ),
            }
          : item
      )
    );

    setRecordMessage({
      recordId: record.id,
      text: 'Payment deleted. You can restore it from "Recently deleted payments" in the history.',
    });
  };

  // Payments deleted from one record
  const repTrashFor = (recordId) =>
    repTrash.filter((entry) => entry.recordId === recordId);

  // Brings a deleted payment back and links its proofs again
  const restoreRepayment = (record, details, entry) => {
    const value = Number(entry.repayment.amount || 0);

    if (value > details.remaining + 0.005) {
      window.alert(
        `This payment cannot be restored because the remaining balance is only ${formatCurrency(
          details.remaining
        )}. Edit or delete another payment first.`
      );
      return;
    }

    setRecords((prev) =>
      prev.map((item) =>
        item.id === record.id
          ? {
              ...item,
              repayments: [...(item.repayments || []), entry.repayment],
            }
          : item
      )
    );

    // Only proofs that are still in Documents and not used somewhere else
    setDocuments((prev) =>
      prev.map((item) => {
        if (!(entry.proofIds || []).includes(item.id)) return item;

        const link = item.link;

        if (link && !(link.type === 'loan' && link.id === record.id && !link.repaymentId)) {
          return item;
        }

        return {
          ...item,
          link: {
            type: 'loan',
            id: record.id,
            repaymentId: entry.repayment.id,
          },
        };
      })
    );

    setRepTrash((prev) =>
      prev.filter((item) => item.repayment.id !== entry.repayment.id)
    );

    setRecordMessage({ recordId: record.id, text: 'Payment restored.' });
  };

  const deletePaymentForever = (entry) => {
    if (
      !window.confirm(
        'Delete this payment forever? It cannot be restored after this. Its proofs stay in Documents.'
      )
    ) {
      return;
    }

    setRepTrash((prev) =>
      prev.filter((item) => item.repayment.id !== entry.repayment.id)
    );
  };

  const sortedRepayments = (record) =>
    [...(record.repayments || [])]
      .map((item, index) => ({ item, index }))
      .sort(
        (a, b) =>
          (parseExpenseDate(b.item.date)?.getTime() || 0) -
            (parseExpenseDate(a.item.date)?.getTime() || 0) || b.index - a.index
      )
      .map((entry) => entry.item);

  // ---------- Text helpers ----------
  const dueText = (record, details) => {
    if (!record.dueDate) return 'No due date';

    const label = formatDisplayDate(record.dueDate);

    if (details.status === 'completed') return `Due ${label}`;
    if (details.dueInDays === 0) return `Due today (${label})`;
    if (details.dueInDays > 0) {
      return `Due ${label} (in ${details.dueInDays} ${
        details.dueInDays === 1 ? 'day' : 'days'
      })`;
    }

    const late = Math.abs(details.dueInDays);
    return `Due ${label} (${late} ${late === 1 ? 'day' : 'days'} overdue)`;
  };

  const reminderText = (record, details) => {
    const amountText = formatCurrency(details.remaining);
    const when =
      details.dueInDays < 0
        ? `${Math.abs(details.dueInDays)} ${
            Math.abs(details.dueInDays) === 1 ? 'day' : 'days'
          } overdue`
        : details.dueInDays === 0
        ? 'due today'
        : `due in ${details.dueInDays} ${
            details.dueInDays === 1 ? 'day' : 'days'
          }`;

    return record.type === 'borrowed'
      ? `You need to repay ${record.person} ${amountText} (${when}, ${formatDisplayDate(
          record.dueDate
        )})`
      : `${record.person} should pay you ${amountText} (${when}, ${formatDisplayDate(
          record.dueDate
        )})`;
  };

  return (
    <div className="bl-page">
      <div className="bl-heading">
        <h2>Borrow & Lend</h2>
        <p>Keep track of money you borrowed and money you lent.</p>
      </div>

      {/* Summary cards */}
      <div className="bl-summary-grid">
        <div className="bl-card">
          <span>You Owe</span>
          <h3>{formatCurrency(summary.owe)}</h3>
          <p>
            {summary.oweCount} active {summary.oweCount === 1 ? 'loan' : 'loans'}
          </p>
        </div>

        <div className="bl-card">
          <span>You Will Receive</span>
          <h3>{formatCurrency(summary.receive)}</h3>
          <p>
            {summary.receiveCount} active{' '}
            {summary.receiveCount === 1 ? 'loan' : 'loans'}
          </p>
        </div>

        <div
          className={`bl-card ${
            summary.receive - summary.owe < 0 ? 'bl-card-negative' : ''
          }`}
        >
          <span>Net Position</span>
          <h3>{formatCurrency(summary.receive - summary.owe)}</h3>
          <p>
            {summary.receive - summary.owe >= 0
              ? 'Others owe you more'
              : 'You owe more'}
          </p>
        </div>

        <div
          className={`bl-card ${
            summary.overdueCount > 0 ? 'bl-card-negative' : ''
          }`}
        >
          <span>Overdue</span>
          <h3>{summary.overdueCount}</h3>
          <p>
            {summary.overdueCount > 0
              ? `${formatCurrency(summary.overdueAmount)} pending`
              : 'Nothing overdue'}
          </p>
        </div>
      </div>

      {/* Due reminders */}
      {reminders.length > 0 && (
        <div className="bl-reminders">
          <h3>Due Reminders</h3>

          {reminders.map(({ record, details }) => (
            <p
              key={record.id}
              className={`bl-reminder bl-reminder-${details.status}`}
            >
              {details.status === 'overdue' ? '⛔ ' : '⏰ '}
              {reminderText(record, details)}
            </p>
          ))}
        </div>
      )}

      {/* Add / edit form */}
      <div className="bl-section">
        <h3>{isEditing ? 'Update Record' : 'Add a Record'}</h3>
        <p>Record money you borrowed from someone or lent to someone.</p>

        <div className="bl-type-toggle">
          <button
            className={type === 'borrowed' ? 'bl-type-active' : ''}
            onClick={() => setType('borrowed')}
          >
            ↙ I Borrowed
          </button>

          <button
            className={type === 'lent' ? 'bl-type-active' : ''}
            onClick={() => setType('lent')}
          >
            ↗ I Lent
          </button>
        </div>

        <div className="bl-form-fields">
          <div className="bl-field">
            <label>
              {type === 'borrowed' ? 'Borrowed From' : 'Lent To'} (Name)
            </label>

            <input
              type="text"
              placeholder="e.g. Ravi"
              value={person}
              onChange={(e) => setPerson(e.target.value)}
            />
          </div>

          <div className="bl-field">
            <label>Amount (₹)</label>

            <input
              type="number"
              min="1"
              placeholder="e.g. 10000"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>

          <div className="bl-field">
            <label>Date</label>

            <DatePicker value={loanDate} onChange={setLoanDate} warnFuture />
          </div>

          <div className="bl-field">
            <label className="bl-check">
              <input
                type="checkbox"
                checked={hasDue}
                onChange={(e) => setHasDue(e.target.checked)}
              />
              Set a due date
            </label>

            {hasDue && <DatePicker value={dueDate} onChange={setDueDate} />}
          </div>

          <div className="bl-field">
            <label>Interest</label>

            <select
              value={interestType}
              onChange={(e) => setInterestType(e.target.value)}
            >
              <option value="none">No interest</option>
              <option value="simple">Simple interest</option>
            </select>
          </div>

          {interestType === 'simple' && (
            <div className="bl-field">
              <label>Interest Percentage</label>

              <div className="bl-rate-row">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="e.g. 12"
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                />

                <select
                  value={ratePeriod}
                  onChange={(e) => setRatePeriod(e.target.value)}
                >
                  <option value="year">% per year</option>
                  <option value="month">% per month</option>
                </select>
              </div>
            </div>
          )}

          <div className="bl-field bl-field-full">
            <label>Description (optional)</label>

            <input
              type="text"
              placeholder="e.g. Hospital expenses"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="bl-field bl-field-full">
            <label>📎 Attach Proof (optional)</label>

            <BillAttach
              documents={documents}
              amount={amount}
              onAmountFound={setAmount}
              onPickAmount={setAmount}
              onChange={setBillPayload}
              resetKey={billKey}
            />

            <small className="bl-hint">
              Agreement photo, UPI screenshot or receipt. It is also saved in
              Documents.
              {isEditing && docsFor(editId).length > 0
                ? ` This record already has ${docsFor(editId).length} ${
                    docsFor(editId).length === 1 ? 'proof' : 'proofs'
                  }. Choose another file to add one more.`
                : ''}
            </small>
          </div>
        </div>

        {/* Interest preview */}
        {preview && (
          <div className="bl-preview">
            {preview.ready ? (
              <>
                <strong>Interest preview</strong>

                <div className="bl-preview-rows">
                  <span>Principal</span>
                  <span>{formatCurrency(preview.principal)}</span>

                  <span>Interest</span>
                  <span>{formatCurrency(preview.interest)}</span>

                  <span>
                    {type === 'borrowed' ? 'Total to repay' : 'Total to receive'}
                  </span>
                  <span>{formatCurrency(preview.total)}</span>
                </div>

                <small>
                  {formatCurrency(preview.principal)} × {rate}% per{' '}
                  {ratePeriod} × ({preview.days} days ÷ {preview.divisor}) ={' '}
                  {formatCurrency(preview.interest)}
                </small>
              </>
            ) : (
              <small>
                Enter the interest percentage and set a due date to see the
                interest.
              </small>
            )}
          </div>
        )}

        {formError && <p className="bl-feedback bl-error">{formError}</p>}
        {formMessage && <p className="bl-feedback bl-success">{formMessage}</p>}

        <div className="bl-form-actions">
          <button className="bl-submit" onClick={saveRecord} disabled={saving}>
            {saving
              ? 'Saving...'
              : isEditing
              ? '✓ Update Record'
              : '+ Add Record'}
          </button>

          {isEditing && (
            <button
              className="bl-secondary"
              onClick={() => {
                resetForm();
                setFormMessage('');
              }}
            >
              Cancel Editing
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="bl-filters">
        <div className="bl-tabs">
          {[
            ['all', 'All'],
            ['borrowed', 'Borrowed'],
            ['lent', 'Lent'],
          ].map(([value, label]) => (
            <button
              key={value}
              className={typeFilter === value ? 'bl-tab-active' : ''}
              onClick={() => setTypeFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          className="bl-filter-select"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="all">All status</option>
          <option value="active">Pending / Due soon</option>
          <option value="overdue">Overdue</option>
          <option value="completed">Completed</option>
        </select>

        <input
          className="bl-filter-search"
          type="text"
          placeholder="Search by name..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {/* Records */}
      {records.length === 0 ? (
        <div className="bl-empty">
          No records yet. Add your first borrow or lend record above.
        </div>
      ) : visible.length === 0 ? (
        <div className="bl-empty">No records match your filters.</div>
      ) : (
        <div className="bl-list">
          {visible.map(({ record, details }) => {
            const isPanelOpen = panel?.recordId === record.id;
            const proofs = docsFor(record.id);
            const percent =
              details.total > 0
                ? Math.min((details.repaid / details.total) * 100, 100)
                : 0;

            return (
              <div className="bl-record" key={record.id}>
                <div className="bl-record-top">
                  <div>
                    <strong className="bl-person">{record.person}</strong>

                    <div className="bl-record-meta">
                      <span
                        className={`bl-type-badge bl-type-${record.type}`}
                      >
                        {record.type === 'borrowed' ? 'Borrowed' : 'Lent'}
                      </span>

                      <span>{formatDisplayDate(record.date)}</span>
                    </div>
                  </div>

                  <span className={`bl-status bl-status-${details.status}`}>
                    {STATUS_LABEL[details.status]}
                  </span>
                </div>

                {record.description && (
                  <p className="bl-description">{record.description}</p>
                )}

                {/* Principal, interest and balance */}
                <div className="bl-breakdown">
                  <span>Principal</span>
                  <span>{formatCurrency(details.principal)}</span>

                  {record.interestType === 'simple' && (
                    <>
                      <span>
                        Interest ({record.rate}% per {record.ratePeriod}, {details.days}{' '}
                        days)
                      </span>
                      <span>{formatCurrency(details.interest)}</span>
                    </>
                  )}

                  <span>
                    {record.type === 'borrowed'
                      ? 'Total to repay'
                      : 'Total to receive'}
                  </span>
                  <span>{formatCurrency(details.total)}</span>

                  <span>
                    {record.type === 'borrowed' ? 'Repaid' : 'Received'}
                  </span>
                  <span>{formatCurrency(details.repaid)}</span>

                  <span className="bl-remaining-label">Remaining</span>
                  <span className="bl-remaining-value">
                    {formatCurrency(details.remaining)}
                  </span>
                </div>

                <div className="bl-track">
                  <div
                    className={`bl-fill ${
                      details.status === 'completed' ? 'bl-fill-done' : ''
                    }`}
                    style={{ width: `${percent}%` }}
                  />
                </div>

                <p className="bl-due">{dueText(record, details)}</p>

                {/* Proofs (agreement photo, UPI screenshot, receipt) */}
                {proofs.length > 0 && (
                  <div className="bl-proofs">
                    {proofs.map((doc, index) => (
                      <button
                        key={doc.id}
                        type="button"
                        className="attachment-chip"
                        onClick={() => setPreviewDoc(doc)}
                        title={doc.fileName}
                      >
                        📎 {proofs.length > 1 ? `Proof ${index + 1}` : 'Proof'}
                      </button>
                    ))}
                  </div>
                )}

                {recordMessage?.recordId === record.id && (
                  <p className="bl-feedback bl-success">{recordMessage.text}</p>
                )}

                <div className="bl-record-actions">
                  {details.status !== 'completed' && (
                    <button
                      className="bl-action-primary"
                      onClick={() => openPanel(record.id, 'repay')}
                    >
                      {record.type === 'borrowed'
                        ? '+ Add Repayment'
                        : '+ Payment Received'}
                    </button>
                  )}

                  <button
                    className="bl-action"
                    onClick={() => openPanel(record.id, 'history')}
                  >
                    History ({(record.repayments || []).length})
                  </button>

                  <button
                    className="bl-action"
                    onClick={() => openPanel(record.id, 'proof')}
                  >
                    📎 Add Proof
                  </button>

                  <button
                    className="bl-action"
                    onClick={() => startEditRecord(record)}
                  >
                    Edit
                  </button>

                  <button
                    className="bl-action-danger"
                    onClick={() => deleteRecord(record)}
                  >
                    Delete
                  </button>
                </div>

                {/* Add repayment panel */}
                {isPanelOpen && panel.mode === 'repay' && (
                  <div className="bl-panel">
                    <h4>
                      {record.type === 'borrowed'
                        ? 'Add Repayment'
                        : 'Record Payment Received'}
                    </h4>

                    <p className="bl-panel-hint">
                      Remaining balance: {formatCurrency(details.remaining)}.
                      You can add several partial payments.
                    </p>

                    <div className="bl-form-fields">
                      <div className="bl-field">
                        <label>Amount (₹)</label>

                        <input
                          type="number"
                          min="1"
                          placeholder="Enter amount"
                          value={txAmount}
                          onChange={(e) => setTxAmount(e.target.value)}
                        />
                      </div>

                      <div className="bl-field">
                        <label>Date</label>

                        <DatePicker
                          value={txDate}
                          onChange={setTxDate}
                          warnFuture
                        />
                      </div>

                      <div className="bl-field bl-field-full">
                        <label>Note (optional)</label>

                        <input
                          type="text"
                          placeholder="e.g. Paid by UPI"
                          value={txNote}
                          onChange={(e) => setTxNote(e.target.value)}
                        />
                      </div>

                      <div className="bl-field bl-field-full">
                        <label>
                          📎{' '}
                          {record.type === 'borrowed'
                            ? 'Repayment Proof'
                            : 'Payment Received Proof'}{' '}
                          (optional)
                        </label>

                        <BillAttach
                          documents={documents}
                          amount={txAmount}
                          onAmountFound={setTxAmount}
                          onPickAmount={setTxAmount}
                          onChange={setRepProofPayload}
                          resetKey={repProofKey}
                        />

                        <small className="bl-hint">
                          UPI screenshot, receipt or a photo. It is also saved
                          in Documents.
                        </small>
                      </div>
                    </div>

                    {panelError && (
                      <p className="bl-feedback bl-error">{panelError}</p>
                    )}

                    <div className="bl-form-actions">
                      <button
                        className="bl-submit"
                        onClick={() => addRepayment(record, details)}
                        disabled={saving}
                      >
                        {saving ? 'Saving...' : '✓ Save'}
                      </button>

                      <button
                        className="bl-secondary"
                        onClick={() => setPanel(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {/* Add proof panel */}
                {isPanelOpen && panel.mode === 'proof' && (
                  <div className="bl-panel">
                    <h4>Add Proof</h4>

                    <p className="bl-panel-hint">
                      Agreement photo, UPI screenshot or receipt. It is saved
                      in Documents and linked to this record.
                    </p>

                    <div className="bl-form-fields">
                      <div className="bl-field bl-field-full">
                        <label>Proof File</label>

                        <BillAttach
                          documents={documents}
                          amount={proofAmount}
                          onAmountFound={setProofAmount}
                          onPickAmount={setProofAmount}
                          onChange={setProofPayload}
                          resetKey={proofKey}
                        />
                      </div>

                      <div className="bl-field">
                        <label>Amount on the proof (₹, optional)</label>

                        <input
                          type="number"
                          min="0"
                          placeholder="e.g. 2000"
                          value={proofAmount}
                          onChange={(e) => setProofAmount(e.target.value)}
                        />
                      </div>
                    </div>

                    {panelError && (
                      <p className="bl-feedback bl-error">{panelError}</p>
                    )}

                    <div className="bl-form-actions">
                      <button
                        className="bl-submit"
                        onClick={() => saveProofFromPanel(record)}
                        disabled={saving}
                      >
                        {saving ? 'Saving...' : '✓ Save Proof'}
                      </button>

                      <button
                        className="bl-secondary"
                        onClick={() => setPanel(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {/* History panel */}
                {isPanelOpen && panel.mode === 'history' && (
                  <div className="bl-panel">
                    <h4>
                      {record.type === 'borrowed'
                        ? 'Repayment History'
                        : 'Payments Received'}
                    </h4>

                    {(record.repayments || []).length === 0 ? (
                      <div className="bl-empty-small">
                        No payments recorded yet.
                      </div>
                    ) : (
                      <div className="bl-history">
                        {sortedRepayments(record).map((item) =>
                          editRep?.recordId === record.id &&
                          editRep.id === item.id ? (
                            <div className="bl-history-editing" key={item.id}>
                              <h5>Edit Payment</h5>

                              <div className="bl-form-fields">
                                <div className="bl-field">
                                  <label>Amount (₹)</label>

                                  <input
                                    type="number"
                                    min="1"
                                    value={editAmount}
                                    onChange={(e) => setEditAmount(e.target.value)}
                                  />
                                </div>

                                <div className="bl-field">
                                  <label>Date</label>

                                  <DatePicker
                                    value={editDate}
                                    onChange={setEditDate}
                                    warnFuture
                                  />
                                </div>

                                <div className="bl-field bl-field-full">
                                  <label>Note (optional)</label>

                                  <input
                                    type="text"
                                    value={editNote}
                                    onChange={(e) => setEditNote(e.target.value)}
                                  />
                                </div>
                              </div>

                              {editError && (
                                <p className="bl-feedback bl-error">{editError}</p>
                              )}

                              <div className="bl-form-actions">
                                <button
                                  className="bl-submit"
                                  onClick={() =>
                                    saveRepaymentEdit(record, details, item)
                                  }
                                >
                                  ✓ Save Changes
                                </button>

                                <button
                                  className="bl-secondary"
                                  onClick={() => setEditRep(null)}
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="bl-history-item" key={item.id}>
                              <div>
                                <strong className="bl-history-amount">
                                  {formatCurrency(Number(item.amount || 0))}
                                </strong>

                                <small>
                                  {formatDisplayDate(item.date)}
                                  {item.note ? ` • ${item.note}` : ''}
                                </small>

                                {docsForRepayment(record.id, item.id).length >
                                  0 && (
                                  <div className="bl-proofs">
                                    {docsForRepayment(record.id, item.id).map(
                                      (doc, index, list) => (
                                        <button
                                          key={doc.id}
                                          type="button"
                                          className="attachment-chip"
                                          onClick={() => setPreviewDoc(doc)}
                                          title={doc.fileName}
                                        >
                                          📎{' '}
                                          {record.type === 'borrowed'
                                            ? 'Repayment proof'
                                            : 'Received proof'}
                                          {list.length > 1 ? ` ${index + 1}` : ''}
                                        </button>
                                      )
                                    )}
                                  </div>
                                )}
                              </div>

                              <div className="bl-history-right">
                                <button
                                  className="bl-history-edit"
                                  onClick={() => startEditRepayment(record, item)}
                                >
                                  Edit
                                </button>

                                <button
                                  className="bl-history-delete"
                                  onClick={() => deleteRepayment(record, item)}
                                >
                                  Delete
                                </button>
                              </div>
                            </div>
                          )
                        )}
                      </div>
                    )}

                    {repTrashFor(record.id).length > 0 && (
                      <div className="bl-trash-small">
                        <h5>Recently deleted payments</h5>

                        {repTrashFor(record.id).map((entry) => (
                          <div
                            className="bl-trash-item"
                            key={entry.repayment.id}
                          >
                            <div>
                              <strong>
                                {formatCurrency(
                                  Number(entry.repayment.amount || 0)
                                )}
                              </strong>

                              <small>
                                {formatDisplayDate(entry.repayment.date)}
                                {entry.repayment.note
                                  ? ` • ${entry.repayment.note}`
                                  : ''}
                                {(entry.proofIds || []).length > 0
                                  ? ` • ${entry.proofIds.length} ${
                                      entry.proofIds.length === 1
                                        ? 'proof'
                                        : 'proofs'
                                    }`
                                  : ''}
                              </small>
                            </div>

                            <div className="bl-trash-actions">
                              <button
                                className="bl-action-primary"
                                onClick={() =>
                                  restoreRepayment(record, details, entry)
                                }
                              >
                                ↩ Restore
                              </button>

                              <button
                                className="bl-action-danger"
                                onClick={() => deletePaymentForever(entry)}
                              >
                                Delete forever
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Recently deleted records */}
      {trash.length > 0 && (
        <div className="bl-section bl-trash">
          <h3>Recently Deleted</h3>

          <p>
            Deleted records stay here for {TRASH_DAYS} days. Restore brings
            back the repayment history and links the proofs again.
          </p>

          {trash.map((entry) => {
            const info = getDetails(entry.record, startOfToday());

            return (
              <div className="bl-trash-item" key={entry.record.id}>
                <div>
                  <strong>{entry.record.person}</strong>

                  <small>
                    {entry.record.type === 'borrowed' ? 'Borrowed' : 'Lent'} •{' '}
                    {formatCurrency(info.total)} • deleted{' '}
                    {new Date(entry.deletedAt).toLocaleDateString('en-IN')}
                  </small>
                </div>

                <div className="bl-trash-actions">
                  <button
                    className="bl-action-primary"
                    onClick={() => restoreRecord(entry)}
                  >
                    ↩ Restore
                  </button>

                  <button
                    className="bl-action-danger"
                    onClick={() => deleteForever(entry)}
                  >
                    Delete forever
                  </button>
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
          onDownload={downloadProof}
        />
      )}
    </div>
  );
}

export default BorrowLend;