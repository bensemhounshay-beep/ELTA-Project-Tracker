-- =============================================================================
-- CRITICAL FIX — Self privilege-escalation via users_update + cross-tenant
-- writes via unscoped supervisor policies
-- Applied directly in Supabase 2026-12-13 during a security audit; this file
-- documents/replays that fix for version control.
-- =============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. users: the old "users_update" policy allowed id = auth.uid() with no
--    WITH CHECK restricting which columns could change — ANY logged-in user
--    (including a fresh self-signup) could PATCH their own row and set
--    role = 'admin' to get full admin access app-wide. Also "users_insert"
--    let a supervisor insert a row with an arbitrary role (e.g. 'admin').
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_my_supervisor_id()
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
AS $$ SELECT supervisor_id FROM public.users WHERE id = auth.uid(); $$;

DROP POLICY IF EXISTS "users_update" ON public.users;
CREATE POLICY "users_update" ON public.users
  FOR UPDATE
  USING (
    id = auth.uid()
    OR public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'supervisor' AND role = 'worker' AND (supervisor_id = auth.uid() OR supervisor_id IS NULL))
  )
  WITH CHECK (
    public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'supervisor' AND role = 'worker' AND (supervisor_id = auth.uid() OR supervisor_id IS NULL))
    OR (
      -- self-update is allowed, but role/supervisor_id must stay unchanged
      id = auth.uid()
      AND role = public.get_my_role()
      AND supervisor_id IS NOT DISTINCT FROM public.get_my_supervisor_id()
    )
  );

DROP POLICY IF EXISTS "users_insert" ON public.users;
CREATE POLICY "users_insert" ON public.users
  FOR INSERT
  WITH CHECK (
    public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'supervisor' AND role = 'worker')
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. timesheets: old "timesheets_insert/update/delete" policies let ANY
--    supervisor write/delete ANY worker's timesheet rows (role-only check,
--    no scoping to worker_supervisors), bypassing the properly-scoped
--    "supervisors_update_timesheets"/"supervisors_delete_timesheets" policies
--    that existed alongside them (RLS policies for the same command are
--    OR'd together, so the broad one made the narrow one pointless).
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "timesheets_insert" ON public.timesheets;
DROP POLICY IF EXISTS "timesheets_update" ON public.timesheets;
DROP POLICY IF EXISTS "timesheets_delete" ON public.timesheets;
DROP POLICY IF EXISTS "supervisors_update_timesheets" ON public.timesheets;
DROP POLICY IF EXISTS "supervisors_delete_timesheets" ON public.timesheets;

CREATE POLICY "timesheets_insert" ON public.timesheets
  FOR INSERT
  WITH CHECK (
    worker_id = auth.uid()
    OR public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'supervisor' AND EXISTS (
      SELECT 1 FROM worker_supervisors ws WHERE ws.worker_id = timesheets.worker_id AND ws.supervisor_id = auth.uid()
    ))
  );

CREATE POLICY "timesheets_update" ON public.timesheets
  FOR UPDATE
  USING (
    worker_id = auth.uid()
    OR public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'supervisor' AND EXISTS (
      SELECT 1 FROM worker_supervisors ws WHERE ws.worker_id = timesheets.worker_id AND ws.supervisor_id = auth.uid()
    ))
  );

CREATE POLICY "timesheets_delete" ON public.timesheets
  FOR DELETE
  USING (
    public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'supervisor' AND EXISTS (
      SELECT 1 FROM worker_supervisors ws WHERE ws.worker_id = timesheets.worker_id AND ws.supervisor_id = auth.uid()
    ))
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. projects: "projects_delete" let any supervisor delete any project;
--    scope it to the creator, same as "projects_update" already was.
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "projects_delete" ON public.projects;
CREATE POLICY "projects_delete" ON public.projects
  FOR DELETE
  USING (
    public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'supervisor' AND created_by = auth.uid())
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. worker_phase_assignments: "wpa_insert"/"wpa_delete" let any supervisor
--    assign/unassign phases for ANY worker; scope to their own workers.
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "wpa_insert" ON public.worker_phase_assignments;
CREATE POLICY "wpa_insert" ON public.worker_phase_assignments
  FOR INSERT
  WITH CHECK (
    public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'supervisor' AND EXISTS (
      SELECT 1 FROM worker_supervisors ws WHERE ws.worker_id = worker_phase_assignments.worker_id AND ws.supervisor_id = auth.uid()
    ))
  );

DROP POLICY IF EXISTS "wpa_delete" ON public.worker_phase_assignments;
CREATE POLICY "wpa_delete" ON public.worker_phase_assignments
  FOR DELETE
  USING (
    public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'supervisor' AND EXISTS (
      SELECT 1 FROM worker_supervisors ws WHERE ws.worker_id = worker_phase_assignments.worker_id AND ws.supervisor_id = auth.uid()
    ))
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. project_phases: "Supervisors manage phases" (FOR ALL) let any supervisor
--    read/write/delete phases on ANY project; scope to the project_code's
--    creator, same pattern as project_codes_update/delete.
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "Supervisors manage phases" ON public.project_phases;
CREATE POLICY "project_phases_all" ON public.project_phases
  FOR ALL
  USING (
    public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'supervisor' AND EXISTS (
      SELECT 1 FROM project_codes pc WHERE pc.id = project_phases.project_code_id AND pc.created_by = auth.uid()
    ))
  )
  WITH CHECK (
    public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'supervisor' AND EXISTS (
      SELECT 1 FROM project_codes pc WHERE pc.id = project_phases.project_code_id AND pc.created_by = auth.uid()
    ))
  );

-- Verification:
-- select tablename, policyname, cmd from pg_policies where schemaname = 'public' order by tablename, cmd;
