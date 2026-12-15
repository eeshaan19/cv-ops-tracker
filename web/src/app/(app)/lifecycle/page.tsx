"use client";

import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { useStore } from "@/lib/store";
import { timeline } from "@/lib/derive";
import { Button, Card, Input, PageHeader, Select } from "@/components/ui";
import { Timeline, TIMELINE_KINDS } from "@/components/timeline";
import { exportCsv } from "@/lib/export";

export default function LifecyclePage() {
  const { ix } = useStore();
  const [company, setCompany] = useState("");
  const [model, setModel] = useState("");
  const [kind, setKind] = useState("");
  const [actor, setActor] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const all = useMemo(() => timeline(ix), [ix]);
  const events = all.filter(
    (e) =>
      (!company || ix.model.get(e.modelId)?.companyId === company) &&
      (!model || e.modelId === model) &&
      (!kind || e.kind === kind) &&
      (!actor || e.actorId === actor) &&
      (!from || e.date >= from) &&
      (!to || e.date <= to),
  );
  const models = ix.models.filter((m) => !company || m.companyId === company);
  return (
    <div>
      <PageHeader
        title="Lifecycle History"
        description="Every recorded activity across all models: data collection, training, evaluation, deployment, rollback, requests and retraining."
        actions={
          <Button
            onClick={() =>
              exportCsv(
                events.map((e) => ({ date: e.date, company: ix.company.get(ix.model.get(e.modelId)?.companyId ?? "")?.name, model: ix.model.get(e.modelId)?.name, activity: TIMELINE_KINDS.find((k) => k.value === e.kind)?.label, title: e.title, detail: e.detail, from_version: e.fromVersion, to_version: e.toVersion, change: e.metric, by: e.actorId ? ix.userName(e.actorId) : "" })),
                "lifecycle-history",
              )
            }
          >
            <Download size={14} /> Export CSV
          </Button>
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select className="w-44" value={company} onChange={(v) => { setCompany(v); setModel(""); }} placeholder="All companies" options={ix.companies.map((c) => ({ value: c.id, label: c.name }))} />
        <Select className="w-56" value={model} onChange={setModel} placeholder="All models" options={models.map((m) => ({ value: m.id, label: ix.modelLabel(m) }))} />
        <Select className="w-44" value={kind} onChange={setKind} placeholder="All activity types" options={TIMELINE_KINDS} />
        <Select className="w-40" value={actor} onChange={setActor} placeholder="Anyone" options={ix.db.users.map((u) => ({ value: u.id, label: u.name }))} />
        <Input type="date" className="w-36" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
        <span className="text-ink-3">–</span>
        <Input type="date" className="w-36" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
        <span className="ml-auto text-[12px] text-ink-3">{events.length} events</span>
      </div>
      <Card>
        <Timeline events={events} showModel />
      </Card>
    </div>
  );
}
