"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { useStore } from "@/lib/store";
import { accuracyTrend, kpis, monthlySeries, reasonCounts, timeline } from "@/lib/derive";
import { Card, Kpi, num, PageHeader, pct, Select, Badge } from "@/components/ui";
import { AccuracyLines, MonthlyBars, RankedBars } from "@/components/charts";
import { Timeline } from "@/components/timeline";
import { fmtMonth, lastMonths, quarterKey } from "@/lib/dates";
import { TODAY } from "@/lib/constants";

export default function Overview() {
  const { ix } = useStore();
  const [range, setRange] = useState("12");
  const k = useMemo(() => kpis(ix), [ix]);
  const months = useMemo(() => monthlySeries(ix, Number(range)), [ix, range]);
  const reasons = useMemo(() => reasonCounts(ix, "cycles").slice(0, 8), [ix]);
  const skuModels = ix.models.filter((m) => m.type === "sku").slice(0, 8);
  const trend = useMemo(
    () => accuracyTrend(ix, skuModels.map((m) => m.id)).map((s) => ({ id: s.modelId, label: ix.company.get(ix.model.get(s.modelId)!.companyId)!.name, points: s.points })),
    [ix, skuModels],
  );
  const recent = useMemo(() => timeline(ix).slice(0, 12), [ix]);

  // This month vs last month, this quarter vs last quarter
  const all = useMemo(() => monthlySeries(ix, 6), [ix]);
  const [cur, prev] = [all.at(-1)!, all.at(-2)!];
  const curQ = quarterKey(TODAY);
  // The last 6 months always contain the current and the previous quarter in full.
  const prevQ = (() => {
    const [y, n] = curQ.split("-Q").map(Number);
    return n === 1 ? `${y - 1}-Q4` : `${y}-Q${n - 1}`;
  })();
  const sumQ = (q: string, f: "cyclesCompleted" | "deployments" | "collected" | "requests") =>
    all.filter((r) => quarterKey(r.month + "-01") === q).reduce((a, r) => a + r[f], 0);

  const coverage = ix.companies
    .map((c) => {
      const m = ix.models.find((x) => x.companyId === c.id && x.type === "sku");
      const lv = m ? ix.liveVersion(m.id) : undefined;
      return { label: c.name, count: lv?.classNames.length ?? 0 };
    })
    .sort((a, b) => b.count - a.count);

  const compare: { label: string; key: "cyclesCompleted" | "deployments" | "collected" | "requests" }[] = [
    { label: "Retraining cycles completed", key: "cyclesCompleted" },
    { label: "Deployments", key: "deployments" },
    { label: "Images collected", key: "collected" },
    { label: "Requests raised", key: "requests" },
  ];

  return (
    <div>
      <PageHeader
        title="Overview"
        description="Current state of every CV model: what's live, what's being retrained, and what needs attention."
        actions={
          <Select
            value={range}
            onChange={setRange}
            options={[
              { value: "6", label: "Last 6 months" },
              { value: "12", label: "Last 12 months" },
              { value: "24", label: "Last 24 months" },
            ]}
            className="w-40"
          />
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Live models" value={k.liveModels} sub={`${k.activeModels} active · ${k.companies} companies`} href="/models" />
        <Kpi label="SKUs in live models" value={num(k.skusLive)} sub={`${num(k.skusTotal)} tracked in total`} href="/skus" />
        <Kpi label="Avg live mAP50" value={pct(k.avgLiveMap50)} sub={`across ${k.liveEvalCount} live models (indicative)`} href="/performance" />
        <Kpi label="Retraining cycles" value={k.cyclesCompleted} sub={`${k.cyclesActive} in progress · ${k.cyclesAwaiting} awaiting approval`} href="/retraining?tab=cycles" />
        <Kpi label="Images collected" value={num(k.imagesCollected)} sub={`${num(k.imagesAnnotated)} annotated`} href="/datasets" />
        <Kpi label="Models needing attention" value={k.attentionModels} sub={`${k.requestsOpen} open requests`} href="#attention" tone={k.attentionModels ? "warn" : undefined} />
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <Card title={`This month vs last month`} subtitle={`${fmtMonth(cur.month)} vs ${fmtMonth(prev.month)}`} pad={false}>
          <CompareTable rows={compare.map((c) => ({ label: c.label, a: cur[c.key], b: prev[c.key] }))} />
        </Card>
        <Card title="This quarter vs last quarter" subtitle={`${curQ} (to date) vs ${prevQ}`} pad={false}>
          <CompareTable rows={compare.map((c) => ({ label: c.label, a: sumQ(curQ, c.key), b: sumQ(prevQ, c.key) }))} />
        </Card>
      </div>

      <div className="mt-3 grid gap-3 xl:grid-cols-3">
        <Card title="Needs attention" subtitle="Rules: stale evaluation, accuracy drop, open checklist, untriaged request, approval or overdue cycle" className="xl:col-span-1" pad={false}>
          <div id="attention" className="max-h-[360px] divide-y divide-line overflow-y-auto">
            {ix.attention.length === 0 && <div className="p-4 text-[13px] text-ink-3">Nothing needs attention.</div>}
            {ix.attention.map((a, i) => (
              <Link key={i} href={a.href} className="flex items-start gap-2.5 px-4 py-2.5 hover:bg-hover">
                <AlertTriangle size={14} className={a.severity === "serious" ? "mt-0.5 text-bad" : "mt-0.5 text-warn"} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-[13px] font-medium">
                    {a.kind}
                    <Badge tone={a.severity === "serious" ? "bad" : "warn"} dot={false}>
                      {a.severity === "serious" ? "Serious" : "Warning"}
                    </Badge>
                  </div>
                  <div className="truncate text-[12px] text-ink-2">{a.modelId ? ix.modelLabel(ix.model.get(a.modelId)) : ""}</div>
                  <div className="text-[12px] text-ink-3">{a.text}</div>
                </div>
              </Link>
            ))}
          </div>
        </Card>
        <Card title="SKU model accuracy over time" subtitle="mAP50 (%) at each evaluation. Test sets change when SKUs are added, so jumps are not always like-for-like." className="xl:col-span-2">
          <AccuracyLines series={trend} />
        </Card>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <Card title="Deployments and completed retraining" subtitle="Per month">
          <MonthlyBars
            data={months}
            series={[
              { key: "deployments", label: "Deployments" },
              { key: "cyclesCompleted", label: "Retraining completed" },
            ]}
          />
        </Card>
        <Card title="Image collection and annotation" subtitle="Images per month, by collection start date">
          <MonthlyBars
            data={months}
            series={[
              { key: "collected", label: "Collected" },
              { key: "annotated", label: "Annotated" },
            ]}
          />
        </Card>
        <Card title="Why models are retrained" subtitle="Reasons across all retraining cycles (a cycle can have several)">
          {reasons.length ? <RankedBars data={reasons} /> : <div className="text-[13px] text-ink-3">No retraining yet.</div>}
        </Card>
        <Card title="SKU coverage by company" subtitle="Classes in each company's live SKU model">
          <RankedBars data={coverage} />
        </Card>
      </div>

      <div className="mt-3">
        <Card
          title="Recent activity"
          actions={
            <Link href="/lifecycle" className="flex items-center gap-1 text-[12px] text-ink-2 hover:text-ink">
              Full history <ArrowRight size={12} />
            </Link>
          }
        >
          <Timeline events={recent} showModel pageSize={12} />
        </Card>
      </div>
      <p className="mt-4 text-[11px] text-ink-3">All figures are calculated from stored records. Charts cover {lastMonths(Number(range))[0]} to {TODAY.slice(0, 7)}.</p>
    </div>
  );
}

function CompareTable({ rows }: { rows: { label: string; a: number; b: number }[] }) {
  return (
    <table className="w-full text-[13px]">
      <tbody>
        {rows.map((r) => {
          const d = r.a - r.b;
          return (
            <tr key={r.label} className="border-b border-line last:border-0">
              <td className="px-4 py-2 text-ink-2">{r.label}</td>
              <td className="tnum px-4 py-2 text-right font-medium">{num(r.a)}</td>
              <td className="tnum w-24 px-4 py-2 text-right text-ink-3">{num(r.b)}</td>
              <td className={`tnum w-20 px-4 py-2 text-right text-[12px] ${d > 0 ? "text-good" : d < 0 ? "text-bad" : "text-ink-3"}`}>
                {d === 0 ? "—" : `${d > 0 ? "+" : "−"}${num(Math.abs(d))}`}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
