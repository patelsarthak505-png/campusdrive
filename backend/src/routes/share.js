const express = require('express');
const { supabase, STORAGE_BUCKET } = require('../lib/supabase');
const { logActivity } = require('../utils/activity');
const SYSTEM_PARAMS = require('../config/systemParams');

const router = express.Router();

/**
 * GET /s/:token
 * Public expiring share-link download endpoint.
 * - Anyone with the link can download until expires_at.
 * - After expiry, returns HTTP 410 Gone with a clear message.
 */
router.get('/:token', async (req, res) => {
  try {
    const { token } = req.params;

    const { data: link, error } = await supabase
      .from('share_links')
      .select(`
        id,
        token,
        tenant_id,
        expires_at,
        download_count,
        files ( name, mime_type ),
        file_versions ( version_number, storage_key, mime_type )
      `)
      .eq('token', token)
      .maybeSingle();

    if (error) throw error;
    if (!link || !link.files || !link.file_versions) {
      return res.status(404).json({
        error: 'Share link not found',
        message: 'This share link does not exist or the file was deleted.',
      });
    }

    const now = new Date();
    const expiresAt = new Date(link.expires_at);

    if (now > expiresAt) {
      return res.status(410).json({
        error: 'Share link expired',
        message: `This share link expired on ${expiresAt.toUTCString()} (links expire after ${SYSTEM_PARAMS.SHARE_LINK_EXPIRY_MINUTES} minutes). Request a new link from the file owner.`,
        expiredAt: link.expires_at,
      });
    }

    const { data: blob, error: dlErr } = await supabase.storage
      .from(STORAGE_BUCKET)
      .download(link.file_versions.storage_key);

    if (dlErr || !blob) {
      return res.status(502).json({ error: 'Unable to fetch file from cloud object storage.' });
    }

    const fileBuffer = Buffer.from(await blob.arrayBuffer());

    // Increment download counter & log tenant activity
    await supabase
      .from('share_links')
      .update({ download_count: (link.download_count || 0) + 1 })
      .eq('id', link.id);

    await logActivity({
      tenantId: link.tenant_id,
      userId: null,
      actorName: 'Public Share Link',
      action: 'download',
      fileName: link.files.name,
      details: `Downloaded v${link.file_versions.version_number} via expiring share link`,
    });

    res.setHeader('Content-Type', link.file_versions.mime_type || link.files.mime_type);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(link.files.name)}"`
    );
    res.setHeader('Content-Length', fileBuffer.length);
    return res.send(fileBuffer);
  } catch (err) {
    console.error('[GET /s/:token]', err);
    return res.status(500).json({ error: 'Failed to process share link.' });
  }
});

module.exports = router;
