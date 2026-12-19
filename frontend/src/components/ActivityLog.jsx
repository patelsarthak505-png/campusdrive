import React from 'react';

const ACTION_BADGE = {
  upload: 'badge-blue',
  download: 'badge-green',
  share: 'badge-amber',
  restore: 'badge-blue',
  delete: 'badge-red',
  signup: 'badge-gray',
  join: 'badge-gray',
};

export default function ActivityLog({ logs }) {
  if (!logs || logs.length === 0) {
    return <p className="muted">No activity recorded yet.</p>;
  }

  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Time</th>
            <th>User</th>
            <th>Action</th>
            <th>File</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          {logs.map((log) => (
            <tr key={log.id}>
              <td className="muted">{new Date(log.created_at).toLocaleString()}</td>
              <td style={{ fontWeight: 600 }}>{log.actor_name}</td>
              <td>
                <span className={`badge ${ACTION_BADGE[log.action] || 'badge-gray'}`}>
                  {log.action.toUpperCase()}
                </span>
              </td>
              <td>{log.file_name || '—'}</td>
              <td className="muted">{log.details}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
