// Every dashboard number is computed here from stored records. Nothing is hardcoded.
import { CYCLE_STATUS_LABEL, REASON_LABEL, RULES } from "./constants";
import { daysAgo, lastMonths, monthKey } from "./dates";
import type {
  DB,
  Deployment,
  Evaluation,
  ID,
  Model,
  ModelVersion,
  RetrainReason,
} from "./types";

export type Index = ReturnType<typeof makeIndex>;

function byId<T extends { id: ID }>(xs: T[]) {
  return new Map(xs.map((x) => [x.id, x]));
}
function groupBy<T>(xs: T[], key: (x: T) => string) {
  const m = new Map<string, T[]>();
  for (const x of xs) {
    const k = key(x);
    const arr = m.get(k);
    if (arr) arr.push(x);
    else m.set(k, [x]);
  }
  return m;
}

export function makeIndex(db: DB) {
  const companies = db.companies.filter((c) => !c.archived);
  const models = db.models.filter((m) => !m.archived && companies.some((c) => c.id === m.companyId));
  const user = byId(db.users);
  const company = byId(db.companies);
  const model = byId(db.models);
  const version = byId(db.versions);
  const sku = byId(db.skus);
  const cycle = byId(db.cycles);
  const datasetVersion = byId(db.datasetVersions);
  const versionsByModel = groupBy(db.versions, (v) => v.modelId);
  const evalsByVersion = groupBy(db.evaluations, (e) => e.versionId);
  const deploysByVersion = groupBy(db.deployments, (d) => d.versionId);
  const runByVersion = new Map(db.trainingRuns.map((t) => [t.versionId, t]));
  const skuMetricsByEval = groupBy(db.evalSkuMetrics, (m) => m.evaluationId);

  const userName = (id: ID | null | undefined) => (id ? (user.get(id)?.name ?? "Unknown") : "—");

  const modelVersions = (modelId: ID) =>
    [...(versionsByModel.get(modelId) ?? [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const versionEval = (versionId: ID): Evaluation | undefined =>
    [...(evalsByVersion.get(versionId) ?? [])].sort((a, b) => b.evaluatedAt.localeCompare(a.evaluatedAt))[0];

  const versionDeployments = (versionId: ID) => deploysByVersion.get(versionId) ?? [];

  const modelDeployments = (modelId: ID): Deployment[] =>
    modelVersions(modelId)
      .flatMap((v) => versionDeployments(v.id))
      .sort((a, b) => b.deployedAt.localeCompare(a.deployedAt));

  /** The version currently serving production (latest live/in-progress production deployment). */
  const liveVersion = (modelId: ID): ModelVersion | undefined => {
    const d = modelDeployments(modelId).find(
      (d) => d.environment === "production" && (d.status === "live" || d.status === "in_progress" || d.status === "validated"),
    );
    return d ? version.get(d.versionId) : undefined;
  };

  const latestVersion = (modelId: ID) => modelVersions(modelId).at(-1);

  const modelEvals = (modelId: ID) =>
    modelVersions(modelId)
      .flatMap((v) => evalsByVersion.get(v.id) ?? [])
      .sort((a, b) => a.evaluatedAt.localeCompare(b.evaluatedAt));

  const lastEvalDate = (modelId: ID) => modelEvals(modelId).at(-1)?.evaluatedAt ?? null;

  /** Compare a version's eval to its parent's. likeForLike only when the same test set was used. */
  const compareToParent = (v: ModelVersion) => {
    const cur = versionEval(v.id);
    const parent = v.parentId ? version.get(v.parentId) : undefined;
    const prev = parent ? versionEval(parent.id) : undefined;
    if (!cur || !prev) return null;
    return {
      cur,
      prev,
      parent: parent!,
      delta: cur.map50 - prev.map50,
      likeForLike: cur.sameSetAsParent && cur.evalSetLabel === prev.evalSetLabel,
    };
  };

  const modelCycles = (modelId: ID) =>
    db.cycles.filter((c) => c.modelId === modelId).sort((a, b) => a.proposedAt.localeCompare(b.proposedAt));

  const modelRequests = (modelId: ID) =>
    db.requests.filter((r) => r.modelId === modelId).sort((a, b) => b.raisedAt.localeCompare(a.raisedAt));

  // ---------- Attention rules ----------
  type Attention = { modelId?: ID; kind: string; text: string; href: string; severity: "warning" | "serious" };
  const attention: Attention[] = [];
  for (const m of models) {
    if (m.status !== "live") continue;
    const last = lastEvalDate(m.id);
    if (!last || daysAgo(last) > RULES.staleEvalDays)
      attention.push({
        modelId: m.id,
        kind: "Not evaluated recently",
        text: `Last evaluation ${last ? daysAgo(last) + " days ago" : "never"} (rule: ${RULES.staleEvalDays} days)`,
        href: `/models/${m.id}?tab=performance`,
        severity: "warning",
      });
    const lv = liveVersion(m.id);
    for (const v of modelVersions(m.id)) {
      const c = compareToParent(v);
      if (c && c.likeForLike && c.delta * 100 < -RULES.map50DropPts && v.status !== "rolled_back" && v.id === lv?.id)
        attention.push({ modelId: m.id, kind: "Accuracy drop", text: `${v.label} mAP50 ${(c.delta * 100).toFixed(1)} pts vs ${c.parent.label}`, href: `/models/${m.id}?tab=performance`, severity: "serious" });
    }
    for (const d of modelDeployments(m.id)) {
      const open = Object.values(d.checklist).filter((i) => !i.done).length;
      if (open > 0 && d.status !== "rolled_back" && d.status !== "superseded" && daysAgo(d.deployedAt) > RULES.checklistOpenDays)
        attention.push({ modelId: m.id, kind: "Deployment checklist open", text: `${version.get(d.versionId)?.label}: ${open} checks not done, deployed ${daysAgo(d.deployedAt)} days ago`, href: `/deployments?id=${d.id}`, severity: "warning" });
    }
  }
  for (const r of db.requests)
    if (r.status === "open" && daysAgo(r.raisedAt) > RULES.untriagedRequestDays)
      attention.push({ modelId: r.modelId, kind: "Request not triaged", text: `${r.code} open for ${daysAgo(r.raisedAt)} days`, href: `/retraining/requests/${r.id}`, severity: "warning" });
  for (const c of db.cycles) {
    if (c.status === "proposed")
      attention.push({ modelId: c.modelId, kind: "Awaiting approval", text: `${c.code} proposed ${daysAgo(c.proposedAt)} days ago`, href: `/retraining/cycles/${c.id}`, severity: "warning" });
    else if (c.status !== "completed" && c.status !== "cancelled" && daysAgo(c.expectedCompletion) > 0)
      attention.push({ modelId: c.modelId, kind: "Cycle overdue", text: `${c.code} (${CYCLE_STATUS_LABEL[c.status]}) past expected date by ${daysAgo(c.expectedCompletion)} days`, href: `/retraining/cycles/${c.id}`, severity: "serious" });
  }

  return {
    db,
    companies,
    models,
    user,
    company,
    model,
    version,
    sku,
    cycle,
    datasetVersion,
    runByVersion,
    skuMetricsByEval,
    userName,
    modelVersions,
    versionEval,
    versionDeployments,
    modelDeployments,
    liveVersion,
    latestVersion,
    modelEvals,
    lastEvalDate,
    compareToParent,
    modelCycles,
    modelRequests,
    attention,
    modelLabel: (m: Model | undefined) => (m ? `${company.get(m.companyId)?.name ?? ""} · ${m.name}` : "—"),
  };
}

// ---------- Aggregations for charts / KPIs ----------

export function kpis(ix: Index) {
  const { db, models } = ix;
  const live = models.filter((m) => !!ix.liveVersion(m.id));
  const skuModelsLive = live.filter((m) => m.type === "sku");
  const liveSkuIds = new Set<string>();
  for (const m of skuModelsLive) {
    const lv = ix.liveVersion(m.id)!;
    const byName = new Map(db.skus.filter((s) => s.companyId === m.companyId).map((s) => [s.className, s.id]));
    for (const cn of lv.classNames) {
      const id = byName.get(cn);
      if (id) liveSkuIds.add(id);
    }
  }
  const liveEvals = live.map((m) => ix.versionEval(ix.liveVersion(m.id)!.id)).filter(Boolean) as Evaluation[];
  return {
    companies: ix.companies.length,
    activeModels: models.filter((m) => m.status !== "retired").length,
    liveModels: live.length,
    skusLive: liveSkuIds.size,
    skusTotal: db.skus.length,
    cyclesCompleted: db.cycles.filter((c) => c.status === "completed").length,
    cyclesActive: db.cycles.filter((c) => !["completed", "cancelled", "proposed"].includes(c.status)).length,
    cyclesAwaiting: db.cycles.filter((c) => c.status === "proposed").length,
    requestsOpen: db.requests.filter((r) => r.status === "open").length,
    imagesCollected: db.imageBatches.reduce((a, b) => a + b.collected, 0),
    imagesAnnotated: db.imageBatches.reduce((a, b) => a + b.annotated, 0),
    attentionModels: new Set(ix.attention.map((a) => a.modelId).filter(Boolean)).size,
    avgLiveMap50: liveEvals.length ? liveEvals.reduce((a, e) => a + e.map50, 0) / liveEvals.length : null,
    liveEvalCount: liveEvals.length,
  };
}

export function monthlySeries(ix: Index, months = 12) {
  const keys = lastMonths(months);
  const rows = keys.map((k) => ({
    month: k,
    deployments: 0,
    cyclesStarted: 0,
    cyclesCompleted: 0,
    collected: 0,
    annotated: 0,
    requests: 0,
    newSkus: 0,
  }));
  const at = (iso: string | null | undefined) => (iso ? rows.find((r) => r.month === monthKey(iso)) : undefined);
  for (const d of ix.db.deployments) { const r = at(d.deployedAt); if (r) r.deployments++; }
  for (const c of ix.db.cycles) {
    const s = at(c.approvedAt); if (s) s.cyclesStarted++;
    const e = at(c.actualCompletion); if (e) e.cyclesCompleted++;
  }
  for (const b of ix.db.imageBatches) {
    const r = at(b.collectedFrom);
    if (r) { r.collected += b.collected; r.annotated += b.annotated; }
  }
  for (const q of ix.db.requests) { const r = at(q.raisedAt); if (r) r.requests++; }
  for (const s of ix.db.skus) {
    if (!s.firstVersionId) continue;
    const v = ix.version.get(s.firstVersionId);
    const r = at(v?.createdAt);
    if (r) r.newSkus++;
  }
  return rows;
}

export function reasonCounts(ix: Index, source: "cycles" | "requests" = "cycles") {
  const counts = new Map<RetrainReason, number>();
  const items = source === "cycles" ? ix.db.cycles : ix.db.requests;
  for (const it of items) for (const r of it.reasons) counts.set(r, (counts.get(r) ?? 0) + 1);
  return [...counts.entries()]
    .map(([reason, count]) => ({ reason, label: REASON_LABEL[reason], count }))
    .sort((a, b) => b.count - a.count);
}

/** mAP50 over time per model (each evaluation is a point). */
export function accuracyTrend(ix: Index, modelIds: ID[]) {
  return modelIds.map((id) => ({
    modelId: id,
    points: ix.modelEvals(id).map((e) => ({
      date: e.evaluatedAt,
      map50: e.map50,
      label: ix.version.get(e.versionId)?.label ?? "",
      likeForLike: e.sameSetAsParent,
    })),
  }));
}

export function cycleEffort(c: { effort: { estimatedDays: number; actualDays: number | null }[] }) {
  const est = c.effort.reduce((a, e) => a + e.estimatedDays, 0);
  const act = c.effort.reduce((a, e) => a + (e.actualDays ?? 0), 0);
  const complete = c.effort.every((e) => e.actualDays !== null);
  return { est, act, complete };
}

export function cycleImages(ix: Index, cycleId: ID) {
  const bs = ix.db.imageBatches.filter((b) => b.cycleId === cycleId);
  return {
    collected: bs.reduce((a, b) => a + b.collected, 0),
    annotated: bs.reduce((a, b) => a + b.annotated, 0),
    rejected: bs.reduce((a, b) => a + b.rejected, 0),
    batches: bs,
  };
}

// ---------- Lifecycle timeline (derived from records) ----------
export type TimelineKind =
  | "model_created"
  | "data_collected"
  | "training"
  | "evaluation"
  | "deployment"
  | "rollback"
  | "request"
  | "cycle_proposed"
  | "cycle_approved"
  | "cycle_completed"
  | "new_skus"
  | "comment";
export interface TimelineEvent {
  id: string;
  date: string;
  kind: TimelineKind;
  modelId: ID;
  title: string;
  detail?: string;
  actorId?: ID | null;
  fromVersion?: string;
  toVersion?: string;
  href?: string;
  metric?: string;
}

export function timeline(ix: Index, modelId?: ID): TimelineEvent[] {
  const ev: TimelineEvent[] = [];
  const ms = modelId ? ix.models.filter((m) => m.id === modelId) : ix.models;
  for (const m of ms) {
    ev.push({ id: `mc-${m.id}`, date: m.createdAt, kind: "model_created", modelId: m.id, title: "Model created", detail: m.purpose, actorId: m.ownerId });
    for (const v of ix.modelVersions(m.id)) {
      const parent = v.parentId ? ix.version.get(v.parentId) : undefined;
      const run = ix.runByVersion.get(v.id);
      if (run)
        ev.push({ id: `tr-${run.id}`, date: run.startedAt, kind: "training", modelId: m.id, title: `Training ${run.finishedAt ? "run" : "started"} for ${v.label}`, detail: `${run.epochs} epochs · imgsz ${run.imgsz} · ${run.gpuHours} GPU h · ${v.classNames.length} classes`, actorId: run.trainedBy, fromVersion: parent?.label, toVersion: v.label, href: `/models/${m.id}?tab=versions&v=${v.id}` });
      if (parent) {
        const added = v.classNames.filter((c) => !parent.classNames.includes(c));
        if (added.length)
          ev.push({ id: `ns-${v.id}`, date: v.createdAt, kind: "new_skus", modelId: m.id, title: `${added.length} new class${added.length > 1 ? "es" : ""} in ${v.label}`, detail: added.slice(0, 4).join(", ") + (added.length > 4 ? ` +${added.length - 4} more` : ""), toVersion: v.label });
      }
      for (const e of ix.db.evaluations.filter((e) => e.versionId === v.id)) {
        const c = ix.compareToParent(v);
        ev.push({ id: `ev-${e.id}`, date: e.evaluatedAt, kind: "evaluation", modelId: m.id, title: `${v.label} evaluated`, detail: `mAP50 ${(e.map50 * 100).toFixed(1)} · mAP50-95 ${(e.map5095 * 100).toFixed(1)} · test set ${e.evalSetLabel}`, metric: c ? `${c.delta >= 0 ? "+" : ""}${(c.delta * 100).toFixed(1)} pts vs ${c.parent.label}${c.likeForLike ? "" : " (different test set)"}` : undefined, actorId: e.evaluatedBy, toVersion: v.label });
      }
      for (const d of ix.versionDeployments(v.id)) {
        ev.push({ id: `dp-${d.id}`, date: d.deployedAt, kind: "deployment", modelId: m.id, title: `${v.label} deployed to ${d.environment}`, detail: d.blobPath, actorId: d.deployedBy, fromVersion: d.rollbackTargetVersionId ? ix.version.get(d.rollbackTargetVersionId)?.label : undefined, toVersion: v.label, href: `/deployments?id=${d.id}` });
        if (d.rolledBackAt)
          ev.push({ id: `rb-${d.id}`, date: d.rolledBackAt, kind: "rollback", modelId: m.id, title: `${v.label} rolled back`, detail: d.rollbackReason, actorId: d.deployedBy, fromVersion: v.label, toVersion: d.rollbackTargetVersionId ? ix.version.get(d.rollbackTargetVersionId)?.label : undefined });
      }
    }
    for (const b of ix.db.imageBatches.filter((b) => b.modelId === m.id))
      ev.push({ id: `ib-${b.id}`, date: b.collectedFrom, kind: "data_collected", modelId: m.id, title: `${b.collected.toLocaleString()} images collected`, detail: `${b.annotated.toLocaleString()} annotated · ${b.rejected} rejected`, actorId: b.ownerId });
    for (const r of ix.modelRequests(m.id))
      ev.push({ id: `rq-${r.id}`, date: r.raisedAt, kind: "request", modelId: m.id, title: `${r.code} raised: ${r.title}`, detail: r.reasons.map((x) => REASON_LABEL[x]).join(", "), actorId: r.raisedBy, href: `/retraining/requests/${r.id}` });
    for (const c of ix.modelCycles(m.id)) {
      const from = ix.version.get(c.fromVersionId)?.label;
      const to = c.toVersionId ? ix.version.get(c.toVersionId)?.label : undefined;
      ev.push({ id: `cp-${c.id}`, date: c.proposedAt, kind: "cycle_proposed", modelId: m.id, title: `Retraining ${c.code} proposed`, detail: `${c.summary} — ${c.reasons.map((x) => REASON_LABEL[x]).join(", ")}`, actorId: c.proposedBy, fromVersion: from, href: `/retraining/cycles/${c.id}` });
      if (c.approvedAt)
        ev.push({ id: `ca-${c.id}`, date: c.approvedAt, kind: "cycle_approved", modelId: m.id, title: `Retraining ${c.code} approved`, actorId: c.approvedBy, href: `/retraining/cycles/${c.id}` });
      if (c.actualCompletion)
        ev.push({ id: `cc-${c.id}`, date: c.actualCompletion, kind: "cycle_completed", modelId: m.id, title: `Retraining ${c.code} completed`, detail: c.outcomeNotes, actorId: c.assignedEngineerId, fromVersion: from, toVersion: to, href: `/retraining/cycles/${c.id}` });
    }
  }
  return ev.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}
