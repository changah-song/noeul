-- Fix for app telemetry uploads failing with 42501 / HTTP 403 for every user.
-- (Also part of app_telemetry.sql; this file is just the patch for databases
-- that already have it applied.)
--
-- The app uploads app_events with upsert-ignore-duplicates, which PostgREST
-- runs as INSERT ... ON CONFLICT (user_id, client_event_id) DO NOTHING.
-- Postgres applies SELECT policies to the new row when ON CONFLICT names a
-- conflict target, and app_events had no select policy, so RLS rejected
-- every row even when user_id = auth.uid().

drop policy if exists "Users can read their own app events" on public.app_events;

create policy "Users can read their own app events"
on public.app_events for select
using (auth.uid() = user_id);
