const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { supabase } = require('../lib/supabase');
const { signToken, requireAuth } = require('../middleware/auth');
const { logActivity } = require('../utils/activity');
const { recordUsageSnapshot } = require('../utils/quota');

const router = express.Router();

function generateInviteCode(tenantName) {
  const prefix = tenantName
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 4)
    .padEnd(4, 'X');
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${suffix}`;
}

/**
 * POST /api/auth/signup
 * Creates a new tenant (club/department) and registers the caller as its 'owner'.
 */
router.post('/signup', async (req, res) => {
  try {
    const { tenantName, name, email, password } = req.body || {};
    if (!tenantName || !name || !email || !password) {
      return res.status(400).json({ error: 'tenantName, name, email, and password are required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const normalizedEmail = email.trim().toLowerCase();

    // Check if email already exists
    const { data: existingUser } = await supabase
      .from('users')
      .select('id')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (existingUser) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    // 1. Create tenant
    const inviteCode = generateInviteCode(tenantName.trim());
    const { data: tenant, error: tenantErr } = await supabase
      .from('tenants')
      .insert({ name: tenantName.trim(), invite_code: inviteCode })
      .select()
      .single();

    if (tenantErr) throw tenantErr;

    // 2. Create owner user
    const passwordHash = await bcrypt.hash(password, 10);
    const { data: user, error: userErr } = await supabase
      .from('users')
      .insert({
        tenant_id: tenant.id,
        name: name.trim(),
        email: normalizedEmail,
        password_hash: passwordHash,
        role: 'owner',
      })
      .select('id, tenant_id, name, email, role, created_at')
      .single();

    if (userErr) {
      await supabase.from('tenants').delete().eq('id', tenant.id);
      throw userErr;
    }

    await logActivity({
      tenantId: tenant.id,
      userId: user.id,
      actorName: user.name,
      action: 'signup',
      details: `Created workspace "${tenant.name}" as owner`,
    });
    await recordUsageSnapshot(tenant.id);

    const token = signToken({
      userId: user.id,
      tenantId: tenant.id,
      role: user.role,
      name: user.name,
      email: user.email,
    });

    return res.status(201).json({
      token,
      user,
      tenant: {
        id: tenant.id,
        name: tenant.name,
        inviteCode: tenant.invite_code,
      },
    });
  } catch (err) {
    console.error('[auth/signup]', err);
    return res.status(500).json({ error: 'Failed to create tenant workspace.' });
  }
});

/**
 * POST /api/auth/join
 * Joins an existing tenant using its invite code with role = 'member'.
 */
router.post('/join', async (req, res) => {
  try {
    const { inviteCode, name, email, password } = req.body || {};
    if (!inviteCode || !name || !email || !password) {
      return res.status(400).json({ error: 'inviteCode, name, email, and password are required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const normalizedCode = inviteCode.trim().toUpperCase();
    const normalizedEmail = email.trim().toLowerCase();

    const { data: tenant, error: tenantErr } = await supabase
      .from('tenants')
      .select('*')
      .eq('invite_code', normalizedCode)
      .maybeSingle();

    if (tenantErr) throw tenantErr;
    if (!tenant) {
      return res.status(404).json({ error: 'Invalid invite code. Check with your tenant owner.' });
    }

    const { data: existingUser } = await supabase
      .from('users')
      .select('id')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (existingUser) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const { data: user, error: userErr } = await supabase
      .from('users')
      .insert({
        tenant_id: tenant.id,
        name: name.trim(),
        email: normalizedEmail,
        password_hash: passwordHash,
        role: 'member',
      })
      .select('id, tenant_id, name, email, role, created_at')
      .single();

    if (userErr) throw userErr;

    await logActivity({
      tenantId: tenant.id,
      userId: user.id,
      actorName: user.name,
      action: 'join',
      details: `Joined workspace "${tenant.name}" as member`,
    });

    const token = signToken({
      userId: user.id,
      tenantId: tenant.id,
      role: user.role,
      name: user.name,
      email: user.email,
    });

    return res.status(201).json({
      token,
      user,
      tenant: {
        id: tenant.id,
        name: tenant.name,
        inviteCode: tenant.invite_code,
      },
    });
  } catch (err) {
    console.error('[auth/join]', err);
    return res.status(500).json({ error: 'Failed to join tenant workspace.' });
  }
});

/**
 * POST /api/auth/login
 * Authenticates an existing owner or member and returns a stateless JWT.
 */
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const { data: user, error } = await supabase
      .from('users')
      .select('id, tenant_id, name, email, password_hash, role, tenants(id, name, invite_code)')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (error) throw error;
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signToken({
      userId: user.id,
      tenantId: user.tenant_id,
      role: user.role,
      name: user.name,
      email: user.email,
    });

    return res.json({
      token,
      user: {
        id: user.id,
        tenant_id: user.tenant_id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
      tenant: {
        id: user.tenants.id,
        name: user.tenants.name,
        inviteCode: user.role === 'owner' ? user.tenants.invite_code : user.tenants.invite_code,
      },
    });
  } catch (err) {
    console.error('[auth/login]', err);
    return res.status(500).json({ error: 'Login failed.' });
  }
});

/**
 * GET /api/auth/me
 * Returns current authenticated user and tenant metadata.
 */
router.get('/me', requireAuth, async (req, res) => {
  try {
    const { data: tenant, error } = await supabase
      .from('tenants')
      .select('id, name, invite_code, created_at')
      .eq('id', req.user.tenantId)
      .single();

    if (error || !tenant) {
      return res.status(404).json({ error: 'Tenant not found.' });
    }

    const { data: members } = await supabase
      .from('users')
      .select('id, name, email, role, created_at')
      .eq('tenant_id', req.user.tenantId)
      .order('created_at', { ascending: true });

    return res.json({
      user: req.user,
      tenant: {
        id: tenant.id,
        name: tenant.name,
        inviteCode: tenant.invite_code,
        memberCount: (members || []).length,
        members: members || [],
      },
    });
  } catch (err) {
    console.error('[auth/me]', err);
    return res.status(500).json({ error: 'Failed to load session.' });
  }
});

module.exports = router;
