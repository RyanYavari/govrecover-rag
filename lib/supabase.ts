import { createClient } from '@supabase/supabase-js';

// Supabase configuration
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceRoleKey) {
  throw new Error(
    'Missing Supabase environment variables. Please check SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local'
  );
}

/**
 * Supabase client instance
 * Uses service role key for full database access (server-side only)
 *
 * WARNING: Never expose this client to the frontend!
 * The service role key bypasses Row Level Security (RLS).
 */
export const supabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});

/**
 * Type definition for the documents table
 * Matches the schema defined in scripts/setup_db.sql
 */
export interface Document {
  id: string;
  content: string;
  metadata: {
    state: string;
    type: string;
    source: string;
    page?: number;
    section?: string;
    parent_section?: string;
  };
  embedding: number[];
  searchable_text: string;
  created_at: string;
}
