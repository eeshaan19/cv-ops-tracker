// Runs once at startup (from db.ts), as the database owner.
//   * SUPER_ADMIN_EMAILS: makes sure each listed address exists as an
//     active Super Admin, so a brand-new installation has someone who can grant roles.
//   * SEED_SAMPLE_DATA=true: loads the fictional sample data into an EMPTY database and
//     marks the installation as sample mode (banner shown, no real emails sent).
//     Refused when NODE_ENV=production.

import "server-only";
import type { DB } from "@/lib/types";
import { isEmailAddress, superAdminEmails } from "./email-policy";
import type { Driver } from "./db";
import { writeChanges } from "./tables";

const empty = (): DB => ({
  users: [], companies: [], models: [], versions: [], skus: [], trainingRuns: [], datasets: [], datasetVersions: [],
  imageBatches: [], evaluations: [], evalSkuMetrics: [], deployments: [], requests: [], cycles: [], comments: [], audit: [],
});

export { superAdminEmails } from "./email-policy";

export async function seedIfConfigured(driver: Driver) {
  const wantSample = process.env.SEED_SAMPLE_DATA === "true";
  if (wantSample && process.env.NODE_ENV === "production") {
    console.warn("[seed] SEED_SAMPLE_DATA is ignored in production.");
  } else if (wantSample) {
    await driver.tx(async (q) => {
      const { rows } = await q<{ n: number }>("select count(*)::int as n from companies");
      if (rows[0].n > 0) return;
      const { buildSampleData } = await import("@/lib/sample-data");
      const sample = buildSampleData();
      await q("select set_config('app.audit_summary', 'Loaded sample data', true), set_config('app.audit_action', 'create', true)");
      await writeChanges(q, empty(), sample);
      // Keep the sample's own history as audit events, each as its own entry.
      let fake = -1;
      for (const a of sample.audit) {
        await q(
          `insert into audit_log (at, txid, actor_id, action, entity, entity_id, op, summary, event_entity, event_entity_id)
           values ($1::date, $2, $3, $4, $5, $6, 'event', $7, $5, $6)`,
          [a.at, fake--, a.actorId, a.action, a.entity, a.entityId, a.summary],
        );
      }
      await q("insert into app_settings (key, value) values ('sample_mode', 'true') on conflict (key) do update set value = 'true'");
      console.log(`[seed] Loaded sample data: ${sample.companies.length} companies, ${sample.models.length} models, ${sample.users.length} users.`);
    });
  }

  const admins = superAdminEmails();
  if (admins.length === 0) return;
  await driver.tx(async (q) => {
    for (const email of admins) {
      if (!isEmailAddress(email)) {
        console.warn(`[seed] SUPER_ADMIN_EMAILS entry ignored (not a valid email address): ${email}`);
        continue;
      }
      const { rows } = await q<{ id: string }>("select id from users where email = $1", [email]);
      if (rows.length) continue;
      const name = email.split("@")[0].split(/[._-]/).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" ");
      await q(
        "insert into users (id, name, email, role, is_active, created_via) values ($1, $2, $3, 'super_admin', true, 'seed')",
        [`u_${Buffer.from(email).toString("hex").slice(0, 12)}${Date.now().toString(36)}`, name, email],
      );
      console.log(`[seed] Added Super Admin ${email}`);
    }
  });
}

export async function isSampleMode(q: (t: string) => Promise<{ rows: { value: string }[] }>) {
  const { rows } = await q("select value from app_settings where key = 'sample_mode'");
  return rows[0]?.value === "true";
}
