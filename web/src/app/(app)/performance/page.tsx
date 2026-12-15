"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useStore } from "@/lib/store";
import { accuracyTrend } from "@/lib/derive";
import { Card, Kpi, Mono, PageHeader, pct, Select, Tabs } from "@/components/ui";
import { DeltaText } from "@/components/status";
import { DataTable } from "@/components/data-table";
import { AccuracyLines } from "@/components/charts";
import { MODEL_TYPE_LABEL, RULES } from "@/lib/constants";
import { daysAgo, fmtDate } from "@/lib/dates";

export default function PerformancePage() {
  const { ix, db } = useStore();
  const [tab, setTab] = useState<"models" | "skus" | "impact">("models");
  const [type, setType] = useState("sku");

  const rows = ix.models
    .filter((m) => !type || m.type === type)
    .map((m) => {
      const lv = ix.liveVersion(m.id);
      const ev = lv ? ix.versionEval(lv.id) : undefined;
      const cmp = lv ? ix.compareToParent(lv) : null;
      const first = ix.modelEvals(m.id)[0];
      return { m, lv, ev, cmp, first, last: ix.lastEvalDate(m.id) };
    });

  const trend = useMemo(
    () => accuracyTrend(ix, rows.slice(0, 8).map((r) => r.m.id)).map((s) => ({ id: s.modelId, label: ix.modelLabel(ix.model.get(s.modelId)), points: s.points })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ix, type],
  );

  const stale = rows.filter((r) => r.m.status === "live" && (!r.last || daysAgo(r.last) > RULES.staleEvalDays)).length;
  const improved = db.cycles.filter((c) => {
    const v = c.toVersionId ? ix.version.get(c.toVersionId) : undefined;
    const cp = v ? ix.compareToParent(v) : null;
    return c.status === "completed" && cp && cp.delta > 0;
  }).length;
  const completed = db.cycles.filter((c) => c.status === "completed").length;
  const lfl = db.cycles.flatMap((c) => {
    const v = c.toVersionId ? ix.version.get(c.toVersionId) : undefined;
    const cp = v ? ix.compareToParent(v) : null;
    return cp && cp.likeForLike && c.status === "completed" ? [cp.delta] : [];
  });

  // SKU rows: latest per-SKU metric for live SKU versions
  const skuRows = ix.models
    .filter((m) => m.type === "sku")
    .flatMap((m) => {
      const lv = ix.liveVersion(m.id);
      const ev = lv ? ix.versionEval(lv.id) : undefined;
      return ev ? (ix.skuMetricsByEval.get(ev.id) ?? []).map((r) => ({ ...r, sku: ix.sku.get(r.skuId)!, m, lv: lv! })) : [];
    });
  return (
    <div>
      <PageHeader title="Performance & Impact" description="Measured accuracy of production models, how it changed with each retraining, and which SKUs perform worst." />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Retraining that improved mAP50" value={`${improved} / ${completed}`} sub="completed cycles with a higher mAP50 than before" />
        <Kpi label="Avg like-for-like gain" value={lfl.length ? `${(lfl.reduce((a, b) => a + b, 0) / lfl.length * 100).toFixed(1)} pts` : "—"} sub={`${lfl.length} cycles evaluated on the same test set`} />
        <Kpi label="Live models not evaluated recently" value={stale} sub={`older than ${RULES.staleEvalDays} days`} tone={stale ? "warn" : undefined} />
        <Kpi label="SKUs below 65% mAP50" value={skuRows.filter((r) => r.map50 < 0.65).length} sub="in live SKU models" tone={skuRows.some((r) => r.map50 < 0.65) ? "warn" : undefined} />
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "models", label: "Model level" },
          { value: "skus", label: "SKU level" },
          { value: "impact", label: "Retraining impact" },
        ]}
      />

      {tab === "models" && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Select className="w-44" value={type} onChange={setType} placeholder="All model types" options={Object.entries(MODEL_TYPE_LABEL).map(([value, label]) => ({ value, label }))} />
            {!type && rows.length > 8 && <span className="text-[12px] text-ink-3">Chart shows the first 8 models; filter by type to compare.</span>}
          </div>
          <Card title="mAP50 over time" subtitle="Each point is an evaluation. Metrics are only directly comparable on the same test set.">
            <AccuracyLines series={trend} />
          </Card>
          <DataTable
            rows={rows}
            rowKey={(r) => r.m.id}
            href={(r) => `/models/${r.m.id}?tab=performance`}
            exportName="model-performance"
            defaultSort={{ key: "map", dir: "asc" }}
            columns={[
              { key: "model", header: "Model", value: (r) => ix.modelLabel(r.m), cell: (r) => <div><div className="font-medium">{r.m.name}</div><div className="text-[11px] text-ink-3">{ix.company.get(r.m.companyId)?.name}</div></div> },
              { key: "v", header: "Production version", value: (r) => r.lv?.label, cell: (r) => <Mono>{r.lv?.label ?? "—"}</Mono> },
              { key: "map", header: "mAP50", align: "right", value: (r) => r.ev?.map50 ?? null, cell: (r) => pct(r.ev?.map50) },
              { key: "prev", header: "Previous", align: "right", value: (r) => r.cmp?.prev.map50 ?? null, cell: (r) => pct(r.cmp?.prev.map50) },
              { key: "d", header: "Change", align: "right", value: (r) => r.cmp?.delta ?? null, cell: (r) => (r.cmp ? <DeltaText d={r.cmp.delta} likeForLike={r.cmp.likeForLike} /> : "—") },
              { key: "since", header: "Since v1", align: "right", value: (r) => (r.ev && r.first ? r.ev.map50 - r.first.map50 : null), cell: (r) => (r.ev && r.first && r.first.id !== r.ev.id ? <DeltaText d={r.ev.map50 - r.first.map50} likeForLike={false} /> : "—") },
              { key: "m95", header: "mAP50-95", align: "right", value: (r) => r.ev?.map5095 ?? null, cell: (r) => pct(r.ev?.map5095) },
              { key: "p", header: "Precision", align: "right", value: (r) => r.ev?.precision ?? null, cell: (r) => pct(r.ev?.precision) },
              { key: "r", header: "Recall", align: "right", value: (r) => r.ev?.recall ?? null, cell: (r) => pct(r.ev?.recall) },
              { key: "f1", header: "F1", align: "right", value: (r) => r.ev?.f1 ?? null, cell: (r) => pct(r.ev?.f1) },
              { key: "acc", header: "Accuracy report", align: "right", value: (r) => r.ev?.customAccuracy ?? null, cell: (r) => pct(r.ev?.customAccuracy) },
              { key: "set", header: "Test set", value: (r) => r.ev?.evalSetLabel, cell: (r) => <span className="text-[12px] text-ink-2">{r.ev?.evalSetLabel ?? "—"}</span> },
              { key: "last", header: "Last evaluated", value: (r) => r.last, cell: (r) => <span className={r.last && daysAgo(r.last) > RULES.staleEvalDays ? "font-medium text-warn" : "text-ink-2"}>{fmtDate(r.last)}</span> },
            ]}
          />
          <p className="text-[11px] text-ink-3">* Test set differs from the previous evaluation, so the change is indicative only. &quot;Since v1&quot; always spans test-set changes.</p>
        </div>
      )}

      {tab === "skus" && (
        <DataTable
          rows={skuRows}
          rowKey={(r) => r.skuId + r.evaluationId}
          exportName="sku-performance"
          defaultSort={{ key: "map", dir: "asc" }}
          searchPlaceholder="Search SKU or company…"
          emptyTitle="No per-SKU metrics"
          columns={[
            { key: "company", header: "Company", value: (r) => ix.company.get(r.m.companyId)?.name, cell: (r) => <span className="text-ink-2">{ix.company.get(r.m.companyId)?.name}</span> },
            { key: "sku", header: "SKU", value: (r) => r.sku.className, cell: (r) => <div><div className="font-mono text-[12px]">{r.sku.className}</div><div className="text-[11px] text-ink-3">{r.sku.displayName}</div></div> },
            { key: "cat", header: "Category", value: (r) => r.sku.category, cell: (r) => r.sku.category },
            { key: "v", header: "Version", value: (r) => r.lv.label, cell: (r) => <Mono>{r.lv.label}</Mono> },
            { key: "map", header: "mAP50", align: "right", value: (r) => r.map50, cell: (r) => <span className={r.map50 < 0.65 ? "font-medium text-bad" : ""}>{pct(r.map50)}</span> },
            { key: "p", header: "Precision", align: "right", value: (r) => r.precision, cell: (r) => pct(r.precision) },
            { key: "r", header: "Recall", align: "right", value: (r) => r.recall, cell: (r) => pct(r.recall) },
            { key: "n", header: "Test instances", align: "right", value: (r) => r.instances, cell: (r) => r.instances },
          ]}
        />
      )}

      {tab === "impact" && (
        <DataTable
          rows={db.cycles.filter((c) => c.toVersionId)}
          rowKey={(c) => c.id}
          href={(c) => `/retraining/cycles/${c.id}`}
          exportName="retraining-impact"
          defaultSort={{ key: "date", dir: "desc" }}
          columns={[
            { key: "code", header: "Cycle", value: (c) => c.code, cell: (c) => <Mono>{c.code}</Mono> },
            { key: "model", header: "Model", value: (c) => ix.modelLabel(ix.model.get(c.modelId)), cell: (c) => <span className="text-ink-2">{ix.modelLabel(ix.model.get(c.modelId))}</span> },
            { key: "summary", header: "Why", value: (c) => c.summary, cell: (c) => c.summary },
            { key: "ver", header: "Versions", value: (c) => `${ix.version.get(c.fromVersionId)?.label}→${ix.version.get(c.toVersionId!)?.label}`, cell: (c) => <Mono>{ix.version.get(c.fromVersionId)?.label} → {ix.version.get(c.toVersionId!)?.label}</Mono> },
            { key: "before", header: "mAP50 before", align: "right", value: (c) => ix.compareToParent(ix.version.get(c.toVersionId!)!)?.prev.map50 ?? null, cell: (c) => pct(ix.compareToParent(ix.version.get(c.toVersionId!)!)?.prev.map50) },
            { key: "after", header: "mAP50 after", align: "right", value: (c) => ix.compareToParent(ix.version.get(c.toVersionId!)!)?.cur.map50 ?? null, cell: (c) => pct(ix.compareToParent(ix.version.get(c.toVersionId!)!)?.cur.map50) },
            { key: "delta", header: "Change", align: "right", value: (c) => ix.compareToParent(ix.version.get(c.toVersionId!)!)?.delta ?? null, cell: (c) => { const cp = ix.compareToParent(ix.version.get(c.toVersionId!)!); return cp ? <DeltaText d={cp.delta} likeForLike={cp.likeForLike} /> : "—"; } },
            { key: "lfl", header: "Same test set", value: (c) => (ix.compareToParent(ix.version.get(c.toVersionId!)!)?.likeForLike ? "yes" : "no"), cell: (c) => (ix.compareToParent(ix.version.get(c.toVersionId!)!)?.likeForLike ? "Yes" : "No") },
            { key: "res", header: "Issue resolved", value: (c) => c.issueResolved ?? "", cell: (c) => c.issueResolved ?? "—" },
            { key: "date", header: "Completed", value: (c) => c.actualCompletion, cell: (c) => fmtDate(c.actualCompletion) },
          ]}
        />
      )}
      <p className="mt-4 text-[11px] text-ink-3">
        Production inference counts per outlet are not tracked in v1. They will come from your outlet database later. <Link href="/reports" className="underline">Reports</Link> has monthly summaries.
      </p>
    </div>
  );
}
