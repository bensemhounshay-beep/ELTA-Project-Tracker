-- Monthly hours target set by a supervisor, shared with their workers.
-- Before this, the target only lived in the supervisor's own browser
-- (localStorage), so workers could not see it in their chart.
-- target_hours  NULL = automatic (working days x 8.5h)
-- working_days  NULL = automatic (calendar minus holidays)

CREATE TABLE IF NOT EXISTS public.monthly_targets (
  supervisor_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  year  int NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  month int NOT NULL CHECK (month BETWEEN 1 AND 12),
  target_hours numeric CHECK (target_hours > 0 AND target_hours <= 744),
  working_days int CHECK (working_days BETWEEN 1 AND 31),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (supervisor_id, year, month)
);

ALTER TABLE public.monthly_targets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "monthly_targets_select" ON public.monthly_targets;
CREATE POLICY "monthly_targets_select" ON public.monthly_targets
  FOR SELECT USING (
    public.get_my_role() IN ('admin', 'planning')
    OR supervisor_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.worker_supervisors ws
      WHERE ws.supervisor_id = monthly_targets.supervisor_id
        AND ws.worker_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "monthly_targets_write" ON public.monthly_targets;
CREATE POLICY "monthly_targets_write" ON public.monthly_targets
  FOR ALL USING (public.get_my_role() = 'supervisor' AND supervisor_id = auth.uid())
  WITH CHECK (public.get_my_role() = 'supervisor' AND supervisor_id = auth.uid());
