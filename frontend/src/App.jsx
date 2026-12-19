import React, { useCallback, useEffect, useState } from 'react';
import { api, getToken, setToken } from './api';
import AuthScreen from './components/AuthScreen';
import QuotaMeter from './components/QuotaMeter';
import UploadZone from './components/UploadZone';
import FileTable from './components/FileTable';
import PreviewModal from './components/PreviewModal';
import ShareModal from './components/ShareModal';
import UsageChart from './components/UsageChart';
import ActivityLog from './components/ActivityLog';

export default function App() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [files, setFiles] = useState([]);
  const [usage, setUsage] = useState(null);
  const [history, setHistory] = useState([]);
  const [logs, setLogs] = useState([]);
  const [tab, setTab] = useState('files'); // 'files' | 'activity'
  const [notice, setNotice] = useState(null);
  const [previewTarget, setPreviewTarget] = useState(null);
  const [shareTarget, setShareTarget] = useState(null);

  const loadWorkspace = useCallback(async () => {
    if (!getToken()) {
      setSession(null);
      setLoading(false);
      return;
    }
    try {
      const me = await api.me();
      setSession(me);
      const [fileData, usageData, activityData] = await Promise.all([
        api.listFiles(),
        api.getUsage(me.tenant.id),
        api.getActivity(me.tenant.id),
      ]);
      setFiles(fileData.files || []);
      setUsage(usageData.usage);
      setHistory(usageData.history || []);
      setLogs(activityData.logs || []);
    } catch (err) {
      if (err.status === 401) {
        setToken(null);
        setSession(null);
      } else {
        setNotice({ type: 'error', text: err.message });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  function handleLogout() {
    setToken(null);
    setSession(null);
    setFiles([]);
    setUsage(null);
    setLogs([]);
  }

  function copyInviteCode() {
    if (!session?.tenant?.inviteCode) return;
    navigator.clipboard.writeText(session.tenant.inviteCode);
    setNotice({
      type: 'success',
      text: `Invite code "${session.tenant.inviteCode}" copied! Share it so members can join this tenant.`,
    });
  }

  if (loading) {
    return (
      <div className="auth-wrap">
        <p className="muted">Connecting to CampusDrive API...</p>
      </div>
    );
  }

  if (!session) {
    return <AuthScreen onAuthenticated={loadWorkspace} />;
  }

  return (
    <div>
      <header className="topbar">
        <div className="brand">
          <span>CampusDrive</span>
          <span className="brand-badge">{session.tenant.name}</span>
        </div>

        <div className="topbar-right">
          <span className="pill" style={{ cursor: 'pointer' }} onClick={copyInviteCode} title="Click to copy invite code">
            Invite Code: <strong>{session.tenant.inviteCode}</strong>
          </span>
          <span className="pill">
            {session.user.name} · <strong>{session.user.role.toUpperCase()}</strong>
          </span>
          <button className="btn btn-outline btn-sm" onClick={handleLogout}>
            Log Out
          </button>
        </div>
      </header>

      <main className="container">
        {notice && (
          <div className={`alert ${notice.type === 'error' ? 'alert-error' : 'alert-success'}`}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <span>{notice.text}</span>
              <button
                className="btn btn-outline btn-sm"
                onClick={() => setNotice(null)}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        <div className="grid-top">
          <QuotaMeter usage={usage} />
          <UsageChart history={history} quotaBytes={usage?.quotaBytes} />
        </div>

        <div className="card">
          <div className="section-tabs">
            <button
              className={`btn btn-sm ${tab === 'files' ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setTab('files')}
            >
              Tenant Files ({files.length})
            </button>
            <button
              className={`btn btn-sm ${tab === 'activity' ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => setTab('activity')}
            >
              Activity Log ({logs.length})
            </button>
          </div>

          {tab === 'files' ? (
            <>
              <UploadZone onUploaded={loadWorkspace} onNotify={setNotice} />
              <FileTable
                files={files}
                onRefresh={loadWorkspace}
                onPreview={(file, versionId) => setPreviewTarget({ file, versionId })}
                onShare={(file) => setShareTarget(file)}
                onNotify={setNotice}
              />
            </>
          ) : (
            <ActivityLog logs={logs} />
          )}
        </div>
      </main>

      {previewTarget && (
        <PreviewModal
          file={previewTarget.file}
          versionId={previewTarget.versionId}
          onClose={() => setPreviewTarget(null)}
        />
      )}

      {shareTarget && (
        <ShareModal
          file={shareTarget}
          onClose={() => setShareTarget(null)}
          onCreated={loadWorkspace}
        />
      )}
    </div>
  );
}
