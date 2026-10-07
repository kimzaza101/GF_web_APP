-- P03: tasks table with user isolation, date-only vs timestamp mutual exclusion,
-- optimistic concurrency versioning, and status/completion invariant checks.

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  description text,
  status text not null default 'todo',
  priority text not null default 'medium',
  due_date date,
  due_at timestamptz,
  completed_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tasks_title_length check (
    char_length(btrim(title)) between 1 and 200
  ),
  constraint tasks_description_length check (
    description is null or char_length(description) <= 5000
  ),
  constraint tasks_status_check check (
    status in ('todo', 'doing', 'done')
  ),
  constraint tasks_priority_check check (
    priority in ('low', 'medium', 'high')
  ),
  constraint tasks_due_date_or_at check (
    (due_date is null or due_at is null)
  ),
  constraint tasks_completed_status check (
    (status = 'done' and completed_at is not null) or
    (status != 'done' and completed_at is null)
  ),
  constraint tasks_version_positive check (
    version > 0
  )
);

create index tasks_user_status_idx on public.tasks (user_id, status);
create index tasks_user_due_date_idx on public.tasks (user_id, due_date);
create index tasks_user_due_at_idx on public.tasks (user_id, due_at);
create index tasks_user_created_at_idx on public.tasks (user_id, created_at desc);

alter table public.tasks enable row level security;

revoke all on table public.tasks from public, anon, authenticated;
grant select, insert, update, delete on table public.tasks to authenticated;

create policy "tasks_select_own"
  on public.tasks
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "tasks_insert_own"
  on public.tasks
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "tasks_update_own"
  on public.tasks
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "tasks_delete_own"
  on public.tasks
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

create or replace function app_private.process_task_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'done' and new.completed_at is null then
      new.completed_at := now();
    elsif new.status != 'done' then
      new.completed_at := null;
    end if;
    new.version := 1;
    new.created_at := now();
    new.updated_at := now();
    return new;
  elsif tg_op = 'UPDATE' then
    if new.status = 'done' and (old.status != 'done' or new.completed_at is null) then
      new.completed_at := coalesce(new.completed_at, now());
    elsif new.status != 'done' then
      new.completed_at := null;
    end if;
    new.updated_at := now();
    new.version := old.version + 1;
    return new;
  end if;
  return new;
end;
$$;

revoke all on function app_private.process_task_mutation() from public;
grant execute on function app_private.process_task_mutation() to authenticated;

create trigger tasks_before_insert
  before insert on public.tasks
  for each row execute function app_private.process_task_mutation();

create trigger tasks_before_update
  before update on public.tasks
  for each row execute function app_private.process_task_mutation();
