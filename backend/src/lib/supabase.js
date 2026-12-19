const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const STORAGE_BUCKET = process.env.SUPABASE_STORAGE_BUCKET || 'campusdrive-files';

if (!supabaseUrl || !supabaseServiceKey) {
  console.warn(
    '[CampusDrive] Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Set them in environment variables.'
  );
}

// Stateless client using service_role key on the server only (never exposed to browser)
const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseServiceKey || 'placeholder-key',
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  }
);

module.exports = { supabase, STORAGE_BUCKET };
