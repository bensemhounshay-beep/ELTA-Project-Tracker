-- Run this in Supabase SQL Editor
-- Replace the values with your real info before running

INSERT INTO public.users (id, email, name, firstname, role)
VALUES (
  '585bc8f6-3e3a-4c7e-babe-f5c87e6302ac',
  'bensemhounshay@gmail.com',
  'Bensemhoun',
  'Shay',
  'admin'
)
ON CONFLICT (id) DO UPDATE SET role = 'admin';
