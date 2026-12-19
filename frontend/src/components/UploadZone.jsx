import React, { useRef, useState } from 'react';
import { api } from '../api';

export default function UploadZone({ onUploaded, onNotify }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);

  async function processFile(file) {
    if (!file) return;
    setUploading(true);
    try {
      const res = await api.uploadFile(file);
      onNotify({ type: 'success', text: res.message });
      onUploaded();
    } catch (err) {
      onNotify({ type: 'error', text: err.message });
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  function handleDrop(e) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) processFile(file);
  }

  return (
    <div
      className={`dropzone ${dragging ? 'dragover' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      onClick={() => !uploading && inputRef.current?.click()}
    >
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.png,.jpg,.jpeg,.docx"
        style={{ display: 'none' }}
        onChange={(e) => processFile(e.target.files?.[0])}
      />
      <div style={{ fontWeight: 700, marginBottom: 4 }}>
        {uploading ? 'Uploading to Cloud Object Storage...' : 'Click or drag a file here to upload'}
      </div>
      <div className="muted">
        Allowed: <strong>PDF, PNG, JPG, DOCX</strong> · Uploading an existing filename creates a new version (latest 3 kept) · Identical files are automatically deduplicated.
      </div>
    </div>
  );
}
