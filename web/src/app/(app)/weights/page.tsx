"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useStore } from "@/lib/store";
import { can } from "@/lib/permissions";
import { MODEL_TYPE_LABEL } from "@/lib/constants";
import { fmtDate } from "@/lib/dates";
import type { ID, ModelVersion } from "@/lib/types";
import type { BlobScan, WeightFile } from "@/server/blob";
import { Badge, Button, Card, EmptyState, Kpi, num, PageHeader, Select } from "@/components/ui";
import { NewCompanyModal, RegisterVersionModal } from "@/components/forms";
import { scanWeightsAction } from "../actions";

type State = { status: "loading" } | { status: "off"; error: string } | { status: "error"; error: string } | { status: "ok"; scan: BlobScan };

const SOURCE_LABEL = { v11: "weights/v11", weights: "weights/", other: "other folder" } as const;

function size(bytes: number) {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.round(bytes / 1e3)} KB`;
}

/** A version points at this file if its stored path is the same blob (with or without the container). */
function matches(v: ModelVersion, f: WeightFile) {
  const p = v.weightsBlobPath.replace(/^https?:\/\/[^/]+\//, "").replace(/^\/+/, "");
  return p === f.path || f.path.endsWith(`/${p}`) || p.endsWith(`/${f.path}`);
}

export default function WeightsPage() {
  const { ix, db, me } = useStore();
  const [state, setState] = useState<State>({ status: "loading" });
  const [busy, setBusy] = useState(false);
  const [register, setRegister] = useState<{ modelId: ID; path: string } | null>(null);
  const [pick, setPick] = useState<Record<string, ID>>({});
  const [addCode, setAddCode] = useState<string | null>(null);

  const load = useCallback(async (force: boolean) => {
    setBusy(true);
    const r = await scanWeightsAction(force);
    setBusy(false);
    if (r.ok) setState({ status: "ok", scan: r.scan });
    else setState({ status: r.configured === false ? "off" : "error", error: r.error });
  }, []);
  useEffect(() => {
    // Scanning is a server round trip; the result arrives asynchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(false);
  }, [load]);

  const companyByCode = useMemo(() => new Map(db.companies.map((c) => [c.code, c])), [db.companies]);
  const versionFor = useCallback((f: WeightFile) => db.versions.find((v) => matches(v, f)), [db.versions]);

  if (!can(me, "record.write")) return <EmptyState title="Admins only" body="Only Admins and Super Admins can see blob storage." />;

  const header = (
    <PageHeader
      title="Blob weights"
      description="Weights files found in Azure Blob Storage, by company id. Where a company has a weights/v11 folder, that folder is the source of truth. Read-only: nothing is changed in storage."
      actions={
        state.status !== "off" && (
          <Button onClick={() => load(true)} disabled={busy}>
            <RefreshCw size={14} className={busy ? "animate-spin" : undefined} /> {busy ? "Scanning…" : "Scan again"}
          </Button>
        )
      }
    />
  );

  if (state.status === "loading") return <>{header}<div className="text-[13px] text-ink-3">Scanning blob storage…</div></>;
  if (state.status === "off")
    return (
      <>
        {header}
        <EmptyState
          title="Blob storage is not connected"
          body="Add a read-only connection string (SAS with Read and List) as AZURE_STORAGE_CONNECTION_STRING in the server settings, then restart. It is never shown in the browser."
        />
      </>
    );
  if (state.status === "error") return <>{header}<EmptyState title="Could not scan blob storage" body={state.error} /></>;

  const { scan } = state;
  const all = scan.companies.flatMap((c) => c.current);
  const unknown = scan.companies.filter((c) => !companyByCode.has(c.companyId));
  const unregistered = all.filter((f) => !versionFor(f) && companyByCode.has(f.companyId));

  return (
    <>
      {header}
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Companies with weights" value={num(scan.companies.length)} sub={`${scan.containers.length} container${scan.containers.length === 1 ? "" : "s"} · ${scan.account}`} />
        <Kpi label="Current weights files" value={num(all.length)} sub={`${num(scan.blobsSeen)} blobs looked at${scan.truncated ? " (stopped at limit)" : ""}`} />
        <Kpi label="Not registered yet" value={num(unregistered.length)} sub="files in the source-of-truth folder" />
        <Kpi label="Unknown company ids" value={num(unknown.length)} sub={unknown.length ? "add these companies to track them" : "every id matches a company"} />
      </div>

      <div className="space-y-4">
        {scan.companies.map((c) => {
          const company = companyByCode.get(c.companyId);
          const models = company ? ix.models.filter((m) => m.companyId === company.id && !m.archived) : [];
          return (
            <Card
              key={c.companyId}
              pad={false}
              title={
                <span className="flex flex-wrap items-center gap-2">
                  {company ? <Link href={`/companies/${company.id}`} className="hover:underline">{company.name}</Link> : <span>Unknown company</span>}
                  <span className="font-mono text-[12px] font-normal text-ink-3">{c.companyId}</span>
                  <Badge tone={c.sourceOfTruth === "v11" ? "good" : "neutral"}>Source: {SOURCE_LABEL[c.sourceOfTruth]}</Badge>
                </span>
              }
              subtitle={!company ? `No company with id ${c.companyId} in the tracker yet.` : undefined}
              actions={!company && <Button size="sm" variant="primary" onClick={() => setAddCode(c.companyId)}>Add company {c.companyId}</Button>}
            >
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-line bg-head text-left text-[12px] text-ink-3">
                    <th className="px-4 py-2 font-medium">File</th>
                    <th className="px-4 py-2 font-medium">Size</th>
                    <th className="px-4 py-2 font-medium">Modified</th>
                    <th className="px-4 py-2 font-medium">In the tracker</th>
                  </tr>
                </thead>
                <tbody>
                  {[...c.current, ...c.superseded].map((f) => {
                    const v = versionFor(f);
                    const m = v ? ix.model.get(v.modelId) : undefined;
                    const old = f.source !== c.sourceOfTruth;
                    return (
                      <tr key={f.path} className={old ? "border-b border-line text-ink-3 last:border-0" : "border-b border-line last:border-0"}>
                        <td className="px-4 py-2">
                          <div className="font-medium">{f.file}</div>
                          <div className="break-all font-mono text-[11px] text-ink-3">{f.path}</div>
                        </td>
                        <td className="tnum whitespace-nowrap px-4 py-2">{size(f.size)}</td>
                        <td className="whitespace-nowrap px-4 py-2">{fmtDate(f.lastModified.slice(0, 10))}</td>
                        <td className="px-4 py-2">
                          {old ? (
                            <span className="text-[12px]">Superseded by weights/v11</span>
                          ) : v && m ? (
                            <Link href={`/models/${m.id}?tab=versions`} className="hover:underline">
                              <Badge tone="good">{m.name} {v.label}</Badge>
                            </Link>
                          ) : company && models.length ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <Select
                                className="w-48"
                                value={pick[f.path] ?? models.find((x) => x.type === "sku")?.id ?? models[0].id}
                                onChange={(id) => setPick({ ...pick, [f.path]: id })}
                                options={models.map((x) => ({ value: x.id, label: `${x.name} (${MODEL_TYPE_LABEL[x.type]})` }))}
                              />
                              <Button
                                size="sm"
                                onClick={() => setRegister({ modelId: pick[f.path] ?? models.find((x) => x.type === "sku")?.id ?? models[0].id, path: f.path })}
                              >
                                Register version
                              </Button>
                            </div>
                          ) : (
                            <span className="text-[12px] text-ink-3">{company ? "Add a model for this company first" : "—"}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          );
        })}
        {!scan.companies.length && (
          <EmptyState title="No weights files found" body="Nothing matched …/<company id>/weights/… with a .pt, .onnx or similar extension." />
        )}
      </div>
      <p className="mt-4 text-[12px] text-ink-3">Last scanned {new Date(scan.scannedAt).toLocaleString("en-IN")}. Results are kept for 10 minutes.</p>
      {addCode !== null && <NewCompanyModal open code={addCode} onClose={() => setAddCode(null)} />}
      {register && <RegisterVersionModal open modelId={register.modelId} blobPath={register.path} onClose={() => setRegister(null)} />}
    </>
  );
}
