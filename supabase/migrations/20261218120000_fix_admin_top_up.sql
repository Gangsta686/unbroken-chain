-- admin_top_up failed on every call: its UPDATE ... FROM candidate c LEFT JOIN auth.users u
-- ON u.id = p.id referenced the updated table inside the join ("invalid reference to
-- FROM-clause entry for table p"). Every other top-up helper (admin_top_up_default,
-- admin_top_up_many, admin_top_up_from_text, admin_top_up_safe) goes through it.
-- Same behaviour as intended: find the user by email or display name (oldest profile first),
-- add the amount, return the new balance. Privileges stay as they were (create or replace).

create or replace function public.admin_top_up(target text, amount integer default 500)
returns table(user_id uuid, user_email text, user_display_name text, new_balance integer)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  target_id uuid;
begin
  if amount is null or amount <= 0 then raise exception 'amount must be > 0'; end if;

  select p.id into target_id
    from public.profiles p
    left join auth.users u on u.id = p.id
   where lower(coalesce(u.email, '')) = lower(target)
      or lower(coalesce(p.display_name, '')) = lower(target)
   order by p.created_at asc
   limit 1;
  if target_id is null then raise exception 'User not found for target: %', target; end if;

  return query
    update public.profiles p
       set balance = p.balance + amount
     where p.id = target_id
    returning p.id,
              (select u.email::text from auth.users u where u.id = p.id),
              p.display_name::text,
              p.balance;
end;
$function$;
