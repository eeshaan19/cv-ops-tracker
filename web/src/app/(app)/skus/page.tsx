"use client";

import Link from "next/link";
import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Pencil } from "lucide-react";
import { useActions, useStore } from "@/lib/store";
import { can } from "@/lib/permissions";
import { monthlySeries } from "@/lib/derive";
import { Button, Card, Field, Input, Modal, PageHeader, pct, Select, useMutate } from "@/components/ui";
import { CoverageBadge } from "@/components/status";
import { DataTable } from "@/components/data-table";
import { MonthlyBars } from "@/components/charts";
import { COVERAGE_LABEL } from "@/lib/constants";
import { fmtDate } from "@/lib/dates";
import type { CoverageStatus, Sku } from "@/lib/types";

export default function Page() {
  return (
    <Suspense>
      <Skus />
    </Suspense>
  );
}

function Skus() {
  const { ix, db, me } = useStore();
  const sp = useSearchParams();
  const [company, setCompany] = useState(sp.get("company") ?? "");
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [edit, setEdit] = useState<Sku | null>(null);
  const months = useMemo(() => monthlySeries(ix, 18), [ix]);

  const rows = useMemo(() => {
    const liveByCompany = new Map<string, { names: Set<string>; evalId?: string; modelId: string }>();
    for (const m of ix.models.filter((x) => x.type === "sku")) {
      const lv = ix.liveVersion(m.id);
      liveByCompany.set(m.companyId, { names: new Set(lv?.classNames ?? []), evalId: lv ? ix.versionEval(lv.id)?.id : undefined, modelId: m.id });
    }
    return db.skus
      .filter((s) => ix.companies.some((c) => c.id === s.companyId))
      .map((s) => {
        const live = liveByCompany.get(s.companyId);
        const metric = live?.evalId ? ix.skuMetricsByEval.get(live.evalId)?.find((x) => x.skuId === s.id) : undefined;
        const issues = db.requests.filter((r) => (r.status === "open" || r.status === "accepted") && r.affectedSkuIds.includes(s.id)).length;
        const lastCycle = live ? db.cycles.filter((c) => c.modelId === live.modelId && c.actualCompletion && c.toVersionId && ix.version.get(c.toVersionId)?.classNames.includes(s.className)).sort((a, b) => b.actualCompletion!.localeCompare(a.actualCompletion!))[0] : undefined;
        const first = s.firstVersionId ? ix.version.get(s.firstVersionId) : undefined;
        return { s, inLive: !!live?.names.has(s.className), metric, issues, lastCycle, first, modelId: live?.modelId };
      });
  }, [ix, db]);

  const filtered = rows.filter((r) => (!company || r.s.companyId === company) && (!status || r.s.coverageStatus === status) && (!category || r.s.category === category));
  const categories = [...new Set(rows.filter((r) => !company || r.s.companyId === company).map((r) => r.s.category))].sort();
  const pipeline = (Object.keys(COVERAGE_LABEL) as CoverageStatus[]).map((st) => ({ st, n: rows.filter((r) => (!company || r.s.companyId === company) && r.s.coverageStatus === st).length }));

  return (
    <div>
      <PageHeader title="SKU Coverage" description="Every SKU each company's model can detect or is being prepared to detect. SKUs are created automatically from each version's data.yaml." />
      <div className="mb-3 grid grid-cols-4 gap-2 md:grid-cols-8">
        {pipeline.map((p) => (
          <button key={p.st} onClick={() => setStatus(status === p.st ? "" : p.st)} className={`rounded-lg border bg-surface px-3 py-2 text-left ${status === p.st ? "border-ink" : "border-line hover:border-line-strong"}`}>
            <div className="text-[11px] text-ink-3">{COVERAGE_LABEL[p.st]}</div>
            <div className="text-[18px] font-semibold">{p.n}</div>
          </button>
        ))}
      </div>
      <Card title="New SKUs added to models per month" subtitle="Counted when a SKU first appears in a registered version" className="mb-3">
        <MonthlyBars data={months} series={[{ key: "newSkus", label: "New SKUs" }]} height={180} />
      </Card>
      <DataTable
        rows={filtered}
        rowKey={(r) => r.s.id}
        exportName="sku-coverage"
        defaultSort={{ key: "company", dir: "asc" }}
        searchPlaceholder="Search SKU…"
        toolbar={
          <>
            <Select className="w-44" value={company} onChange={(v) => { setCompany(v); setCategory(""); }} placeholder="All companies" options={ix.companies.map((c) => ({ value: c.id, label: c.name }))} />
            <Select className="w-40" value={category} onChange={setCategory} placeholder="All categories" options={categories.map((c) => ({ value: c, label: c }))} />
            <Select className="w-40" value={status} onChange={setStatus} placeholder="All statuses" options={Object.entries(COVERAGE_LABEL).map(([value, label]) => ({ value, label }))} />
          </>
        }
        columns={[
          { key: "company", header: "Company", value: (r) => ix.company.get(r.s.companyId)?.name, cell: (r) => <span className="text-ink-2">{ix.company.get(r.s.companyId)?.name}</span> },
          { key: "sku", header: "SKU", value: (r) => `${r.s.className} ${r.s.displayName}`, cell: (r) => <div><div className="font-mono text-[12px]">{r.s.className}</div><div className="text-[11px] text-ink-3">{r.s.displayName}</div></div> },
          { key: "cat", header: "Category", value: (r) => r.s.category, cell: (r) => r.s.category },
          { key: "status", header: "Coverage", value: (r) => r.s.coverageStatus, cell: (r) => <CoverageBadge s={r.s.coverageStatus} /> },
          { key: "live", header: "In live model", value: (r) => (r.inLive ? "yes" : "no"), cell: (r) => (r.inLive ? "Yes" : <span className="text-ink-3">No</span>) },
          { key: "first", header: "First added", value: (r) => r.first?.createdAt, cell: (r) => (r.first ? <span>{fmtDate(r.first.createdAt)} <span className="font-mono text-[11px] text-ink-3">{r.first.label}</span></span> : "—") },
          { key: "map", header: "mAP50", align: "right", value: (r) => r.metric?.map50 ?? null, cell: (r) => <span className={r.metric && r.metric.map50 < 0.65 ? "font-medium text-bad" : ""}>{pct(r.metric?.map50)}</span> },
          { key: "inst", header: "Test instances", align: "right", value: (r) => r.metric?.instances ?? null, cell: (r) => r.metric?.instances ?? "—" },
          { key: "issues", header: "Open issues", align: "right", value: (r) => r.issues, cell: (r) => (r.issues ? <Link className="text-warn hover:underline" href="/retraining">{r.issues}</Link> : "0") },
          { key: "last", header: "Last retrained", value: (r) => r.lastCycle?.actualCompletion, cell: (r) => (r.lastCycle ? <Link className="hover:underline" href={`/retraining/cycles/${r.lastCycle.id}`}>{fmtDate(r.lastCycle.actualCompletion)}</Link> : "—") },
          ...(can(me, "record.write") ? [{ key: "edit", header: "", hideExport: true, cell: (r: (typeof rows)[number]) => <Button size="sm" variant="ghost" onClick={() => setEdit(r.s)} aria-label="Edit SKU"><Pencil size={13} /></Button> }] : []),
        ]}
      />
      {edit && <EditSku sku={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function EditSku({ sku, onClose }: { sku: Sku; onClose: () => void }) {
  const a = useActions();
  const mutate = useMutate();
  const [f, setF] = useState({ displayName: sku.displayName, category: sku.category, coverageStatus: sku.coverageStatus });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Edit ${sku.className}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!f.displayName.trim() || !f.category.trim()} onClick={async () => (await mutate(a.updateSku(sku.id, f), "SKU updated")) && onClose()}>Save</Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Class name (from data.yaml)"><Input value={sku.className} disabled className="font-mono" /></Field>
        <Field label="Display name" required><Input value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} /></Field>
        <Field label="Category" required><Input value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} /></Field>
        <Field label="Coverage status" hint="Usually set automatically by versions and deployments; override for Planned or On hold.">
          <Select value={f.coverageStatus} onChange={(v) => setF({ ...f, coverageStatus: v as CoverageStatus })} options={Object.entries(COVERAGE_LABEL).map(([value, label]) => ({ value, label }))} />
        </Field>
      </div>
    </Modal>
  );
}
