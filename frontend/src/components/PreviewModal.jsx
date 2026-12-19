import React, { useEffect, useState } from 'react';
import { api } from '../api';

export default function PreviewModal({ file, versionId, onClose }) {
  const [objectUrl, setObjectUrl] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let url = null;
    let active = true;

    async function load() {
      try {
        const blob = await api.fetchFileBlob(file.id, versionId, true);
        if (!active) return;
        url = URL.createObjectURL(blob);
        setObjectUrl(url);
      } catch (err) {
        if (active) setError(err.message);
      }
    }
    load();

    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file.id, versionId]);

  const isPdf = file.mimeType === 'application/pdf';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" style={{ maxWidth: 820 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ margin: 0 }}>Preview: {file.name}</h3>
          <button className="btn btn-outline btn-sm" onClick={onClose}>Close</button>
        </div>

        {error && <div className="alert alert-error">{error}</div>}
        {!error && !objectUrl && <p className="muted">Loading preview from cloud object storage...</p>}

        {objectUrl && isPdf && (
          <iframe
            title={file.name}
            src={objectUrl}
            style={{ width: '100%', height: '65vh', border: '1px solid #e2e8f0', borderRadius: 8 }}
          />
        )}

        {objectUrl && !isPdf && (
          <div style={{ textAlign: 'center' }}>
            <img
              src={objectUrl}
              alt={file.name}
              style={{ maxWidth: '100%', maxHeight: '65vh', borderRadius: 8 }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
