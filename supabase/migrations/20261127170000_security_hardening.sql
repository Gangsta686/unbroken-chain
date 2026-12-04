-- Security hardening, part 1 (does not change how the current app works).
-- Closes holes found by the Supabase Security Advisor and a manual review on 2026-11-27.
-- Part 2 (server-side balance and payouts) needs app changes and is NOT in this file.

begin;

-- 1. Balance top-up helpers were callable by anyone through /rest/v1/rpc/*.
--    Only the admin-checked wrapper stays available, and only to signed-in users.
revoke execute on function public.admin_top_up(text, integer) from public, anon, authenticated;
revoke execute on function public.admin_top_up_default(text) from public, anon, authenticated;
revoke execute on function public.admin_top_up_many(text[], integer) from public, anon, authenticated;
revoke execute on function public.admin_top_up_from_text(text, integer) from public, anon, authenticated;
revoke execute on function public.admin_top_up_safe(text, integer) from public, anon;
grant execute on function public.admin_top_up_safe(text, integer) to authenticated;

-- 2. Other SECURITY DEFINER functions: signed-in users only.
--    is_admin stays executable by authenticated because RLS policies call it.
revoke execute on function public.is_admin(uuid) from public, anon;
grant execute on function public.is_admin(uuid) to authenticated;
revoke execute on function public.create_private_challenge(text, text, integer, integer, date, date) from public, anon;
grant execute on function public.create_private_challenge(text, text, integer, integer, date, date) to authenticated;
revoke execute on function public.join_private_challenge_by_code(text, text) from public, anon;
grant execute on function public.join_private_challenge_by_code(text, text) to authenticated;
revoke execute on function public.join_weekly_challenge(text, date, integer, integer) from public, anon;
grant execute on function public.join_weekly_challenge(text, date, integer, integer) to authenticated;

-- 3. join_weekly_challenge trusted the client for the entry fee and the participant limit.
--    The signature is unchanged so the app keeps working; the values now come from the server.
create or replace function public.join_weekly_challenge(
  participant_name text,
  target_week_start date,
  required_entry_fee integer default 500,
  max_participants integer default 10
)
returns table(
  participant_id uuid,
  participant_user_id uuid,
  participant_week_start date,
  participant_display_name text,
  participant_status text,
  participant_entry_fee integer,
  participant_joined_at timestamp with time zone,
  new_balance integer
)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  requester uuid := auth.uid();
  clean_name text := btrim(coalesce(participant_name, ''));
  current_balance integer;
  existing_count integer;
  inserted_participant public.weekly_challenge_participants%rowtype;
  fixed_entry_fee constant integer := 500;
  fixed_max_participants constant integer := 10;
begin
  if requester is null then raise exception 'auth_required'; end if;
  if clean_name = '' then raise exception 'name_required'; end if;
  if target_week_start is null
     or extract(isodow from target_week_start) <> 1
     or target_week_start < current_date - 7
     or target_week_start > current_date + 1 then
    raise exception 'week_invalid';
  end if;
  select balance into current_balance from public.profiles where id = requester for update;
  if not found then raise exception 'profile_not_found'; end if;
  if exists (select 1 from public.weekly_challenge_participants where user_id = requester and week_start = target_week_start) then
    raise exception 'already_joined';
  end if;
  if exists (select 1 from public.weekly_challenge_participants where week_start = target_week_start and lower(display_name) = lower(clean_name)) then
    raise exception 'name_taken';
  end if;
  select count(*) into existing_count from public.weekly_challenge_participants where week_start = target_week_start;
  if existing_count >= fixed_max_participants then raise exception 'challenge_full'; end if;
  if current_balance < fixed_entry_fee then raise exception 'insufficient_balance'; end if;
  update public.profiles set balance = balance - fixed_entry_fee where id = requester returning balance into current_balance;
  insert into public.weekly_challenge_participants (user_id, week_start, display_name, entry_fee)
  values (requester, target_week_start, clean_name, fixed_entry_fee)
  returning * into inserted_participant;
  return query select inserted_participant.id, inserted_participant.user_id, inserted_participant.week_start,
    inserted_participant.display_name, inserted_participant.status, inserted_participant.entry_fee,
    inserted_participant.joined_at, current_balance;
end;
$function$;

-- 4. Views.
--    users_with_profiles exposed every user's email and balance to anyone with the public key.
revoke all on public.users_with_profiles from anon, authenticated;
alter view public.users_with_profiles set (security_invoker = true);

--    my_invoices was writable through the view with owner rights (bypassing RLS),
--    so a user could raise balance_amount_minor on their own pending invoice before it was paid.
revoke all on public.my_invoices from anon, authenticated;
grant select on public.my_invoices to authenticated;
alter view public.my_invoices set (security_invoker = true);

--    The leaderboard stays readable for signed-in users only and is read-only.
revoke all on public.all_time_leaderboard from anon, authenticated;
grant select on public.all_time_leaderboard to authenticated;

-- 5. Trigger function without a fixed search_path.
alter function public.set_profiles_updated_at() set search_path = public;

commit;
