-- =============================================================================
-- FIX COMPLET RLS - SiteTrack
-- Problème: les policies RLS utilisaient users.supervisor_id (toujours NULL)
--           au lieu de la table worker_supervisors
-- À exécuter dans Supabase SQL Editor
-- =============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. worker_supervisors : ajouter les politiques RLS manquantes
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.worker_supervisors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "worker_supervisors_select" ON public.worker_supervisors;
CREATE POLICY "worker_supervisors_select" ON public.worker_supervisors
  FOR SELECT USING (
    public.get_my_role() = 'admin'
    OR supervisor_id = auth.uid()
    OR worker_id = auth.uid()
    OR (
      -- planning users can see rows for their linked supervisors
      public.get_my_role() = 'planning'
      AND EXISTS (
        SELECT 1 FROM public.worker_supervisors ws2
        WHERE ws2.worker_id = auth.uid()
          AND ws2.supervisor_id = worker_supervisors.supervisor_id
      )
    )
  );

DROP POLICY IF EXISTS "worker_supervisors_insert" ON public.worker_supervisors;
CREATE POLICY "worker_supervisors_insert" ON public.worker_supervisors
  FOR INSERT WITH CHECK (
    public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'supervisor' AND supervisor_id = auth.uid())
  );

DROP POLICY IF EXISTS "worker_supervisors_delete" ON public.worker_supervisors;
CREATE POLICY "worker_supervisors_delete" ON public.worker_supervisors
  FOR DELETE USING (
    public.get_my_role() = 'admin'
    OR (public.get_my_role() = 'supervisor' AND supervisor_id = auth.uid())
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. users : corriger la policy SELECT pour utiliser worker_supervisors
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "users_select" ON public.users;
CREATE POLICY "users_select" ON public.users
  FOR SELECT USING (
    -- Toujours se voir soi-même
    id = auth.uid()
    -- Admin voit tout
    OR public.get_my_role() = 'admin'
    -- Supervisor voit ses workers (via worker_supervisors) + workers non assignés
    OR (
      public.get_my_role() = 'supervisor'
      AND (
        role IN ('worker', 'planning')
        AND (
          -- workers/planning liés à ce supervisor
          EXISTS (
            SELECT 1 FROM public.worker_supervisors ws
            WHERE ws.worker_id = users.id
              AND ws.supervisor_id = auth.uid()
          )
          -- OU workers sans aucun supervisor (pour pouvoir les assigner)
          OR (
            role = 'worker'
            AND NOT EXISTS (
              SELECT 1 FROM public.worker_supervisors ws2
              WHERE ws2.worker_id = users.id
            )
          )
        )
      )
    )
    -- Supervisor voit aussi les autres supervisors (pour l'UI)
    OR (public.get_my_role() = 'supervisor' AND role = 'supervisor')
    -- Planning voit les workers de ses supervisors liés
    OR (
      public.get_my_role() = 'planning'
      AND role = 'worker'
      AND EXISTS (
        SELECT 1 FROM public.worker_supervisors ws_planning
        JOIN public.worker_supervisors ws_worker
          ON ws_worker.supervisor_id = ws_planning.supervisor_id
        WHERE ws_planning.worker_id = auth.uid()
          AND ws_worker.worker_id = users.id
      )
    )
    -- Planning voit les supervisors qui lui sont liés
    OR (
      public.get_my_role() = 'planning'
      AND role = 'supervisor'
      AND EXISTS (
        SELECT 1 FROM public.worker_supervisors ws
        WHERE ws.worker_id = auth.uid()
          AND ws.supervisor_id = users.id
      )
    )
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. worker_projects : corriger la policy SELECT pour utiliser worker_supervisors
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "worker_projects_select" ON public.worker_projects;
CREATE POLICY "worker_projects_select" ON public.worker_projects
  FOR SELECT USING (
    public.get_my_role() = 'admin'
    OR worker_id = auth.uid()
    OR (
      public.get_my_role() = 'supervisor'
      AND EXISTS (
        SELECT 1 FROM public.worker_supervisors ws
        WHERE ws.worker_id = worker_projects.worker_id
          AND ws.supervisor_id = auth.uid()
      )
    )
    OR (
      -- planning voit les projets des workers de ses supervisors
      public.get_my_role() = 'planning'
      AND EXISTS (
        SELECT 1 FROM public.worker_supervisors ws_planning
        JOIN public.worker_supervisors ws_worker
          ON ws_worker.supervisor_id = ws_planning.supervisor_id
        WHERE ws_planning.worker_id = auth.uid()
          AND ws_worker.worker_id = worker_projects.worker_id
      )
    )
  );

DROP POLICY IF EXISTS "worker_projects_insert" ON public.worker_projects;
CREATE POLICY "worker_projects_insert" ON public.worker_projects
  FOR INSERT WITH CHECK (
    public.get_my_role() = 'admin'
    OR (
      public.get_my_role() = 'supervisor'
      AND EXISTS (
        SELECT 1 FROM public.worker_supervisors ws
        WHERE ws.worker_id = worker_projects.worker_id
          AND ws.supervisor_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "worker_projects_delete" ON public.worker_projects;
CREATE POLICY "worker_projects_delete" ON public.worker_projects
  FOR DELETE USING (
    public.get_my_role() = 'admin'
    OR (
      public.get_my_role() = 'supervisor'
      AND EXISTS (
        SELECT 1 FROM public.worker_supervisors ws
        WHERE ws.worker_id = worker_projects.worker_id
          AND ws.supervisor_id = auth.uid()
      )
    )
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. timesheets : s'assurer que planning peut lire les timesheets
-- ─────────────────────────────────────────────────────────────────────────────
-- Vérifier si une policy timesheets_select existe déjà et la corriger
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'timesheets' AND policyname = 'timesheets_select'
  ) THEN
    DROP POLICY "timesheets_select" ON public.timesheets;
  END IF;
END $$;

CREATE POLICY "timesheets_select" ON public.timesheets
  FOR SELECT USING (
    public.get_my_role() = 'admin'
    OR worker_id = auth.uid()
    OR (
      public.get_my_role() = 'supervisor'
      AND EXISTS (
        SELECT 1 FROM public.worker_supervisors ws
        WHERE ws.worker_id = timesheets.worker_id
          AND ws.supervisor_id = auth.uid()
      )
    )
    OR (
      public.get_my_role() = 'planning'
      AND EXISTS (
        SELECT 1 FROM public.worker_supervisors ws_planning
        JOIN public.worker_supervisors ws_worker
          ON ws_worker.supervisor_id = ws_planning.supervisor_id
        WHERE ws_planning.worker_id = auth.uid()
          AND ws_worker.worker_id = timesheets.worker_id
      )
    )
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- Vérification finale
-- ─────────────────────────────────────────────────────────────────────────────
SELECT tablename, policyname, cmd
FROM pg_policies
WHERE tablename IN ('users', 'worker_supervisors', 'worker_projects', 'timesheets')
ORDER BY tablename, policyname;
