import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const SUPABASE_URL = 'https://pxaispajyxpboqpjjwoe.supabase.co';
const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB4YWlzcGFqeXhwYm9xcGpqd29lIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODM5NjMxMzMsImV4cCI6MjA5OTUzOTEzM30.2WjdA3eQxPiqB4W4cp9BhI_24LlxXSx5whPdIxeKTBw';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
