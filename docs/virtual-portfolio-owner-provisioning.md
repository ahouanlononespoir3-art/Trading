# Provisioning the private virtual-portfolio owner

DERIV and QUANT 1 use separate portfolio rows and positions, but the same single authorized owner account. Public signup is not used by the portfolio UI: the email OTP endpoint is called with `create_user: false`.

## One-time Supabase setup

1. In Supabase Dashboard, open **Authentication → Users** and invite the intended owner by email. Do not enable public signup for this private tool.
2. Ensure the Email provider is enabled and the email template supports either a magic link or a six-digit email OTP. The UI accepts a six-to-eight digit email OTP code. Configure the Supabase email template to send a numeric OTP (not a magic-link-only template).
3. In **Authentication → URL Configuration**, set the production Site URL to `https://deriv-intelligence-trading.vercel.app/` and allow that exact redirect URL. Add preview URLs only if they are genuinely needed.
4. After the invited user accepts the invitation, retrieve the Auth UUID in the SQL editor:

```sql
select id, email
from auth.users
where lower(email) = lower('OWNER_EMAIL_HERE');
```

5. Assign that UUID once to both engines (run as a trusted database administrator):

```sql
select public.assign_virtual_portfolio_owner('AUTH_USER_UUID_HERE');
```

The assignment function is executable only by `service_role` (or a database administrator), inserts both engine mappings atomically, and refuses a different second owner. Never call it from the public browser and never expose a service-role key.

## Access model

- Anonymous users have no SELECT privilege on portfolio or position tables.
- Authenticated users see only rows whose engine_id maps to their own Auth UUID.
- Authenticated users may update only `initial_capital`, `currency`, and `updated_at` on their own portfolio.
- Position rows are read-only to the owner; the server monitor and allocator write/close positions using service_role.
- The owner mapping table has RLS and no browser grants.
- Currency changes are blocked in the UI once any position history exists. With an empty history, the user must re-enter the starting capital expressed in the new currency before saving; the app never silently relabels the old amount or invents an FX conversion.
- DERIV and QUANT 1 remain separate; the owner mapping does not merge their data.

## Verification

An RLS smoke test using a non-owner authenticated UUID returned zero portfolio rows and zero position rows. Anonymous table privileges are false. The owner-assignment function is not executable by `anon` or `authenticated`.

## Private portfolio API

- The browser calls the same-origin `/api/portfolio` route. The route forwards the owner session to the Supabase RPC; tokens remain in HttpOnly cookies.
- `get_public_virtual_portfolio` now additionally checks `private.is_virtual_portfolio_owner(p_engine_id)` and is executable only by `authenticated`, not `anon` or `PUBLIC`.
- The same owner identity is authorized for both engine portfolios, while each engine's records remain isolated by `engine_id`.
