import React, { useEffect, useState } from 'react';
import { api } from '../api';

export default function ShareModal({ file, onClose, onCreated }) {
  const [shareData, setShareData] = useState(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    async function create() {
      try {
        const data = await api.createShareLink(file.id);
        if (active) {
          setShareData(data);
          onCreated();
        }
      } catch (err) {
        if (active) setError(err.message);
      }
    }
    create();
    return () => { active = false; };
  }, [file.id]);

  function copyLink() {
    if (!shareData?.shareUrl) return;
    navigator.clipboard.writeText(shareData.shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ margin: 0 }}>Expiring Share Link</h3>
          <button className="btn btn-outline btn-sm" onClick={onClose}>Close</button>
        </div>

        <p className="muted" style={{ marginTop: 0 }}>
          File: <strong>{file.name}</strong>
        </p>

        {error && <div className="alert alert-error">{error}</div>}
        {!error && !shareData && <p className="muted">Generating expiring share link...</p>}

        {shareData && (
          <div>
            <div className="field">
              <label>Public Download URL (valid for {shareData.expiresInMinutes} minutes)</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input type="text" readOnly value={shareData.shareUrl} />
                <button className="btn btn-primary" onClick={copyLink}>
                  {copied ? 'Copied!' : 'Copy'}
                </button>
              </div>
            </div>
            <div className="alert alert-success" style={{ marginBottom: 0 }}>
              Expires at <strong>{new Date(shareData.expiresAt).toLocaleString()}</strong>. After expiry, opening this URL returns <strong>HTTP 410 Gone</strong>.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
