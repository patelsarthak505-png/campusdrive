const express = require('express');
const { supabase } = require('../lib/supabase');
const { requireAuth } = require('../middleware/auth');
const { getTenantUsage } = require('../utils/quota');
const SYSTEM_PARAMS = require('../config/systemParams');

const router = express.Router();

/**
 * GET /api/tenants/:id/usage
 * Returns tenant quota meter, deduplication savings, and usage-over-time history.
 * Enforces strict tenant isolation: callers can only query their own tenant ID.
 */
router.get('/:id/usage', requireAuth, async (req, res) => {
  try {
    const requestedTenantId = req.params.id;
    if (requestedTenantId !== req.user.tenantId) {
      return res.status(403).json({
        error: 'Tenant isolation violation: you cannot view another tenant’s usage.',
      });
    }

    const usage = await getTenantUsage(req.user.tenantId);

    const { data: history, error: histErr } = await supabase
      .from('usage_snapshots')
      .select('used_bytes, recorded_at')
      .eq('tenant_id', req.user.tenantId)
      .order('recorded_at', { ascending: true })
      .limit(40);

    if (histErr) throw histErr;

    return res.json({
      tenantId: req.user.tenantId,
      usage,
      history: (history || []).map((h) => ({
        usedBytes: Number(h.used_bytes),
        recordedAt: h.recorded_at,
      })),
      systemParams: {
        quotaPerTenantMB: SYSTEM_PARAMS.QUOTA_PER_TENANT_MB,
        shareLinkExpiryMinutes: SYSTEM_PARAMS.SHARE_LINK_EXPIRY_MINUTES,
        maxVersionsKept: SYSTEM_PARAMS.MAX_VERSIONS_KEPT,
        allowedFileTypes: SYSTEM_PARAMS.ALLOWED_EXTENSIONS,
      },
    });
  } catch (err) {
    console.error('[GET /api/tenants/:id/usage]', err);
    return res.status(500).json({ error: 'Failed to retrieve tenant usage.' });
  }
});

/**
 * GET /api/tenants/:id/activity
 * Returns the activity log for the authenticated tenant.
 */
router.get('/:id/activity', requireAuth, async (req, res) => {
  try {
    const requestedTenantId = req.params.id;
    if (requestedTenantId !== req.user.tenantId) {
      return res.status(403).json({
        error: 'Tenant isolation violation: you cannot view another tenant’s activity log.',
      });
    }

    const { data: logs, error } = await supabase
      .from('activity_logs')
      .select('id, actor_name, action, file_name, details, created_at')
      .eq('tenant_id', req.user.tenantId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) throw error;

    return res.json({ logs: logs || [] });
  } catch (err) {
    console.error('[GET /api/tenants/:id/activity]', err);
    return res.status(500).json({ error: 'Failed to retrieve activity log.' });
  }
});

module.exports = router;
