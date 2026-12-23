// Database tests: start an embedded Postgres (no Docker needed), create a stub auth schema, run the
// migrations and the base seed, then every SQL file in supabase/tests. Each test file raises an error
// when a check fails.
//   npm run test:db
// Other folders: node scripts/test-db.mjs <migrationsDir> <seedFile> <testsDir>
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const migrationsDir = args[0] ?? "supabase/migrations";
const seedFile = args[1] ?? "supabase/seed_base.sql";
const testsDir = args[2] ?? "supabase/tests";
const dataDir = path.resolve("./data");
fs.rmSync(dataDir, { recursive: true, force: true });

const epg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: "postgres",
  password: "postgres",
  port: 56433,
  persistent: false,
  initdbFlags: ["--locale=C", "--encoding=UTF8"],
  postgresFlags: ["-c", "shared_buffers=256MB", "-c", "work_mem=32MB", "-c", "fsync=off", "-c", "synchronous_commit=off", "-c", "full_page_writes=off", "-c", "max_connections=40"],
});
const keepAlive = process.env.KEEP_ALIVE === "1";

const stubAuth = `
create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create or replace function auth.role() returns text language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon')
$$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema public to authenticated, anon, service_role;
alter default privileges in schema public grant all on tables to authenticated, service_role;
alter default privileges in schema public grant all on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, anon, service_role;
grant usage on schema auth to authenticated, anon, service_role;
grant select on auth.users to authenticated, service_role;
create schema if not exists storage;
create table if not exists storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
alter table storage.objects enable row level security;
create or replace function storage.foldername(name text) returns text[] language sql immutable as $$
  select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1]
$$;
grant usage on schema storage to authenticated, anon, service_role;
grant all on storage.objects, storage.buckets to authenticated, service_role;
create schema if not exists extensions;
create schema if not exists cron;
create table if not exists cron.job (jobid bigserial primary key, jobname text, schedule text, command text);
create or replace function cron.schedule(job_name text, schedule text, command text) returns bigint language plpgsql as $$
declare v bigint; begin insert into cron.job (jobname, schedule, command) values (job_name, schedule, command) returning jobid into v; return v; end $$;
`;

function listSql(dir) {
  return fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().map((f) => path.join(dir, f));
}

let exitCode = 0;
try {
  await epg.initialise();
  await epg.start();
  await epg.createDatabase("mdv");
  const client = new pg.Client({ host: "localhost", port: 56433, user: "postgres", password: "postgres", database: "mdv" });
  await client.connect();
  await client.query("create extension if not exists pgcrypto");
  await client.query(stubAuth);

  for (const file of listSql(migrationsDir)) {
    const sql = fs.readFileSync(file, "utf8");
    try {
      await client.query(sql);
      console.log("OK   ", path.basename(file));
    } catch (e) {
      console.log("FAIL ", path.basename(file));
      console.log("     ", e.message, e.position ? `(position ${e.position})` : "", e.where ? `\n      where: ${e.where}` : "");
      if (e.position) {
        const pos = Number(e.position);
        console.log("      near:", JSON.stringify(sql.slice(Math.max(0, pos - 120), pos + 80)));
      }
      exitCode = 1;
      break;
    }
  }
  if (exitCode === 0 && seedFile && fs.existsSync(seedFile)) {
    try {
      await client.query(fs.readFileSync(seedFile, "utf8"));
      console.log("OK    seed", path.basename(seedFile));
    } catch (e) {
      console.log("FAIL  seed:", e.message, e.where ? `\n      where: ${e.where}` : "");
      exitCode = 1;
    }
  }
  if (exitCode === 0 && testsDir && fs.existsSync(testsDir)) {
    for (const file of listSql(testsDir)) {
      try {
        const res = await client.query(fs.readFileSync(file, "utf8"));
        const results = Array.isArray(res) ? res : [res];
        for (const r of results) {
          for (const row of r.rows ?? []) console.log("     ", JSON.stringify(row));
        }
        console.log("OK    test", path.basename(file));
      } catch (e) {
        console.log("FAIL  test", path.basename(file), ":", e.message, e.where ? `\n      where: ${e.where}` : "");
        exitCode = 1;
        // Each test file runs in its own transaction; end it so the next file starts clean.
        await client.query("rollback").catch(() => {});
      }
    }
  }
  await client.end();
  if (keepAlive && exitCode === 0) {
    console.log("KEEP_ALIVE: database ready on port 56433; press Ctrl+C or kill to stop");
    await new Promise(() => {});
  }
} catch (e) {
  console.error("harness error", e);
  exitCode = 1;
} finally {
  // embedded-postgres stop() can hang on Windows (orphaned io_worker children); do not wait forever.
  await Promise.race([epg.stop().catch(() => {}), new Promise((r) => setTimeout(r, 15000))]);
}
console.log("DONE exit", exitCode);
process.exit(exitCode);
