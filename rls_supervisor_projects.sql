-- Allow supervisors to create and delete projects
-- Run this in Supabase SQL Editor

-- Drop existing insert policy (admin-only) and replace with admin + supervisor
DROP POLICY IF EXISTS "projects_insert" ON public.projects;
CREATE POLICY "projects_insert" ON public.projects
  FOR INSERT WITH CHECK (
    public.get_my_role() IN ('admin', 'supervisor')
  );

-- Allow supervisors to delete projects they created (admins can delete any)
DROP POLICY IF EXISTS "projects_delete" ON public.projects;
CREATE POLICY "projects_delete" ON public.projects
  FOR DELETE USING (
    public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'supervisor' AND created_by = auth.uid())
  );
