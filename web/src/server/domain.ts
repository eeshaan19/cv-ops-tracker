// Every change a user can make, as pure functions over a snapshot of the data.
// The server runs them inside a database transaction (see mutate.ts): it loads the
// rows, applies the function, and writes back only what changed. Row-level security
// and triggers in schema.ts then check the same rules again inside the database.
//
// Inputs come from the browser, so every argument is validated here with zod and
// only named fields can be changed.

import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { CHECKLIST_KEYS } from "@/lib/constants";
import { isWorkEmail, type Action } from "@/lib/permissions";
import type { AuditEntry, DB, Deployment, ID, ModelVersion, Sku, User } from "@/lib/types";

export class DomainError extends Error {}

export interface Ctx {
  db: DB;
  me: User;
  today: string;
}

export type Notice =
  | { kind: "cycle_proposed"; cycleId: ID }
  | { kind: "cycle_decided"; cycleId: ID }
  | { kind: "request_raised"; requestId: ID }
  | { kind: "request_rejected"; requestId: ID }
  | { kind: "user_invited"; userId: ID; invitedBy: ID };

export interface Result {
  audit: Pick<AuditEntry, "action" | "entity" | "entityId" | "summary">;
  notices?: Notice[];
  revokeSessionsOf?: ID;
}

export const newId = (p: string) => `${p}_${randomBytes(6).toString("hex")}`;

// ---------------------------------------------------------------- validators
const id = z.string().min(1).max(64);
const short = z.string().trim().max(200);
const req = z.string().trim().min(1).max(200);
const long = z.string().trim().max(5000);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a YYYY-MM-DD date");
const url = z.string().trim().max(2000).refine((s) => s === "" || /^https?:\/\/[^\s]+$/i.test(s), "Links must start with http:// or https://");
const count = z.number().int().min(0).max(100_000_000);
const frac = z.number().min(0).max(1);
const priority = z.enum(["low", "medium", "high", "critical"]);
const reason = z.enum([
  "accuracy_degradation", "false_positive", "false_negative", "camera_orientation", "incorrect_capture", "image_quality",
  "new_sku", "packaging_change", "new_category", "new_outlet_expansion", "general_improvement", "production_feedback",
  "dataset_imbalance", "other",
]);
const role = z.enum(["super_admin", "admin", "manager", "viewer"]);
const cycleStatus = z.enum(["proposed", "approved", "data_collection", "annotation", "training", "evaluation", "deployment", "completed", "cancelled"]);
const effortLine = z.object({
  stage: z.enum(["data_collection", "annotation", "training", "evaluation", "deployment"]),
  estimatedDays: z.number().min(0).max(365),
  actualDays: z.number().min(0).max(365).nullable(),
});
const className = z.string().trim().min(1).max(200);

// ---------------------------------------------------------------- helpers
function find<T extends { id: ID }>(list: T[], key: ID, what: string): T {
  const x = list.find((y) => y.id === key);
  if (!x) throw new DomainError(`${what} not found`);
  return x;
}
const emptyChecklist = () =>
  Object.fromEntries(CHECKLIST_KEYS.map((k) => [k, { done: false, by: null, at: null }])) as Deployment["checklist"];
const nextCode = (codes: string[], floor: number) => Math.max(floor, ...codes.map((c) => Number(c.split("-")[1]) || 0)) + 1;

// ---------------------------------------------------------------- mutations
interface Def<S extends z.ZodTypeAny> {
  action: Action;
  input: S;
  run: (ctx: Ctx, input: z.infer<S>) => Result;
}
const def = <S extends z.ZodTypeAny>(d: Def<S>) => d;

export const MUTATIONS = {
  addCompany: def({
    action: "record.write",
    input: z.object({ code: req, name: req, ownerId: id, status: z.enum(["active", "onboarding", "paused"]), onboardedAt: date }),
    run: ({ db }, c) => {
      if (db.companies.some((x) => x.code === c.code)) throw new DomainError(`Company ID ${c.code} already exists`);
      find(db.users, c.ownerId, "Owner");
      const cid = newId("c");
      db.companies.push({ ...c, id: cid, archived: false });
      return { audit: { action: "create", entity: "company", entityId: cid, summary: `Added company ${c.name} (${c.code})` } };
    },
  }),

  addModel: def({
    action: "record.write",
    input: z.object({
      companyId: id, type: z.enum(["sku", "competition", "object", "asset", "rack"]), name: req, framework: req,
      purpose: long, status: z.enum(["development", "testing", "live", "retired"]), ownerId: id,
    }),
    run: ({ db, today }, m) => {
      find(db.companies, m.companyId, "Company");
      find(db.users, m.ownerId, "Owner");
      if (m.type === "sku" && db.models.some((x) => x.companyId === m.companyId && x.type === "sku" && x.status !== "retired" && !x.archived))
        throw new DomainError("This company already has an active SKU model. A company can have only one.");
      const mid = newId("m");
      db.models.push({ ...m, id: mid, createdAt: today, archived: false });
      db.datasets.push({ id: newId("ds"), modelId: mid, name: `${m.name} dataset`, roboflowUrl: "" });
      return { audit: { action: "create", entity: "model", entityId: mid, summary: `Created model ${m.name}` } };
    },
  }),

  registerVersion: def({
    action: "record.write",
    input: z.object({
      modelId: id,
      label: z.string().trim().regex(/^v\d+(\.\d+)*$/, "Version labels look like v1, v2 or v2.1"),
      classNames: z.array(className).min(1).max(5000),
      cycleId: id.nullable(),
      weightsBlobPath: z.string().trim().min(1).max(500),
      weightsSha256: z.string().trim().toLowerCase().regex(/^([0-9a-f]{64})?$/, "SHA-256 must be 64 hex characters"),
      notes: long,
      dataset: z.object({ roboflowVersion: z.number().int().min(0).max(100000), train: count, val: count, test: count }),
      run: z.object({
        startedAt: date, finishedAt: date.nullable(), baseWeights: short, epochs: count, imgsz: count, batch: count,
        hardware: short, gpuHours: z.number().min(0).max(100000), experimentRef: url,
      }),
    }),
    run: ({ db, me }, input) => {
      if (new Set(input.classNames).size !== input.classNames.length) throw new DomainError("Class names must be unique");
      const model = find(db.models, input.modelId, "Model");
      if (db.versions.some((v) => v.modelId === input.modelId && v.label === input.label))
        throw new DomainError(`Version ${input.label} already exists for this model`);
      const cycle = input.cycleId ? find(db.cycles, input.cycleId, "Retraining cycle") : undefined;
      if (cycle && cycle.modelId !== model.id) throw new DomainError("That retraining cycle belongs to another model");
      if (cycle && (cycle.status === "proposed" || cycle.status === "cancelled" || cycle.status === "completed"))
        throw new DomainError(`${cycle.code} is ${cycle.status}; a version can only be added to an approved, active cycle`);
      const prior = db.versions.filter((v) => v.modelId === input.modelId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
      const ds = db.datasets.find((d) => d.modelId === input.modelId);
      const dvId = newId("dv");
      if (ds)
        db.datasetVersions.push({
          id: dvId, datasetId: ds.id, label: `v${input.dataset.roboflowVersion}`, roboflowVersion: input.dataset.roboflowVersion,
          trainImages: input.dataset.train, valImages: input.dataset.val, testImages: input.dataset.test,
          classCount: input.classNames.length, createdAt: input.run.startedAt,
        });
      const vid = newId("v");
      const v: ModelVersion = {
        id: vid, modelId: input.modelId, label: input.label, parentId: prior?.id ?? null, cycleId: input.cycleId,
        datasetVersionId: ds ? dvId : null, status: input.run.finishedAt ? "trained" : "training",
        weightsBlobPath: input.weightsBlobPath, weightsSha256: input.weightsSha256, classNames: input.classNames,
        createdAt: input.run.startedAt, createdBy: me.id, notes: input.notes,
      };
      db.versions.push(v);
      db.trainingRuns.push({ id: newId("tr"), versionId: vid, trainedBy: me.id, ...input.run });
      if (model.type === "sku") {
        for (const cn of input.classNames) {
          const existing = db.skus.find((s) => s.companyId === model.companyId && s.className === cn);
          if (existing && ["planned", "data_collection", "annotation", "on_hold"].includes(existing.coverageStatus)) {
            existing.coverageStatus = "training";
            existing.firstVersionId ??= vid;
          }
          if (!existing) {
            const sku: Sku = { id: newId("s"), companyId: model.companyId, className: cn, displayName: cn.replace(/_/g, " "), category: "Uncategorised", coverageStatus: "training", firstVersionId: vid };
            db.skus.push(sku);
          }
        }
      }
      if (cycle) {
        cycle.toVersionId = vid;
        if (["approved", "data_collection", "annotation"].includes(cycle.status)) cycle.status = "training";
      }
      return { audit: { action: "create", entity: "version", entityId: vid, summary: `Registered ${model.name} ${input.label} (${input.classNames.length} classes)` } };
    },
  }),

  addEvaluation: def({
    action: "record.write",
    input: z.object({
      versionId: id, evaluatedAt: date, evalSetLabel: req, evalSetRef: url, evalImages: count, sameSetAsParent: z.boolean(),
      map50: frac, map5095: frac, precision: frac, recall: frac, f1: frac, customAccuracy: frac.nullable(),
      customAccuracyDef: long, reportLink: url,
    }),
    run: ({ db, me }, e) => {
      const v = find(db.versions, e.versionId, "Version");
      const eid = newId("e");
      db.evaluations.push({ ...e, id: eid, evaluatedBy: me.id });
      if (v.status === "training" || v.status === "trained") v.status = "evaluated";
      const c = v.cycleId ? db.cycles.find((x) => x.id === v.cycleId) : undefined;
      if (c && c.status === "training") c.status = "evaluation";
      return { audit: { action: "create", entity: "evaluation", entityId: eid, summary: `Recorded evaluation for ${v.label}: mAP50 ${(e.map50 * 100).toFixed(1)}` } };
    },
  }),

  addDeployment: def({
    action: "record.write",
    input: z.object({
      versionId: id, environment: z.enum(["production", "staging"]), blobPath: z.string().trim().min(1).max(1000),
      deployedAt: date, validationOwnerId: id, notes: long,
    }),
    run: ({ db, me }, d) => {
      const v = find(db.versions, d.versionId, "Version");
      find(db.users, d.validationOwnerId, "Validation owner");
      const modelVersionIds = new Set(db.versions.filter((x) => x.modelId === v.modelId).map((x) => x.id));
      let prevLive: Deployment | undefined;
      if (d.environment === "production")
        for (const x of db.deployments)
          if (modelVersionIds.has(x.versionId) && x.environment === "production" && ["live", "validated", "in_progress"].includes(x.status)) {
            x.status = "superseded";
            prevLive = x;
            const pv = db.versions.find((y) => y.id === x.versionId);
            if (pv && pv.status === "deployed") pv.status = "superseded";
          }
      const did = newId("d");
      db.deployments.push({
        ...d, id: did, deployedBy: me.id, status: "in_progress",
        rollbackTargetVersionId: prevLive?.versionId ?? null, rolledBackAt: null, rollbackReason: "", checklist: emptyChecklist(),
      });
      if (d.environment === "production") {
        v.status = "deployed";
        const m = find(db.models, v.modelId, "Model");
        m.status = "live";
        const c = v.cycleId ? db.cycles.find((x) => x.id === v.cycleId) : undefined;
        if (c && c.status !== "completed" && c.status !== "cancelled") c.status = "deployment";
        for (const s of db.skus) if (s.companyId === m.companyId && v.classNames.includes(s.className) && s.coverageStatus !== "live") s.coverageStatus = "deployed";
      }
      return { audit: { action: "create", entity: "deployment", entityId: did, summary: `Deployed ${v.label} to ${d.environment}` } };
    },
  }),

  toggleChecklist: def({
    action: "record.write",
    input: z.tuple([id, z.enum(CHECKLIST_KEYS as unknown as [string, ...string[]])]),
    run: ({ db, me, today }, [deploymentId, key]) => {
      const d = find(db.deployments, deploymentId, "Deployment");
      if (!["in_progress", "validated", "live", "planned"].includes(d.status)) throw new DomainError("This deployment is closed");
      const k = key as keyof Deployment["checklist"];
      const item = d.checklist[k];
      d.checklist[k] = item.done ? { done: false, by: null, at: null } : { done: true, by: me.id, at: today };
      if (Object.values(d.checklist).every((i) => i.done) && d.status === "in_progress") {
        d.status = "live";
        const v = find(db.versions, d.versionId, "Version");
        const m = find(db.models, v.modelId, "Model");
        for (const s of db.skus) if (s.companyId === m.companyId && v.classNames.includes(s.className)) s.coverageStatus = "live";
      }
      return { audit: { action: "update", entity: "deployment", entityId: d.id, summary: `${item.done ? "Unchecked" : "Checked"} “${key}”` } };
    },
  }),

  rollback: def({
    action: "record.write",
    input: z.tuple([id, z.string().trim().min(1, "A reason is required").max(2000)]),
    run: ({ db, me, today }, [deploymentId, reason]) => {
      const d = find(db.deployments, deploymentId, "Deployment");
      if (!d.rollbackTargetVersionId) throw new DomainError("No previous version to roll back to");
      if (!["live", "in_progress", "validated"].includes(d.status)) throw new DomainError("Only the current deployment can be rolled back");
      d.status = "rolled_back";
      d.rolledBackAt = today;
      d.rollbackReason = reason;
      const v = find(db.versions, d.versionId, "Version");
      v.status = "rolled_back";
      const target = find(db.versions, d.rollbackTargetVersionId, "Previous version");
      target.status = "deployed";
      const prevDep = db.deployments.filter((x) => x.versionId === target.id).sort((a, b) => b.deployedAt.localeCompare(a.deployedAt))[0];
      db.deployments.push({
        id: newId("d"), versionId: target.id, environment: d.environment, blobPath: prevDep?.blobPath ?? target.weightsBlobPath,
        deployedAt: today, deployedBy: me.id, validationOwnerId: d.validationOwnerId, status: "in_progress",
        rollbackTargetVersionId: null, rolledBackAt: null, rollbackReason: "", notes: `Restored after rolling back ${v.label}: ${reason}`,
        checklist: emptyChecklist(),
      });
      return { audit: { action: "rollback", entity: "deployment", entityId: d.id, summary: `Rolled back ${v.label} → ${target.label}: ${reason}` } };
    },
  }),

  addImageBatch: def({
    action: "record.write",
    input: z.object({
      companyId: id, modelId: id, cycleId: id.nullable(), datasetVersionId: id.nullable(),
      purpose: z.enum(["initial", "accuracy", "orientation", "lighting", "new_sku", "packaging", "false_positive", "false_negative", "general"]),
      collectedFrom: date, collectedTo: date, collected: count, annotated: count, rejected: count,
      annotationStatus: z.enum(["not_started", "in_progress", "review", "done"]), ownerId: id, sourceLink: url, notes: long,
    }),
    run: ({ db }, b) => {
      const m = find(db.models, b.modelId, "Model");
      if (m.companyId !== b.companyId) throw new DomainError("Model and company don't match");
      if (b.annotated + b.rejected > b.collected) throw new DomainError("Annotated + rejected can't be more than collected");
      if (b.collectedTo < b.collectedFrom) throw new DomainError("The end date is before the start date");
      const c = b.cycleId ? find(db.cycles, b.cycleId, "Retraining cycle") : undefined;
      if (c && c.modelId !== b.modelId) throw new DomainError("That retraining cycle belongs to another model");
      const bid = newId("ib");
      db.imageBatches.push({ ...b, id: bid });
      if (c && c.status === "approved") c.status = "data_collection";
      return { audit: { action: "create", entity: "image_batch", entityId: bid, summary: `Logged ${b.collected} images (${b.purpose})` } };
    },
  }),

  updateBatch: def({
    action: "record.write",
    input: z.tuple([id, z.object({
      annotated: count.optional(), rejected: count.optional(), collected: count.optional(),
      annotationStatus: z.enum(["not_started", "in_progress", "review", "done"]).optional(), notes: long.optional(),
    }).strict()]),
    run: ({ db }, [bid, patch]) => {
      const b = find(db.imageBatches, bid, "Image batch");
      Object.assign(b, patch);
      if (b.annotated + b.rejected > b.collected) throw new DomainError("Annotated + rejected can't be more than collected");
      return { audit: { action: "update", entity: "image_batch", entityId: bid, summary: `Updated image batch: ${b.annotated} annotated, status ${b.annotationStatus}` } };
    },
  }),

  raiseRequest: def({
    action: "request.create",
    input: z.object({
      modelId: id, title: req, reasons: z.array(reason).min(1).max(14), description: long, whereObserved: long,
      affectedSkuIds: z.array(id).max(1000), isRecurring: z.boolean(), businessImpact: long, priority,
      evidence: z.array(z.object({ label: short, url: url.refine((s) => s !== "", "Link is required") })).max(20),
    }),
    run: ({ db, me, today }, r) => {
      const m = find(db.models, r.modelId, "Model");
      for (const s of r.affectedSkuIds) {
        const sku = find(db.skus, s, "SKU");
        if (sku.companyId !== m.companyId) throw new DomainError("A selected SKU belongs to another company");
      }
      const rid = newId("rq");
      db.requests.push({
        ...r, id: rid, code: `RQ-${nextCode(db.requests.map((x) => x.code), 100)}`, raisedBy: me.id, raisedAt: today,
        status: "open", triagedBy: null, triagedAt: null, triageNote: "", cycleId: null,
      });
      return { audit: { action: "create", entity: "request", entityId: rid, summary: `Raised retraining request: ${r.title}` }, notices: [{ kind: "request_raised", requestId: rid }] };
    },
  }),

  triageRequest: def({
    action: "request.triage",
    input: z.tuple([id, z.enum(["accepted", "rejected", "merged"]), long, id.nullable().optional()]),
    run: ({ db, me, today }, [rid, status, note, cycleId]) => {
      const r = find(db.requests, rid, "Request");
      if (status === "rejected" && !note) throw new DomainError("A reason is required when rejecting a request");
      if (status === "merged") {
        if (!cycleId) throw new DomainError("Choose a retraining cycle to add this request to");
        const c = find(db.cycles, cycleId, "Retraining cycle");
        if (c.modelId !== r.modelId) throw new DomainError("That retraining cycle belongs to another model");
        if (c.status === "completed" || c.status === "cancelled") throw new DomainError(`${c.code} is already ${c.status}`);
      }
      Object.assign(r, { status, triageNote: note, triagedBy: me.id, triagedAt: today, cycleId: status === "merged" ? cycleId : r.cycleId });
      return {
        audit: { action: "triage", entity: "request", entityId: rid, summary: `${r.code} → ${status}${note ? `: ${note}` : ""}` },
        notices: status === "rejected" ? [{ kind: "request_rejected", requestId: rid }] : [],
      };
    },
  }),

  proposeCycle: def({
    action: "record.write",
    input: z.tuple([
      z.object({
        modelId: id, reasons: z.array(reason).min(1).max(14), summary: req, priority, assignedEngineerId: id,
        imagesRequired: count, effort: z.array(effortLine).max(10),
      }),
      z.array(id).max(100),
    ]),
    run: ({ db, me, today }, [c, requestIds]) => {
      find(db.models, c.modelId, "Model");
      find(db.users, c.assignedEngineerId, "Engineer");
      const versions = db.versions.filter((v) => v.modelId === c.modelId);
      const live = versions.find((v) => v.status === "deployed") ?? versions.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
      if (!live) throw new DomainError("Model has no version yet — register the initial version first");
      const cid = newId("rc");
      const code = `RT-${nextCode(db.cycles.map((x) => x.code), 40)}`;
      const est = c.effort.reduce((a, e) => a + e.estimatedDays, 0);
      db.cycles.push({
        ...c, id: cid, code, fromVersionId: live.id, toVersionId: null, status: "proposed", proposedBy: me.id, proposedAt: today,
        approvedBy: null, approvedAt: null, expectedCompletion: new Date(Date.parse(today) + Math.round(est + 4) * 864e5).toISOString().slice(0, 10),
        actualCompletion: null, issueResolved: null, outcomeNotes: "",
      });
      for (const rid of requestIds) {
        const r = find(db.requests, rid, "Request");
        if (r.modelId !== c.modelId) throw new DomainError(`${r.code} is for another model`);
        Object.assign(r, { status: "merged", cycleId: cid, triagedBy: r.triagedBy ?? me.id, triagedAt: r.triagedAt ?? today });
      }
      return { audit: { action: "create", entity: "cycle", entityId: cid, summary: `Proposed retraining ${code}` }, notices: [{ kind: "cycle_proposed", cycleId: cid }] };
    },
  }),

  approveCycle: def({
    action: "cycle.approve",
    input: z.tuple([id, z.boolean(), long]),
    run: ({ db, me, today }, [cid, approve, note]) => {
      const c = find(db.cycles, cid, "Retraining cycle");
      if (c.status !== "proposed") throw new DomainError("Only proposed cycles can be approved");
      if (approve) Object.assign(c, { status: "approved", approvedBy: me.id, approvedAt: today });
      else Object.assign(c, { status: "cancelled", outcomeNotes: note });
      if (note) db.comments.push({ id: newId("cm"), entity: "cycle", entityId: cid, authorId: me.id, body: `${approve ? "Approved" : "Declined"}: ${note}`, at: new Date().toISOString() });
      return { audit: { action: "approve", entity: "cycle", entityId: cid, summary: `${approve ? "Approved" : "Declined"} ${c.code}` }, notices: [{ kind: "cycle_decided", cycleId: cid }] };
    },
  }),

  setCycleStatus: def({
    action: "record.write",
    input: z.tuple([id, cycleStatus]),
    run: ({ db, today }, [cid, status]) => {
      const c = find(db.cycles, cid, "Retraining cycle");
      if (c.status === "proposed" && status !== "cancelled") throw new DomainError("A Super Admin must approve this cycle first");
      if (status === "proposed" || status === "approved") throw new DomainError("Use the approval panel for that");
      if (c.status === "completed" || c.status === "cancelled") throw new DomainError(`${c.code} is already ${c.status}`);
      c.status = status;
      if (status === "completed" && !c.actualCompletion) c.actualCompletion = today;
      return { audit: { action: "update", entity: "cycle", entityId: cid, summary: `${c.code} status → ${status}` } };
    },
  }),

  updateCycle: def({
    action: "record.write",
    input: z.tuple([id, z.object({
      summary: req.optional(), priority: priority.optional(), assignedEngineerId: id.optional(), imagesRequired: count.optional(),
      expectedCompletion: date.optional(), issueResolved: z.enum(["yes", "partial", "no"]).nullable().optional(),
      outcomeNotes: long.optional(), effort: z.array(effortLine).max(10).optional(),
      status: z.literal("completed").optional(), // recording the outcome can close the cycle
    }).strict()]),
    run: ({ db, today }, [cid, patch]) => {
      const c = find(db.cycles, cid, "Retraining cycle");
      if (patch.assignedEngineerId) find(db.users, patch.assignedEngineerId, "Engineer");
      if (patch.status && c.status !== "deployment") throw new DomainError("A cycle can be completed only after its deployment");
      Object.assign(c, patch);
      if (patch.status === "completed" && !c.actualCompletion) c.actualCompletion = today;
      return { audit: { action: "update", entity: "cycle", entityId: cid, summary: `Updated ${c.code}` } };
    },
  }),

  addComment: def({
    action: "comment.create",
    input: z.tuple([z.enum(["request", "cycle", "model"]), id, z.string().trim().min(1, "Comment is empty").max(5000)]),
    run: ({ db, me }, [entity, entityId, body]) => {
      const list = entity === "request" ? db.requests : entity === "cycle" ? db.cycles : db.models;
      find(list as { id: ID }[], entityId, "Record");
      const cid = newId("cm");
      db.comments.push({ id: cid, entity, entityId, authorId: me.id, body, at: new Date().toISOString() });
      return { audit: { action: "create", entity: "comment", entityId: cid, summary: `Commented on ${entity}` } };
    },
  }),

  updateSku: def({
    action: "record.write",
    input: z.tuple([id, z.object({
      displayName: req.optional(), category: req.optional(),
      coverageStatus: z.enum(["planned", "data_collection", "annotation", "training", "testing", "deployed", "live", "on_hold"]).optional(),
    }).strict()]),
    run: ({ db }, [sid, patch]) => {
      const s = find(db.skus, sid, "SKU");
      Object.assign(s, patch);
      return { audit: { action: "update", entity: "sku", entityId: sid, summary: `Updated SKU ${s.className}` } };
    },
  }),

  archive: def({
    action: "record.archive",
    input: z.tuple([z.enum(["company", "model"]), id]),
    run: ({ db }, [entity, xid]) => {
      const x = entity === "company" ? find(db.companies, xid, "Company") : find(db.models, xid, "Model");
      x.archived = true;
      return { audit: { action: "archive", entity, entityId: xid, summary: `Archived ${entity} ${x.name}` } };
    },
  }),

  setUser: def({
    action: "users.manage",
    input: z.tuple([id, z.object({ role: role.optional(), isActive: z.boolean().optional() }).strict()]),
    run: ({ db, me }, [uid, patch]) => {
      const u = find(db.users, uid, "User");
      if (u.id === me.id && ((patch.role && patch.role !== "super_admin") || patch.isActive === false))
        throw new DomainError("You cannot demote or deactivate yourself");
      Object.assign(u, patch);
      const what = [patch.role ? `role → ${patch.role}` : "", patch.isActive !== undefined ? (patch.isActive ? "activated" : "deactivated") : ""].filter(Boolean).join(", ");
      return { audit: { action: "update", entity: "user", entityId: uid, summary: `${u.email}: ${what}` }, revokeSessionsOf: uid };
    },
  }),

  inviteUser: def({
    action: "users.manage",
    input: z.tuple([z.string().trim().toLowerCase().max(254), short, role]),
    run: ({ db, me }, [email, name, r]) => {
      if (!isWorkEmail(email)) throw new DomainError("Only @fieldassist.com addresses can be invited");
      if (db.users.some((u) => u.email === email)) throw new DomainError("This person already has access. Change their role in the list instead.");
      const uid = newId("u");
      db.users.push({ id: uid, email, name: name || email.split("@")[0], role: r, isActive: true, createdVia: "invited", lastLoginAt: null });
      return {
        audit: { action: "create", entity: "user", entityId: uid, summary: `Invited ${email} as ${r}` },
        notices: [{ kind: "user_invited", userId: uid, invitedBy: me.id }],
      };
    },
  }),
} as const;

export type MutationName = keyof typeof MUTATIONS;
export type MutationInput<N extends MutationName> = z.input<(typeof MUTATIONS)[N]["input"]>;
