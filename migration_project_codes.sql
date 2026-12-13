-- Migration: Multiple project codes per project
-- Run this in Supabase SQL Editor

-- 1. New table: project activity codes
CREATE TABLE public.project_codes (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  code       TEXT NOT NULL,
  label      TEXT,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(project_id, code)
);

-- 2. Add project_code_id to timesheets (nullable for backward compatibility)
ALTER TABLE public.timesheets
  ADD COLUMN project_code_id UUID REFERENCES public.project_codes(id) ON DELETE SET NULL;

-- 3. Fix MANUAL check constraint on timesheets
--    (the app inserts 'MANUAL' for manual entries but original schema didn't allow it)
ALTER TABLE public.timesheets
  DROP CONSTRAINT IF EXISTS timesheets_location_status_in_check;
ALTER TABLE public.timesheets
  DROP CONSTRAINT IF EXISTS timesheets_location_status_out_check;
ALTER TABLE public.timesheets
  ADD CONSTRAINT timesheets_location_status_in_check
    CHECK (location_status_in IN ('IN ZONE', 'OUT OF ZONE', 'MANUAL'));
ALTER TABLE public.timesheets
  ADD CONSTRAINT timesheets_location_status_out_check
    CHECK (location_status_out IN ('IN ZONE', 'OUT OF ZONE', 'MANUAL'));

-- 4. Enable RLS
ALTER TABLE public.project_codes ENABLE ROW LEVEL SECURITY;

-- 5. RLS Policies for project_codes
CREATE POLICY project_codes_select ON public.project_codes
  FOR SELECT USING (
    public.get_my_role() IN ('admin', 'supervisor')
    OR project_id IN (
      SELECT project_id FROM public.worker_projects WHERE worker_id = auth.uid()
    )
  );

CREATE POLICY project_codes_insert ON public.project_codes
  FOR INSERT WITH CHECK (
    public.get_my_role() IN ('admin', 'supervisor')
  );

CREATE POLICY project_codes_update ON public.project_codes
  FOR UPDATE USING (
    public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'supervisor' AND created_by = auth.uid())
  );

CREATE POLICY project_codes_delete ON public.project_codes
  FOR DELETE USING (
    public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'supervisor' AND created_by = auth.uid())
  );
