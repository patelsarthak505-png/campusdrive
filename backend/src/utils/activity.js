const { supabase } = require('../lib/supabase');

/**
 * Logs a tenant activity event (upload, download, share, restore, delete, signup, join).
 */
async function logActivity({ tenantId, userId = null, actorName, action, fileName = null, details = '' }) {
  try {
    await supabase.from('activity_logs').insert({
      tenant_id: tenantId,
      user_id: userId,
      actor_name: actorName || 'System',
      action,
      file_name: fileName,
      details,
    });
  } catch (err) {
    console.error('[CampusDrive] Failed to write activity log:', err.message);
  }
}

module.exports = { logActivity };
