import React, { useState } from 'react';
import { api, formatBytes } from '../api';

export default function FileTable({ files, onRefresh, onPreview, onShare, onNotify }) {
  const [expandedId, setExpandedId] = useState(null);
  const [busyId, setBusyId] = useState(null);

  async function handleDownload(file, versionId) {
    try {
      setBusyId(versionId || file.id);
      const blob = await api.fetchFileBlob(file.id, versionId, false);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onRefresh();
    } catch (err) {
      onNotify({ type: 'error', text: err.message });
    } finally {
      setBusyId(null);
    }
  }

  async function handleRestore(file, version) {
    try {
      setBusyId(version.id);
      const res = await api.restoreVersion(file.id, version.id);
      onNotify({ type: 'success', text: res.message });
      onRefresh();
    } catch (err) {
      onNotify({ type: 'error', text: err.message });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(file) {
    if (!window.confirm(`Delete "${file.name}" and all its versions? Quota will be freed immediately.`)) {
      return;
    }
    try {
      setBusyId(file.id);
      const res = await api.deleteFile(file.id);
      onNotify({ type: 'success', text: res.message });
      onRefresh();
    } catch (err) {
      onNotify({ type: 'error', text: err.message });
    } finally {
      setBusyId(null);
    }
  }

  const canPreview = (mime) =>
    mime === 'application/pdf' || mime === 'image/png' || mime === 'image/jpeg';

  if (!files || files.length === 0) {
    return (
      <div className="muted" style={{ textAlign: 'center', padding: '28px 0' }}>
        No files in this tenant vault yet. Upload a PDF, PNG, JPG, or DOCX above to get started.
      </div>
    );
  }

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>File Name</th>
            <th>Latest Version</th>
            <th>Size</th>
            <th>Updated</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {files.map((file) => {
            const isOpen = expandedId === file.id;
            return (
              <React.Fragment key={file.id}>
                <tr>
                  <td>
                    <div style={{ fontWeight: 600 }}>{file.name}</div>
                    <div className="muted" style={{ fontSize: '0.76rem' }}>
                      {file.mimeType}
                      {file.isDeduplicated && (
                        <span className="badge badge-green" style={{ marginLeft: 6 }}>
                          Deduplicated
                        </span>
                      )}
                    </div>
                  </td>
                  <td>
                    <span className="badge badge-blue">v{file.currentVersionNumber}</span>{' '}
                    <span className="muted" style={{ fontSize: '0.76rem' }}>
                      ({file.versionCount}/3 kept)
                    </span>
                  </td>
                  <td>{formatBytes(file.latestSizeBytes)}</td>
                  <td className="muted">{new Date(file.updatedAt).toLocaleString()}</td>
                  <td>
                    <div className="actions">
                      {canPreview(file.mimeType) && (
                        <button
                          className="btn btn-outline btn-sm"
                          onClick={() => onPreview(file, file.latestVersionId)}
                        >
                          Preview
                        </button>
                      )}
                      <button
                        className="btn btn-outline btn-sm"
                        disabled={busyId === file.id}
                        onClick={() => handleDownload(file)}
                      >
                        Download
                      </button>
                      <button
                        className="btn btn-outline btn-sm"
                        onClick={() => onShare(file)}
                      >
                        Share (10m)
                      </button>
                      <button
                        className="btn btn-outline btn-sm"
                        onClick={() => setExpandedId(isOpen ? null : file.id)}
                      >
                        {isOpen ? 'Hide Versions' : `Versions (${file.versionCount})`}
                      </button>
                      <button
                        className="btn btn-danger btn-sm"
                        disabled={busyId === file.id}
                        onClick={() => handleDelete(file)}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>

                {isOpen && (
                  <tr>
                    <td colSpan={5} style={{ padding: 0 }}>
                      <div className="version-drawer">
                        <div style={{ fontWeight: 600, fontSize: '0.82rem', marginBottom: 6 }}>
                          Version History for {file.name} (latest 3 kept automatically)
                        </div>
                        {file.versions.map((ver, idx) => (
                          <div className="version-item" key={ver.id}>
                            <div>
                              <span className="badge badge-blue">v{ver.versionNumber}</span>{' '}
                              {idx === 0 && <span className="badge badge-green">Current</span>}{' '}
                              {ver.isDeduplicated && <span className="badge badge-amber">Dedup</span>}{' '}
                              <span className="muted">
                                {formatBytes(ver.sizeBytes)} · by {ver.uploadedByName} ·{' '}
                                {new Date(ver.createdAt).toLocaleString()}
                              </span>
                            </div>
                            <div className="actions">
                              <button
                                className="btn btn-outline btn-sm"
                                disabled={busyId === ver.id}
                                onClick={() => handleDownload(file, ver.id)}
                              >
                                Download v{ver.versionNumber}
                              </button>
                              {idx > 0 && (
                                <button
                                  className="btn btn-primary btn-sm"
                                  disabled={busyId === ver.id}
                                  onClick={() => handleRestore(file, ver)}
                                >
                                  Restore v{ver.versionNumber}
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
