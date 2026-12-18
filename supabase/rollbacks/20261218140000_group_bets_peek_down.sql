-- Undo 20261218140000_group_bets_peek.sql. Clients that call peek_group_bet fall back to
-- showing the normal fee, so ship a client without it first.
drop function if exists public.peek_group_bet(text);
