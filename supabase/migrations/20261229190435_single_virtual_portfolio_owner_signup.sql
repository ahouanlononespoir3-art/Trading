-- Restrict Supabase Auth signups to the explicitly approved portfolio owner.
-- The first owner account is provisioned through the normal email OTP flow.
create or replace function private.enforce_single_virtual_portfolio_owner_signup()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if lower(coalesce(new.email, '')) <> 'ahouanlononespoir3@gmail.com' then
    raise exception 'This application is invite-only.';
  end if;
  return new;
end;
$$;

create or replace function private.assign_virtual_portfolio_owner_after_signup()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if lower(coalesce(new.email, '')) = 'ahouanlononespoir3@gmail.com' then
    perform public.assign_virtual_portfolio_owner(new.id);
  end if;
  return new;
end;
$$;

revoke all on function private.enforce_single_virtual_portfolio_owner_signup() from public, anon, authenticated;
revoke all on function private.assign_virtual_portfolio_owner_after_signup() from public, anon, authenticated;

drop trigger if exists enforce_single_virtual_portfolio_owner_signup on auth.users;
create trigger enforce_single_virtual_portfolio_owner_signup
before insert on auth.users
for each row execute function private.enforce_single_virtual_portfolio_owner_signup();

drop trigger if exists assign_virtual_portfolio_owner_after_signup on auth.users;
create trigger assign_virtual_portfolio_owner_after_signup
after insert on auth.users
for each row execute function private.assign_virtual_portfolio_owner_after_signup();
