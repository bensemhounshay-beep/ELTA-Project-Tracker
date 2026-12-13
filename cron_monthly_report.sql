-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Schedule monthly report: every 1st of month at 07:00 UTC
SELECT cron.schedule(
  'sitetrack-monthly-report',
  '0 7 1 * *',
  $$
  SELECT net.http_post(
    url     := 'https://qfppskixggnkumdpgpgu.supabase.co/functions/v1/monthly-report',
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFmcHBza2l4Z2dua3VtZHBncGd1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzYwNzU5MzgsImV4cCI6MjA5MTY1MTkzOH0.G8JT_PwpGPwP5CdJZY9F_WkRYS6nyvaLkMpMiGvVk_E'
    ),
    body    := '{}'::jsonb
  );
  $$
);

-- To verify the job was created:
-- SELECT * FROM cron.job;

-- To remove the job if needed:
-- SELECT cron.unschedule('sitetrack-monthly-report');
