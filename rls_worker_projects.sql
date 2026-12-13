-- Allow supervisors to assign/unassign projects to their workers
-- Run this in Supabase SQL Editor

-- SELECT: workers see their own rows, supervisors/admins see rows for their workers
DROP POLICY IF EXISTS "worker_projects_select" ON public.worker_projects;
CREATE POLICY "worker_projects_select" ON public.worker_projects FOR SELECT USING (
  public.get_my_role() = 'admin'
  OR worker_id = auth.uid()
  OR (
    public.get_my_role() = 'supervisor'
    AND EXISTS (
      SELECT 1 FROM public.users
      WHERE id = worker_projects.worker_id
        AND supervisor_id = auth.uid()
    )
  )
);

-- INSERT: supervisors can assign projects to their own workers
DROP POLICY IF EXISTS "worker_projects_insert" ON public.worker_projects;
CREATE POLICY "worker_projects_insert" ON public.worker_projects FOR INSERT WITH CHECK (
  public.get_my_role() = 'admin'
  OR (
    public.get_my_role() = 'supervisor'
    AND EXISTS (
      SELECT 1 FROM public.users
      WHERE id = worker_projects.worker_id
        AND supervisor_id = auth.uid()
    )
  )
);

-- DELETE: supervisors can unassign projects from their own workers
DROP POLICY IF EXISTS "worker_projects_delete" ON public.worker_projects;
CREATE POLICY "worker_projects_delete" ON public.worker_projects FOR DELETE USING (
  public.get_my_role() = 'admin'
  OR (
    public.get_my_role() = 'supervisor'
    AND EXISTS (
      SELECT 1 FROM public.users
      WHERE id = worker_projects.worker_id
        AND supervisor_id = auth.uid()
    )
  )
);
