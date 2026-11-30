-- ==============================================================================
-- Craftly Corpus Generator - Supabase Database & Storage Setup
-- Run this script in the Supabase SQL Editor (Dashboard > SQL Editor > New Query)
-- ==============================================================================

-- 1. Profiles Table
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  full_name TEXT,
  role TEXT NOT NULL DEFAULT 'contributor' CHECK (role IN ('contributor', 'admin')),
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Enable RLS on profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Profiles Policies
DROP POLICY IF EXISTS "Authenticated users can read profiles" ON public.profiles;
CREATE POLICY "Authenticated users can read profiles"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Users can update own profile or admins can update any" ON public.profiles;
CREATE POLICY "Users can update own profile or admins can update any"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = id 
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
  )
  WITH CHECK (
    auth.uid() = id 
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
  );

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = id);

-- Trigger to automatically create a profile record when a new user signs up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, role)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    COALESCE(NEW.raw_user_meta_data->>'role', 'contributor')
  )
  ON CONFLICT (id) DO UPDATE
  SET 
    email = EXCLUDED.email,
    full_name = COALESCE(EXCLUDED.full_name, public.profiles.full_name);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();


-- 2. Corpus Uploads Table
CREATE TABLE IF NOT EXISTS public.corpus_uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id UUID NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  original_filename TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/zip',
  dataset_name TEXT NOT NULL DEFAULT 'default-corpus',
  model_version TEXT NOT NULL DEFAULT 'v1.0',
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'completed', 'failed')),
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indices for performance
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_uploaded_by ON public.corpus_uploads(uploaded_by);
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_created_at ON public.corpus_uploads(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_corpus_uploads_status ON public.corpus_uploads(status);

-- Enable RLS on corpus_uploads
ALTER TABLE public.corpus_uploads ENABLE ROW LEVEL SECURITY;

-- Corpus Uploads Policies:
-- Select: Contributors see their own uploads; Admins see all uploads
DROP POLICY IF EXISTS "Contributors see own uploads and Admins see all" ON public.corpus_uploads;
CREATE POLICY "Contributors see own uploads and Admins see all"
  ON public.corpus_uploads
  FOR SELECT
  TO authenticated
  USING (
    uploaded_by = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
  );

-- Insert: Contributors can only insert uploads where uploaded_by = auth.uid()
DROP POLICY IF EXISTS "Contributors can insert their own uploads" ON public.corpus_uploads;
CREATE POLICY "Contributors can insert their own uploads"
  ON public.corpus_uploads
  FOR INSERT
  TO authenticated
  WITH CHECK (
    uploaded_by = auth.uid()
  );

-- Update: Contributors can update their own uploads; Admins can update any
DROP POLICY IF EXISTS "Contributors can update own uploads and Admins can update any" ON public.corpus_uploads;
CREATE POLICY "Contributors can update own uploads and Admins can update any"
  ON public.corpus_uploads
  FOR UPDATE
  TO authenticated
  USING (
    uploaded_by = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
  )
  WITH CHECK (
    uploaded_by = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
  );

-- Delete: Admins or uploader can delete
DROP POLICY IF EXISTS "Contributors or Admins can delete uploads" ON public.corpus_uploads;
CREATE POLICY "Contributors or Admins can delete uploads"
  ON public.corpus_uploads
  FOR DELETE
  TO authenticated
  USING (
    uploaded_by = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
  );


-- 3. Storage Bucket Configuration
-- Create private bucket 'corpus-archives' if it does not exist
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'corpus-archives',
  'corpus-archives',
  false,
  1073741824, -- 1 GB limit
  ARRAY['application/zip', 'application/x-zip-compressed', 'application/octet-stream', 'multipart/x-zip']
)
ON CONFLICT (id) DO UPDATE
SET 
  public = false,
  allowed_mime_types = ARRAY['application/zip', 'application/x-zip-compressed', 'application/octet-stream', 'multipart/x-zip'];

-- Storage Bucket RLS Policies:
-- Upload policy: strictly enforces (storage.foldername(name))[1] = auth.uid()::text
DROP POLICY IF EXISTS "Allow authenticated uploads to user folder" ON storage.objects;
CREATE POLICY "Allow authenticated uploads to user folder"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'corpus-archives'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Download/Read policy: uploader can read/download their files; Admins can read/download all
DROP POLICY IF EXISTS "Allow user to read own archives or admin to read all" ON storage.objects;
CREATE POLICY "Allow user to read own archives or admin to read all"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'corpus-archives'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
    )
  );

-- Allow delete for uploader or admin
DROP POLICY IF EXISTS "Allow user or admin to delete objects" ON storage.objects;
CREATE POLICY "Allow user or admin to delete objects"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'corpus-archives'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
    )
  );

-- Enable realtime on corpus_uploads table
ALTER PUBLICATION supabase_realtime ADD TABLE public.corpus_uploads;


-- 4. CLI API Keys Table (Admin-only key management for Edge Function corpus-cli)
CREATE TABLE IF NOT EXISTS public.cli_api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_used_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cli_api_keys_key_hash ON public.cli_api_keys(key_hash);
CREATE INDEX IF NOT EXISTS idx_cli_api_keys_is_active ON public.cli_api_keys(is_active);

-- Ensure authenticated role has table privileges (RLS restricts actual rows to admins)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cli_api_keys TO authenticated;

ALTER TABLE public.cli_api_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can read CLI API keys" ON public.cli_api_keys;
CREATE POLICY "Admins can read CLI API keys"
  ON public.cli_api_keys
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid() AND lower(trim(profiles.role)) = 'admin'
    )
  );

DROP POLICY IF EXISTS "Admins can create CLI API keys" ON public.cli_api_keys;
CREATE POLICY "Admins can create CLI API keys"
  ON public.cli_api_keys
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid() AND lower(trim(profiles.role)) = 'admin'
    )
  );

DROP POLICY IF EXISTS "Admins can update CLI API keys" ON public.cli_api_keys;
CREATE POLICY "Admins can update CLI API keys"
  ON public.cli_api_keys
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid() AND lower(trim(profiles.role)) = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid() AND lower(trim(profiles.role)) = 'admin'
    )
  );

DROP POLICY IF EXISTS "Admins can delete CLI API keys" ON public.cli_api_keys;
CREATE POLICY "Admins can delete CLI API keys"
  ON public.cli_api_keys
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE profiles.id = auth.uid() AND lower(trim(profiles.role)) = 'admin'
    )
  );
