-- FND-03 - Database foundation
-- Append-only audit trail. `action` is text (not an enum) so new events do not need a
-- migration. Metadata must never contain passwords, tokens or full request bodies.

create table if not exists public.activity_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  actor_name text not null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  summary text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint activity_log_summary_length_check check (char_length(summary) <= 300)
);

create index if not exists activity_log_created_idx
  on public.activity_log (created_at desc);
create index if not exists activity_log_actor_idx
  on public.activity_log (actor_id);
create index if not exists activity_log_entity_idx
  on public.activity_log (entity_type, entity_id);
create index if not exists activity_log_action_idx
  on public.activity_log (action);
