-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- One-time setup (run manually in SQL editor, do NOT commit the real value):
--   select vault.create_secret('<CRON_SECRET value>', 'cron_secret');
-- The same value must be set as the CRON_SECRET env var on the monthly-report function.

-- Schedule monthly report: every 1st of month at 07:00 UTC
SELECT cron.schedule(
  'sitetrack-monthly-report',
  '0 7 1 * *',
  $$
  SELECT net.http_post(
    url     := 'https://qfppskixggnkumdpgpgu.supabase.co/functions/v1/monthly-report',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret')
    ),
    body    := '{}'::jsonb
  );
  $$
);

-- To verify the job was created:
-- SELECT * FROM cron.job;

-- To remove the job if needed:
-- SELECT cron.unschedule('sitetrack-monthly-report');
