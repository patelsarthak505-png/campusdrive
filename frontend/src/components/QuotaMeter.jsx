import React from 'react';
import { formatBytes } from '../api';

export default function QuotaMeter({ usage }) {
  if (!usage) return null;

  const pct = Math.min(100, usage.percentUsed || 0);
  const barClass = pct >= 90 ? 'full' : pct >= 70 ? 'warn' : '';

  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0 }}>Tenant Storage Quota</h2>
        <span className="badge badge-blue">{pct.toFixed(1)}% used</span>
      </div>

      <div className="quota-bar-bg">
        <div className={`quota-bar-fill ${barClass}`} style={{ width: `${pct}%` }} />
      </div>

      <div className="quota-stats">
        <span>
          Used: <strong>{formatBytes(usage.usedBytes)}</strong> ({usage.usedBytes.toLocaleString()} B)
        </span>
        <span>
          Remaining: <strong>{formatBytes(usage.remainingBytes)}</strong>
        </span>
        <span>
          Limit: <strong>{formatBytes(usage.quotaBytes)}</strong>
        </span>
      </div>

      <div className="quota-stats" style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid #f1f5f9' }}>
        <span>Stored versions: <strong>{usage.versionCount}</strong></span>
        <span>Unique cloud objects: <strong>{usage.uniqueObjectCount}</strong></span>
        {usage.savedByDedupBytes > 0 && (
          <span className="badge badge-green">
            Saved {formatBytes(usage.savedByDedupBytes)} via Deduplication
          </span>
        )}
      </div>
    </div>
  );
}
