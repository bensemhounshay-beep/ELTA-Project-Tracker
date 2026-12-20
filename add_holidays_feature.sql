-- Manual holidays feature (replaces automatic Hebcal-driven calculation):
--   - public.holidays: a company-wide list of non-working days with a label,
--     managed only by admins, visible to everyone (used to compute יעד/working
--     days in the dashboard and charts).
--   - public.worker_holiday_exceptions: lets a supervisor mark that one of
--     their own workers is expected to work through a given holiday (e.g. an
--     on-call worker) — only affects that worker's own target calculation.
-- The Hebcal API is still used client-side as a *suggestion* list in the admin
-- UI, but nothing from it counts toward calculations until an admin explicitly
-- adds/confirms the row here.

CREATE TABLE IF NOT EXISTS public.holidays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  date date NOT NULL UNIQUE,
  label text NOT NULL,
  created_by uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.holidays ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "holidays_select_all" ON public.holidays;
CREATE POLICY "holidays_select_all" ON public.holidays
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "holidays_admin_write" ON public.holidays;
CREATE POLICY "holidays_admin_write" ON public.holidays
  FOR ALL USING (public.get_my_role() = 'admin')
  WITH CHECK (public.get_my_role() = 'admin');


CREATE TABLE IF NOT EXISTS public.worker_holiday_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  worker_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  date date NOT NULL,
  note text,
  created_by uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(worker_id, date)
);

ALTER TABLE public.worker_holiday_exceptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "whe_select_all" ON public.worker_holiday_exceptions;
CREATE POLICY "whe_select_all" ON public.worker_holiday_exceptions
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "whe_write" ON public.worker_holiday_exceptions;
CREATE POLICY "whe_write" ON public.worker_holiday_exceptions
  FOR ALL USING (
    public.get_my_role() = 'admin'
    OR (
      public.get_my_role() = 'supervisor'
      AND EXISTS (
        SELECT 1 FROM public.worker_supervisors ws
        WHERE ws.worker_id = worker_holiday_exceptions.worker_id
          AND ws.supervisor_id = auth.uid()
      )
    )
  )
  WITH CHECK (
    public.get_my_role() = 'admin'
    OR (
      public.get_my_role() = 'supervisor'
      AND EXISTS (
        SELECT 1 FROM public.worker_supervisors ws
        WHERE ws.worker_id = worker_holiday_exceptions.worker_id
          AND ws.supervisor_id = auth.uid()
      )
    )
  );
