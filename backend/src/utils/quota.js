const { supabase } = require('../lib/supabase');
const SYSTEM_PARAMS = require('../config/systemParams');

/**
 * Formats bytes into a human-readable string (e.g. "2.45 MB" or "420.0 KB").
 */
function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Computes a tenant's storage usage across all stored versions,
 * counting deduplicated content (identical storage_key) only ONCE.
 */
async function getTenantUsage(tenantId) {
  const { data: versions, error } = await supabase
    .from('file_versions')
    .select('storage_key, size_bytes')
    .eq('tenant_id', tenantId);

  if (error) throw error;

  // Deduplication: unique storage_key -> counted once
  const uniqueObjects = new Map();
  let logicalBytes = 0;

  for (const v of versions || []) {
    const size = Number(v.size_bytes) || 0;
    logicalBytes += size;
    if (!uniqueObjects.has(v.storage_key)) {
      uniqueObjects.set(v.storage_key, size);
    }
  }

  let usedBytes = 0;
  for (const size of uniqueObjects.values()) {
    usedBytes += size;
  }

  const quotaBytes = SYSTEM_PARAMS.QUOTA_PER_TENANT_BYTES;
  const remainingBytes = Math.max(0, quotaBytes - usedBytes);
  const savedByDedupBytes = Math.max(0, logicalBytes - usedBytes);

  return {
    usedBytes,
    logicalBytes,
    savedByDedupBytes,
    quotaBytes,
    remainingBytes,
    percentUsed: Number(((usedBytes / quotaBytes) * 100).toFixed(2)),
    versionCount: (versions || []).length,
    uniqueObjectCount: uniqueObjects.size,
  };
}

/**
 * Records a usage snapshot for the tenant's usage-over-time chart (Bonus feature).
 */
async function recordUsageSnapshot(tenantId) {
  try {
    const usage = await getTenantUsage(tenantId);
    await supabase.from('usage_snapshots').insert({
      tenant_id: tenantId,
      used_bytes: usage.usedBytes,
    });
    return usage;
  } catch (err) {
    console.error('[CampusDrive] Snapshot error:', err.message);
    return null;
  }
}

module.exports = { formatBytes, getTenantUsage, recordUsageSnapshot };
