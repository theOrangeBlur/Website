-- Final Wordle's daily words. Paste into the Supabase SQL editor and run, after
-- thermometers.sql (for est_day_key). Safe to re-run.
--
-- The table already exists. It's written up to a week ahead by
-- .github/workflows/generate-daily-word.yml with the service role (which
-- bypasses RLS), so this keeps future days hidden until they start.

begin;

alter table public.daily_words enable row level security;

drop policy if exists daily_words_read on public.daily_words;
create policy daily_words_read on public.daily_words
  for select to anon, authenticated
  using (date::int <= public.est_day_key());

-- Restrictive, so it still applies if an older policy lets everyone read
-- everything: ordinary policies only ever add access.
drop policy if exists daily_words_hide_future on public.daily_words;
create policy daily_words_hide_future on public.daily_words
  as restrictive
  for select to anon, authenticated
  using (date::int <= public.est_day_key());

-- Pages only ever read it.
revoke insert, update, delete, truncate on public.daily_words from public, anon, authenticated;
grant select on public.daily_words to anon, authenticated;

commit;
