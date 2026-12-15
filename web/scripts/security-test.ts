// End-to-end checks of sign-in, permissions, row-level security and the audit log,
// using the real server modules against a throwaway database with the sample data.
//   npm run test:security        → built-in local database (PGlite in this process)
//   npm run test:security:pg     → over the real Postgres wire protocol with node-postgres,
//                                   connected as a non-superuser owner, like Supabase

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "cvops-test-"));
process.env.PGLITE_DIR = path.join(dir, "db");
process.env.SEED_SAMPLE_DATA = "true";
process.env.AUTH_SECRET = "test-secret-".padEnd(40, "x");
process.env.SUPER_ADMIN_EMAILS = "boot.admin@fieldassist.com";
delete process.env.SMTP_HOST;

// Capture dev emails (printed instead of sent) to read sign-in codes.
const mails: string[] = [];
const log = console.log;
console.log = (...a: unknown[]) => {
  const s = a.map(String).join(" ");
  if (s.includes("[dev mail")) mails.push(s);
  else if (!s.startsWith("[seed]")) log(...a);
};

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) pass++;
  else fail++;
  log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  → ${detail}` : ""}`);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let stopServer: (() => Promise<void>) | null = null;

async function startWireServer() {
  // A Postgres server on localhost backed by PGlite. The app connects as "app_owner":
  // owns the schema and may create roles, but is not a superuser and cannot bypass RLS.
  const { PGlite } = await import("@electric-sql/pglite");
  const { PGLiteSocketServer } = await import("@electric-sql/pglite-socket");
  const dbdir = path.join(dir, "wire");
  const boot = await PGlite.create(dbdir);
  await boot.exec(`
    create role app_owner login createrole nobypassrls;
    alter schema public owner to app_owner;
    -- What Supabase does: public API roles get every new table in public by default.
    create role anon nologin; create role authenticated nologin;
    grant usage on schema public to anon, authenticated;
    alter default privileges for role app_owner in schema public grant all on tables to anon, authenticated;
    alter default privileges for role app_owner in schema public grant all on sequences to anon, authenticated;
    alter default privileges for role app_owner in schema public grant all on functions to anon, authenticated;`);
  await boot.close();
  const db = await PGlite.create(dbdir, { username: "app_owner" });
  const server = new PGLiteSocketServer({ db, port: 54329, host: "127.0.0.1" });
  await server.start();
  process.env.DATABASE_URL = "postgres://app_owner@localhost:54329/postgres";
  process.env.DATABASE_POOL_MAX = "1";
  stopServer = async () => {
    await server.stop();
    await db.close();
  };
  const who = await db.query<{ u: string; s: boolean }>("select current_user as u, (select rolsuper from pg_roles where rolname = current_user) as s");
  log(`Testing over the Postgres wire protocol as ${who.rows[0].u} (superuser: ${who.rows[0].s})`);
}

async function main() {
  if (process.argv.includes("--pg")) await startWireServer();
  const { withSystem, withUser } = await import("../src/server/db");
  const { runMutation } = await import("../src/server/mutate");
  const { requestCode, verifyCode } = await import("../src/server/auth");
  const { loadSnapshot, writeChanges } = await import("../src/server/tables");
  type U = import("../src/lib/types").User;

  const db0 = await withSystem((q) => loadSnapshot(q, { withAudit: false }));
  const by = (role: U["role"]) => db0.users.find((u) => u.role === role && u.isActive)!;
  const superA = by("super_admin"), admin = by("admin"), manager = by("manager"), viewer = by("viewer");
  const inactive = db0.users.find((u) => !u.isActive)!;
  const proposed = db0.cycles.find((c) => c.status === "proposed")!;
  const openReq = db0.requests.find((r) => r.status === "open")!;
  const model = db0.models.find((m) => m.type === "sku")!;

  log("\n— Seeding and bootstrap");
  check("sample data loaded", db0.companies.length > 0 && db0.users.length > 5);
  check("SUPER_ADMIN_EMAILS user created as Super Admin", db0.users.some((u) => u.email === "boot.admin@fieldassist.com" && u.role === "super_admin"));

  log("\n— Role permissions (app layer)");
  const deny = async (name: string, who: U, m: string, args: unknown) => {
    const r = await runMutation(who, m, args);
    check(name, !r.ok, r.ok ? "was allowed" : "");
    return r;
  };
  const allow = async (name: string, who: U, m: string, args: unknown) => {
    const r = await runMutation(who, m, args);
    check(name, r.ok, r.ok ? "" : r.error);
    return r;
  };
  await deny("viewer cannot approve retraining", viewer, "approveCycle", [proposed.id, true, ""]);
  await deny("manager cannot approve retraining", manager, "approveCycle", [proposed.id, true, ""]);
  await deny("admin cannot approve retraining", admin, "approveCycle", [proposed.id, true, ""]);
  await deny("admin cannot skip approval by moving status", admin, "setCycleStatus", [proposed.id, "training"]);
  await deny("viewer cannot add a company", viewer, "addCompany", { code: "9999", name: "X", ownerId: viewer.id, status: "active", onboardedAt: "2026-01-01" });
  await deny("viewer cannot triage a request", viewer, "triageRequest", [openReq.id, "accepted", "ok"]);
  await deny("admin cannot manage users", admin, "setUser", [viewer.id, { role: "admin" }]);
  await deny("admin cannot invite users", admin, "inviteUser", ["new.person@fieldassist.com", "New", "admin"]);
  await deny("inactive user can do nothing", inactive, "addComment", ["model", model.id, "hi"]);
  await deny("unknown action is refused", superA, "dropEverything", {});
  await deny("prototype keys are not actions", superA, "constructor", {});
  await allow("manager can raise a request", manager, "raiseRequest", {
    modelId: model.id, title: "Test request", reasons: ["other"], description: "", whereObserved: "", affectedSkuIds: [],
    isRecurring: false, businessImpact: "", priority: "low", evidence: [],
  });
  await allow("viewer can comment", viewer, "addComment", ["model", model.id, "Looks good"]);
  await allow("super admin approves retraining", superA, "approveCycle", [proposed.id, true, "Go ahead"]);

  log("\n— Input validation");
  await deny("javascript: links are rejected", manager, "raiseRequest", {
    modelId: model.id, title: "x", reasons: ["other"], description: "", whereObserved: "", affectedSkuIds: [], isRecurring: false,
    businessImpact: "", priority: "low", evidence: [{ label: "x", url: "javascript:alert(1)" }],
  });
  await deny("extra fields in a patch are rejected", admin, "updateSku", [db0.skus[0].id, { displayName: "x", companyId: "other" }]);
  await deny("rejecting a request needs a reason", admin, "triageRequest", [openReq.id, "rejected", ""]);
  await deny("look-alike domain cannot be invited", superA, "inviteUser", ["a@fieldassist.com.evil.io", "A", "viewer"]);
  await deny("bad SHA-256 is rejected", admin, "registerVersion", {
    modelId: model.id, label: "v99", classNames: ["a"], cycleId: null, weightsBlobPath: "x", weightsSha256: "nothex", notes: "",
    dataset: { roboflowVersion: 1, train: 1, val: 1, test: 1 },
    run: { startedAt: "2026-01-01", finishedAt: null, baseWeights: "", epochs: 1, imgsz: 640, batch: 1, hardware: "", gpuHours: 1, experimentRef: "" },
  });
  await deny("cannot demote yourself", superA, "setUser", [superA.id, { role: "viewer" }]);
  const r1 = await runMutation(manager, "raiseRequest", {
    modelId: model.id, title: "<img src=x onerror=alert(1)>", reasons: ["other"], description: "", whereObserved: "", affectedSkuIds: [],
    isRecurring: false, businessImpact: "", priority: "low", evidence: [],
  });
  check("HTML in text is stored as plain text (rendered escaped by React)", r1.ok);

  log("\n— Database layer, bypassing the app checks");
  const raw = async (who: U, sql: string, params: unknown[] = []) => {
    try {
      const r = await withUser(who, (q) => q(sql, params));
      return { ok: true, affected: r.affected, rows: r.rows };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  };
  let x = await raw(viewer, "insert into companies (id, code, name, status, onboarded_at, owner_id) values ('cx','x1','X','active','2026-01-01',$1)", [viewer.id]);
  check("DB: viewer insert into companies blocked", !x.ok);
  x = await raw(viewer, "update models set name = 'hacked'");
  check("DB: viewer update of models changes no rows", x.ok ? x.affected === 0 : true);
  x = await raw(admin, "delete from models");
  check("DB: admin cannot delete", !x.ok);
  x = await raw(admin, "update users set role = 'super_admin' where id = $1", [admin.id]);
  check("DB: admin cannot promote themselves", x.ok ? x.affected === 0 : true);
  x = await raw(admin, "update retraining_cycles set status = 'approved', approved_by = $1, approved_at = '2026-01-01' where status = 'proposed'", [admin.id]);
  check("DB: admin cannot approve a cycle directly", !x.ok || x.affected === 0, JSON.stringify(x));
  x = await raw(viewer, "select * from sessions");
  check("DB: sessions table is hidden from the app role", !x.ok);
  x = await raw(viewer, "select * from login_codes");
  check("DB: login codes are hidden from the app role", !x.ok);
  x = await raw(viewer, "select count(*)::int as n from audit_log");
  check("DB: viewers see no audit entries", x.ok && (x.rows as { n: number }[])[0].n === 0);
  x = await raw(admin, "insert into audit_log (action, entity, entity_id, op) values ('x','x','x','x')");
  check("DB: audit log cannot be written directly", !x.ok);
  x = await raw(superA, "select audit_event('u1','x','x','x','forged')");
  check("DB: audit_event function not callable by app role", !x.ok);
  x = await raw(viewer, "insert into retraining_requests (id, code, model_id, title, raised_by, raised_at, reasons, priority, status) values ('rqx','RQ-X',$1,'t',$2,'2026-01-01','{other}','low','open')", [model.id, superA.id]);
  check("DB: cannot raise a request as someone else", !x.ok);
  x = await raw(superA, "update users set is_active = false where role = 'super_admin'");
  check("DB: cannot turn off every Super Admin", !x.ok);
  try {
    await withSystem((q) => q("delete from audit_log"));
    check("DB: audit log is append-only even for the owner", false);
  } catch {
    check("DB: audit log is append-only even for the owner", true);
  }
  try {
    await withUser(admin, async (q) => {
      const before = await loadSnapshot(q, { withAudit: false });
      const after = structuredClone(before);
      after.comments.pop();
      await writeChanges(q, before, after);
    });
    check("writer refuses to delete rows", false);
  } catch {
    check("writer refuses to delete rows", true);
  }

  log("\n— Audit trail");
  const audit = await withSystem((q) => q<{ actor_id: string; summary: string; op: string; event_entity: string }>("select actor_id, summary, op, event_entity from audit_log where summary = 'Approved ' || $1", [proposed.code]));
  check("approval recorded with actor and summary", audit.rows.some((r) => r.actor_id === superA.id && r.event_entity === "cycle"), JSON.stringify(audit.rows.slice(0, 2)));
  const denied = await withSystem((q) => q<{ n: number }>("select count(*)::int as n from audit_log where summary like '%dropEverything%' or actor_id = $1", [inactive.id]));
  check("refused actions leave no changes", denied.rows[0].n === 0);

  log("\n— Sign-in");
  const before = mails.length;
  let rc = await requestCode("someone@outlook.com", "10.0.0.1");
  check("outside domain gets the same response", rc.ok);
  check("outside domain gets no email", mails.length === before);
  rc = await requestCode(inactive.email, "10.0.0.1");
  await sleep(50);
  check("deactivated user gets the same response but no email", rc.ok && mails.length === before);
  rc = await requestCode(viewer.email, "10.0.0.2");
  await sleep(50);
  const mail = mails.at(-1) ?? "";
  const code = /code is (\d{6})/.exec(mail)?.[1];
  check("allowed user receives a 6-digit code", rc.ok && !!code);
  const stored = await withSystem((q) => q<{ code_hash: string }>("select code_hash from login_codes where email = $1 order by id desc limit 1", [viewer.email]));
  check("code is not stored in plain text", !!code && !stored.rows[0].code_hash.includes(code!));
  let v = await verifyCode(viewer.email, "000000" === code ? "111111" : "000000", "10.0.0.2", "test");
  check("wrong code refused", !v.ok);
  v = await verifyCode(viewer.email.toUpperCase(), code!, "10.0.0.2", "test");
  check("right code signs in (email case-insensitive)", v.ok);
  if (v.ok) {
    const s = await withSystem((q) => q<{ token_hash: string }>("select token_hash from sessions order by created_at desc limit 1"));
    check("session token stored only as a hash", s.rows[0].token_hash !== v.token && s.rows[0].token_hash.length === 64);
  }
  v = await verifyCode(viewer.email, code!, "10.0.0.2", "test");
  check("a code works only once", !v.ok);

  await requestCode(manager.email, "10.0.0.3");
  await sleep(50);
  const mcode = /code is (\d{6})/.exec(mails.at(-1) ?? "")?.[1] ?? "";
  const wrong = mcode === "123456" ? "654321" : "123456";
  for (let i = 0; i < 5; i++) await verifyCode(manager.email, wrong, "10.0.0.3", "t");
  v = await verifyCode(manager.email, mcode, "10.0.0.3", "t");
  check("code locked after 5 wrong tries", !v.ok);

  let limited = false;
  for (let i = 0; i < 6; i++) {
    const r = await requestCode("rate.test@fieldassist.com", "10.0.0.9");
    if (!r.ok) limited = true;
  }
  check("codes are rate-limited per address", limited);

  await requestCode("brand.new@fieldassist.com", "10.0.0.4");
  await sleep(50);
  const ncode = /code is (\d{6})/.exec(mails.at(-1) ?? "")?.[1] ?? "";
  v = await verifyCode("brand.new@fieldassist.com", ncode, "10.0.0.4", "t");
  const nu = await withSystem((q) => q<{ role: string }>("select role from users where email = 'brand.new@fieldassist.com'"));
  check("first sign-in creates a Viewer", v.ok && nu.rows[0]?.role === "viewer");

  if (process.argv.includes("--pg")) {
    log("\n— Hosted-Postgres API roles (Supabase anon / authenticated)");
    const leaks = await withSystem((q) =>
      q<{ r: string; t: string }>(
        `select r.rolname as r, c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
         cross join (select rolname from pg_roles where rolname in ('anon', 'authenticated')) r
         where n.nspname = 'public' and c.relkind = 'r'
           and (has_table_privilege(r.rolname, c.oid, 'select') or has_table_privilege(r.rolname, c.oid, 'insert')
             or has_table_privilege(r.rolname, c.oid, 'update') or has_table_privilege(r.rolname, c.oid, 'delete'))`,
      ),
    );
    check("anon and authenticated have no access to any table", leaks.rows.length === 0, leaks.rows.map((x) => `${x.r}:${x.t}`).join(", "));
    const fn = await withSystem((q) => q<{ a: boolean; b: boolean }>("select has_function_privilege('anon', 'audit_event(text,text,text,text,text)', 'execute') as a, has_function_privilege('authenticated', 'audit_event(text,text,text,text,text)', 'execute') as b"));
    check("API roles cannot write audit entries", !fn.rows[0].a && !fn.rows[0].b);
    const noRls = await withSystem((q) => q<{ t: string }>("select relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity"));
    check("every table has row-level security on", noRls.rows.length === 0, noRls.rows.map((x) => x.t).join(", "));
  }

  log("\n— Blob weights layout");
  const { parseWeightPath, groupByCompany } = await import("../src/server/blob");
  const p1 = parseWeightPath("models", "1034/weights/v11/sku_best.pt");
  check("company/weights/v11 file is read as v11 for that company", p1?.companyId === "1034" && p1?.source === "v11");
  const p2 = parseWeightPath("models", "1034/weights/best.pt");
  check("company/weights file is read as weights/", p2?.companyId === "1034" && p2?.source === "weights");
  const p3 = parseWeightPath("1050", "weights/v11/best.onnx");
  check("container named after the company works", p3?.companyId === "1050" && p3?.source === "v11");
  check("non-weights files are ignored", parseWeightPath("models", "1034/weights/v11/data.yaml") === null && parseWeightPath("models", "1034/images/a.pt") === null);
  const mk = (path: string, lm: string) => ({ ...parseWeightPath("models", path)!, size: 1, lastModified: lm, md5: null });
  const grouped = groupByCompany([mk("1034/weights/best.pt", "2026-01-01"), mk("1034/weights/v11/best.pt", "2025-01-01"), mk("2001/weights/best.pt", "2026-01-01")]);
  const g1 = grouped.find((c) => c.companyId === "1034")!;
  check("v11 wins over weights/ for the same company, even if older", g1.sourceOfTruth === "v11" && g1.current.length === 1 && g1.superseded.length === 1);
  check("company with only weights/ uses weights/", grouped.find((c) => c.companyId === "2001")?.sourceOfTruth === "weights");

  log("\n— Email policy");
  const { checkEmail } = await import("../src/server/email-policy");
  check("@fieldassist.com allowed", checkEmail("a.b@fieldassist.com").ok);
  check("@gmail.com allowed", checkEmail("someone@gmail.com").ok);
  check("other domains refused by default", !checkEmail("x@outlook.com").ok);
  check("temporary mail refused", !checkEmail("x@mailinator.com").ok && !checkEmail("x@sub.yopmail.com").ok);
  check("gmail +alias refused", !checkEmail("someone+2@gmail.com").ok);
  check("look-alike domain refused", !checkEmail("a@fieldassist.com.evil.io").ok && !checkEmail("a@gmail.co").ok);
  process.env.ALLOWED_EMAIL_DOMAINS = "*";
  check("with *, any domain allowed but temp mail still refused", checkEmail("x@outlook.com").ok && !checkEmail("x@guerrillamail.com").ok);
  process.env.ALLOWED_EMAIL_DOMAINS = "fieldassist.com";
  check("narrowing to fieldassist.com refuses gmail", !checkEmail("someone@gmail.com").ok);
  check("SUPER_ADMIN_EMAILS always allowed", checkEmail("boot.admin@fieldassist.com").ok);
  delete process.env.ALLOWED_EMAIL_DOMAINS;

  log(`\n${pass} passed, ${fail} failed`);
}

main()
  .catch((e) => {
    fail++;
    log("Test run crashed:", e);
  })
  .finally(async () => {
    await stopServer?.().catch(() => {});
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {}
    process.exit(fail ? 1 : 0);
  });
