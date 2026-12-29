-- Cover the owner_user_id foreign key for efficient owner lookups and deletes.
create index if not exists virtual_portfolio_owners_owner_user_id_idx
  on public.virtual_portfolio_owners (owner_user_id);
