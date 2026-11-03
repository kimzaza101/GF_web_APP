-- All six DELETEs commit together. No runs, notes, memory, profiles or reminders.
delete from public.rev4_run_events t using a_rev4_run_events a
where t.run_id=a.run_id and t.seq=a.seq and to_jsonb(t)=to_jsonb(a);
delete from public.rev4_tool_receipts t using a_rev4_tool_receipts a
where t.jti=a.jti and to_jsonb(t)=to_jsonb(a);
delete from public.rev4_messages t using a_rev4_messages a
where t.id=a.id and to_jsonb(t)=to_jsonb(a);
delete from public.rev4_conversations t using a_rev4_conversations a
where t.id=a.id and to_jsonb(t)=to_jsonb(a);
delete from public.tasks t using a_tasks a
where t.id=a.id and to_jsonb(t)=to_jsonb(a);
delete from public.events t using a_events a
where t.id=a.id and to_jsonb(t)=to_jsonb(a);
commit;
