// Maps the app's data collections to database tables, loads a snapshot, and writes
// back only rows that changed. Rows are never deleted (the app role cannot delete).

import "server-only";
import type { AuditEntry, DB } from "@/lib/types";
import type { Q } from "./db";

type ColType = "text" | "int" | "float" | "bool" | "date" | "timestamptz" | "text[]" | "jsonb";

interface TableDef {
  table: string;
  key: string[]; // field names
  cols: Record<string, ColType>; // field name → type
}

const snake = (s: string) => s.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase());
const camel = (s: string) => s.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

export const TABLES: Record<Exclude<keyof DB, "audit">, TableDef> = {
  users: { table: "users", key: ["id"], cols: { id: "text", name: "text", email: "text", role: "text", isActive: "bool", createdVia: "text", lastLoginAt: "timestamptz" } },
  companies: { table: "companies", key: ["id"], cols: { id: "text", code: "text", name: "text", status: "text", onboardedAt: "date", ownerId: "text", archived: "bool" } },
  models: { table: "models", key: ["id"], cols: { id: "text", companyId: "text", type: "text", name: "text", framework: "text", purpose: "text", status: "text", ownerId: "text", createdAt: "date", archived: "bool" } },
  datasets: { table: "datasets", key: ["id"], cols: { id: "text", modelId: "text", name: "text", roboflowUrl: "text" } },
  datasetVersions: { table: "dataset_versions", key: ["id"], cols: { id: "text", datasetId: "text", label: "text", roboflowVersion: "int", trainImages: "int", valImages: "int", testImages: "int", classCount: "int", createdAt: "date" } },
  cycles: {
    table: "retraining_cycles", key: ["id"],
    cols: {
      id: "text", code: "text", modelId: "text", fromVersionId: "text", toVersionId: "text", reasons: "text[]", summary: "text", status: "text",
      priority: "text", proposedBy: "text", proposedAt: "date", approvedBy: "text", approvedAt: "date", assignedEngineerId: "text",
      imagesRequired: "int", expectedCompletion: "date", actualCompletion: "date", issueResolved: "text", outcomeNotes: "text", effort: "jsonb",
    },
  },
  versions: {
    table: "model_versions", key: ["id"],
    cols: {
      id: "text", modelId: "text", label: "text", parentId: "text", cycleId: "text", datasetVersionId: "text", status: "text",
      weightsBlobPath: "text", weightsSha256: "text", classNames: "text[]", createdAt: "date", createdBy: "text", notes: "text",
    },
  },
  skus: { table: "skus", key: ["id"], cols: { id: "text", companyId: "text", className: "text", displayName: "text", category: "text", coverageStatus: "text", firstVersionId: "text" } },
  trainingRuns: {
    table: "training_runs", key: ["id"],
    cols: {
      id: "text", versionId: "text", startedAt: "date", finishedAt: "date", baseWeights: "text", epochs: "int", imgsz: "int", batch: "int",
      hardware: "text", gpuHours: "float", experimentRef: "text", trainedBy: "text",
    },
  },
  imageBatches: {
    table: "image_batches", key: ["id"],
    cols: {
      id: "text", companyId: "text", modelId: "text", cycleId: "text", datasetVersionId: "text", purpose: "text", collectedFrom: "date",
      collectedTo: "date", collected: "int", annotated: "int", rejected: "int", annotationStatus: "text", ownerId: "text", sourceLink: "text", notes: "text",
    },
  },
  evaluations: {
    table: "evaluations", key: ["id"],
    cols: {
      id: "text", versionId: "text", evaluatedAt: "date", evalSetLabel: "text", evalSetRef: "text", evalImages: "int", sameSetAsParent: "bool",
      map50: "float", map5095: "float", precision: "float", recall: "float", f1: "float", customAccuracy: "float", customAccuracyDef: "text",
      reportLink: "text", evaluatedBy: "text",
    },
  },
  evalSkuMetrics: { table: "eval_sku_metrics", key: ["evaluationId", "skuId"], cols: { evaluationId: "text", skuId: "text", precision: "float", recall: "float", map50: "float", instances: "int" } },
  deployments: {
    table: "deployments", key: ["id"],
    cols: {
      id: "text", versionId: "text", environment: "text", blobPath: "text", deployedAt: "date", deployedBy: "text", validationOwnerId: "text",
      status: "text", rollbackTargetVersionId: "text", rolledBackAt: "date", rollbackReason: "text", notes: "text", checklist: "jsonb",
    },
  },
  requests: {
    table: "retraining_requests", key: ["id"],
    cols: {
      id: "text", code: "text", modelId: "text", title: "text", raisedBy: "text", raisedAt: "date", reasons: "text[]", description: "text",
      whereObserved: "text", affectedSkuIds: "text[]", isRecurring: "bool", businessImpact: "text", priority: "text", status: "text",
      triagedBy: "text", triagedAt: "date", triageNote: "text", cycleId: "text", evidence: "jsonb",
    },
  },
  comments: { table: "comments", key: ["id"], cols: { id: "text", entity: "text", entityId: "text", authorId: "text", body: "text", at: "timestamptz" } },
};

// Insert order matters only for readability; foreign keys are deferred to commit.
export const WRITE_ORDER = Object.keys(TABLES) as (keyof typeof TABLES)[];

function fromRow(def: TableDef, row: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[camel(k)] = v;
  for (const [f, t] of Object.entries(def.cols)) {
    if (t === "float" && out[f] !== null && out[f] !== undefined) out[f] = Number(out[f]);
  }
  return out;
}

function param(t: ColType, v: unknown) {
  if (v === undefined) v = null;
  if (t === "bool" && v === null) return false; // optional flags such as `archived`
  if (t === "jsonb") return v === null ? null : JSON.stringify(v);
  return v;
}

/** Reads every table the caller can see. Under withUser, row-level security applies. */
export async function loadSnapshot(q: Q, opts: { withAudit: boolean }): Promise<DB> {
  const db = {} as DB;
  for (const name of WRITE_ORDER) {
    const def = TABLES[name];
    const order = def.key.map(snake).join(", ");
    const { rows } = await q(`select * from ${def.table} order by ${order}`);
    (db as unknown as Record<string, unknown>)[name] = rows.map((r) => fromRow(def, r));
  }
  db.audit = opts.withAudit ? await loadAuditEvents(q) : [];
  return db;
}

/** One entry per change the user made (a transaction), newest last, as the Audit page expects. */
export async function loadAuditEvents(q: Q, limit = 2000): Promise<AuditEntry[]> {
  const { rows } = await q<{ txid: number; at: string; actor_id: string | null; action: string; entity: string; entity_id: string; summary: string; n: number }>(
    `select * from (
       select txid, min(at) as at, (array_agg(actor_id order by id))[1] as actor_id,
              (array_agg(action order by id))[1] as action,
              coalesce(nullif(max(event_entity), ''), (array_agg(entity order by id))[1]) as entity,
              coalesce(nullif(max(event_entity_id), ''), (array_agg(entity_id order by id))[1]) as entity_id, max(summary) as summary, count(*)::int as n
       from audit_log group by txid order by min(id) desc limit $1
     ) x order by at`,
    [limit],
  );
  return rows.map((r) => ({
    id: String(r.txid),
    at: r.at,
    actorId: r.actor_id ?? "system",
    action: r.action as AuditEntry["action"],
    entity: r.entity.replace(/^retraining_/, "").replace(/s$/, ""),
    entityId: r.entity_id,
    summary: r.summary || `${r.n} row change${r.n === 1 ? "" : "s"}`,
  }));
}

const keyOf = (def: TableDef, row: Record<string, unknown>) => def.key.map((k) => String(row[k])).join("\u0000");
// Postgres stores jsonb with its own key order, so compare with keys sorted.
function canon(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon((v as Record<string, unknown>)[k])]));
  return v ?? null;
}
const same = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

export class WriteRefused extends Error {}

/**
 * Writes rows that are new or changed in `after` compared with `before`.
 * Throws if a row exists in `before` but not in `after` (deletes are never allowed),
 * or if the database silently refuses an update (row-level security).
 */
export async function writeChanges(q: Q, before: DB, after: DB): Promise<number> {
  let n = 0;
  for (const name of WRITE_ORDER) {
    const def = TABLES[name];
    const prev = new Map((before[name] as unknown as Record<string, unknown>[]).map((r) => [keyOf(def, r), r]));
    const nextRows = after[name] as unknown as Record<string, unknown>[];
    if (nextRows.length < prev.size) throw new WriteRefused(`Removing ${def.table} rows is not allowed`);
    const fields = Object.keys(def.cols);
    for (const row of nextRows) {
      const old = prev.get(keyOf(def, row));
      if (!old) {
        const cols = fields.map(snake).join(", ");
        const vals = fields.map((f, i) => `$${i + 1}::${def.cols[f]}`).join(", ");
        await q(`insert into ${def.table} (${cols}) values (${vals})`, fields.map((f) => param(def.cols[f], row[f])));
        n++;
        continue;
      }
      const changed = fields.filter((f) => !def.key.includes(f) && !same(old[f], row[f]));
      if (changed.length === 0) continue;
      for (const k of def.key) if (!same(old[k], row[k])) throw new WriteRefused("Keys cannot change");
      const sets = changed.map((f, i) => `${snake(f)} = $${i + 1}::${def.cols[f]}`).join(", ");
      const where = def.key.map((k, i) => `${snake(k)} = $${changed.length + i + 1}`).join(" and ");
      const r = await q(`update ${def.table} set ${sets} where ${where}`, [...changed.map((f) => param(def.cols[f], row[f])), ...def.key.map((k) => row[k])]);
      if (r.affected !== 1) throw new WriteRefused("You don't have permission to change this record");
      n++;
    }
  }
  return n;
}
