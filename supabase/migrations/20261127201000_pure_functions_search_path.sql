-- Pure math helpers from server_money: pin search_path (Supabase linter 0011).
alter function public.level_for_xp(integer) set search_path = '';
alter function public.prize_multiplier(integer) set search_path = '';
