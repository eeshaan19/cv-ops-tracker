// The whole database schema: tables, row-level security, triggers and grants.
// Idempotent: safe to run again. Kept as a TypeScript string so it ships inside the
// server bundle (serverless hosts do not include loose .sql files).
// The app applies it once per change: db.ts stores a hash and skips it when unchanged.

export const SCHEMA_SQL = String.raw`-- CV Ops Tracker schema. Runs on PostgreSQL 16+ and on PGlite (local development).
--
-- Security model
--   * The app connects as the database owner but runs every user request inside a
--     transaction with "SET LOCAL ROLE cvops_app" plus "app.user_id" / "app.user_role".
--   * cvops_app may SELECT domain tables, INSERT/UPDATE only where row-level policies
--     allow for the caller's role, and can never DELETE anything.
--   * Sign-in tables (login_codes, sessions) are invisible to cvops_app.
--   * Every insert/update is written to audit_log by a trigger. audit_log is append-only
--     for everyone, including the owner.

create table if not exists schema_version (version int primary key, applied_at timestamptz not null default now());

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'cvops_app') then
    create role cvops_app nologin;
  end if;
end $$;
grant cvops_app to current_user;

create or replace function app_role() returns text language sql stable as
$$ select coalesce(current_setting('app.user_role', true), '') $$;
create or replace function app_user() returns text language sql stable as
$$ select nullif(current_setting('app.user_id', true), '') $$;
create or replace function app_is(variadic roles text[]) returns boolean language sql stable as
$$ select app_user() is not null and app_role() = any(roles) $$;

-- ---------------------------------------------------------------- settings
create table if not exists app_settings (key text primary key, value text not null);

-- ---------------------------------------------------------------- users & sign-in
create table if not exists users (
  id text primary key,
  name text not null check (length(name) between 1 and 120),
  email text not null unique,
  role text not null check (role in ('super_admin','admin','manager','viewer')),
  is_active boolean not null default true,
  created_via text not null check (created_via in ('self','invited','seed')),
  last_login_at timestamptz
);

create table if not exists login_codes (
  id bigserial primary key,
  email text not null,
  code_hash text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  attempts int not null default 0,
  used_at timestamptz,
  ip text not null default ''
);
create index if not exists login_codes_email on login_codes (email, created_at desc);
create index if not exists login_codes_ip on login_codes (ip, created_at desc);

create table if not exists sessions (
  token_hash text primary key,
  user_id text not null references users(id),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  ip text not null default '',
  user_agent text not null default ''
);
create index if not exists sessions_user on sessions (user_id);

-- ---------------------------------------------------------------- domain
create table if not exists companies (
  id text primary key,
  code text not null unique,
  name text not null,
  status text not null check (status in ('active','onboarding','paused')),
  onboarded_at date not null,
  owner_id text not null references users(id) deferrable initially deferred,
  archived boolean not null default false
);

create table if not exists models (
  id text primary key,
  company_id text not null references companies(id) deferrable initially deferred,
  type text not null check (type in ('sku','competition','object','asset','rack')),
  name text not null,
  framework text not null,
  purpose text not null default '',
  status text not null check (status in ('development','testing','live','retired')),
  owner_id text not null references users(id) deferrable initially deferred,
  created_at date not null,
  archived boolean not null default false
);
-- One active SKU model per company.
create unique index if not exists one_sku_model_per_company on models (company_id)
  where type = 'sku' and status <> 'retired' and not archived;

create table if not exists datasets (
  id text primary key,
  model_id text not null references models(id) deferrable initially deferred,
  name text not null,
  roboflow_url text not null default ''
);

create table if not exists dataset_versions (
  id text primary key,
  dataset_id text not null references datasets(id) deferrable initially deferred,
  label text not null,
  roboflow_version int not null,
  train_images int not null check (train_images >= 0),
  val_images int not null check (val_images >= 0),
  test_images int not null check (test_images >= 0),
  class_count int not null,
  created_at date not null
);

create table if not exists retraining_cycles (
  id text primary key,
  code text not null unique,
  model_id text not null references models(id) deferrable initially deferred,
  from_version_id text not null,
  to_version_id text,
  reasons text[] not null,
  summary text not null,
  status text not null check (status in ('proposed','approved','data_collection','annotation','training','evaluation','deployment','completed','cancelled')),
  priority text not null check (priority in ('low','medium','high','critical')),
  proposed_by text not null references users(id) deferrable initially deferred,
  proposed_at date not null,
  approved_by text references users(id) deferrable initially deferred,
  approved_at date,
  assigned_engineer_id text not null references users(id) deferrable initially deferred,
  images_required int not null default 0,
  expected_completion date not null,
  actual_completion date,
  issue_resolved text check (issue_resolved in ('yes','partial','no')),
  outcome_notes text not null default '',
  effort jsonb not null default '[]'
);

create table if not exists model_versions (
  id text primary key,
  model_id text not null references models(id) deferrable initially deferred,
  label text not null,
  parent_id text references model_versions(id) deferrable initially deferred,
  cycle_id text references retraining_cycles(id) deferrable initially deferred,
  dataset_version_id text references dataset_versions(id) deferrable initially deferred,
  status text not null check (status in ('training','trained','evaluated','approved','deployed','superseded','rolled_back','rejected')),
  weights_blob_path text not null,
  weights_sha256 text not null check (weights_sha256 = '' or weights_sha256 ~ '^[0-9a-f]{64}$'),
  class_names text[] not null,
  created_at date not null,
  created_by text not null references users(id) deferrable initially deferred,
  notes text not null default '',
  unique (model_id, label)
);

do $$ begin
  alter table retraining_cycles add constraint cycles_from_fk foreign key (from_version_id) references model_versions(id) deferrable initially deferred;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table retraining_cycles add constraint cycles_to_fk foreign key (to_version_id) references model_versions(id) deferrable initially deferred;
exception when duplicate_object then null; end $$;

create table if not exists skus (
  id text primary key,
  company_id text not null references companies(id) deferrable initially deferred,
  class_name text not null,
  display_name text not null,
  category text not null,
  coverage_status text not null check (coverage_status in ('planned','data_collection','annotation','training','testing','deployed','live','on_hold')),
  first_version_id text references model_versions(id) deferrable initially deferred,
  unique (company_id, class_name)
);

create table if not exists training_runs (
  id text primary key,
  version_id text not null references model_versions(id) deferrable initially deferred,
  started_at date not null,
  finished_at date,
  base_weights text not null,
  epochs int not null,
  imgsz int not null,
  batch int not null,
  hardware text not null,
  gpu_hours double precision not null,
  experiment_ref text not null default '',
  trained_by text not null references users(id) deferrable initially deferred
);

create table if not exists image_batches (
  id text primary key,
  company_id text not null references companies(id) deferrable initially deferred,
  model_id text not null references models(id) deferrable initially deferred,
  cycle_id text references retraining_cycles(id) deferrable initially deferred,
  dataset_version_id text references dataset_versions(id) deferrable initially deferred,
  purpose text not null,
  collected_from date not null,
  collected_to date not null,
  collected int not null check (collected >= 0),
  annotated int not null check (annotated >= 0),
  rejected int not null check (rejected >= 0),
  annotation_status text not null check (annotation_status in ('not_started','in_progress','review','done')),
  owner_id text not null references users(id) deferrable initially deferred,
  source_link text not null default '',
  notes text not null default '',
  check (annotated + rejected <= collected)
);

create table if not exists evaluations (
  id text primary key,
  version_id text not null references model_versions(id) deferrable initially deferred,
  evaluated_at date not null,
  eval_set_label text not null,
  eval_set_ref text not null default '',
  eval_images int not null,
  same_set_as_parent boolean not null,
  map50 double precision not null check (map50 between 0 and 1),
  map5095 double precision not null check (map5095 between 0 and 1),
  precision double precision not null check (precision between 0 and 1),
  recall double precision not null check (recall between 0 and 1),
  f1 double precision not null check (f1 between 0 and 1),
  custom_accuracy double precision check (custom_accuracy between 0 and 1),
  custom_accuracy_def text not null default '',
  report_link text not null default '',
  evaluated_by text not null references users(id) deferrable initially deferred
);

create table if not exists eval_sku_metrics (
  evaluation_id text not null references evaluations(id) deferrable initially deferred,
  sku_id text not null references skus(id) deferrable initially deferred,
  precision double precision not null,
  recall double precision not null,
  map50 double precision not null,
  instances int not null,
  primary key (evaluation_id, sku_id)
);

create table if not exists deployments (
  id text primary key,
  version_id text not null references model_versions(id) deferrable initially deferred,
  environment text not null check (environment in ('production','staging')),
  blob_path text not null,
  deployed_at date not null,
  deployed_by text not null references users(id) deferrable initially deferred,
  validation_owner_id text not null references users(id) deferrable initially deferred,
  status text not null check (status in ('planned','in_progress','validated','live','superseded','rolled_back','failed')),
  rollback_target_version_id text references model_versions(id) deferrable initially deferred,
  rolled_back_at date,
  rollback_reason text not null default '',
  notes text not null default '',
  checklist jsonb not null,
  check (status <> 'rolled_back' or length(trim(rollback_reason)) > 0)
);

create table if not exists retraining_requests (
  id text primary key,
  code text not null unique,
  model_id text not null references models(id) deferrable initially deferred,
  title text not null,
  raised_by text not null references users(id) deferrable initially deferred,
  raised_at date not null,
  reasons text[] not null,
  description text not null default '',
  where_observed text not null default '',
  affected_sku_ids text[] not null default '{}',
  is_recurring boolean not null default false,
  business_impact text not null default '',
  priority text not null check (priority in ('low','medium','high','critical')),
  status text not null check (status in ('open','accepted','rejected','merged')),
  triaged_by text references users(id) deferrable initially deferred,
  triaged_at date,
  triage_note text not null default '',
  cycle_id text references retraining_cycles(id) deferrable initially deferred,
  evidence jsonb not null default '[]',
  check (status <> 'rejected' or length(trim(triage_note)) > 0)
);

create table if not exists comments (
  id text primary key,
  entity text not null check (entity in ('request','cycle','model')),
  entity_id text not null,
  author_id text not null references users(id) deferrable initially deferred,
  body text not null check (length(body) between 1 and 5000),
  at timestamptz not null default now()
);

-- ---------------------------------------------------------------- audit log
create table if not exists audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  txid bigint not null default txid_current(),
  actor_id text,
  action text not null,
  entity text not null,
  entity_id text not null,
  op text not null,
  summary text not null default '',
  event_entity text not null default '',
  event_entity_id text not null default '',
  before jsonb,
  after jsonb
);
create index if not exists audit_log_tx on audit_log (txid);

create or replace function audit_row() returns trigger language plpgsql security definer set search_path = public as $$
declare
  rid text;
begin
  if TG_TABLE_NAME = 'eval_sku_metrics' then
    rid := NEW.evaluation_id || '/' || NEW.sku_id;
  else
    rid := NEW.id;
  end if;
  insert into audit_log (actor_id, action, entity, entity_id, op, summary, event_entity, event_entity_id, before, after)
  values (
    app_user(),
    coalesce(nullif(current_setting('app.audit_action', true), ''), lower(TG_OP)),
    TG_TABLE_NAME,
    rid,
    lower(TG_OP),
    coalesce(current_setting('app.audit_summary', true), ''),
    coalesce(current_setting('app.audit_entity', true), ''),
    coalesce(current_setting('app.audit_entity_id', true), ''),
    case when TG_OP = 'UPDATE' then to_jsonb(OLD) end,
    to_jsonb(NEW)
  );
  return NEW;
end $$;

create or replace function audit_is_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'audit_log is append-only';
end $$;

drop trigger if exists audit_no_change on audit_log;
create trigger audit_no_change before update or delete on audit_log
  for each row execute function audit_is_append_only();
drop trigger if exists audit_no_truncate on audit_log;
create trigger audit_no_truncate before truncate on audit_log
  for each statement execute function audit_is_append_only();

-- System events (sign-in, sign-out) are written by the server through this function.
create or replace function audit_event(p_actor text, p_action text, p_entity text, p_entity_id text, p_summary text)
returns void language sql security definer set search_path = public as $$
  insert into audit_log (actor_id, action, entity, entity_id, op, summary, event_entity, event_entity_id)
  values (p_actor, p_action, p_entity, p_entity_id, 'event', p_summary, p_entity, p_entity_id);
$$;
revoke all on function audit_event(text, text, text, text, text) from public;

-- ---------------------------------------------------------------- rules triggers
-- Approving (or declining) a proposed retraining cycle is for Super Admins only.
create or replace function guard_cycle_approval() returns trigger language plpgsql as $$
begin
  if app_user() is null then return NEW; end if; -- server/system context (seeding)
  if TG_OP = 'INSERT' then
    if NEW.status <> 'proposed' or NEW.approved_by is not null then
      raise exception 'A new retraining cycle must start as proposed';
    end if;
    return NEW;
  end if;
  if OLD.status = 'proposed' and NEW.status <> 'proposed' then
    if NEW.status = 'cancelled' and NEW.approved_by is null and app_is('admin','super_admin') then
      return NEW; -- withdrawing a proposal
    end if;
    if not app_is('super_admin') then
      raise exception 'Only a Super Admin can approve a retraining cycle';
    end if;
    if NEW.status not in ('approved','cancelled') then
      raise exception 'A proposed cycle can only be approved or declined';
    end if;
    if NEW.status = 'approved' and (NEW.approved_by is distinct from app_user()) then
      raise exception 'approved_by must be the approving user';
    end if;
  elsif NEW.approved_by is distinct from OLD.approved_by or NEW.approved_at is distinct from OLD.approved_at then
    raise exception 'Approval fields cannot be changed';
  end if;
  return NEW;
end $$;
drop trigger if exists cycles_guard on retraining_cycles;
create trigger cycles_guard before insert or update on retraining_cycles
  for each row execute function guard_cycle_approval();

-- Keep at least one active Super Admin.
create or replace function guard_last_super_admin() returns trigger language plpgsql as $$
begin
  if OLD.role = 'super_admin' and OLD.is_active and (NEW.role <> 'super_admin' or not NEW.is_active) then
    if (select count(*) from users where role = 'super_admin' and is_active and id <> OLD.id) = 0 then
      raise exception 'There must always be at least one active Super Admin';
    end if;
  end if;
  return NEW;
end $$;
drop trigger if exists users_guard on users;
create trigger users_guard before update on users for each row execute function guard_last_super_admin();

-- Requests raised by a user are always raised as that user, and start open.
create or replace function guard_request_insert() returns trigger language plpgsql as $$
begin
  if app_user() is null then return NEW; end if;
  if NEW.raised_by is distinct from app_user() then raise exception 'raised_by must be the current user'; end if;
  if NEW.status <> 'open' then raise exception 'A new request must be open'; end if;
  return NEW;
end $$;
drop trigger if exists requests_guard on retraining_requests;
create trigger requests_guard before insert on retraining_requests for each row execute function guard_request_insert();

create or replace function guard_comment_insert() returns trigger language plpgsql as $$
begin
  if app_user() is null then return NEW; end if;
  if NEW.author_id is distinct from app_user() then raise exception 'author_id must be the current user'; end if;
  return NEW;
end $$;
drop trigger if exists comments_guard on comments;
create trigger comments_guard before insert on comments for each row execute function guard_comment_insert();

-- ---------------------------------------------------------------- grants & policies
do $$
declare
  t text;
  writable text[] := array['companies','models','datasets','dataset_versions','retraining_cycles','model_versions','skus',
                           'training_runs','image_batches','evaluations','eval_sku_metrics','deployments'];
begin
  -- audit triggers on every domain table
  foreach t in array writable || array['users','retraining_requests','comments'] loop
    execute format('drop trigger if exists %I on %I', t || '_audit', t);
    execute format('create trigger %I after insert or update on %I for each row execute function audit_row()', t || '_audit', t);
    execute format('alter table %I enable row level security', t);
    -- Not forced: the owner (sign-in, seeding) is not filtered. User requests run as cvops_app, which is.
    execute format('alter table %I no force row level security', t);
    execute format('revoke all on %I from cvops_app', t);
    execute format('grant select on %I to cvops_app', t);
    execute format('drop policy if exists read_all on %I', t);
    execute format('create policy read_all on %I for select to cvops_app using (app_user() is not null)', t);
  end loop;

  -- Admin-level writes (insert + update, never delete)
  foreach t in array writable loop
    execute format('grant insert, update on %I to cvops_app', t);
    execute format('drop policy if exists admin_insert on %I', t);
    execute format('drop policy if exists admin_update on %I', t);
    execute format($p$create policy admin_insert on %I for insert to cvops_app with check (app_is('admin','super_admin'))$p$, t);
    execute format($p$create policy admin_update on %I for update to cvops_app using (app_is('admin','super_admin')) with check (app_is('admin','super_admin'))$p$, t);
  end loop;
end $$;

-- Requests: anyone signed in can raise; Admins and Super Admins review.
grant insert, update on retraining_requests to cvops_app;
drop policy if exists anyone_insert on retraining_requests;
create policy anyone_insert on retraining_requests for insert to cvops_app with check (app_user() is not null);
drop policy if exists admin_update on retraining_requests;
create policy admin_update on retraining_requests for update to cvops_app
  using (app_is('admin','super_admin')) with check (app_is('admin','super_admin'));

-- Comments: anyone signed in can add; nobody edits or deletes.
grant insert on comments to cvops_app;
drop policy if exists anyone_insert on comments;
create policy anyone_insert on comments for insert to cvops_app with check (app_user() is not null);

-- Users: Super Admins only.
grant insert, update on users to cvops_app;
drop policy if exists super_insert on users;
create policy super_insert on users for insert to cvops_app with check (app_is('super_admin'));
drop policy if exists super_update on users;
create policy super_update on users for update to cvops_app using (app_is('super_admin')) with check (app_is('super_admin'));

-- Audit log: readable by Admins and Super Admins, never writable directly.
alter table audit_log enable row level security;
alter table audit_log no force row level security; -- append-only is enforced by triggers, for everyone
revoke all on audit_log from cvops_app;
grant select on audit_log to cvops_app;
drop policy if exists admin_read on audit_log;
create policy admin_read on audit_log for select to cvops_app using (app_is('admin','super_admin'));

-- Sign-in tables and settings: no access for cvops_app at all.
revoke all on login_codes, sessions, app_settings from cvops_app;
revoke all on all sequences in schema public from cvops_app;
revoke execute on function audit_event(text, text, text, text, text) from cvops_app;

-- Email format only; which domains may sign in is decided by the app (email-policy.ts).
alter table users drop constraint if exists users_email_check;
alter table users add constraint users_email_check check (email ~ '^[a-z0-9._%+-]+@([a-z0-9-]+\.)+[a-z]{2,24}$');

-- Internal tables: row-level security on with no policies, so no role other than the
-- owner can read them, whatever grants a hosting platform adds.
alter table schema_version enable row level security;
alter table app_settings enable row level security;
alter table login_codes enable row level security;
alter table sessions enable row level security;

-- Hosted Postgres such as Supabase publishes the public schema over an HTTP API to the
-- roles anon and authenticated, and grants them every new table by default. This app
-- never uses that API: take all access away, now and for tables created later.
do $$
declare r text;
begin
  revoke all on all tables in schema public from public;
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on all tables in schema public from %I', r);
      execute format('revoke all on all sequences in schema public from %I', r);
      execute format('revoke all on all functions in schema public from %I', r);
      execute format('revoke usage on schema public from %I', r);
      begin
        execute format('alter default privileges in schema public revoke all on tables from %I', r);
        execute format('alter default privileges in schema public revoke all on sequences from %I', r);
        execute format('alter default privileges in schema public revoke all on functions from %I', r);
      exception when insufficient_privilege then
        raise warning 'could not change default privileges for %', r;
      end;
    end if;
  end loop;
end $$;

insert into schema_version (version) values (1) on conflict do nothing;
`;
