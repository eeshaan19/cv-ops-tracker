"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Database } from "lucide-react";
import { useStore } from "@/lib/store";
import { can } from "@/lib/permissions";
import { monthlySeries } from "@/lib/derive";
import { Button, Card, ExtLink, Kpi, num, PageHeader, pct, Select } from "@/components/ui";
import { AnnotationBadge } from "@/components/status";
import { DataTable } from "@/components/data-table";
import { MonthlyBars, RankedBars } from "@/components/charts";
import { ImageBatchModal } from "@/components/forms";
import { ANNOTATION_LABEL, PURPOSE_LABEL } from "@/lib/constants";
import { fmtDate } from "@/lib/dates";

export default function DatasetsPage() {
  const { ix, db, me } = useStore();
  const [open, setOpen] = useState(false);
  const [company, setCompany] = useState("");
  const [purpose, setPurpose] = useState("");
  const [status, setStatus] = useState("");
  const batches = db.imageBatches.filter(
    (b) => ix.models.some((m) => m.id === b.modelId) && (!company || b.companyId === company) && (!purpose || b.purpose === purpose) && (!status || b.annotationStatus === status),
  );
  const tot = batches.reduce((a, b) => ({ c: a.c + b.collected, an: a.an + b.annotated, r: a.r + b.rejected }), { c: 0, an: 0, r: 0 });
  const pending = batches.filter((b) => b.annotationStatus !== "done").reduce((a, b) => a + Math.max(0, b.collected - b.rejected - b.annotated), 0);
  const months = useMemo(() => monthlySeries(ix, 12), [ix]);
  const byPurpose = Object.entries(
    batches.reduce<Record<string, number>>((acc, b) => ({ ...acc, [b.purpose]: (acc[b.purpose] ?? 0) + b.collected }), {}),
  )
    .map(([p, count]) => ({ label: PURPOSE_LABEL[p as keyof typeof PURPOSE_LABEL], count }))
    .sort((a, b) => b.count - a.count);

  return (
    <div>
      <PageHeader
        title="Datasets & Images"
        description="Image collection and annotation work, why it was collected, and which dataset version it went into. Annotation happens in Roboflow; counts are recorded here."
        actions={can(me, "record.write") && <Button variant="primary" onClick={() => setOpen(true)}><Database size={14} /> Log images</Button>}
      />
      <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Images collected" value={num(tot.c)} sub={`${batches.length} batches`} />
        <Kpi label="Annotated" value={num(tot.an)} sub={tot.c ? `${pct(tot.an / tot.c)} of collected` : undefined} />
        <Kpi label="Rejected" value={num(tot.r)} sub={tot.c ? `${pct(tot.r / tot.c)} rejection rate` : undefined} />
        <Kpi label="Waiting for annotation" value={num(pending)} sub={`${batches.filter((b) => b.annotationStatus !== "done").length} open batches`} tone={pending ? "warn" : undefined} />
      </div>
      <div className="mb-3 grid gap-3 lg:grid-cols-3">
        <Card title="Collection and annotation, last 12 months" className="lg:col-span-2">
          <MonthlyBars data={months} series={[{ key: "collected", label: "Collected" }, { key: "annotated", label: "Annotated" }]} />
        </Card>
        <Card title="Images by collection purpose">
          <RankedBars data={byPurpose} />
        </Card>
      </div>
      <DataTable
        rows={batches}
        rowKey={(b) => b.id}
        exportName="image-batches"
        defaultSort={{ key: "date", dir: "desc" }}
        toolbar={
          <>
            <Select className="w-44" value={company} onChange={setCompany} placeholder="All companies" options={ix.companies.map((c) => ({ value: c.id, label: c.name }))} />
            <Select className="w-48" value={purpose} onChange={setPurpose} placeholder="All purposes" options={Object.entries(PURPOSE_LABEL).map(([value, label]) => ({ value, label }))} />
            <Select className="w-40" value={status} onChange={setStatus} placeholder="All annotation" options={Object.entries(ANNOTATION_LABEL).map(([value, label]) => ({ value, label }))} />
          </>
        }
        columns={[
          { key: "date", header: "Collected", value: (b) => b.collectedFrom, cell: (b) => <span className="text-ink-2">{fmtDate(b.collectedFrom)}</span> },
          { key: "model", header: "Model", value: (b) => ix.modelLabel(ix.model.get(b.modelId)), cell: (b) => <Link className="hover:underline" href={`/models/${b.modelId}?tab=data`}>{ix.modelLabel(ix.model.get(b.modelId))}</Link> },
          { key: "purpose", header: "Purpose", value: (b) => PURPOSE_LABEL[b.purpose], cell: (b) => PURPOSE_LABEL[b.purpose] },
          { key: "cycle", header: "Cycle", value: (b) => (b.cycleId ? ix.cycle.get(b.cycleId)?.code : ""), cell: (b) => (b.cycleId ? <Link className="font-mono text-[12px] hover:underline" href={`/retraining/cycles/${b.cycleId}`}>{ix.cycle.get(b.cycleId)?.code}</Link> : <span className="text-ink-3">Initial</span>) },
          { key: "dv", header: "Dataset version", value: (b) => (b.datasetVersionId ? `Roboflow v${ix.datasetVersion.get(b.datasetVersionId)?.roboflowVersion}` : ""), cell: (b) => (b.datasetVersionId ? <span className="font-mono text-[12px]">RF v{ix.datasetVersion.get(b.datasetVersionId)?.roboflowVersion}</span> : <span className="text-ink-3">Not yet used</span>) },
          { key: "col", header: "Collected", align: "right", value: (b) => b.collected, cell: (b) => num(b.collected) },
          { key: "ann", header: "Annotated", align: "right", value: (b) => b.annotated, cell: (b) => num(b.annotated) },
          { key: "rej", header: "Rejected", align: "right", value: (b) => b.rejected, cell: (b) => num(b.rejected) },
          { key: "st", header: "Annotation", value: (b) => b.annotationStatus, cell: (b) => <AnnotationBadge s={b.annotationStatus} /> },
          { key: "own", header: "Owner", value: (b) => ix.userName(b.ownerId), cell: (b) => ix.userName(b.ownerId) },
          { key: "src", header: "Source", value: (b) => b.sourceLink, cell: (b) => <ExtLink href={b.sourceLink}>Roboflow</ExtLink> },
        ]}
      />
      <p className="mt-2 text-[11px] text-ink-3">Training, validation and test image counts live on each dataset version (model → Data tab) and are not added to these collection counts.</p>
      {open && <ImageBatchModal open onClose={() => setOpen(false)} />}
    </div>
  );
}
