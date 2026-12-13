-- Allow supervisors to see unassigned workers (so they can assign them to their team)
DROP POLICY IF EXISTS "users_select" ON public.users;

CREATE POLICY "users_select" ON public.users FOR SELECT USING (
  id = auth.uid()
  OR public.get_my_role() = 'admin'
  OR (public.get_my_role() = 'supervisor' AND supervisor_id = auth.uid())
  OR (public.get_my_role() = 'supervisor' AND role = 'worker' AND supervisor_id IS NULL)
);
