import React from 'react';
import { formatBytes } from '../api';

export default function UsageChart({ history, quotaBytes }) {
  const points = history || [];

  if (points.length === 0) {
    return (
      <div className="card">
        <h2>Storage Usage Over Time</h2>
        <p className="muted">Upload or delete files to populate your tenant usage timeline.</p>
      </div>
    );
  }

  const width = 460;
  const height = 135;
  const pad = { top: 14, right: 16, bottom: 24, left: 48 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const maxY = Math.max(quotaBytes || 15 * 1024 * 1024, ...points.map((p) => p.usedBytes), 1);

  const coords = points.map((p, i) => {
    const x =
      points.length === 1
        ? pad.left + innerW / 2
        : pad.left + (i / (points.length - 1)) * innerW;
    const y = pad.top + innerH - (p.usedBytes / maxY) * innerH;
    return { x, y, ...p };
  });

  const polyline = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPath =
    coords.length > 1
      ? `M ${coords[0].x},${pad.top + innerH} L ${coords
          .map((c) => `${c.x},${c.y}`)
          .join(' L ')} L ${coords[coords.length - 1].x},${pad.top + innerH} Z`
      : '';

  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0 }}>Storage Usage Over Time</h2>
        <span className="muted" style={{ fontSize: '0.78rem' }}>{points.length} snapshots</span>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height: 'auto', marginTop: 6 }}>
        {/* Grid lines */}
        {[0, 0.5, 1].map((frac) => {
          const y = pad.top + innerH - frac * innerH;
          return (
            <g key={frac}>
              <line x1={pad.left} y1={y} x2={width - pad.right} y2={y} stroke="#e2e8f0" strokeDasharray="3,3" />
              <text x={pad.left - 6} y={y + 3} textAnchor="end" fontSize="9" fill="#64748b">
                {formatBytes(maxY * frac)}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill="#dbeafe" opacity="0.55" />}
        {coords.length > 1 && (
          <polyline fill="none" stroke="#2563eb" strokeWidth="2.2" points={polyline} />
        )}
        {coords.map((c, idx) => (
          <circle key={idx} cx={c.x} cy={c.y} r="3.2" fill="#2563eb">
            <title>
              {formatBytes(c.usedBytes)} at {new Date(c.recordedAt).toLocaleString()}
            </title>
          </circle>
        ))}

        <text x={pad.left} y={height - 4} fontSize="9" fill="#64748b">
          {new Date(points[0].recordedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </text>
        <text x={width - pad.right} y={height - 4} textAnchor="end" fontSize="9" fill="#64748b">
          {new Date(points[points.length - 1].recordedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </text>
      </svg>
    </div>
  );
}
