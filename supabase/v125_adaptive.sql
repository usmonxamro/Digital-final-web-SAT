-- v125: adaptive mocks (Module 2 easy / hard). Additive only: existing mocks are not changed.
alter table public.questions add column if not exists module_level text check (module_level in ('easy', 'hard'));
alter table public.test_configs add column if not exists adaptive boolean not null default false;
alter table public.test_configs add column if not exists adaptive_cutoffs jsonb;
alter table public.mock_starts add column if not exists routes jsonb;

create or replace function public.set_mock_route(p_start uuid, p_kind text, p_level text)
returns jsonb language sql security invoker set search_path = public as $$
  update public.mock_starts
     set routes = jsonb_build_object(p_kind, p_level) || coalesce(routes, '{}'::jsonb)
   where id = p_start and graded_at is null and p_kind in ('reading', 'math') and p_level in ('easy', 'hard')
  returning routes;
$$;
revoke all on function public.set_mock_route(uuid, text, text) from public, anon, authenticated;
grant execute on function public.set_mock_route(uuid, text, text) to service_role;
