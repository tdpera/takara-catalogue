-- Who looks after which pieces, "Contact Takara", and Takara deleting a shop.
--
-- Responsibility: an owner or manager names the staff member who looks after a piece
-- (pieces.assigned_to), or after a whole category (shop_sections, e.g. "Rings: Asha"). A piece's
-- own choice wins over its category's. Set through RPCs only, and only to someone in the shop;
-- removing someone from the shop clears both.
--
-- Contact Takara: one conversation per shop between its staff and Takara's team. Staff of a
-- shop that is waiting for approval or suspended can still write (that's when they most need
-- to). Each side's "read up to" time gives the unread counts; the Takara dashboard's inbox and
-- "Needs attention" show shops waiting for an answer.
--
-- Deleting a shop: Takara only, typing the shop's name to confirm. Removes every row of the
-- shop; the app removes its files from storage separately (service role).

-- ---------------------------------------------------------------- who looks after a piece

alter table public.pieces add column assigned_to uuid references auth.users (id) on delete set null;
create index pieces_assigned_idx on public.pieces (shop_id, assigned_to) where assigned_to is not null;
-- (Staff can't UPDATE it directly: pieces has column-level update grants that don't include it.)

-- A piece added with someone already named (staff may insert any column): only owners and
-- managers may, and only someone in the shop. Changes go through set_piece_responsible.
create function private.pieces_check_assigned() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.assigned_to is not null then
    if (select auth.uid()) is not null and not private.is_admin(new.shop_id) then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    if not exists (
      select 1 from public.shop_members m where m.shop_id = new.shop_id and m.user_id = new.assigned_to
    ) then
      raise exception 'not a member' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;
create trigger pieces_check_assigned before insert or update of assigned_to on public.pieces
  for each row execute function private.pieces_check_assigned();

-- Who looks after each category of a shop.
create table public.shop_sections (
  shop_id uuid not null references public.shops (id) on delete cascade,
  category public.piece_category not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (shop_id, category)
);
create index shop_sections_user_idx on public.shop_sections (user_id);
alter table public.shop_sections enable row level security;
revoke all on public.shop_sections from anon, authenticated;
grant select on public.shop_sections to authenticated;
create policy shop_sections_select on public.shop_sections for select to authenticated
  using (private.is_member(shop_id));

-- Owners and managers. p_user null: nobody (the category's person, if any, applies again).
create function public.set_piece_responsible(p_piece uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_shop uuid;
begin
  select p.shop_id into v_shop from public.pieces p where p.id = p_piece;
  if v_shop is null or not private.is_admin(v_shop) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_user is not null then
    -- Locked so they can't be removed from the shop half-way.
    perform 1 from public.shop_members m where m.shop_id = v_shop and m.user_id = p_user for share;
    if not found then
      raise exception 'not a member' using errcode = '22023';
    end if;
  end if;
  update public.pieces set assigned_to = p_user where id = p_piece;
end $$;

-- Owners and managers. p_user null: nobody looks after this category.
create function public.set_section_staff(p_shop uuid, p_category public.piece_category, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_shop is null or not private.is_admin(p_shop) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_category is null then
    raise exception 'bad input' using errcode = '22023';
  end if;
  if p_user is null then
    delete from public.shop_sections where shop_id = p_shop and category = p_category;
    return;
  end if;
  perform 1 from public.shop_members m where m.shop_id = p_shop and m.user_id = p_user for share;
  if not found then
    raise exception 'not a member' using errcode = '22023';
  end if;
  insert into public.shop_sections (shop_id, category, user_id) values (p_shop, p_category, p_user)
    on conflict (shop_id, category) do update set user_id = excluded.user_id;
end $$;

-- Who looks after each piece of the shop that has someone: its own choice, else its category's.
create function public.piece_responsible(p_shop uuid) returns table (piece_id uuid, user_id uuid)
language sql stable security definer set search_path = '' as $$
  select p.id, coalesce(p.assigned_to, s.user_id)
  from public.pieces p
  left join public.shop_sections s on s.shop_id = p.shop_id and s.category = p.category
  where p.shop_id = p_shop and private.is_member(p_shop)
    and coalesce(p.assigned_to, s.user_id) is not null
$$;

-- As before (owners remove anyone, managers remove salespeople, anyone can leave), and the
-- person no longer looks after any of the shop's pieces or categories.
create or replace function public.remove_member(p_shop uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_target public.member_role;
begin
  perform 1 from public.shop_members where shop_id = p_shop for update;
  select role into v_target from public.shop_members where shop_id = p_shop and user_id = p_user;
  if v_target is null then raise exception 'not a member' using errcode = 'P0002'; end if;
  if not (p_user = auth.uid()
          or private.has_role(p_shop, array['owner']::public.member_role[])
          or (v_target = 'salesperson' and private.is_admin(p_shop))) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  delete from public.shop_members where shop_id = p_shop and user_id = p_user;
  if not exists (select 1 from public.shop_members where shop_id = p_shop and role = 'owner') then
    raise exception 'a shop needs at least one owner' using errcode = '23514';
  end if;
  update public.pieces set assigned_to = null where shop_id = p_shop and assigned_to = p_user;
  delete from public.shop_sections where shop_id = p_shop and user_id = p_user;
end $$;

-- ---------------------------------------------------------------- Contact Takara

-- In the shop's staff, whatever the shop's status (waiting, active or suspended).
create function private.is_member_any(p_shop uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.shop_members m
    where m.shop_id = p_shop and m.user_id = (select auth.uid())
  )
$$;

create table public.support_messages (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null default auth.uid(),
  from_takara boolean not null default false,
  topic text check (topic in ('website', 'problem', 'question', 'other')),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index support_messages_shop_idx on public.support_messages (shop_id, created_at);

-- How far each side has read the shop's conversation.
create table public.support_reads (
  shop_id uuid primary key references public.shops (id) on delete cascade,
  shop_read_at timestamptz,
  takara_read_at timestamptz
);

alter table public.support_messages enable row level security;
alter table public.support_reads enable row level security;
revoke all on public.support_messages, public.support_reads from anon, authenticated;
grant select on public.support_messages, public.support_reads to authenticated;
create policy support_messages_select on public.support_messages for select to authenticated
  using (private.is_member_any(shop_id) or private.is_platform_admin());
create policy support_reads_select on public.support_reads for select to authenticated
  using (private.is_member_any(shop_id) or private.is_platform_admin());

-- The shop's messages Takara hasn't read yet.
create function private.support_waiting(p_shop uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.support_messages m
  where m.shop_id = p_shop and not m.from_takara
    and m.created_at > coalesce(
      (select r.takara_read_at from public.support_reads r where r.shop_id = p_shop), '-infinity'::timestamptz)
$$;

-- Staff write to Takara. 30 messages an hour per shop.
create function public.send_support_message(p_shop uuid, p_topic text, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not private.is_member_any(p_shop) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_topic is not null and p_topic not in ('website', 'problem', 'question', 'other') then
    raise exception 'bad topic' using errcode = '22023';
  end if;
  if p_body is null or char_length(btrim(p_body)) not between 1 and 2000 then
    raise exception 'bad message' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('support:' || p_shop::text, 0));
  if (select count(*) from public.support_messages m
      where m.shop_id = p_shop and not m.from_takara and m.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'support_rate' using errcode = 'P0001';
  end if;
  insert into public.support_messages (shop_id, author_id, from_takara, topic, body)
    values (p_shop, (select auth.uid()), false, p_topic, btrim(p_body))
    returning id into v_id;
  insert into public.support_reads (shop_id, shop_read_at) values (p_shop, now())
    on conflict (shop_id) do update set shop_read_at = excluded.shop_read_at;
  return v_id;
end $$;

-- Takara answers a shop.
create function public.takara_reply(p_shop uuid, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_body is null or char_length(btrim(p_body)) not between 1 and 2000 then
    raise exception 'bad message' using errcode = '22023';
  end if;
  if not exists (select 1 from public.shops s where s.id = p_shop) then
    raise exception 'no such shop' using errcode = 'P0002';
  end if;
  insert into public.support_messages (shop_id, author_id, from_takara, topic, body)
    values (p_shop, (select auth.uid()), true, null, btrim(p_body))
    returning id into v_id;
  insert into public.support_reads (shop_id, takara_read_at) values (p_shop, now())
    on conflict (shop_id) do update set takara_read_at = excluded.takara_read_at;
  return v_id;
end $$;

-- The conversation was opened: by the shop's staff, or else by Takara.
-- p_as_takara: a Takara admin reading in /admin (who may also be a member of that shop).
create function public.mark_support_read(p_shop uuid, p_as_takara boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_as_takara then
    if not private.is_platform_admin() then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    if not exists (select 1 from public.shops s where s.id = p_shop) then
      raise exception 'no such shop' using errcode = 'P0002';
    end if;
    insert into public.support_reads (shop_id, takara_read_at) values (p_shop, now())
      on conflict (shop_id) do update set takara_read_at = excluded.takara_read_at;
  elsif private.is_member_any(p_shop) then
    insert into public.support_reads (shop_id, shop_read_at) values (p_shop, now())
      on conflict (shop_id) do update set shop_read_at = excluded.shop_read_at;
  else
    raise exception 'not allowed' using errcode = '42501';
  end if;
end $$;

-- Takara admins see who wrote each message in /admin/messages.
create policy profiles_select_takara on public.profiles for select to authenticated
  using (private.is_platform_admin());

-- Takara's answers the shop's staff haven't read yet (null for anyone else).
create function public.support_unread(p_shop uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select case when private.is_member_any(p_shop) then (
    select count(*)::integer from public.support_messages m
    where m.shop_id = p_shop and m.from_takara
      and m.created_at > coalesce(
        (select r.shop_read_at from public.support_reads r where r.shop_id = p_shop), '-infinity'::timestamptz)) end
$$;

-- Takara's inbox: every shop that has written or been written to, newest conversation first.
create function public.admin_support_inbox()
returns table (shop_id uuid, shop_name text, last_body text, last_at timestamptz, last_from_takara boolean, waiting integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select s.id, s.name, l.body, l.created_at, l.from_takara, private.support_waiting(s.id)
    from public.shops s
    cross join lateral (
      select m.body, m.created_at, m.from_takara from public.support_messages m
      where m.shop_id = s.id
      order by m.created_at desc, m.from_takara desc
      limit 1) l
    order by l.created_at desc;
end $$;

-- "Needs attention": as before, plus messages waiting for Takara's answer.
create or replace function private.shop_health(p_shop uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'choices_waiting', (select count(*) from public.site_trays t
                        where t.shop_id = p_shop and t.opened_at is null
                          and t.created_at < now() - interval '24 hours' and t.created_at > now() - interval '14 days'),
    'ai_errors_7d', (select count(*) from public.ai_requests a
                     where a.shop_id = p_shop and a.status in ('error', 'timeout', 'refused', 'invalid_output')
                       and a.created_at > now() - interval '7 days'),
    'no_photo', (select count(*) from public.pieces p
                 where p.shop_id = p_shop and p.status <> 'sold' and p.created_at < now() - interval '1 day'
                   and not exists (select 1 from public.piece_media m where m.piece_id = p.id and m.type = 'photo')),
    'messages_waiting', private.support_waiting(p_shop))
$$;

-- ---------------------------------------------------------------- deleting a shop

-- Takara only, with the shop's exact name typed to confirm. Every table of a shop cascades from
-- shops; shares and clients go first because the shares trigger checks pieces and clients.
create function public.admin_delete_shop(p_shop uuid, p_confirm_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
begin
  if not private.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select s.name into v_name from public.shops s where s.id = p_shop for update;
  if not found then
    raise exception 'no such shop' using errcode = 'P0002';
  end if;
  if p_confirm_name is null or btrim(p_confirm_name) <> v_name then
    raise exception 'name_mismatch' using errcode = '22023';
  end if;
  delete from public.shares where shop_id = p_shop;
  delete from public.clients where shop_id = p_shop;
  delete from public.shops where id = p_shop;
end $$;

-- ---------------------------------------------------------------- privileges

revoke all on function private.pieces_check_assigned(), private.is_member_any(uuid), private.support_waiting(uuid) from public;
grant execute on function private.is_member_any(uuid), private.support_waiting(uuid) to authenticated, service_role;

revoke all on function public.set_piece_responsible(uuid, uuid), public.set_section_staff(uuid, public.piece_category, uuid),
  public.piece_responsible(uuid), public.send_support_message(uuid, text, text), public.takara_reply(uuid, text),
  public.mark_support_read(uuid, boolean), public.support_unread(uuid), public.admin_support_inbox(),
  public.admin_delete_shop(uuid, text) from public, anon;
grant execute on function public.set_piece_responsible(uuid, uuid), public.set_section_staff(uuid, public.piece_category, uuid),
  public.piece_responsible(uuid), public.send_support_message(uuid, text, text), public.takara_reply(uuid, text),
  public.mark_support_read(uuid, boolean), public.support_unread(uuid), public.admin_support_inbox(),
  public.admin_delete_shop(uuid, text) to authenticated;

-- ---------------------------------------------------------------- client's message on a choice
-- A client choosing from a tray they were sent can add a short message ("Can I see these on Saturday?").
-- Staff read it on the choice and reply themselves (WhatsApp or a call); Takara never messages clients.

alter table public.site_trays add column note text check (note is null or char_length(note) between 1 and 500);

drop function public.create_tray_from_share(text, uuid[], text, text);

create function public.create_tray_from_share(p_token text, p_piece_ids uuid[], p_channel text, p_visitor text, p_note text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  s public.shares%rowtype;
  v_ids uuid[];
  v_code text;
  v_id uuid;
  v_note text := nullif(btrim(p_note), '');
begin
  if p_token is null or char_length(p_token) <> 22 or p_channel not in ('whatsapp', 'in_store')
     or p_piece_ids is null or cardinality(p_piece_ids) not between 1 and 24
     or char_length(coalesce(p_visitor, '')) > 128 or char_length(coalesce(v_note, '')) > 500 then
    return null;
  end if;
  select * into s from public.shares where public_token = p_token;
  if not found or s.revoked_at is not null or s.expires_at <= now()
     or not exists (select 1 from public.shops sh where sh.id = s.shop_id and sh.status = 'active') then
    return null;
  end if;
  select array_agg(x.pid order by x.ord) into v_ids
  from (
    select distinct on (u.pid) u.pid, u.ord
    from unnest(p_piece_ids) with ordinality as u(pid, ord)
    join public.pieces p on p.id = u.pid and p.shop_id = s.shop_id and p.status <> 'sold'
    where u.pid = any (s.piece_ids)
    order by u.pid, u.ord) x;
  if v_ids is null then
    return null;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('tray:' || s.shop_id::text, 0));
  if p_visitor is not null then
    select t.code into v_code from public.site_trays t
    where t.share_id = s.id and t.visitor_hash = p_visitor and t.created_at > now() - interval '2 hours'
      and t.piece_ids @> v_ids and t.piece_ids <@ v_ids
    order by t.created_at desc limit 1;
    if v_code is not null then
      if v_note is not null then
        update public.site_trays t set note = v_note where t.code = v_code and t.shop_id = s.shop_id;
      end if;
      return v_code;
    end if;
  end if;
  if (select count(*) from public.site_trays t where t.share_id = s.id and t.created_at > now() - interval '1 hour') >= 20
     or (select count(*) from public.site_trays t where t.shop_id = s.shop_id and t.created_at > now() - interval '1 hour') >= 500 then
    return null;
  end if;

  for i in 1..8 loop
    v_code := private.new_tray_code();
    begin
      insert into public.site_trays (shop_id, code, piece_ids, channel, visitor_hash, share_id, note)
      values (s.shop_id, v_code, v_ids, p_channel, p_visitor, s.id, v_note)
      returning id into v_id;
      exit;
    exception when unique_violation then
      v_id := null;
    end;
  end loop;
  if v_id is null then
    return null;
  end if;
  insert into public.events (shop_id, user_id, name, props)
  values (s.shop_id, null, 'tray_created',
          jsonb_build_object('tray_id', v_id, 'channel', p_channel, 'pieces', cardinality(v_ids), 'share_id', s.id, 'note', v_note is not null));
  return v_code;
end $$;

revoke all on function public.create_tray_from_share(text, uuid[], text, text, text) from public, anon, authenticated;
grant execute on function public.create_tray_from_share(text, uuid[], text, text, text) to service_role;

-- ---------------------------------------------------------------- schema version

create or replace function public.schema_version() returns integer
language sql immutable set search_path = '' as $$ select 2026121101 $$;
