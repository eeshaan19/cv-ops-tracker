// Monthly progress digest. The Reports page and the scheduled email both use this.
import { REASON_LABEL } from "./constants";
import { cycleEffort, cycleImages, type Index } from "./derive";
import { monthKey } from "./dates";

export function buildDigest(ix: Index, month: string) {
  const inM = (d: string | null | undefined) => !!d && monthKey(d) === month;
  const { db } = ix;
  const label = (modelId: string) => ix.modelLabel(ix.model.get(modelId));

  const completed = db.cycles
    .filter((c) => inM(c.actualCompletion))
    .map((c) => {
      const to = c.toVersionId ? ix.version.get(c.toVersionId) : undefined;
      const cmp = to ? ix.compareToParent(to) : null;
      const img = cycleImages(ix, c.id);
      return {
        id: c.id,
        code: c.code,
        model: label(c.modelId),
        why: c.summary,
        reasons: c.reasons.map((r) => REASON_LABEL[r]).join(", "),
        versions: `${ix.version.get(c.fromVersionId)?.label} → ${to?.label ?? "—"}`,
        delta: cmp?.delta ?? null,
        likeForLike: cmp?.likeForLike ?? false,
        images: img.collected,
        effortDays: cycleEffort(c).act,
        resolved: c.issueResolved,
      };
    });
  const started = db.cycles.filter((c) => inM(c.approvedAt));
  const inProgress = db.cycles.filter((c) => !["completed", "cancelled"].includes(c.status) && (c.approvedAt ?? c.proposedAt) <= `${month}-31`);
  const deployments = db.deployments.filter((d) => inM(d.deployedAt));
  const rollbacks = db.deployments.filter((d) => inM(d.rolledBackAt));
  const versions = db.versions.filter((v) => inM(v.createdAt));
  const batches = db.imageBatches.filter((b) => inM(b.collectedFrom));
  const raised = db.requests.filter((r) => inM(r.raisedAt));
  const closed = db.requests.filter((r) => inM(r.triagedAt) && r.status !== "open");
  const newSkus = db.skus.filter((s) => s.firstVersionId && inM(ix.version.get(s.firstVersionId)?.createdAt));
  const effort = completed.reduce((a, c) => a + c.effortDays, 0);
  const recipients = db.users.filter((u) => u.isActive);

  return {
    month,
    totals: {
      cyclesCompleted: completed.length,
      cyclesStarted: started.length,
      cyclesInProgress: inProgress.length,
      versions: versions.length,
      deployments: deployments.length,
      rollbacks: rollbacks.length,
      imagesCollected: batches.reduce((a, b) => a + b.collected, 0),
      imagesAnnotated: batches.reduce((a, b) => a + b.annotated, 0),
      requestsRaised: raised.length,
      requestsClosed: closed.length,
      newSkus: newSkus.length,
      effortDays: effort,
    },
    completed,
    inProgress: inProgress.map((c) => ({ id: c.id, code: c.code, model: label(c.modelId), why: c.summary, status: c.status, due: c.expectedCompletion })),
    deployments: deployments.map((d) => {
      const v = ix.version.get(d.versionId)!;
      return { id: d.id, model: label(v.modelId), version: v.label, date: d.deployedAt, status: d.status };
    }),
    rollbacks: rollbacks.map((d) => ({ id: d.id, model: label(ix.version.get(d.versionId)!.modelId), version: ix.version.get(d.versionId)!.label, reason: d.rollbackReason })),
    attention: ix.attention.length,
    recipients,
  };
}
