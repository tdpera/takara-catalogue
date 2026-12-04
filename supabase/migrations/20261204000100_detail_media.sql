-- Close-up photos, white backgrounds, a sharper 360° and a 3D model pilot.
--
-- Close-ups: extra photos of a piece (clasp, back, hallmark, stones, other), shown to customers
-- in a gallery. They are real photos: nothing is drawn or invented.
--
-- White backgrounds: a service works out where the piece ends (a matte); Takara then puts the
-- ORIGINAL pixels on white itself, so the metal and stones are exactly as photographed. The white
-- version is stored beside the original, which is always kept (it shows the scale). Customers
-- see the white version once it's ready, unless staff switch a photo back to the original.
-- The work is done by the app (any signed-in staff member's open app takes the next job), so
-- the database only keeps the queue: clean_status none → pending → working → ok | failed.
--
-- Sharper 360°: 72 frames at up to 1080 px (type spin_hd), stored as numbered files in one
-- folder, beside the 24-frame sprite used in lists. Whitened frame by frame, 8 at a time.
--
-- 3D model pilot (type model_3d): a Gaussian splat rebuilt from the turntable video by an
-- outside service, for shops Takara switches the pilot on for. Shown to customers only when
-- the shop chooses to.
--
-- New enum values can't be used in the transaction that adds them, so this file compares
-- type::text wherever it needs them.

alter type public.media_type add value if not exists 'spin_hd';
alter type public.media_type add value if not exists 'model_3d';

alter table public.piece_media
  add column part text not null default 'main'
    check (part in ('main', 'clasp', 'back', 'hallmark', 'stones', 'detail')),
  add column clean_path text,
  add column clean_thumb_path text,
  add column clean_status text not null default 'none'
    check (clean_status in ('none', 'pending', 'working', 'ok', 'failed')),
  add column clean_frames smallint not null default 0 check (clean_frames between 0 and 120),
  add column clean_provider text check (clean_provider is null or clean_provider in ('birefnet', 'photoroom')),
  add column clean_at timestamptz,
  add column use_clean boolean not null default true,
  -- 3D model pilot: which service, its job id, state, timings and cost (no keys or URLs).
  add column job jsonb check (job is null or jsonb_typeof(job) = 'object'),
  add column show_customers boolean not null default false,
  add constraint piece_media_part_photo check (part = 'main' or type::text = 'photo'),
  add constraint piece_media_clean_in_shop check (
    (clean_path is null or clean_path like shop_id::text || '/%')
    and (clean_thumb_path is null or clean_thumb_path like shop_id::text || '/%')),
  add constraint piece_media_thumb_in_shop check (thumb_path is null or thumb_path like shop_id::text || '/%'),
  add constraint piece_media_hd_fields check (type::text <> 'spin_hd' or (frames is not null and cell_px is not null));

create index piece_media_clean_queue_idx on public.piece_media (shop_id, created_at)
  where clean_status in ('pending', 'working');

-- The 3D model file (.splat) is binary.
update storage.buckets
  set allowed_mime_types = array(select distinct unnest(allowed_mime_types || array['application/octet-stream']))
  where id = 'media';

-- Takara switches the 3D pilot on per shop (logged with the shop's events).
alter table public.shops add column model3d_pilot boolean not null default false;
alter table public.events drop constraint events_name_check;
alter table public.events add constraint events_name_check
  check (name in ('piece_added', 'ai_fill_used', 'share_created', 'share_viewed',
                  'piece_sold', 'tray_created', 'tray_opened', 'shop_status', 'model3d_pilot'));

-- ---------------------------------------------------------------- Takara-wide settings

create table public.takara_settings (
  id boolean primary key default true check (id),
  -- Which matte service makes white backgrounds (null: none yet, photos stay as taken).
  white_provider text check (white_provider is null or white_provider in ('birefnet', 'photoroom')),
  -- Which service the 3D pilot uses.
  model3d_service text not null default 'vid2scene' check (model3d_service in ('vid2scene', 'kiri')),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
insert into public.takara_settings (id) values (true) on conflict do nothing;
alter table public.takara_settings enable row level security;
revoke all on public.takara_settings from anon, authenticated;
grant select on public.takara_settings to authenticated;
-- Not secret (no keys here): the server reads it with the signed-in user's session.
create policy takara_settings_read on public.takara_settings for select to authenticated using (true);

create function public.admin_set_settings(p_white_provider text, p_model3d_service text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_white_provider is not null and p_white_provider not in ('birefnet', 'photoroom') then
    raise exception 'unknown provider' using errcode = '22023';
  end if;
  if p_model3d_service is not null and p_model3d_service not in ('vid2scene', 'kiri') then
    raise exception 'unknown service' using errcode = '22023';
  end if;
  update public.takara_settings
    set white_provider = p_white_provider,
        model3d_service = coalesce(p_model3d_service, model3d_service),
        updated_at = now(), updated_by = (select auth.uid())
    where id;
end $$;

create function public.admin_set_model3d_pilot(p_shop uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.shops set model3d_pilot = coalesce(p_on, false) where id = p_shop;
  insert into public.events (shop_id, user_id, name, props)
    values (p_shop, (select auth.uid()), 'model3d_pilot', jsonb_build_object('on', coalesce(p_on, false)));
end $$;

-- ---------------------------------------------------------------- AI and media services log

-- Close-up checks, white backgrounds and 3D models are logged with fills and messages, with
-- what they cost (services that bill per image or per job, not per token).
alter table public.ai_requests drop constraint ai_requests_kind_check;
alter table public.ai_requests
  add constraint ai_requests_kind_check check (kind in ('fill', 'message', 'closeup', 'white', 'model3d')),
  add column cost_usd numeric(10, 5) check (cost_usd is null or cost_usd >= 0);

-- Limits per kind. Claude calls (fill, message, close-up check): 12 a minute per person and
-- 1500 a day per shop, as before. White backgrounds: 4000 calls a day per shop (a photo is one
-- call, an HD 360° is 9). 3D models: shop owners and managers of pilot shops, 10 a day.
create or replace function public.claim_ai_request(p_shop uuid, p_piece uuid, p_kind text default 'fill') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
  v_recent integer;
  v_today integer;
  v_oldest timestamptz;
  v_day timestamptz := date_trunc('day', now() at time zone 'Asia/Dubai') at time zone 'Asia/Dubai';
begin
  if v_uid is null or not private.is_member(p_shop) then
    raise exception 'not a member of this shop' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('fill', 'message', 'closeup', 'white', 'model3d') then
    raise exception 'unknown kind' using errcode = '22023';
  end if;
  if p_piece is not null and exists (
    select 1 from public.pieces where id = p_piece and shop_id <> p_shop
  ) then
    raise exception 'piece belongs to another shop' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('ai:' || p_shop::text, 0));

  if p_kind in ('fill', 'message', 'closeup') then
    select count(*), min(created_at) into v_recent, v_oldest
      from public.ai_requests
      where user_id = v_uid and kind in ('fill', 'message', 'closeup') and created_at > now() - interval '1 minute';
    if v_recent >= 12 then
      raise exception 'ai_rate_user'
        using errcode = 'P0001',
              hint = greatest(1, ceil(extract(epoch from (v_oldest + interval '1 minute' - now()))))::text;
    end if;
    select count(*) into v_today
      from public.ai_requests
      where shop_id = p_shop and kind in ('fill', 'message', 'closeup') and created_at >= v_day;
    if v_today >= 1500 then
      raise exception 'ai_rate_shop' using errcode = 'P0001';
    end if;
  elsif p_kind = 'white' then
    select count(*) into v_today
      from public.ai_requests where shop_id = p_shop and kind = 'white' and created_at >= v_day;
    if v_today >= 4000 then
      raise exception 'ai_rate_shop' using errcode = 'P0001';
    end if;
  else
    if not private.is_admin(p_shop)
       or not exists (select 1 from public.shops s where s.id = p_shop and s.model3d_pilot) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    select count(*) into v_today
      from public.ai_requests where shop_id = p_shop and kind = 'model3d' and created_at >= v_day;
    if v_today >= 10 then
      raise exception 'ai_rate_shop' using errcode = 'P0001';
    end if;
  end if;

  insert into public.ai_requests (shop_id, user_id, piece_id, kind)
    values (p_shop, v_uid, p_piece, p_kind)
    returning id into v_id;
  return v_id;
end $$;

-- As before, plus what the call cost when the service bills per image or job.
drop function public.finish_ai_request(uuid, text, text, integer, integer, integer, jsonb);
create function public.finish_ai_request(
  p_id uuid, p_status text, p_model text, p_input_tokens integer, p_output_tokens integer,
  p_duration_ms integer, p_result jsonb, p_cost_usd numeric default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  r public.ai_requests%rowtype;
begin
  update public.ai_requests
    set status = p_status, model = p_model, input_tokens = p_input_tokens,
        output_tokens = p_output_tokens, duration_ms = p_duration_ms,
        result = case when p_status = 'ok' then p_result end, finished_at = now(),
        cost_usd = p_cost_usd
    where id = p_id and status = 'pending'
      -- A 3D model takes minutes: whichever owner or manager sees it finish records it.
      and (user_id = v_uid or (kind = 'model3d' and private.is_admin(shop_id)))
    returning * into r;
  if not found then
    raise exception 'unknown or finished request' using errcode = '42501';
  end if;

  if r.status = 'ok' and r.kind = 'fill' and r.piece_id is not null
     and jsonb_typeof(r.result -> 'descriptions') = 'object'
     and r.result -> 'descriptions' <> '{}'::jsonb then
    perform pg_advisory_xact_lock(hashtextextended('piece:' || r.piece_id::text, 0));
    update public.pieces p
      set descriptions = r.result -> 'descriptions'
      where p.id = r.piece_id
        and p.shop_id = r.shop_id
        and p.descriptions = '{}'::jsonb
        and (p.created_by = v_uid or private.is_admin(p.shop_id));
  end if;
end $$;
revoke all on function public.finish_ai_request(uuid, text, text, integer, integer, integer, jsonb, numeric) from public, anon;
grant execute on function public.finish_ai_request(uuid, text, text, integer, integer, integer, jsonb, numeric) to authenticated;

-- Descriptions come from fills only (a close-up check has none, but be explicit).
create or replace function private.pieces_copy_ai_descriptions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.descriptions = '{}'::jsonb then
    perform pg_advisory_xact_lock(hashtextextended('piece:' || new.id::text, 0));
    select a.result -> 'descriptions' into new.descriptions
      from public.ai_requests a
      where a.piece_id = new.id
        and a.shop_id = new.shop_id
        and a.user_id = new.created_by
        and a.kind = 'fill'
        and a.status = 'ok'
        and jsonb_typeof(a.result -> 'descriptions') = 'object'
      order by a.finished_at desc
      limit 1;
    new.descriptions := coalesce(new.descriptions, '{}'::jsonb);
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------- the white-background queue

-- The next photo or 360° to whiten in this shop, for the app to work on. A job left 'working'
-- for 3 minutes (the app was closed mid-way) is taken again.
create function public.claim_clean(p_shop uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m public.piece_media%rowtype;
begin
  if not private.is_member(p_shop) then
    raise exception 'not a member of this shop' using errcode = '42501';
  end if;
  select * into m from public.piece_media x
    where x.shop_id = p_shop
      and x.type::text in ('photo', 'spin_hd')
      and (x.clean_status = 'pending' or (x.clean_status = 'working' and x.clean_at < now() - interval '3 minutes'))
    order by x.created_at
    limit 1
    for update skip locked;
  if not found then
    return null;
  end if;
  update public.piece_media set clean_status = 'working', clean_at = now() where id = m.id;
  return jsonb_build_object(
    'id', m.id, 'piece_id', m.piece_id, 'type', m.type, 'part', m.part, 'path', m.storage_path, 'thumb', m.thumb_path,
    'frames', m.frames, 'cell', m.cell_px, 'done', m.clean_frames, 'clean_path', m.clean_path);
end $$;

-- How many photos and 360°s are still waiting in this shop.
create function public.clean_pending(p_shop uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select case when private.is_member(p_shop) then (
    select count(*)::integer from public.piece_media x
    where x.shop_id = p_shop and x.clean_status in ('pending', 'working')) end
$$;

-- Records progress or the result. Files must be in the piece's own folder.
--   photo:   p_status 'ok' with p_path and p_thumb, or 'failed'
--   spin_hd: p_frames = how many frames are white so far (in p_path, a folder); when that's
--            every frame the 360° is done, otherwise it goes back in the queue.
create function public.save_clean(
  p_media uuid, p_status text, p_path text, p_thumb text, p_frames integer, p_provider text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  m public.piece_media%rowtype;
  v_dir text;
  v_status text;
begin
  select * into m from public.piece_media where id = p_media;
  if not found or not private.is_member(m.shop_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_status not in ('ok', 'failed') or (p_provider is not null and p_provider not in ('birefnet', 'photoroom')) then
    raise exception 'bad input' using errcode = '22023';
  end if;
  v_dir := m.shop_id::text || '/' || m.piece_id::text || '/';
  if (p_path is not null and (p_path not like v_dir || '%' or p_path like '%..%'))
     or (p_thumb is not null and (p_thumb not like v_dir || '%' or p_thumb like '%..%')) then
    raise exception 'path outside the piece folder' using errcode = '42501';
  end if;

  if p_status = 'failed' then
    update public.piece_media set clean_status = 'failed', clean_at = now() where id = p_media;
    return 'failed';
  end if;
  if m.type::text = 'photo' then
    if p_path is null or p_thumb is null then
      raise exception 'bad input' using errcode = '22023';
    end if;
    update public.piece_media
      set clean_path = p_path, clean_thumb_path = p_thumb, clean_status = 'ok', clean_frames = 0,
          clean_provider = p_provider, clean_at = now()
      where id = p_media;
    return 'ok';
  elsif m.type::text = 'spin_hd' then
    if p_path is null or p_frames is null or p_frames < 0 then
      raise exception 'bad input' using errcode = '22023';
    end if;
    v_status := case when p_frames >= m.frames then 'ok' else 'pending' end;
    update public.piece_media
      set clean_path = p_path, clean_frames = least(p_frames, m.frames), clean_status = v_status,
          clean_provider = p_provider, clean_at = now()
      where id = p_media;
    return v_status;
  end if;
  raise exception 'bad input' using errcode = '22023';
end $$;

-- "Try again" on one photo or 360°. Whoever may edit the piece.
create function public.request_clean(p_media uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.piece_media%rowtype;
begin
  select * into m from public.piece_media where id = p_media;
  if not found or not private.can_edit_piece(m.piece_id) or m.type::text not in ('photo', 'spin_hd') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.piece_media
    set clean_status = 'pending', clean_frames = 0, clean_at = null
    where id = p_media;
end $$;

-- White backgrounds for every photo and HD 360° the shop already has. Owners and managers.
create function public.request_clean_all(p_shop uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
begin
  if not private.is_admin(p_shop) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.piece_media
    set clean_status = 'pending', clean_frames = 0, clean_at = null
    where shop_id = p_shop and type::text in ('photo', 'spin_hd') and clean_status in ('none', 'failed');
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Staff choose per photo whether customers see the white version or the original.
create function public.set_use_clean(p_media uuid, p_use boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.piece_media%rowtype;
begin
  select * into m from public.piece_media where id = p_media;
  if not found or not private.can_edit_piece(m.piece_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  update public.piece_media set use_clean = coalesce(p_use, true) where id = p_media;
end $$;

-- ---------------------------------------------------------------- 3D model pilot

-- The job's progress, and the finished file's size. Owners and managers of pilot shops.
create function public.save_model_job(p_media uuid, p_job jsonb, p_bytes bigint default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.piece_media%rowtype;
begin
  select * into m from public.piece_media where id = p_media;
  if not found or m.type::text <> 'model_3d' or not private.is_admin(m.shop_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_job is null or jsonb_typeof(p_job) <> 'object' or (p_job ->> 'status') not in ('running', 'ok', 'failed') then
    raise exception 'bad input' using errcode = '22023';
  end if;
  update public.piece_media set job = p_job, bytes = coalesce(p_bytes, bytes) where id = p_media;
end $$;

-- Whether customers see the 3D model (tray page and website). Off until the shop turns it on.
create function public.set_model_public(p_media uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.piece_media%rowtype;
begin
  select * into m from public.piece_media where id = p_media;
  if not found or m.type::text <> 'model_3d' or not private.can_edit_piece(m.piece_id) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if coalesce(p_on, false) and coalesce(m.job ->> 'status', '') <> 'ok' then
    raise exception 'model not ready' using errcode = '22023';
  end if;
  update public.piece_media set show_customers = coalesce(p_on, false) where id = p_media;
end $$;

revoke all on function public.admin_set_settings(text, text), public.admin_set_model3d_pilot(uuid, boolean),
  public.claim_clean(uuid), public.clean_pending(uuid),
  public.save_clean(uuid, text, text, text, integer, text), public.request_clean(uuid),
  public.request_clean_all(uuid), public.set_use_clean(uuid, boolean),
  public.save_model_job(uuid, jsonb, bigint), public.set_model_public(uuid, boolean) from public, anon;
grant execute on function public.admin_set_settings(text, text), public.admin_set_model3d_pilot(uuid, boolean),
  public.claim_clean(uuid), public.clean_pending(uuid),
  public.save_clean(uuid, text, text, text, integer, text), public.request_clean(uuid),
  public.request_clean_all(uuid), public.set_use_clean(uuid, boolean),
  public.save_model_job(uuid, jsonb, bigint), public.set_model_public(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- what customers see

-- One photo as customers see it: the white version when it's ready and staff haven't switched
-- it off, otherwise the original.
create function private.customer_photo(m public.piece_media) returns jsonb
language sql stable set search_path = '' as $$
  select case
    when m.clean_status = 'ok' and m.use_clean and m.clean_path is not null
      then jsonb_build_object('path', m.clean_path, 'thumb', coalesce(m.clean_thumb_path, m.thumb_path), 'part', m.part, 'white', true)
    else jsonb_build_object('path', m.storage_path, 'thumb', m.thumb_path, 'part', m.part, 'white', false)
  end
$$;

-- The main photo, then the close-ups in the order staff added them.
create function private.customer_media(p_piece uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'photo', (select private.customer_photo(m) from public.piece_media m
              where m.piece_id = p_piece and m.type::text = 'photo'
              order by (m.part <> 'main'), m.sort_order, m.created_at limit 1),
    'photos', coalesce((select jsonb_agg(private.customer_photo(m) order by (m.part <> 'main'), m.sort_order, m.created_at)
                        from public.piece_media m where m.piece_id = p_piece and m.type::text = 'photo'), '[]'::jsonb),
    'spin', (select jsonb_build_object('path', m.storage_path, 'small', m.thumb_path, 'frames', m.frames, 'cols', m.cols)
             from public.piece_media m
             where m.piece_id = p_piece and m.type::text = 'spin_sprite' and m.frames is not null and m.cols is not null
             order by m.created_at limit 1),
    'hd', (select jsonb_build_object(
                    'dir', case when m.clean_status = 'ok' and m.use_clean and m.clean_path is not null then m.clean_path else m.storage_path end,
                    'frames', m.frames, 'cell', m.cell_px,
                    'white', m.clean_status = 'ok' and m.use_clean and m.clean_path is not null)
           from public.piece_media m where m.piece_id = p_piece and m.type::text = 'spin_hd'
           order by m.created_at desc limit 1),
    'model', (select jsonb_build_object('path', m.storage_path)
              from public.piece_media m
              where m.piece_id = p_piece and m.type::text = 'model_3d' and m.show_customers
                and m.job ->> 'status' = 'ok'
              order by m.created_at desc limit 1))
$$;
revoke all on function private.customer_media(uuid), private.customer_photo(public.piece_media) from public;
grant execute on function private.customer_media(uuid), private.customer_photo(public.piece_media) to authenticated, service_role;

create or replace function private.site_piece_json(p_piece uuid, p_full boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'sku', p.sku, 'name', p.name, 'category', p.category, 'karat', p.karat,
    'gross_g', p.gross_g, 'stone_g', p.stone_g, 'making_per_g', p.making_per_g,
    'making_flat', p.making_flat, 'extras_aed', p.extras_aed, 'status', p.status,
    'created_at', p.created_at, 'updated_at', p.updated_at,
    'descriptions', case when p_full then p.descriptions end)
    || case when p_full then private.customer_media(p.id)
            else private.customer_media(p.id) - 'photos' - 'hd' - 'model' end
  from public.pieces p where p.id = p_piece
$$;

create or replace function public.get_share(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  s public.shares%rowtype;
  v_shop public.shops%rowtype;
begin
  if p_token is null or char_length(p_token) <> 22 then
    return null;
  end if;
  select * into s from public.shares where public_token = p_token;
  if not found then
    return null;
  end if;
  select * into v_shop from public.shops where id = s.shop_id;
  if v_shop.status <> 'active' then
    return null;
  end if;
  if s.revoked_at is not null or s.expires_at <= now() then
    return jsonb_build_object('status', 'expired', 'shop', v_shop.name);
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'shop', v_shop.name,
    'logo', v_shop.logo_path,
    'vat_enabled', v_shop.vat_enabled,
    'expires_at', s.expires_at,
    'reply_to', coalesce(
      (select ss.whatsapp from public.shop_sites ss where ss.shop_id = s.shop_id),
      (select pr.phone from public.profiles pr where pr.user_id = s.salesperson_id)),
    'language', coalesce((select c.language::text from public.clients c where c.id = s.client_id), 'en'),
    'rates', coalesce((
      select jsonb_agg(jsonb_build_object('karat', r.karat, 'aed_per_g', r.aed_per_g, 'set_at', r.set_at))
      from public.current_gold_rates r where r.shop_id = s.shop_id), '[]'::jsonb),
    'pieces', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', p.id, 'sku', p.sku, 'name', p.name, 'category', p.category, 'karat', p.karat,
          'gross_g', p.gross_g, 'stone_g', p.stone_g, 'making_per_g', p.making_per_g,
          'making_flat', p.making_flat, 'extras_aed', p.extras_aed, 'status', p.status,
          'descriptions', p.descriptions) || private.customer_media(p.id)
        order by ids.ord)
      from unnest(s.piece_ids) with ordinality as ids(pid, ord)
      join public.pieces p on p.id = ids.pid and p.shop_id = s.shop_id), '[]'::jsonb)
  );
end $$;

-- Which bucket a website image may be read from. As before, plus white versions, close-ups,
-- HD 360° frames (files inside the 360°'s folder) and 3D models the shop shows to customers.
create or replace function public.site_media_bucket(p_slug text, p_path text) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists (
      select 1 from public.piece_media m
      join public.pieces p on p.id = m.piece_id
      where m.shop_id = private.site_shop(p_slug) and p.on_website
        and (p.status <> 'sold' or p.sold_at > now() - interval '30 days')
        and (
          (m.type::text in ('photo', 'spin_sprite')
            and p_path in (m.storage_path, m.thumb_path, m.clean_path, m.clean_thumb_path))
          or (m.type::text = 'spin_hd' and p_path not like '%..%'
            and (starts_with(p_path, m.storage_path) or (m.clean_path is not null and starts_with(p_path, m.clean_path))))
          or (m.type::text = 'model_3d' and m.show_customers and m.job ->> 'status' = 'ok' and p_path = m.storage_path)))
      then 'media'
    when exists (
      select 1 from public.shops s where s.id = private.site_shop(p_slug) and s.logo_path = p_path)
      then 'branding'
  end
$$;

-- ---------------------------------------------------------------- reports: service costs

create or replace function private.shop_stats(p_shop uuid, p_from timestamptz, p_to timestamptz) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'site_visitors', (select count(distinct coalesce(v.visitor_hash, v.id::text)) from public.site_views v
                      where (p_shop is null or v.shop_id = p_shop) and v.viewed_at >= p_from and v.viewed_at < p_to),
    'piece_views', (select count(*) from public.site_views v
                    where (p_shop is null or v.shop_id = p_shop) and v.piece_id is not null
                      and v.viewed_at >= p_from and v.viewed_at < p_to),
    'trays', (select count(*) from public.site_trays t
              where (p_shop is null or t.shop_id = p_shop) and t.created_at >= p_from and t.created_at < p_to),
    'trays_whatsapp', (select count(*) from public.site_trays t
                       where (p_shop is null or t.shop_id = p_shop) and t.channel = 'whatsapp'
                         and t.created_at >= p_from and t.created_at < p_to),
    'trays_in_store', (select count(*) from public.site_trays t
                       where (p_shop is null or t.shop_id = p_shop) and t.channel = 'in_store'
                         and t.created_at >= p_from and t.created_at < p_to),
    'trays_opened', (select count(*) from public.site_trays t
                     where (p_shop is null or t.shop_id = p_shop) and t.opened_at >= p_from and t.opened_at < p_to),
    'shares', (select count(*) from public.shares s
               where (p_shop is null or s.shop_id = p_shop) and s.created_at >= p_from and s.created_at < p_to),
    'shares_opened', (select count(distinct sv.share_id) from public.share_views sv
                      join public.shares s on s.id = sv.share_id
                      where (p_shop is null or s.shop_id = p_shop) and sv.viewed_at >= p_from and sv.viewed_at < p_to),
    'sold', (select count(*) from public.pieces p
             where (p_shop is null or p.shop_id = p_shop) and p.status = 'sold' and p.sold_at >= p_from and p.sold_at < p_to),
    'sold_value', (select coalesce(sum(p.sold_value_aed), 0) from public.pieces p
                   where (p_shop is null or p.shop_id = p_shop) and p.status = 'sold' and p.sold_at >= p_from and p.sold_at < p_to),
    'sold_by', coalesce((
      select jsonb_object_agg(x.via, jsonb_build_object('count', x.n, 'value', x.v))
      from (select coalesce(p.sold_via, 'unknown') as via, count(*) as n, coalesce(sum(p.sold_value_aed), 0) as v
            from public.pieces p
            where (p_shop is null or p.shop_id = p_shop) and p.status = 'sold' and p.sold_at >= p_from and p.sold_at < p_to
            group by 1) x), '{}'::jsonb),
    'pieces_added', (select count(*) from public.pieces p
                     where (p_shop is null or p.shop_id = p_shop) and p.created_at >= p_from and p.created_at < p_to),
    'spins_added', (select count(distinct m.piece_id) from public.piece_media m
                    where (p_shop is null or m.shop_id = p_shop) and m.type = 'spin_sprite'
                      and m.created_at >= p_from and m.created_at < p_to),
    'ai_fills', (select count(*) from public.ai_requests a
                 where (p_shop is null or a.shop_id = p_shop) and a.kind = 'fill' and a.status = 'ok'
                   and a.created_at >= p_from and a.created_at < p_to),
    'ai_messages', (select count(*) from public.ai_requests a
                    where (p_shop is null or a.shop_id = p_shop) and a.kind = 'message' and a.status = 'ok'
                      and a.created_at >= p_from and a.created_at < p_to),
    'ai_tokens', coalesce((
      select jsonb_object_agg(x.model, jsonb_build_object('in', x.i, 'out', x.o))
      from (select coalesce(a.model, 'unknown') as model, coalesce(sum(a.input_tokens), 0) as i, coalesce(sum(a.output_tokens), 0) as o
            from public.ai_requests a
            where (p_shop is null or a.shop_id = p_shop) and a.created_at >= p_from and a.created_at < p_to
              and (a.input_tokens is not null or a.output_tokens is not null)
            group by 1) x), '{}'::jsonb),
    -- White backgrounds and 3D models bill per image or job, not per token.
    'whites', (select count(*) from public.ai_requests a
               where (p_shop is null or a.shop_id = p_shop) and a.kind = 'white' and a.status = 'ok'
                 and a.created_at >= p_from and a.created_at < p_to),
    'service_cost_usd', (select coalesce(sum(a.cost_usd), 0) from public.ai_requests a
                         where (p_shop is null or a.shop_id = p_shop) and a.cost_usd is not null
                           and a.created_at >= p_from and a.created_at < p_to),
    'rate_days', (select count(distinct (g.set_at at time zone 'Asia/Dubai')::date) from public.gold_rates g
                  where (p_shop is null or g.shop_id = p_shop) and g.set_at >= p_from and g.set_at < p_to))
$$;

-- The pilot switch on the Takara dashboard's shop list and shop page.
create or replace function public.admin_shops() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_since timestamptz := now() - interval '30 days';
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(x.r order by x.last_activity desc nulls last)
    from (
      select private.shop_last_activity(s.id) as last_activity,
        jsonb_build_object(
          'id', s.id, 'name', s.name, 'created_at', s.created_at,
          'status', s.status, 'status_changed_at', s.status_changed_at, 'is_demo', s.is_demo,
          'model3d_pilot', s.model3d_pilot,
          'owner', private.shop_owner(s.id),
          'last_activity', private.shop_last_activity(s.id),
          'staff', (select count(*) from public.shop_members m where m.shop_id = s.id),
          'in_stock', (select count(*) from public.pieces p where p.shop_id = s.id and p.status <> 'sold'),
          'rates_set_at', (select max(g.set_at) from public.gold_rates g where g.shop_id = s.id),
          'site', (select jsonb_build_object('slug', ss.slug, 'published', ss.published) from public.shop_sites ss where ss.shop_id = s.id),
          'health', private.shop_health(s.id),
          'last30', private.shop_stats(s.id, v_since, now())) as r
      from public.shops s) x), '[]'::jsonb);
end $$;

create or replace function public.admin_shop(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_shop public.shops%rowtype;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select * into v_shop from public.shops where id = p_shop;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'id', v_shop.id, 'name', v_shop.name, 'created_at', v_shop.created_at,
    'status', v_shop.status, 'status_changed_at', v_shop.status_changed_at, 'is_demo', v_shop.is_demo,
    'model3d_pilot', v_shop.model3d_pilot,
    'last_activity', private.shop_last_activity(v_shop.id),
    'staff', (select count(*) from public.shop_members m where m.shop_id = v_shop.id),
    'rates_set_at', (select max(g.set_at) from public.gold_rates g where g.shop_id = v_shop.id),
    'health', private.shop_health(v_shop.id),
    -- The shop owner is Takara's customer, so their contact details are shown.
    'owners', coalesce((
      select jsonb_agg(jsonb_build_object('name', pr.display_name, 'phone', pr.phone))
      from public.shop_members m join public.profiles pr on pr.user_id = m.user_id
      where m.shop_id = v_shop.id and m.role = 'owner'), '[]'::jsonb),
    'site', (select jsonb_build_object('slug', ss.slug, 'published', ss.published, 'price_mode', ss.price_mode)
             from public.shop_sites ss where ss.shop_id = v_shop.id),
    'report', public.shop_report(v_shop.id, null),
    'activity', coalesce((
      select jsonb_agg(a.j order by a.at desc)
      from (
        (select e.created_at as at, jsonb_build_object(
            'at', e.created_at, 'kind', e.name, 'props', e.props - 'request_id' - 'visitor',
            'piece', (select jsonb_build_object('name', p.name, 'sku', p.sku, 'sold_via', p.sold_via)
                      from public.pieces p where p.id = private.try_uuid(e.props ->> 'piece_id')),
            'tray', (select t.code from public.site_trays t where t.id = private.try_uuid(e.props ->> 'tray_id'))) as j
         from public.events e where e.shop_id = v_shop.id
         order by e.created_at desc limit 60)
        union all
        (select g.set_at, jsonb_build_object('at', g.set_at, 'kind', 'rates_set', 'props', jsonb_build_object('karats', count(*)))
         from public.gold_rates g where g.shop_id = v_shop.id
         group by g.set_at order by g.set_at desc limit 20)
      ) a), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- schema version

create or replace function public.schema_version() returns integer
language sql immutable set search_path = '' as $$ select 2026120401 $$;
