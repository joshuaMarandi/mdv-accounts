-- Phase 4: expenses, fund requests, budgets, accounts and transfers, reconciliation, figures.
do $t$
declare
  co uuid := 'a0000000-0000-4000-8000-000000000001';
  director uuid := 'd0000000-0000-4000-8000-000000000001';
  fm uuid := 'e0000000-0000-4000-8000-000000000002';
  acc uuid := 'e0000000-0000-4000-8000-000000000003';
  fms uuid := 'c0000000-0000-4000-8000-000000000002';
  cat uuid;
  bank uuid;
  wallet uuid;
  e1 uuid; e2 uuid; tmpl uuid; fr uuid; exp_paid uuid; cust uuid; pay uuid; line uuid;
  v text;
  n integer;
  r jsonb;
  b record;
  y integer := extract(year from current_date)::int;
begin
  perform pg_temp.as_user(acc);
  select id into cat from public.expense_categories where name = 'Hosting and servers';
  perform pg_temp.check('the default expense categories are there', cat is not null and (select count(*) from public.expense_categories) >= 9);
  insert into public.money_accounts (company_id, name, kind, opening_balance, opening_date) values (co, 'NMB operations', 'bank', 1000000, current_date - 90) returning id into bank;
  insert into public.money_accounts (company_id, name, kind, opening_balance, opening_date) values (co, 'M-Pesa till', 'mobile_money', 0, current_date - 90) returning id into wallet;

  -- Expenses: below the limit approved at once; above it, waiting for an approver.
  insert into public.expenses (company_id, project_id, category_id, expense_date, supplier, description, amount, vat_amount, account_id)
  values (co, fms, cat, current_date - 3, 'Contabo', 'Server rent', 500000, 76271.19, bank) returning id into e1;
  insert into public.expenses (company_id, project_id, category_id, description, amount, account_id) values (co, fms, cat, 'New server', 2000000, bank) returning id into e2;
  perform pg_temp.check('a small expense is approved at once', (select status = 'approved' from public.expenses where id = e1));
  perform pg_temp.check('a large expense waits for an approver', (select status = 'pending_approval' from public.expenses where id = e2));
  perform pg_temp.check('the accountant cannot approve it', pg_temp.raises(format('select public.decide_expense(%L, true)', e2), 'permission_denied'));
  perform pg_temp.check('status changes only through Approve or Reject', pg_temp.raises(format('update public.expenses set status = %L where id = %L', 'approved', e2), 'use_rpc'));
  perform pg_temp.as_user(fm);
  perform public.decide_expense(e2, true);
  perform pg_temp.check('the finance manager approves it', (select status = 'approved' and approved_by = fm from public.expenses where id = e2));

  -- Monthly expense: one copy this month, however often the job runs.
  perform pg_temp.as_user(acc);
  insert into public.expenses (company_id, project_id, category_id, expense_date, description, amount, account_id, repeat_monthly)
  values (co, fms, cat, (date_trunc('month', current_date) - interval '2 months')::date, 'SMS bundle', 100000, wallet, true) returning id into tmpl;
  perform pg_temp.as_admin();
  n := public.run_recurring_expenses(current_date);
  perform pg_temp.check('the monthly expense is copied for this month', n = 1 and exists (select 1 from public.expenses where repeat_of = tmpl and repeat_period = date_trunc('month', current_date)::date));
  perform pg_temp.check('running again copies nothing more', public.run_recurring_expenses(current_date) = 0);

  -- Fund request: finance manager, then director; paying records the expense.
  perform pg_temp.as_user(acc);
  insert into public.fund_requests (company_id, project_id, category_id, purpose, amount) values (co, fms, cat, 'Domain renewals 2027', 300000) returning id into fr;
  perform pg_temp.check('the accountant cannot approve a request', pg_temp.raises(format('select public.decide_fund_request(%L, true)', fr), 'permission_denied'));
  perform pg_temp.as_user(fm);
  v := public.decide_fund_request(fr, true);
  perform pg_temp.check('the finance manager approves the first step', v = 'approved_fm');
  perform pg_temp.check('the finance manager cannot give the director''s approval', pg_temp.raises(format('select public.decide_fund_request(%L, true)', fr), 'permission_denied'));
  perform pg_temp.as_user(acc);
  perform pg_temp.check('a request is paid only when fully approved', pg_temp.raises(format('select public.pay_fund_request(%L, %L, %L)', fr, bank, 'bank'), 'not_approved'));
  perform pg_temp.as_user(director);
  v := public.decide_fund_request(fr, true);
  perform pg_temp.check('the director gives the final approval', v = 'approved');
  perform pg_temp.as_user(acc);
  exp_paid := public.pay_fund_request(fr, bank, 'bank', 'TT123');
  perform pg_temp.check('paying records the expense and closes the request', (select status = 'approved' and fund_request_id = fr and amount = 300000 from public.expenses where id = exp_paid)
    and (select status = 'paid' from public.fund_requests where id = fr));

  -- Budget and project funds
  perform pg_temp.as_user(fm);
  insert into public.budgets (company_id, project_id, year, amount) values (co, fms, y, 10000000);
  insert into public.budgets (company_id, project_id, year, category_id, amount) values (co, fms, y, cat, 2500000);
  perform pg_temp.check('budget against spending by category', (select spent = (select sum(amount_tzs) from public.expenses where project_id = fms and category_id = cat and status = 'approved' and extract(year from expense_date) = y)
    and used_pct = round(100 * spent / 2500000, 1) and used_pct > 100 from public.budget_report(y) where category = 'Hosting and servers'));

  -- Transfers and balances
  perform pg_temp.as_user(acc);
  insert into public.transfers (company_id, from_account_id, to_account_id, transfer_date, amount) values (co, bank, wallet, current_date - 1, 200000);
  select * into b from public.money_account_balances() where account_id = bank;
  perform pg_temp.check('the bank balance: opening - expenses - transfer out', b.balance = 1000000 - 500000 - 2000000 - 300000 - 200000);
  select * into b from public.money_account_balances() where account_id = wallet;
  perform pg_temp.check('the wallet balance: transfer in - monthly expenses', b.balance = 200000 - (select coalesce(sum(amount), 0) from public.expenses where account_id = wallet and status = 'approved'));

  -- A payment into the bank, then the bank statement: the line is matched to it.
  insert into public.customers (company_id, name) values (co, 'Statement Client') returning id into cust;
  pay := public.record_payment(jsonb_build_object('customer_id', cust, 'amount', 777000, 'method', 'bank', 'reference', 'FT2611ABC', 'account_id', bank), null, true);
  insert into public.bank_statement_lines (company_id, account_id, import_batch, line_date, description, reference, amount)
  values (co, bank, gen_random_uuid(), current_date, 'Credit transfer FT2611ABC Statement Client', null, 777000) returning id into line;
  n := public.suggest_statement_matches(bank);
  perform pg_temp.check('the statement line is matched to the payment', n >= 1 and (select status = 'suggested' and matched_type = 'payment' and matched_id = pay from public.bank_statement_lines where id = line));

  -- Figures
  r := public.dashboard_summary(current_date - 30, current_date);
  perform pg_temp.check('the dashboard has its cards and 12 months', r ? 'invoiced' and r ? 'received' and r ? 'outstanding' and r ? 'advances' and jsonb_array_length(r -> 'months') = 12);
  perform pg_temp.check('received this month includes the new payment', (r ->> 'received')::numeric >= 777000);
  perform pg_temp.check('project funds show FMS with its budget', exists (select 1 from public.project_funds(current_date - 30, current_date) where code = 'FMS' and budget = 10000000 and spent > 0));
  perform pg_temp.check('sales by project', exists (select 1 from public.sales_report(current_date - 90, current_date, 'project')));
  perform pg_temp.check('sales by product', exists (select 1 from public.sales_report(current_date - 90, current_date, 'product')));
  perform pg_temp.check('VAT summary', (public.vat_summary(current_date - 30, current_date) ->> 'input_vat')::numeric = 76271.19);
  perform pg_temp.check('profit and loss has income and expenses', exists (select 1 from public.profit_loss(current_date - 90, current_date) where section = 'income')
    and exists (select 1 from public.profit_loss(current_date - 90, current_date) where section = 'expense'));
  perform pg_temp.as_admin();
end $t$;

select 'FUNDS TESTS PASSED' as result;
