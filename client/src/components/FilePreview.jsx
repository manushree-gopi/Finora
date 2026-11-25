import React, { useEffect, useState } from 'react';
import { getFile } from '../utils/fileStore';

// Loads a saved file from IndexedDB and gives a temporary address for it
function useFileUrl(id) {
  const [state, setState] = useState({ url: null, status: 'loading' });

  useEffect(() => {
    if (!id) {
      setState({ url: null, status: 'idle' });
      return undefined;
    }

    let active = true;
    let objectUrl = null;

    setState({ url: null, status: 'loading' });

    getFile(id)
      .then((saved) => {
        if (!active) return;

        if (!saved) {
          setState({ url: null, status: 'missing' });
          return;
        }

        objectUrl = URL.createObjectURL(saved.blob);
        setState({ url: objectUrl, status: 'ready' });
      })
      .catch(() => {
        if (active) setState({ url: null, status: 'error' });
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id]);

  return state;
}

// Small picture shown on a document card
export function Thumbnail({ doc, small = false }) {
  const isImage = doc.fileType.startsWith('image/');
  const { url, status } = useFileUrl(isImage ? doc.id : null);
  const sizeClass = small ? 'docs-thumb-small' : '';

  if (!isImage) {
    return (
      <div className={`docs-thumb docs-thumb-pdf ${sizeClass}`}>PDF</div>
    );
  }

  if (status === 'ready') {
    return (
      <div className={`docs-thumb ${sizeClass}`}>
        <img src={url} alt={doc.title} />
      </div>
    );
  }

  return (
    <div className={`docs-thumb docs-thumb-empty ${sizeClass}`}>
      {status === 'loading' ? '...' : '⚠'}
    </div>
  );
}

// Full preview in a pop-up window
export function PreviewModal({ doc, onClose, onDownload }) {
  const isImage = doc.fileType.startsWith('image/');
  const { url, status } = useFileUrl(doc.id);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };

    window.addEventListener('keydown', onKey);

    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="docs-modal-overlay" onClick={onClose}>
      <div className="docs-modal" onClick={(e) => e.stopPropagation()}>
        <div className="docs-modal-header">
          <strong>{doc.title}</strong>

          <div className="docs-modal-buttons">
            <button className="docs-action" onClick={() => onDownload(doc)}>
              ⬇ Download
            </button>

            <button className="docs-action-danger" onClick={onClose}>
              ✕ Close
            </button>
          </div>
        </div>

        <div className="docs-modal-body">
          {status === 'loading' && <p className="docs-modal-note">Loading...</p>}

          {(status === 'missing' || status === 'error') && (
            <p className="docs-modal-note">
              This file could not be found in your browser storage.
            </p>
          )}

          {status === 'ready' &&
            (isImage ? (
              <img src={url} alt={doc.title} />
            ) : (
              <iframe src={url} title={doc.title} />
            ))}
        </div>
      </div>
    </div>
  );
}

// Saves a stored file to the computer.
// Returns an error message, or an empty text when it worked.
export async function downloadStoredFile(item) {
  try {
    const saved = await getFile(item.id);

    if (!saved) return 'This file could not be found in your browser storage.';

    const url = URL.createObjectURL(saved.blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = item.fileName || item.title;
    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);

    return '';
  } catch (error) {
    return 'The file could not be downloaded.';
  }
}