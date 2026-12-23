-- Phase 5: packages, subscriptions, automatic invoicing, proration, suspension, the API, sandbox, webhooks.
-- Runs on its own: paste the whole file into the Supabase SQL Editor and Run, or `npm run test:db`.
-- It makes its own test users and data inside one transaction and rolls it all back at the end,
-- so nothing is saved. Run it on a database with no real documents yet: the checks expect the
-- first numbers (INV-<year>-0001, RC-<year>-0001 ...). A failed check stops with 'FAILED: <what>'.
begin;

create or replace function pg_temp.check(p_name text, p_ok boolean) returns void language plpgsql as $$
begin
  if p_ok is distinct from true then raise exception 'FAILED: %', p_name; end if;
end $$;
create or replace function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create or replace function pg_temp.as_admin() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
-- Expect an error whose hint is p_hint.
create or replace function pg_temp.raises(p_sql text, p_hint text) returns boolean language plpgsql as $$
declare v_hint text;
begin
  execute p_sql;
  return false;
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  if v_hint is distinct from p_hint then raise notice 'expected %, got % (%)', p_hint, v_hint, sqlerrm; end if;
  return v_hint is not distinct from p_hint;
end $$;

-- The test users this file acts as (only inside this transaction).
do $f$
declare
  co uuid := 'a0000000-0000-4000-8000-000000000001';
begin
  perform pg_temp.as_admin();
  insert into auth.users (id, email, raw_user_meta_data) values
    ('d0000000-0000-4000-8000-000000000001', 'director@mdv.test', jsonb_build_object('full_name', 'Dora Director', 'company_id', co)),
    ('e0000000-0000-4000-8000-000000000002', 'fm2@mdv.test', jsonb_build_object('full_name', 'Faraji Finance', 'company_id', co)),
    ('e0000000-0000-4000-8000-000000000003', 'acc2@mdv.test', jsonb_build_object('full_name', 'Asha Accountant', 'company_id', co)),
    ('e0000000-0000-4000-8000-000000000004', 'sales2@mdv.test', jsonb_build_object('full_name', 'Sefu Sales', 'company_id', co));
  insert into public.user_roles (user_id, role_id) values
    ('d0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001'),
    ('e0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002'),
    ('e0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000003'),
    ('e0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000004');
end $f$;

do $t$
declare
  co uuid := 'a0000000-0000-4000-8000-000000000001';
  fms uuid := 'c0000000-0000-4000-8000-000000000002';
  acc uuid := 'e0000000-0000-4000-8000-000000000003';
  app_user uuid := 'f0000000-0000-4000-8000-000000000001';
  app_test uuid := 'f0000000-0000-4000-8000-000000000002';
  app uuid;
  sandbox uuid;
  c jsonb; c2 jsonb; pk jsonb; s jsonb; s2 jsonb; r jsonb; doc jsonb; pay jsonb;
  sub uuid; sub2 uuid;
  inv uuid;
  v_out jsonb;
  n integer;
  owed numeric;
  next_date date;
begin
  perform pg_temp.as_admin();
  -- FMS is connected: its acting users (live and sandbox), its webhook.
  insert into auth.users (id, email, raw_user_meta_data) values
    (app_user, 'fms-app@mdv.test', jsonb_build_object('full_name', 'FMS (app)')),
    (app_test, 'fms-app-test@mdv.test', jsonb_build_object('full_name', 'FMS (app, sandbox)'));
  insert into public.connected_apps (company_id, name, slug, project_id, webhook_url) values (co, 'Fleet Management System', 'fms', fms, 'https://fms.example.test/api/accounts/webhook')
  returning id into app;
  perform public.link_app_users(app, app_user, app_test);
  sandbox := (select id from public.companies where settings ->> 'sandbox_of' = co::text);
  perform pg_temp.check('a sandbox company is made for test keys', sandbox is not null and (select count(*) from public.projects where company_id = sandbox) >= 4);
  perform pg_temp.check('the sandbox is made once', public.ensure_sandbox(co) = sandbox);
  perform pg_temp.check('the app acts as its own user in the company', (select company_id = co from public.profiles where id = app_user)
    and (select company_id = sandbox from public.profiles where id = app_test));

  -- Customers by the app's own id: created once, then updated.
  c := public.api_upsert_customer(app, 'live', 'company-17', '{"name":"Kilimo Transport","email":"Billing@Kilimo.test","phone":"0712000111"}'::jsonb);
  c2 := public.api_upsert_customer(app, 'live', 'company-17', '{"name":"Kilimo Transport Ltd"}'::jsonb);
  perform pg_temp.check('the same external id is the same customer', c ->> 'id' = c2 ->> 'id' and c2 ->> 'name' = 'Kilimo Transport Ltd' and c2 ->> 'email' = 'billing@kilimo.test');
  perform pg_temp.check('the customer is marked as from FMS', (select source_app = 'fms' and company_id = co from public.customers where id = (c ->> 'id')::uuid));
  perform pg_temp.check('a name is needed', pg_temp.raises(format('select public.api_upsert_customer(%L, %L, %L, %L::jsonb)', app, 'live', 'x', '{}'), 'validation'));

  -- A package: 100,000 a month for 5 vehicles, 10,000 for each extra one.
  pk := public.api_upsert_package(app, 'live', 'basic', '{"name":"Basic","price_month":100000,"units_included":5,"unit_name":"vehicle","extra_unit_price_month":10000,"trial_days":14}'::jsonb);
  perform pg_temp.check('the package belongs to the app''s project', (select project_id = fms from public.packages where id = (pk ->> 'id')::uuid));

  -- A subscription with 7 vehicles, no trial, from today.
  s := public.api_create_subscription(app, 'live', '{"customer":"company-17","package":"basic","quantity":7,"trial":false,"external_id":"sub-17"}'::jsonb);
  sub := (s ->> 'id')::uuid;
  perform pg_temp.check('it starts active', s ->> 'status' = 'active');
  perform pg_temp.check('the same external id does not make a second one', public.api_create_subscription(app, 'live', '{"customer":"company-17","package":"basic","external_id":"sub-17"}'::jsonb) ->> 'id' = sub::text);
  perform pg_temp.check('an unknown customer is refused', pg_temp.raises(format('select public.api_create_subscription(%L, %L, %L::jsonb)', app, 'live', '{"customer":"nobody","package":"basic"}'), 'customer_not_found'));

  -- The billing job invoices the period: 100,000 + 2 extra x 10,000, plus 18% VAT.
  perform pg_temp.as_admin();
  v_out := public.run_billing(current_date);
  perform pg_temp.check('the billing job reports the invoice', (select count(*) from jsonb_array_elements(v_out) x where x ->> 'action' = 'invoice' and x ->> 'subscription_id' = sub::text) = 1);
  select id into inv from public.documents where subscription_id = sub and billing_kind = 'period';
  perform pg_temp.check('the period invoice is sent with a number', (select status = 'sent' and number like 'INV-%' and subtotal = 120000 and total = 141600 and period_start = current_date from public.documents where id = inv));
  v_out := public.run_billing(current_date);
  perform pg_temp.check('running the job again does not invoice twice', (select count(*) from public.documents where subscription_id = sub and billing_kind = 'period') = 1);
  perform pg_temp.check('the next billing date moves one month', (select next_billing_date = (current_date + interval '1 month')::date from public.subscriptions where id = sub));
  perform pg_temp.check('the same period is never invoiced twice', public.bill_subscription_period(sub, current_date) is null);
  perform pg_temp.check('the webhook is queued for FMS', (select count(*) from public.webhook_deliveries where app_id = app and event = 'invoice.sent' and payload -> 'data' ->> 'id' = inv::text) = 1);

  -- Upgrade to 10 vehicles mid-period: an invoice for the rest of the period (the whole period here, it started today).
  r := public.api_update_subscription(app, 'live', 'sub-17', '{"quantity":10}'::jsonb);
  perform pg_temp.check('upgrading invoices the difference', (select subtotal = 30000 and status = 'sent' from public.documents where subscription_id = sub and billing_kind = 'proration'));
  -- Back to 7: a credit note for the difference, used on the open invoice.
  r := public.api_update_subscription(app, 'live', 'sub-17', '{"quantity":7}'::jsonb);
  perform pg_temp.check('downgrading gives a credit note', (select status = 'applied' and total = 35400 from public.documents where subscription_id = sub and type = 'credit_note'));
  perform pg_temp.check('the credit is used on the period invoice', (select credited_total = 35400 and balance = 106200 from public.documents where id = inv));

  -- The app reports a payment: pending until the accountant confirms it.
  pay := public.api_report_payment(app, 'live', jsonb_build_object('customer', 'company-17', 'invoice_id', inv, 'amount', 106200, 'method', 'mpesa', 'reference', 'QK7781', 'external_id', 'pay-1'));
  perform pg_temp.check('a payment from an app waits for confirmation', pay ->> 'status' = 'pending');
  perform pg_temp.check('the same payment is not recorded twice', public.api_report_payment(app, 'live', jsonb_build_object('customer', 'company-17', 'amount', 106200, 'external_id', 'pay-1')) ->> 'id' = pay ->> 'id');
  perform pg_temp.as_user(acc);
  perform public.confirm_payment((pay ->> 'id')::uuid);
  perform pg_temp.as_admin();
  perform pg_temp.check('confirmed, it pays the invoice', (select status = 'paid' from public.documents where id = inv));
  perform pg_temp.check('FMS hears the invoice is paid', exists (select 1 from public.webhook_deliveries where event = 'invoice.paid' and payload -> 'data' ->> 'id' = inv::text));
  perform pg_temp.check('and the payment is confirmed', exists (select 1 from public.webhook_deliveries where event = 'payment.confirmed' and payload -> 'data' ->> 'external_id' = 'pay-1'));

  -- Cancel at the end of the period: no new invoice, cancelled when the period ends.
  r := public.api_update_subscription(app, 'live', 'sub-17', '{"action":"cancel"}'::jsonb);
  perform pg_temp.check('cancelling waits for the period end', (select status = 'active' and cancel_at_period_end from public.subscriptions where id = sub));
  select next_billing_date into next_date from public.subscriptions where id = sub;
  perform pg_temp.as_admin();
  perform public.run_billing(next_date);
  perform pg_temp.check('at the period end it is cancelled, not invoiced', (select status = 'cancelled' from public.subscriptions where id = sub)
    and (select count(*) from public.documents where subscription_id = sub and billing_kind = 'period') = 1);
  perform pg_temp.check('FMS hears it is cancelled', exists (select 1 from public.webhook_deliveries where event = 'subscription.cancelled' and payload -> 'data' ->> 'id' = sub::text));

  -- A late customer: started 40 days ago, never paid. Two periods invoiced, reminders, then suspended.
  perform public.api_upsert_customer(app, 'live', 'company-21', '{"name":"Pwani Haulage","email":"pay@pwani.test"}'::jsonb);
  s2 := public.api_create_subscription(app, 'live', jsonb_build_object('customer', 'company-21', 'package', 'basic', 'quantity', 3, 'trial', false, 'start_date', current_date - 40));
  sub2 := (s2 ->> 'id')::uuid;
  perform pg_temp.as_admin();
  perform public.run_billing(current_date);
  perform pg_temp.check('missed periods are caught up', (select count(*) from public.documents where subscription_id = sub2 and billing_kind = 'period') = 2);
  v_out := public.run_billing(current_date + 20);
  perform pg_temp.check('reminders are sent while unpaid', (select count(*) from jsonb_array_elements(v_out) x where x ->> 'action' = 'reminder') >= 1);
  perform pg_temp.check('it is suspended after the grace days', (select status = 'suspended' from public.subscriptions where id = sub2));
  perform pg_temp.check('FMS hears it is suspended', exists (select 1 from public.webhook_deliveries where event = 'subscription.suspended' and payload -> 'data' ->> 'id' = sub2::text));
  perform pg_temp.check('the overdue event is sent once per invoice', (select count(*) from public.webhook_deliveries where event = 'invoice.overdue' and payload -> 'data' -> 'subscription' ->> 'id' = sub2::text)
    = (select count(*) from public.documents where subscription_id = sub2 and overdue_notified_at is not null));
  perform pg_temp.check('the status follows the invoices', pg_temp.raises(format('update public.subscriptions set status = %L where id = %L', 'active', sub2), 'use_rpc'));
  -- Paying everything brings it back.
  select sum(balance) into owed from public.documents where subscription_id = sub2 and type = 'invoice' and status in ('sent', 'partly_paid');
  perform pg_temp.as_user(acc);
  perform public.record_payment(jsonb_build_object('customer_id', (select customer_id from public.subscriptions where id = sub2), 'amount', owed, 'method', 'bank'), null, true);
  perform pg_temp.as_admin();
  perform pg_temp.check('paid, it is active again', (select status = 'active' from public.subscriptions where id = sub2));
  perform pg_temp.check('the app reads the subscription with its invoices', jsonb_array_length(public.api_get_subscription(app, 'live', sub2::text) -> 'invoices') >= 2);
  perform pg_temp.check('FMS hears it is back', exists (select 1 from public.webhook_deliveries where event = 'subscription.reactivated' and payload -> 'data' ->> 'id' = sub2::text));

  -- A trial: active after the trial, with a reminder before it ends.
  s := public.api_create_subscription(app, 'live', '{"customer":"company-21","package":"basic","quantity":1}'::jsonb);
  perform pg_temp.check('the package''s trial is used', s ->> 'status' = 'trial' and (s ->> 'trial_ends_on')::date = current_date + 14);
  perform pg_temp.as_admin();
  v_out := public.run_billing(current_date + 12);
  perform pg_temp.check('a reminder before the trial ends', (select count(*) from jsonb_array_elements(v_out) x where x ->> 'action' = 'trial_ending' and x ->> 'subscription_id' = s ->> 'id') = 1);
  perform pg_temp.check('no invoice during the trial before the lead days', (select count(*) from public.documents where subscription_id = (s ->> 'id')::uuid) <= 1);

  -- Quarterly (FMS sells quarterly packages): one invoice for three months at the quarter price.
  perform public.api_upsert_package(app, 'live', 'quarter', '{"name":"Fleet Quarter","price_month":40000,"price_quarter":110000,"units_included":10,"vat_rate":0}'::jsonb);
  s := public.api_create_subscription(app, 'live', '{"customer":"company-21","package":"quarter","cycle":"quarterly","trial":false,"external_id":"sub-q"}'::jsonb);
  perform pg_temp.as_admin();
  perform public.run_billing(current_date);
  -- VAT follows the company setting (18%), whatever the package says.
  perform pg_temp.check('a quarter is invoiced at the quarter price', (select subtotal = 110000 and vat_total = 19800 and total = 129800 and period_end = (current_date + interval '3 months' - interval '1 day')::date
    from public.documents where subscription_id = (s ->> 'id')::uuid and billing_kind = 'period'));
  perform pg_temp.check('the next quarter starts in three months', (select next_billing_date = (current_date + interval '3 months')::date from public.subscriptions where id = (s ->> 'id')::uuid));

  -- A one-off sale, paid at once (the app is trusted for payments).
  update public.connected_apps set trusted_payments = true where id = app;
  doc := public.api_record_sale(app, 'live', jsonb_build_object('customer', jsonb_build_object('external_id', 'company-30', 'name', 'Moro Fleet'), 'external_id', 'order-9',
    'lines', jsonb_build_array(jsonb_build_object('description', 'GPS tracker', 'quantity', 2, 'unit_price', 150000, 'vat_rate', 18)), 'invoice', 'paid',
    'payment', jsonb_build_object('method', 'mpesa', 'reference', 'RX99', 'external_id', 'pay-order-9')));
  perform pg_temp.check('the sale is an invoice, paid', doc ->> 'status' = 'paid' and (doc ->> 'total')::numeric = 354000 and doc ->> 'number' like 'INV-%');
  perform pg_temp.check('the same order is not invoiced twice', public.api_record_sale(app, 'live', jsonb_build_object('customer', 'company-30', 'external_id', 'order-9', 'lines', '[]'::jsonb)) ->> 'id' = doc ->> 'id');
  perform pg_temp.check('the app reads its own document', public.api_get_document(app, 'live', (doc ->> 'id')::uuid) ->> 'number' = doc ->> 'number');
  perform pg_temp.check('the balance of a customer', (public.api_customer_balance(app, 'live', 'company-30') ->> 'outstanding')::numeric = 0);
  r := public.api_summary(app, 'live', date_trunc('month', current_date)::date, current_date + 60);
  perform pg_temp.check('the summary counts the app''s subscriptions', (r ->> 'active_subscriptions')::int >= 1 and r ->> 'project' = 'FMS');

  -- Test keys write to the sandbox only, and their webhooks are marked as test.
  c := public.api_upsert_customer(app, 'test', 'company-17', '{"name":"Sandbox Kilimo"}'::jsonb);
  perform pg_temp.check('a test key writes to the sandbox', (select company_id = sandbox from public.customers where id = (c ->> 'id')::uuid));
  perform pg_temp.check('the real customer is untouched', (select name = 'Kilimo Transport Ltd' from public.customers where company_id = co and external_id = 'company-17'));
  pk := public.api_upsert_package(app, 'test', 'basic', '{"name":"Basic","price_month":100000}'::jsonb);
  s := public.api_create_subscription(app, 'test', '{"customer":"company-17","package":"basic","trial":false}'::jsonb);
  perform pg_temp.as_admin();
  perform public.run_billing(current_date);
  perform pg_temp.check('sandbox invoices go to the app as test events', exists (select 1 from public.webhook_deliveries where mode = 'test' and event = 'invoice.sent'
    and (payload ->> 'livemode')::boolean = false));
  perform pg_temp.check('a test key cannot see live documents', pg_temp.raises(format('select public.api_get_document(%L, %L, %L)', app, 'test', inv), 'permission_denied'));

  -- People cannot call the API functions; only the server (service role) can.
  perform pg_temp.check('the API functions are server only', not has_function_privilege('authenticated', 'public.api_summary(uuid, text, date, date)', 'execute')
    and not has_function_privilege('anon', 'public.api_record_sale(uuid, text, jsonb)', 'execute') and not has_function_privilege('authenticated', 'public.run_billing(date)', 'execute')
    and has_function_privilege('service_role', 'public.api_summary(uuid, text, date, date)', 'execute'));
  perform pg_temp.check('staff do not see the webhook secret or key hashes', not has_column_privilege('authenticated', 'public.connected_apps', 'webhook_secret', 'select')
    and not has_column_privilege('authenticated', 'public.api_keys', 'key_hash', 'select') and has_column_privilege('authenticated', 'public.connected_apps', 'name', 'select'));
  perform pg_temp.check('staff cannot write keys directly', not has_table_privilege('authenticated', 'public.api_keys', 'insert'));
  raise notice 'API AND BILLING TESTS PASSED';
end $t$;

rollback;
select '05_api_billing_tests.sql: all checks passed. Nothing was saved.' as result;
