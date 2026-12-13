-- Run this in Supabase SQL Editor
-- Replace the placeholder values below with the real admin's info before running
-- (do not commit real emails/UUIDs — this file is public)

INSERT INTO public.users (id, email, name, firstname, role)
VALUES (
  '00000000-0000-0000-0000-000000000000', -- auth.users.id of the account to promote
  'admin@example.com',
  'LastName',
  'FirstName',
  'admin'
)
ON CONFLICT (id) DO UPDATE SET role = 'admin';
