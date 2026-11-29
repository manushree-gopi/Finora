import React, { useRef, useState } from 'react';
import {
  createBackup,
  downloadBackup,
  readBackupFile,
  describeBackup,
  restoreBackup,
} from '../utils/backupUtils';
import { getSessionUser } from '../utils/accountTypes';
import { hasServerLogin } from '../utils/api';
import {
  isMigrated,
  migrateLegacyData,
  migrateLegacyFiles,
  finishMigration,
} from '../utils/migrate';

function Backup() {
    // Points to the hidden file input, so our own button can open the file window
  const restoreInputRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });
  const [pending, setPending] = useState(null); // { backup, info }
  const [lastBackup, setLastBackup] = useState(
    localStorage.getItem('lastBackupAt') || ''
  );

    // ----- Migrate old local data to the server -----
  const sessionUser = getSessionUser();
  const userEmail = sessionUser ? sessionUser.email : '';
  const serverLogin = hasServerLogin();

  const [migrating, setMigrating] = useState(false);
  const [migrateText, setMigrateText] = useState('');
  const [migrated, setMigrated] = useState(() => isMigrated(userEmail));
  const [needReload, setNeedReload] = useState(false);

  const handleMigrate = async () => {
    if (migrating) return;

    if (!userEmail || !serverLogin) {
      setMessage({
        type: 'error',
        text: 'Please login with a server account first.',
      });
      return;
    }

    if (
      !window.confirm(
        `The old data saved in this browser will be copied to the server account "${userEmail}". A safety backup file will download first. Your local data will NOT be deleted. Continue?`
      )
    ) {
      return;
    }

    setMigrating(true);
    setMessage({ type: '', text: '' });

    try {
      const dataResult = await migrateLegacyData(userEmail, setMigrateText);

      if (!dataResult.ok) {
        setMessage({ type: 'error', text: dataResult.message });
        return;
      }

      const fileResult = await migrateLegacyFiles(userEmail, setMigrateText);

      if (!fileResult.ok) {
        setMessage({ type: 'error', text: fileResult.message });
        return;
      }

      finishMigration(userEmail);
      setMigrated(true);
      setNeedReload(true);
      setMessage({
        type: 'success',
        text: `${dataResult.message} ${fileResult.message} Please reload the page to see your data.`,
      });
    } catch (error) {
      setMessage({
        type: 'error',
        text: 'Migration stopped. You can run it again safely.',
      });
    } finally {
      setMigrating(false);
      setMigrateText('');
    }
  };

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
        <p>
          Your data is saved on the server and also in this browser. Keep a
          copy safe.
        </p>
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
          ref={restoreInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleChoose}
          disabled={busy}
          style={{ display: 'none' }}
        />

        <button
          type="button"
          className="bk-submit"
          onClick={() => {
            try {
              if (restoreInputRef.current) restoreInputRef.current.click();
            } catch (error) {
              // nothing to do: the page keeps working
            }
          }}
          disabled={busy}
        >
          Choose backup file
        </button>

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

            <div className="bk-section">
        <h3>Move old data to the server</h3>
        <p>
          Copies the data saved in this browser (expenses, income, budget,
          goals, loans, reminders, documents and bill files) to your server
          account. A safety backup downloads first. Nothing is deleted from
          this browser.
        </p>

        {!serverLogin && (
          <p className="bk-last">
            Login with a server account to use this.
          </p>
        )}

        {serverLogin && migrated && !needReload && (
          <p className="bk-last">
            Already moved once. You can run it again safely (no duplicates).
          </p>
        )}

        {migrating && migrateText && (
          <p className="bk-last">{migrateText}</p>
        )}

        <button
          className="bk-submit"
          onClick={handleMigrate}
          disabled={busy || migrating || !serverLogin}
        >
          {migrating ? 'Please wait...' : '⬆ Move old data to server'}
        </button>

        {needReload && (
          <button
            className="bk-submit"
            style={{ marginLeft: 8 }}
            onClick={() => window.location.reload()}
          >
            ⟳ Reload page
          </button>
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