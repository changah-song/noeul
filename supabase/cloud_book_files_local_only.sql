-- Book files stay on the reader's device (Dec 2026).
--
-- The cloud keeps each book's row (title, author, cover, reading position,
-- progress), so the shelf and the place in the book still follow the reader
-- to a new device, but no longer the book file itself (book.epub /
-- book.pdf). On a new device the reader imports their own copy of the file
-- again and it joins the book already on their shelf, where they left off.
-- That keeps storage to covers only, well inside the free plan.
--
-- users.cloud_book_limit can still give one reader cloud files (for example
-- a future paid plan); null now means 0 for everyone.
--
-- Run once on a database that has cloud_book_files.sql applied (and
-- cloud_book_limit_raise.sql, which this replaces). Safe to re-run. Run
-- book_transfers.sql after it.

-- 1. Nobody keeps book files by default ----------------------------------------

create or replace function public.cloud_book_limit_for(target_user uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case
    when coalesce((select au.is_anonymous from auth.users au where au.id = target_user), false) then 0
    else greatest(coalesce((select u.cloud_book_limit from public.users u where u.id = target_user), 0), 0)
  end;
$$;

-- 2. Storage takes book files only from readers with a limit ------------------
--
-- Covers (<user>/<book>/cover.jpg) are still uploaded so the shelf shows them
-- on every device. Older app versions upload the file of every book; this
-- refuses those uploads, which the app logs and moves past.

drop policy if exists "Users can upload their own book files" on storage.objects;
create policy "Users can upload their own book files"
on storage.objects for insert
with check (
  bucket_id = 'user-books'
  and auth.uid()::text = (storage.foldername(name))[1]
  and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
  and (
    storage.filename(name) = 'cover.jpg'
    or public.cloud_book_limit_for(auth.uid()) > 0
  )
);

drop policy if exists "Users can update their own book files" on storage.objects;
create policy "Users can update their own book files"
on storage.objects for update
using (
  bucket_id = 'user-books'
  and auth.uid()::text = (storage.foldername(name))[1]
)
with check (
  bucket_id = 'user-books'
  and auth.uid()::text = (storage.foldername(name))[1]
  and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
  and (
    storage.filename(name) = 'cover.jpg'
    or public.cloud_book_limit_for(auth.uid()) > 0
  )
);

-- 3. Release the files already in storage --------------------------------------
--
-- trim_user_book_files marks them not stored, the trigger queues each file in
-- storage_cleanup_jobs, and the nightly book-storage-cleanup job deletes them
-- (or now: select public.run_book_storage_cleanup();). Readers who still have
-- the book on their device keep reading it there as before.

select public.trim_user_book_files(user_id)
from (
  select distinct user_id
  from public.user_books
  where file_stored
    and deleted_at is null
) readers;
