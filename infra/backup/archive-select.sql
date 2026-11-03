-- Run inside a transaction. archive.sh takes write-blocking locks before this.
-- One captured timestamp and frozen full-row sets are used for export AND deletion.
create temp table archive_clock on commit drop as
select now() - interval '180 days' as old_run,
       now() - interval '1 year' as old_business;
create temp table a_rev4_run_events on commit drop as
select e.* from public.rev4_run_events e join public.rev4_runs r on r.id=e.run_id
cross join archive_clock c
where r.state in ('completed','failed','cancelled')
  and coalesce(r.terminal_at,r.updated_at) < c.old_run
  and r.updated_at < c.old_run and e.created_at < c.old_run;
create temp table a_rev4_tool_receipts on commit drop as
select t.* from public.rev4_tool_receipts t join public.rev4_runs r on r.id::text=t.run_id
cross join archive_clock c
where r.state in ('completed','failed','cancelled')
  and coalesce(r.terminal_at,r.updated_at) < c.old_run
  and r.updated_at < c.old_run and t.created_at < c.old_run;
create temp table a_rev4_conversations on commit drop as
select v.* from public.rev4_conversations v cross join archive_clock c
where v.updated_at < c.old_run
  and not exists (select 1 from public.rev4_messages m where m.conversation_id=v.id and m.created_at >= c.old_run)
  -- Keep the WHOLE conversation when any run references its parent.
  and not exists (select 1 from public.rev4_runs r where r.conversation_id=v.id);
create temp table a_rev4_messages on commit drop as
select m.* from public.rev4_messages m join a_rev4_conversations v on v.id=m.conversation_id;
create temp table a_tasks on commit drop as
select t.* from public.tasks t cross join archive_clock c
where t.status='done' and t.completed_at < c.old_business and t.updated_at < c.old_business;
create temp table a_events on commit drop as
select e.* from public.events e cross join archive_clock c
where coalesce(e.end_at,e.start_at) < c.old_business;
select 'rev4_run_events=' || count(*) from a_rev4_run_events;
select 'rev4_tool_receipts=' || count(*) from a_rev4_tool_receipts;
select 'rev4_messages=' || count(*) from a_rev4_messages;
select 'rev4_conversations=' || count(*) from a_rev4_conversations;
select 'tasks=' || count(*) from a_tasks;
select 'events=' || count(*) from a_events;
select 'skipped_conversations_with_runs=' || count(*)
from public.rev4_conversations v cross join archive_clock c
where v.updated_at < c.old_run
  and exists (select 1 from public.rev4_runs r where r.conversation_id=v.id);
