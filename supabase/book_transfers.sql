-- Moving books to a new device (Dec 2026).
--
-- Book files stay on the reader's device (cloud_book_files_local_only.sql).
-- When the reader asks to move to a new device, the app opens a transfer:
-- for 14 days their book files may be in storage, the new device downloads
-- them, and then the nightly book-storage-cleanup job deletes them (or
-- sooner, when the reader ends the transfer). The reader's bookmarks,
-- highlights and book notes, which are otherwise only on the device, travel
-- on the transfer's own row and go with it.
--
-- Limits, all in book_transfer_limits(): how long a transfer lasts, how much
-- one reader may send, and how full the bucket may be before new transfers
-- are refused (the free plan has 1 GB for everyone).
--
-- Run after cloud_book_files_local_only.sql. This replaces its two storage
-- policies and trim_user_book_files, so run it again if that file or
-- cloud_book_files.sql is run again. Safe to re-run.

-- 1. Transfers ----------------------------------------------------------------

create table if not exists public.user_book_transfers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  -- { "<row id>": { "table", "key" (which book), ...the row } }
  marks jsonb not null default '{}'::jsonb,
  marks_at timestamptz
);

alter table public.user_book_transfers
add column if not exists marks jsonb not null default '{}'::jsonb,
add column if not exists marks_at timestamptz;

-- Read and written only through the functions below.
alter table public.user_book_transfers enable row level security;
revoke all on public.user_book_transfers from anon, authenticated;

create or replace function public.book_transfer_limits()
returns table (duration interval, reader_bytes bigint, bucket_bytes bigint)
language sql
immutable
as $$
  select interval '14 days', 314572800::bigint, 734003200::bigint; -- 300 MB, 700 MB
$$;

create or replace function public.book_transfer_active(target_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_book_transfers t
    where t.user_id = target_user
      and t.expires_at > now()
  );
$$;

revoke all on function public.book_transfer_active(uuid) from public, anon, authenticated;

-- Bytes of book files (not covers) in storage: one reader's, or everyone's
-- with null.
create or replace function public.stored_book_bytes(target_user uuid)
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint
  from storage.objects o
  where o.bucket_id = 'user-books'
    and storage.filename(o.name) <> 'cover.jpg'
    and (target_user is null or (storage.foldername(o.name))[1] = target_user::text);
$$;

revoke all on function public.stored_book_bytes(uuid) from public, anon, authenticated;

-- Whether the signed-in reader may upload a book file as part of a transfer.
create or replace function public.can_send_book_file()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.book_transfer_active(auth.uid())
    and public.stored_book_bytes(auth.uid()) < (select reader_bytes from public.book_transfer_limits());
$$;

-- The storage policies call it as the reader.
revoke all on function public.can_send_book_file() from public, anon;
grant execute on function public.can_send_book_file() to authenticated;

-- 2. Storage takes book files during a transfer --------------------------------

drop policy if exists "Users can upload their own book files" on storage.objects;
create policy "Users can upload their own book files"
on storage.objects for insert
to authenticated
with check (
  bucket_id = 'user-books'
  and auth.uid()::text = (storage.foldername(name))[1]
  and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
  and (
    storage.filename(name) = 'cover.jpg'
    or public.cloud_book_limit_for(auth.uid()) > 0
    or public.can_send_book_file()
  )
);

drop policy if exists "Users can update their own book files" on storage.objects;
create policy "Users can update their own book files"
on storage.objects for update
to authenticated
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
    or public.can_send_book_file()
  )
);

-- 3. Files are kept while the transfer lasts -----------------------------------
--
-- Same function as in cloud_book_files.sql, except that it releases nothing
-- during a transfer, and forgets transfers that have ended. Every sync and the
-- nightly job call it, so the files are released by whichever comes first
-- after the transfer ends.

create or replace function public.trim_user_book_files(target_user uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  book_limit integer := public.cloud_book_limit_for(target_user);
  released integer;
begin
  -- Ended transfers go, and the marks on them, whoever's sync comes first.
  delete from public.user_book_transfers where expires_at <= now();

  if public.book_transfer_active(target_user) then
    return 0;
  end if;

  with ranked as (
    select id,
           row_number() over (
             order by coalesce(last_opened_at, updated_at, uploaded_at) desc nulls last, id
           ) as position
    from public.user_books
    where user_id = target_user
      and deleted_at is null
  )
  update public.user_books b
  set file_stored = false
  from ranked r
  where b.id = r.id
    and r.position > book_limit
    and b.file_stored;

  get diagnostics released = row_count;
  return released;
end;
$$;

revoke all on function public.trim_user_book_files(uuid) from public, anon, authenticated;

-- 4. Client RPCs ---------------------------------------------------------------

-- The reader's transfer:
--   active, expires_at
--   marks_at:               when bookmarks and notes were last sent, or null
--   max_bytes, used_bytes:  how much they may send, and have in storage
--   stored:                 ids of the books whose file is in storage
create or replace function public.book_transfer_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
  is_active boolean;
begin
  if current_user_id is null then
    raise exception 'Not authenticated';
  end if;

  is_active := public.book_transfer_active(current_user_id);

  return jsonb_build_object(
    'active', is_active,
    'expires_at', case when is_active then (
      select t.expires_at from public.user_book_transfers t where t.user_id = current_user_id
    ) end,
    'marks_at', case when is_active then (
      select t.marks_at from public.user_book_transfers t where t.user_id = current_user_id
    ) end,
    'max_bytes', (select reader_bytes from public.book_transfer_limits()),
    'used_bytes', public.stored_book_bytes(current_user_id),
    'stored', case when is_active then (
      select coalesce(jsonb_agg(b.id), '[]'::jsonb)
      from public.user_books b
      where b.user_id = current_user_id
        and b.deleted_at is null
        and b.file_stored
    ) else '[]'::jsonb end
  );
end;
$$;

-- Open a transfer, or give an open one its full time again. Fails with
-- 'book_transfer_full' when storage has no room for more.
create or replace function public.start_book_transfer()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Not authenticated';
  end if;

  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Guests do not keep books in the cloud';
  end if;

  if not public.book_transfer_active(current_user_id) then
    -- Release what an ended transfer left behind before opening a new one:
    -- those files may be deleted at any moment.
    perform public.trim_user_book_files(current_user_id);

    if public.stored_book_bytes(null) >= (select bucket_bytes from public.book_transfer_limits()) then
      raise exception 'book_transfer_full';
    end if;
  end if;

  insert into public.user_book_transfers (user_id, started_at, expires_at)
  values (current_user_id, now(), now() + (select duration from public.book_transfer_limits()))
  on conflict (user_id) do update
  set started_at = excluded.started_at,
      expires_at = excluded.expires_at;

  return public.book_transfer_status();
end;
$$;

-- The file of this book has been uploaded: new devices may download it.
create or replace function public.mark_user_book_file_sent(book_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Not authenticated';
  end if;

  if not public.book_transfer_active(current_user_id) then
    raise exception 'book_transfer_ended';
  end if;

  update public.user_books b
  set file_stored = true
  where b.id = book_id
    and b.user_id = current_user_id
    and b.deleted_at is null
    and exists (
      select 1
      from storage.objects o
      where o.bucket_id = 'user-books'
        and o.name = b.file_path
    );

  if not found then
    raise exception 'book_file_missing';
  end if;
end;
$$;

-- Bookmarks, highlights and notes. Added to what is there, by row id, so two
-- old devices can both send theirs. 10 MB is far past any real reader.
create or replace function public.save_transfer_marks(new_marks jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Not authenticated';
  end if;

  if new_marks is null or jsonb_typeof(new_marks) <> 'object' then
    raise exception 'Marks must be an object';
  end if;

  update public.user_book_transfers t
  set marks = t.marks || new_marks,
      marks_at = now()
  where t.user_id = current_user_id
    and t.expires_at > now()
    and octet_length((t.marks || new_marks)::text) <= 10485760;

  if not found then
    raise exception 'book_transfer_marks_refused';
  end if;
end;
$$;

create or replace function public.read_transfer_marks()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select t.marks
    from public.user_book_transfers t
    where t.user_id = auth.uid()
      and t.expires_at > now()
  ), '{}'::jsonb);
$$;

-- End the transfer now. The files are released here and deleted by the
-- nightly job.
create or replace function public.end_book_transfer()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Not authenticated';
  end if;

  delete from public.user_book_transfers where user_id = current_user_id;
  perform public.trim_user_book_files(current_user_id);
end;
$$;

revoke all on function public.book_transfer_status() from public, anon;
revoke all on function public.start_book_transfer() from public, anon;
revoke all on function public.mark_user_book_file_sent(uuid) from public, anon;
revoke all on function public.end_book_transfer() from public, anon;
revoke all on function public.save_transfer_marks(jsonb) from public, anon;
revoke all on function public.read_transfer_marks() from public, anon;
grant execute on function public.book_transfer_status() to authenticated;
grant execute on function public.start_book_transfer() to authenticated;
grant execute on function public.mark_user_book_file_sent(uuid) to authenticated;
grant execute on function public.end_book_transfer() to authenticated;
grant execute on function public.save_transfer_marks(jsonb) to authenticated;
grant execute on function public.read_transfer_marks() to authenticated;

-- 5. Nightly -------------------------------------------------------------------
--
-- book-storage-cleanup deletes the files. This deletes ended transfers, with
-- their bookmarks and notes, also when no reader syncs and no files were sent.
-- (pg_cron comes with cloud_book_files.sql. Scheduling again replaces the job.)

select cron.schedule(
  'book-transfer-cleanup',
  '30 18 * * *', -- 03:30 in Korea
  $$delete from public.user_book_transfers where expires_at <= now()$$
);
