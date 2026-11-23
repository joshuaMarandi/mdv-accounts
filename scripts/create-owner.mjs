// Makes an account with a password in the MDV company: the first director (owner) after the migrations
// and the base seed, or any other staff member when invitation emails are not set up yet.
// From the app folder:
//   node scripts/create-owner.mjs director@mdv.co.tz "Full Name" "a-strong-password"
//   node scripts/create-owner.mjs anna@mdv.co.tz "Anna Mushi" "a-strong-password" accountant
// Roles: director (default), finance-manager, accountant, sales, project-lead, auditor.
// It reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local.
import fs from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(
  (fs.existsSync(".env.local") ? fs.readFileSync(".env.local", "utf8") : "")
    .split(/\r?\n/)
    .filter((l) => /^\s*[A-Z_]+\s*=/.test(l))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, "")];
    }),
);
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY;
const [email, fullName, password, roleName = "director"] = process.argv.slice(2);
const COMPANY = "a0000000-0000-4000-8000-000000000001";
const ROLES = {
  director: ["b0000000-0000-4000-8000-000000000001", "Director"],
  "finance-manager": ["b0000000-0000-4000-8000-000000000002", "Finance manager"],
  accountant: ["b0000000-0000-4000-8000-000000000003", "Accountant"],
  sales: ["b0000000-0000-4000-8000-000000000004", "Sales officer"],
  "project-lead": ["b0000000-0000-4000-8000-000000000005", "Project lead"],
  auditor: ["b0000000-0000-4000-8000-000000000006", "Auditor"],
};
const role = ROLES[roleName];

if (!email || !fullName || !password || password.length < 10) {
  console.error('Usage: node scripts/create-owner.mjs <email> "<Full Name>" "<password, at least 10 characters>" [role]');
  process.exit(1);
}
if (!role) {
  console.error(`Unknown role "${roleName}". Use one of: ${Object.keys(ROLES).join(", ")}.`);
  process.exit(1);
}
if (!url || !key) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local first.");
  process.exit(1);
}

const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const { data, error } = await admin.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
  user_metadata: { full_name: fullName, company_id: COMPANY, job_title: role[1] },
});
if (error) {
  console.error("Could not create the account:", error.message);
  process.exit(1);
}
const { error: roleErr } = await admin.from("user_roles").insert({ user_id: data.user.id, role_id: role[0] });
if (roleErr) {
  console.error(`Account made, but the ${role[1]} role could not be given:`, roleErr.message);
  process.exit(1);
}
console.log(`${role[1]} account ready: ${email}. Sign in at the app with this password.`);
