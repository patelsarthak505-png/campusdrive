const express = require('express');
const crypto = require('crypto');
const path = require('path');
const multer = require('multer');
const { supabase, STORAGE_BUCKET } = require('../lib/supabase');
const { requireAuth } = require('../middleware/auth');
const SYSTEM_PARAMS = require('../config/systemParams');
const { formatBytes, getTenantUsage, recordUsageSnapshot } = require('../utils/quota');
const { logActivity } = require('../utils/activity');

const router = express.Router();

// Stateless memoryStorage: files NEVER touch the Render server's local disk
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: SYSTEM_PARAMS.QUOTA_PER_TENANT_BYTES + 1024 * 1024, // let our quota handler return exact numbers
  },
});

function isAllowedFile(originalName, mimeType) {
  const ext = path.extname(originalName || '').toLowerCase();
  const extOk = SYSTEM_PARAMS.ALLOWED_EXTENSIONS.includes(ext);
  const mimeOk = SYSTEM_PARAMS.ALLOWED_MIME_TYPES.includes(mimeType);
  return extOk && mimeOk;
}

/**
 * Deletes a storage object from Supabase Storage ONLY if no remaining
 * file_versions row in this tenant still references that storage_key (dedup-safe).
 */
async function deleteObjectIfUnreferenced(tenantId, storageKey) {
  const { count, error } = await supabase
    .from('file_versions')
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('storage_key', storageKey);

  if (!error && count === 0) {
    const { error: rmErr } = await supabase.storage.from(STORAGE_BUCKET).remove([storageKey]);
    if (rmErr) {
      console.error('[storage.remove]', rmErr.message);
    }
  }
}

/**
 * Enforces MAX_VERSIONS_KEPT (3): deletes any older versions beyond the latest 3
 * and removes their cloud objects if unreferenced.
 */
async function pruneOldVersions(tenantId, fileId) {
  const { data: versions, error } = await supabase
    .from('file_versions')
    .select('id, version_number, storage_key')
    .eq('file_id', fileId)
    .eq('tenant_id', tenantId)
    .order('version_number', { ascending: false });

  if (error || !versions) return;

  const toPrune = versions.slice(SYSTEM_PARAMS.MAX_VERSIONS_KEPT);
  for (const oldVer of toPrune) {
    await supabase.from('file_versions').delete().eq('id', oldVer.id);
    await deleteObjectIfUnreferenced(tenantId, oldVer.storage_key);
  }
}

/**
 * GET /api/files
 * Lists all files and their stored versions belonging strictly to req.user.tenantId.
 */
router.get('/', requireAuth, async (req, res) => {
  try {
    const { data: files, error } = await supabase
      .from('files')
      .select(`
        id,
        name,
        mime_type,
        current_version_number,
        created_at,
        updated_at,
        file_versions (
          id,
          version_number,
          size_bytes,
          content_hash,
          is_deduplicated,
          mime_type,
          uploaded_by_name,
          created_at
        )
      `)
      .eq('tenant_id', req.user.tenantId)
      .order('updated_at', { ascending: false });

    if (error) throw error;

    const formatted = (files || []).map((f) => {
      const sortedVersions = (f.file_versions || []).sort(
        (a, b) => b.version_number - a.version_number
      );
      const latest = sortedVersions[0] || null;
      return {
        id: f.id,
        name: f.name,
        mimeType: f.mime_type,
        currentVersionNumber: f.current_version_number,
        latestSizeBytes: latest ? Number(latest.size_bytes) : 0,
        latestVersionId: latest ? latest.id : null,
        isDeduplicated: latest ? latest.is_deduplicated : false,
        versionCount: sortedVersions.length,
        versions: sortedVersions.map((v) => ({
          id: v.id,
          versionNumber: v.version_number,
          sizeBytes: Number(v.size_bytes),
          contentHash: v.content_hash,
          isDeduplicated: v.is_deduplicated,
          uploadedByName: v.uploaded_by_name,
          createdAt: v.created_at,
        })),
        updatedAt: f.updated_at,
      };
    });

    const usage = await getTenantUsage(req.user.tenantId);

    return res.json({ files: formatted, usage, systemParams: SYSTEM_PARAMS });
  } catch (err) {
    console.error('[GET /api/files]', err);
    return res.status(500).json({ error: 'Failed to list files.' });
  }
});

/**
 * POST /api/files
 * Uploads a file to Supabase Object Storage (never local disk).
 * - Rejects disallowed file types (only PDF, PNG, JPG, DOCX)
 * - Deduplicates identical content by SHA-256 hash within the tenant
 * - Enforces 15 MB per-tenant quota with exact numbers
 * - Creates a new version if filename already exists and prunes beyond latest 3 versions
 */
router.post('/', requireAuth, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file provided. Attach a file under field name "file".' });
    }

    const originalName = path.basename(req.file.originalname).trim();
    const mimeType = req.file.mimetype;
    const buffer = req.file.buffer;
    const sizeBytes = req.file.size;

    // 1. Validate allowed file types
    if (!isAllowedFile(originalName, mimeType)) {
      return res.status(400).json({
        error: `Unsupported file type (${path.extname(originalName) || mimeType}). Only ${SYSTEM_PARAMS.ALLOWED_TYPES_LABEL} files are allowed.`,
        allowedTypes: SYSTEM_PARAMS.ALLOWED_EXTENSIONS,
      });
    }

    // 2. Compute SHA-256 content hash for deduplication (Bonus feature)
    const contentHash = crypto.createHash('sha256').update(buffer).digest('hex');

    const { data: existingHashRow } = await supabase
      .from('file_versions')
      .select('storage_key, size_bytes')
      .eq('tenant_id', req.user.tenantId)
      .eq('content_hash', contentHash)
      .limit(1)
      .maybeSingle();

    const isDeduplicated = Boolean(existingHashRow);
    const additionalBytes = isDeduplicated ? 0 : sizeBytes;

    // 3. Enforce tenant quota with exact numbers
    const usageBefore = await getTenantUsage(req.user.tenantId);
    if (usageBefore.usedBytes + additionalBytes > SYSTEM_PARAMS.QUOTA_PER_TENANT_BYTES) {
      return res.status(413).json({
        error: `Quota exceeded: "${originalName}" is ${formatBytes(sizeBytes)} (${sizeBytes} bytes), but only ${formatBytes(usageBefore.remainingBytes)} (${usageBefore.remainingBytes} bytes) remains out of your ${SYSTEM_PARAMS.QUOTA_PER_TENANT_MB} MB (${SYSTEM_PARAMS.QUOTA_PER_TENANT_BYTES} bytes) tenant quota (currently using ${formatBytes(usageBefore.usedBytes)}).`,
        quota: {
          usedBytes: usageBefore.usedBytes,
          remainingBytes: usageBefore.remainingBytes,
          quotaBytes: SYSTEM_PARAMS.QUOTA_PER_TENANT_BYTES,
          attemptedFileBytes: sizeBytes,
        },
      });
    }

    // 4. Upload to Supabase Object Storage (only if not deduplicated)
    let storageKey;
    if (isDeduplicated) {
      storageKey = existingHashRow.storage_key;
    } else {
      const ext = path.extname(originalName).toLowerCase();
      storageKey = `tenants/${req.user.tenantId}/${contentHash}${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(storageKey, buffer, {
          contentType: mimeType,
          upsert: true,
        });

      if (uploadErr) {
        console.error('[supabase.storage.upload]', uploadErr);
        return res.status(502).json({
          error: `Cloud object storage upload failed: ${uploadErr.message}`,
        });
      }
    }

    // 5. Create or update logical file row + insert version
    const { data: existingFile } = await supabase
      .from('files')
      .select('*')
      .eq('tenant_id', req.user.tenantId)
      .eq('name', originalName)
      .maybeSingle();

    let fileRow;
    let nextVersionNumber;

    if (existingFile) {
      nextVersionNumber = existingFile.current_version_number + 1;
      const { data: updated, error: updErr } = await supabase
        .from('files')
        .update({
          current_version_number: nextVersionNumber,
          mime_type: mimeType,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existingFile.id)
        .select()
        .single();
      if (updErr) throw updErr;
      fileRow = updated;
    } else {
      nextVersionNumber = 1;
      const { data: inserted, error: insErr } = await supabase
        .from('files')
        .insert({
          tenant_id: req.user.tenantId,
          name: originalName,
          mime_type: mimeType,
          current_version_number: 1,
          created_by: req.user.userId,
        })
        .select()
        .single();
      if (insErr) throw insErr;
      fileRow = inserted;
    }

    const { data: versionRow, error: verErr } = await supabase
      .from('file_versions')
      .insert({
        file_id: fileRow.id,
        tenant_id: req.user.tenantId,
        version_number: nextVersionNumber,
        storage_key: storageKey,
        content_hash: contentHash,
        size_bytes: sizeBytes,
        mime_type: mimeType,
        is_deduplicated: isDeduplicated,
        uploaded_by: req.user.userId,
        uploaded_by_name: req.user.name,
      })
      .select()
      .single();

    if (verErr) throw verErr;

    // 6. Keep only latest 3 versions (older versions deleted automatically)
    await pruneOldVersions(req.user.tenantId, fileRow.id);

    // 7. Log activity & record usage snapshot
    await logActivity({
      tenantId: req.user.tenantId,
      userId: req.user.userId,
      actorName: req.user.name,
      action: 'upload',
      fileName: originalName,
      details: `v${nextVersionNumber} (${formatBytes(sizeBytes)})${isDeduplicated ? ' · Deduplicated (0 B added)' : ''}`,
    });

    const usageAfter = await recordUsageSnapshot(req.user.tenantId);

    return res.status(201).json({
      message: isDeduplicated
        ? `Uploaded "${originalName}" v${nextVersionNumber} (deduplicated — 0 extra bytes counted).`
        : `Uploaded "${originalName}" v${nextVersionNumber} (${formatBytes(sizeBytes)}).`,
      file: {
        id: fileRow.id,
        name: fileRow.name,
        versionNumber: nextVersionNumber,
        versionId: versionRow.id,
        sizeBytes,
        isDeduplicated,
      },
      usage: usageAfter,
    });
  } catch (err) {
    console.error('[POST /api/files]', err);
    return res.status(500).json({ error: 'File upload failed.' });
  }
});

/**
 * GET /api/files/:id/download?versionId=...&inline=1
 * Downloads or previews (inline=1) a file strictly within the caller's tenant.
 */
router.get('/:id/download', requireAuth, async (req, res) => {
  try {
    const fileId = req.params.id;
    const versionId = req.query.versionId;
    const inline = req.query.inline === '1';

    // Strict tenant isolation check
    const { data: file, error: fileErr } = await supabase
      .from('files')
      .select('id, tenant_id, name, mime_type')
      .eq('id', fileId)
      .maybeSingle();

    if (fileErr) throw fileErr;
    if (!file) {
      return res.status(404).json({ error: 'File not found.' });
    }
    if (file.tenant_id !== req.user.tenantId) {
      return res.status(403).json({
        error: 'Tenant isolation violation: you cannot access another tenant’s files.',
      });
    }

    let versionQuery = supabase
      .from('file_versions')
      .select('*')
      .eq('file_id', file.id)
      .eq('tenant_id', req.user.tenantId);

    if (versionId) {
      versionQuery = versionQuery.eq('id', versionId);
    } else {
      versionQuery = versionQuery.order('version_number', { ascending: false }).limit(1);
    }

    const { data: version, error: verErr } = await versionQuery.maybeSingle();
    if (verErr) throw verErr;
    if (!version) {
      return res.status(404).json({ error: 'Requested file version not found.' });
    }

    const { data: blob, error: dlErr } = await supabase.storage
      .from(STORAGE_BUCKET)
      .download(version.storage_key);

    if (dlErr || !blob) {
      return res.status(502).json({ error: 'Failed to retrieve object from cloud storage.' });
    }

    const arrayBuffer = await blob.arrayBuffer();
    const fileBuffer = Buffer.from(arrayBuffer);

    await logActivity({
      tenantId: req.user.tenantId,
      userId: req.user.userId,
      actorName: req.user.name,
      action: 'download',
      fileName: file.name,
      details: `${inline ? 'Previewed' : 'Downloaded'} v${version.version_number}`,
    });

    res.setHeader('Content-Type', version.mime_type || file.mime_type);
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(file.name)}"`
    );
    res.setHeader('Content-Length', fileBuffer.length);
    return res.send(fileBuffer);
  } catch (err) {
    console.error('[GET /api/files/:id/download]', err);
    return res.status(500).json({ error: 'Failed to download file.' });
  }
});

/**
 * POST /api/files/:id/restore/:versionId
 * Restores an older version as the new active version (dedup-backed, 0 extra bytes).
 */
router.post('/:id/restore/:versionId', requireAuth, async (req, res) => {
  try {
    const { id: fileId, versionId } = req.params;

    const { data: file } = await supabase
      .from('files')
      .select('*')
      .eq('id', fileId)
      .maybeSingle();

    if (!file) return res.status(404).json({ error: 'File not found.' });
    if (file.tenant_id !== req.user.tenantId) {
      return res.status(403).json({
        error: 'Tenant isolation violation: you cannot restore another tenant’s file.',
      });
    }

    const { data: targetVersion } = await supabase
      .from('file_versions')
      .select('*')
      .eq('id', versionId)
      .eq('file_id', file.id)
      .eq('tenant_id', req.user.tenantId)
      .maybeSingle();

    if (!targetVersion) {
      return res.status(404).json({ error: 'Version not found.' });
    }

    const nextVersionNumber = file.current_version_number + 1;

    await supabase
      .from('files')
      .update({
        current_version_number: nextVersionNumber,
        mime_type: targetVersion.mime_type,
        updated_at: new Date().toISOString(),
      })
      .eq('id', file.id);

    await supabase.from('file_versions').insert({
      file_id: file.id,
      tenant_id: req.user.tenantId,
      version_number: nextVersionNumber,
      storage_key: targetVersion.storage_key,
      content_hash: targetVersion.content_hash,
      size_bytes: targetVersion.size_bytes,
      mime_type: targetVersion.mime_type,
      is_deduplicated: true,
      uploaded_by: req.user.userId,
      uploaded_by_name: req.user.name,
    });

    await pruneOldVersions(req.user.tenantId, file.id);

    await logActivity({
      tenantId: req.user.tenantId,
      userId: req.user.userId,
      actorName: req.user.name,
      action: 'restore',
      fileName: file.name,
      details: `Restored v${targetVersion.version_number} as v${nextVersionNumber}`,
    });

    const usage = await recordUsageSnapshot(req.user.tenantId);

    return res.json({
      message: `Restored "${file.name}" v${targetVersion.version_number} as v${nextVersionNumber}.`,
      usage,
    });
  } catch (err) {
    console.error('[POST /api/files/:id/restore/:versionId]', err);
    return res.status(500).json({ error: 'Failed to restore version.' });
  }
});

/**
 * POST /api/files/:id/share
 * Creates a public share link that expires in SHARE_LINK_EXPIRY_MINUTES (10 min).
 */
router.post('/:id/share', requireAuth, async (req, res) => {
  try {
    const fileId = req.params.id;
    const { versionId } = req.body || {};

    const { data: file } = await supabase
      .from('files')
      .select('id, tenant_id, name')
      .eq('id', fileId)
      .maybeSingle();

    if (!file) return res.status(404).json({ error: 'File not found.' });
    if (file.tenant_id !== req.user.tenantId) {
      return res.status(403).json({
        error: 'Tenant isolation violation: you cannot share another tenant’s file.',
      });
    }

    let versionQuery = supabase
      .from('file_versions')
      .select('id, version_number')
      .eq('file_id', file.id)
      .eq('tenant_id', req.user.tenantId);

    if (versionId) {
      versionQuery = versionQuery.eq('id', versionId);
    } else {
      versionQuery = versionQuery.order('version_number', { ascending: false }).limit(1);
    }

    const { data: version } = await versionQuery.maybeSingle();
    if (!version) return res.status(404).json({ error: 'File version not found.' });

    const token = crypto.randomBytes(24).toString('hex');
    const expiresAt = new Date(
      Date.now() + SYSTEM_PARAMS.SHARE_LINK_EXPIRY_MINUTES * 60 * 1000
    ).toISOString();

    const { error: insErr } = await supabase.from('share_links').insert({
      token,
      file_id: file.id,
      version_id: version.id,
      tenant_id: req.user.tenantId,
      created_by: req.user.userId,
      expires_at: expiresAt,
    });

    if (insErr) throw insErr;

    await logActivity({
      tenantId: req.user.tenantId,
      userId: req.user.userId,
      actorName: req.user.name,
      action: 'share',
      fileName: file.name,
      details: `Created ${SYSTEM_PARAMS.SHARE_LINK_EXPIRY_MINUTES}-min share link for v${version.version_number}`,
    });

    const baseUrl =
      process.env.PUBLIC_API_URL || `${req.protocol}://${req.get('host')}`;
    const shareUrl = `${baseUrl.replace(/\/$/, '')}/s/${token}`;

    return res.status(201).json({
      token,
      shareUrl,
      expiresAt,
      expiresInMinutes: SYSTEM_PARAMS.SHARE_LINK_EXPIRY_MINUTES,
    });
  } catch (err) {
    console.error('[POST /api/files/:id/share]', err);
    return res.status(500).json({ error: 'Failed to create share link.' });
  }
});

/**
 * DELETE /api/files/:id
 * Deletes a file and all its versions, removes unreferenced objects from Supabase Storage,
 * and frees tenant quota immediately.
 */
router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const fileId = req.params.id;

    const { data: file } = await supabase
      .from('files')
      .select('id, tenant_id, name')
      .eq('id', fileId)
      .maybeSingle();

    if (!file) return res.status(404).json({ error: 'File not found.' });
    if (file.tenant_id !== req.user.tenantId) {
      return res.status(403).json({
        error: 'Tenant isolation violation: you cannot delete another tenant’s file.',
      });
    }

    const { data: versions } = await supabase
      .from('file_versions')
      .select('storage_key')
      .eq('file_id', file.id)
      .eq('tenant_id', req.user.tenantId);

    const storageKeys = [...new Set((versions || []).map((v) => v.storage_key))];

    // Deleting the file cascades to file_versions and share_links
    const { error: delErr } = await supabase.from('files').delete().eq('id', file.id);
    if (delErr) throw delErr;

    // Clean up cloud storage objects not referenced by any other file
    for (const key of storageKeys) {
      await deleteObjectIfUnreferenced(req.user.tenantId, key);
    }

    await logActivity({
      tenantId: req.user.tenantId,
      userId: req.user.userId,
      actorName: req.user.name,
      action: 'delete',
      fileName: file.name,
      details: `Deleted file and freed storage quota immediately`,
    });

    const usage = await recordUsageSnapshot(req.user.tenantId);

    return res.json({
      message: `Deleted "${file.name}" and freed its quota immediately.`,
      usage,
    });
  } catch (err) {
    console.error('[DELETE /api/files/:id]', err);
    return res.status(500).json({ error: 'Failed to delete file.' });
  }
});

module.exports = router;
