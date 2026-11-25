import React, { useState } from 'react';
import {
  createBackup,
  downloadBackup,
  readBackupFile,
  describeBackup,
  restoreBackup,
} from '../utils/backupUtils';

function Backup() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });
  const [pending, setPending] = useState(null); // { backup, info }
  const [lastBackup, setLastBackup] = useState(
    localStorage.getItem('lastBackupAt') || ''
  );

  const handleBackup = async () => {
    setBusy(true);
    setMessage({ type: '', text: '' });

    try {
      const backup = await createBackup();

      downloadBackup(backup);
      setLastBackup(backup.createdAt);

      const info = describeBackup(backup);

      setMessage({
        type: 'success',
        text: `Backup downloaded: ${info.expenses} expenses, ${info.documents} documents, ${info.files} files.`,
      });
    } catch (error) {
      setMessage({ type: 'error', text: 'The backup could not be created.' });
    } finally {
      setBusy(false);
    }
  };

  const handleChoose = async (event) => {
    const file = event.target.files && event.target.files[0];

    event.target.value = '';
    setMessage({ type: '', text: '' });
    setPending(null);

    if (!file) return;

    try {
      const backup = await readBackupFile(file);

      setPending({ backup, info: describeBackup(backup) });
    } catch (error) {
      setMessage({ type: 'error', text: error.message });
    }
  };

  const handleRestore = async () => {
    if (!pending) return;

    if (
      !window.confirm(
        'Restore will replace your current data with this backup. Download a backup of your current data first if you need it. Continue?'
      )
    ) {
      return;
    }

    setBusy(true);

    try {
      await restoreBackup(pending.backup);
      window.location.reload();
    } catch (error) {
      setBusy(false);
      setMessage({ type: 'error', text: 'The backup could not be restored.' });
    }
  };

  return (
    <div className="bk-page">
      <div className="bk-heading">
        <h2>Backup & Restore</h2>
        <p>Your data lives only in this browser. Keep a copy safe.</p>
      </div>

      <div className="bk-section">
        <h3>Download a backup</h3>
        <p>
          Saves your expenses, income, budget, goals, loans, reminders,
          documents and the bill files in one file.
        </p>

        <p className="bk-last">
          Last backup:{' '}
          {lastBackup
            ? new Date(lastBackup).toLocaleString('en-IN')
            : 'never'}
        </p>

        <button className="bk-submit" onClick={handleBackup} disabled={busy}>
          {busy ? 'Please wait...' : '⬇ Download Backup'}
        </button>
      </div>

      <div className="bk-section">
        <h3>Restore from a backup</h3>
        <p>Choose a MyMoney backup file (.json) from your computer.</p>

        <input
          type="file"
          accept=".json,application/json"
          onChange={handleChoose}
          disabled={busy}
        />

        {pending && (
          <div className="bk-preview">
            <strong>
              Backup from {new Date(pending.info.createdAt).toLocaleString('en-IN')}
            </strong>

            <div className="bk-preview-rows">
              <span>Expenses</span>
              <span>{pending.info.expenses}</span>
              <span>Income records</span>
              <span>{pending.info.incomes}</span>
              <span>Savings goals</span>
              <span>{pending.info.goals}</span>
              <span>Loan records</span>
              <span>{pending.info.loans}</span>
              <span>Reminders</span>
              <span>{pending.info.reminders}</span>
              <span>Documents</span>
              <span>{pending.info.documents}</span>
              <span>Files</span>
              <span>{pending.info.files}</span>
            </div>

            <button className="bk-danger" onClick={handleRestore} disabled={busy}>
              {busy ? 'Restoring...' : '↩ Restore this backup'}
            </button>
          </div>
        )}
      </div>

      {message.text && (
        <p className={`bk-feedback ${message.type === 'error' ? 'bk-error' : 'bk-success'}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}

export default Backup;