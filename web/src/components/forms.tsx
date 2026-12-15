"use client";

import { useMemo, useState } from "react";
import { Plus, Trash2, Upload } from "lucide-react";
import { useActions, useStore } from "@/lib/store";
import {
  ANNOTATION_LABEL,
  EFFORT_STAGE_LABEL,
  EFFORT_STAGES,
  MODEL_TYPE_LABEL,
  PRIORITY_LABEL,
  PURPOSE_LABEL,
  REASON_LABEL,
  REASONS,
  TODAY,
} from "@/lib/constants";
import { diffClasses, parseYoloNames } from "@/lib/yolo-yaml";
import { addDays } from "@/lib/dates";
import type {
  AnnotationStatus,
  CollectionPurpose,
  ID,
  Link as LinkT,
  ModelType,
  Priority,
  RetrainReason,
} from "@/lib/types";
import { Button, Chip, Field, Input, Modal, MultiToggle, Select, Textarea, useMutate } from "./ui";

type Errors = Record<string, string>;
const req = (v: unknown) => (v === "" || v === null || v === undefined || (Array.isArray(v) && !v.length) ? "Required" : "");
const isNum = (v: string, min = 0, max = Infinity) => {
  if (v === "") return "Required";
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? "" : `Enter a number ${min}–${max === Infinity ? "∞" : max}`;
};
const isUrl = (v: string) => (!v || /^https?:\/\//.test(v) ? "" : "Must start with http:// or https://");
function clean(e: Errors) {
  return Object.fromEntries(Object.entries(e).filter(([, v]) => v));
}

function Footer({ onCancel, onSubmit, label }: { onCancel: () => void; onSubmit: () => void; label: string }) {
  return (
    <>
      <Button variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
      <Button variant="primary" onClick={onSubmit}>
        {label}
      </Button>
    </>
  );
}

function useUserOptions(roles?: string[]) {
  const { db } = useStore();
  return db.users.filter((u) => u.isActive && (!roles || roles.includes(u.role))).map((u) => ({ value: u.id, label: u.name }));
}
const ENGINEER_ROLES = ["super_admin", "admin"];

// ------------------------------------------------------------
export function NewCompanyModal({ open, onClose, code = "" }: { open: boolean; onClose: () => void; code?: string }) {
  const a = useActions();
  const mutate = useMutate();
  const owners = useUserOptions(ENGINEER_ROLES);
  const [f, setF] = useState({ code, name: "", ownerId: "" });
  const [err, setErr] = useState<Errors>({});
  const submit = async () => {
    const e = clean({ code: req(f.code) || (/^[A-Za-z0-9_-]+$/.test(f.code) ? "" : "Letters, digits, - or _ only"), name: req(f.name), ownerId: req(f.ownerId) });
    setErr(e);
    if (Object.keys(e).length) return;
    if (await mutate(a.addCompany({ code: f.code.trim(), name: f.name.trim(), ownerId: f.ownerId, status: "onboarding", onboardedAt: TODAY }), `Added ${f.name}`)) {
      setF({ code: "", name: "", ownerId: "" });
      onClose();
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Add company" footer={<Footer onCancel={onClose} onSubmit={submit} label="Add company" />}>
      <div className="space-y-3">
        <Field label="Company ID" required hint="The companyid used in your platform" error={err.code}>
          <Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="e.g. 1088" />
        </Field>
        <Field label="Company name" required error={err.name}>
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="Primary owner" required error={err.ownerId}>
          <Select value={f.ownerId} onChange={(v) => setF({ ...f, ownerId: v })} options={owners} placeholder="Select…" />
        </Field>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------
export function NewModelModal({ open, onClose, companyId }: { open: boolean; onClose: () => void; companyId?: ID }) {
  const { ix } = useStore();
  const a = useActions();
  const mutate = useMutate();
  const owners = useUserOptions(ENGINEER_ROLES);
  const init = { companyId: companyId ?? "", type: "sku" as ModelType, name: "", framework: "YOLO11m", purpose: "", ownerId: "" };
  const [f, setF] = useState(init);
  const [err, setErr] = useState<Errors>({});
  const hasSku = ix.models.some((m) => m.companyId === f.companyId && m.type === "sku" && m.status !== "retired");
  const submit = async () => {
    const e = clean({
      companyId: req(f.companyId),
      name: req(f.name),
      framework: req(f.framework),
      purpose: req(f.purpose),
      ownerId: req(f.ownerId),
      type: f.type === "sku" && hasSku ? "This company already has an active SKU model" : "",
    });
    setErr(e);
    if (Object.keys(e).length) return;
    if (await mutate(a.addModel({ ...f, status: "development" }), `Created ${f.name}`)) {
      setF(init);
      onClose();
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="New model" footer={<Footer onCancel={onClose} onSubmit={submit} label="Create model" />}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Company" required error={err.companyId}>
          <Select value={f.companyId} onChange={(v) => setF({ ...f, companyId: v })} options={ix.companies.map((c) => ({ value: c.id, label: `${c.name} (${c.code})` }))} placeholder="Select…" />
        </Field>
        <Field label="Model type" required error={err.type} hint="One SKU model per company">
          <Select value={f.type} onChange={(v) => setF({ ...f, type: v as ModelType })} options={Object.entries(MODEL_TYPE_LABEL).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Model name" required error={err.name}>
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Acme SKU detector" />
        </Field>
        <Field label="Framework / architecture" required error={err.framework}>
          <Input value={f.framework} onChange={(e) => setF({ ...f, framework: e.target.value })} placeholder="YOLOv8m, YOLO11s…" />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Purpose" required error={err.purpose}>
            <Textarea value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} placeholder="What does this model detect and where is it used?" />
          </Field>
        </div>
        <Field label="Primary owner" required error={err.ownerId}>
          <Select value={f.ownerId} onChange={(v) => setF({ ...f, ownerId: v })} options={owners} placeholder="Select…" />
        </Field>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------
function nextLabel(labels: string[], major: boolean) {
  const parsed = labels.map((l) => l.replace(/^v/, "").split(".").map(Number)).filter((p) => p.every((n) => Number.isFinite(n)));
  if (!parsed.length) return "v1";
  const [M, m = 0] = parsed.sort((a, b) => a[0] - b[0] || (a[1] ?? 0) - (b[1] ?? 0)).at(-1)!;
  return major ? `v${M + 1}` : `v${M}.${m + 1}`;
}

export function RegisterVersionModal({ open, onClose, modelId, blobPath = "" }: { open: boolean; onClose: () => void; modelId: ID; blobPath?: string }) {
  const { ix } = useStore();
  const a = useActions();
  const mutate = useMutate();
  const model = ix.model.get(modelId)!;
  const company = ix.company.get(model.companyId)!;
  const versions = ix.modelVersions(modelId);
  const prev = versions.at(-1);
  const openCycles = ix.modelCycles(modelId).filter((c) => !["completed", "cancelled", "proposed"].includes(c.status) && !c.toVersionId);
  const [yamlText, setYamlText] = useState("");
  const parsed = useMemo(() => (yamlText.trim() ? parseYoloNames(yamlText) : null), [yamlText]);
  const names = parsed && "names" in parsed ? parsed.names : null;
  const diff = names && prev ? diffClasses(prev.classNames, names) : null;
  const suggested = nextLabel(versions.map((v) => v.label), !!diff && (diff.added.length > 0 || diff.removed.length > 0));
  const [f, setF] = useState({
    label: "",
    blob: blobPath,
    cycleId: openCycles[0]?.id ?? "",
    sha: "",
    notes: "",
    rf: "",
    train: "",
    val: "",
    test: "",
    started: TODAY,
    finished: TODAY,
    base: prev ? `${prev.label}/best.pt` : `${model.framework.toLowerCase()}.pt`,
    epochs: "150",
    imgsz: "960",
    batch: "16",
    hardware: "",
    gpuHours: "",
    exp: "",
  });
  const label = f.label || suggested;
  const defaultBlob = `${company.code}/weights/v11/${model.type}-${label}.pt`;
  const [err, setErr] = useState<Errors>({});
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const onFile = async (file: File | undefined) => {
    if (file) setYamlText(await file.text());
  };

  const submit = async () => {
    const e = clean({
      yaml: !yamlText.trim() ? "Paste or upload data.yaml" : parsed && "error" in parsed ? parsed.error : "",
      label: /^v\d+(\.\d+)?$/.test(label) ? (versions.some((v) => v.label === label) ? "Already exists" : "") : "Use v1, v2, v2.1 …",
      blob: f.blob.length > 500 ? "Too long" : "",
      sha: f.sha && !/^[a-f0-9]{64}$/i.test(f.sha) ? "SHA-256 is 64 hex characters" : "",
      rf: isNum(f.rf, 1),
      train: isNum(f.train),
      val: isNum(f.val),
      test: isNum(f.test),
      epochs: isNum(f.epochs, 1),
      imgsz: isNum(f.imgsz, 32),
      batch: isNum(f.batch, 1),
      gpuHours: isNum(f.gpuHours),
      exp: isUrl(f.exp),
      finished: f.finished && f.finished < f.started ? "Before start date" : "",
    });
    setErr(e);
    if (Object.keys(e).length || !names) return;
    const ok = await mutate(
      a.registerVersion({
        modelId,
        label,
        classNames: names,
        cycleId: f.cycleId || null,
        weightsBlobPath: f.blob.trim() || defaultBlob,
        weightsSha256: f.sha.toLowerCase(),
        notes: f.notes,
        dataset: { roboflowVersion: Number(f.rf), train: Number(f.train), val: Number(f.val), test: Number(f.test) },
        run: { startedAt: f.started, finishedAt: f.finished || null, baseWeights: f.base, epochs: Number(f.epochs), imgsz: Number(f.imgsz), batch: Number(f.batch), hardware: f.hardware, gpuHours: Number(f.gpuHours), experimentRef: f.exp },
      }),
      `Registered ${model.name} ${label}`,
    );
    if (ok) onClose();
  };

  return (
    <Modal open={open} onClose={onClose} wide title={`Register new version — ${model.name}`} footer={<Footer onCancel={onClose} onSubmit={submit} label={`Register ${label}`} />}>
      <div className="space-y-4">
        <section>
          <div className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-ink-3">1 · Classes from data.yaml</div>
          <Field label="data.yaml" required error={err.yaml} hint={model.type === "sku" ? "Class names become this company's SKUs automatically. New names are added; display names can be edited later." : "Class list is stored with the version."}>
            <Textarea value={yamlText} onChange={(e) => setYamlText(e.target.value)} className="min-h-[110px] font-mono text-[12px]" placeholder={"nc: 3\nnames: ['brand_cola_330ml', 'brand_cola_500ml', 'brand_lemon_330ml']"} />
          </Field>
          <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-accent hover:underline">
            <Upload size={13} /> Upload data.yaml
            <input type="file" accept=".yaml,.yml" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
          </label>
          {names && (
            <div className="mt-2 rounded-md border border-line bg-sunken/50 p-2.5 text-[12px]">
              <b>{names.length} classes</b>
              {diff ? (
                <>
                  {" "}vs {prev!.label}: <span className="text-good">+{diff.added.length} added</span>, <span className="text-bad">−{diff.removed.length} removed</span>, {diff.kept} unchanged
                  {diff.added.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{diff.added.slice(0, 20).map((n) => <Chip key={n}>+ {n}</Chip>)}</div>}
                  {diff.removed.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{diff.removed.slice(0, 20).map((n) => <Chip key={n}>− {n}</Chip>)}</div>}
                </>
              ) : (
                " (first version)"
              )}
            </div>
          )}
        </section>

        <section className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-3 text-[12px] font-semibold uppercase tracking-wide text-ink-3">2 · Version</div>
          <Field label="Version label" required error={err.label} hint={`Suggested: ${suggested}${diff && (diff.added.length || diff.removed.length) ? " (classes changed → major)" : ""}`}>
            <Input value={f.label} onChange={set("label")} placeholder={suggested} />
          </Field>
          <Field label="Retraining cycle" hint="Leave empty for initial training">
            <Select value={f.cycleId} onChange={(v) => setF({ ...f, cycleId: v })} options={openCycles.map((c) => ({ value: c.id, label: `${c.code} — ${c.summary}` }))} placeholder="None (initial / ad-hoc)" />
          </Field>
          <Field label="Weights SHA-256" error={err.sha} hint="sha256sum best.pt — proves which file is deployed">
            <Input value={f.sha} onChange={set("sha")} className="font-mono text-[12px]" />
          </Field>
          <div className="sm:col-span-3">
            <Field label="Weights file in blob storage" error={err.blob} hint={blobPath ? "Found in Azure Blob Storage." : "Container and path of the .pt file. Leave empty to use the suggestion."}>
              <Input value={f.blob} onChange={set("blob")} placeholder={defaultBlob} className="font-mono text-[12px]" />
            </Field>
          </div>
        </section>

        <section className="grid gap-3 sm:grid-cols-4">
          <div className="sm:col-span-4 text-[12px] font-semibold uppercase tracking-wide text-ink-3">3 · Dataset (Roboflow export used)</div>
          <Field label="Roboflow version #" required error={err.rf}><Input type="number" value={f.rf} onChange={set("rf")} /></Field>
          <Field label="Train images" required error={err.train}><Input type="number" value={f.train} onChange={set("train")} /></Field>
          <Field label="Val images" required error={err.val}><Input type="number" value={f.val} onChange={set("val")} /></Field>
          <Field label="Test images" required error={err.test}><Input type="number" value={f.test} onChange={set("test")} /></Field>
        </section>

        <section className="grid gap-3 sm:grid-cols-4">
          <div className="sm:col-span-4 text-[12px] font-semibold uppercase tracking-wide text-ink-3">4 · Training run</div>
          <Field label="Started" required><Input type="date" value={f.started} onChange={set("started")} /></Field>
          <Field label="Finished" error={err.finished} hint="Empty = still training"><Input type="date" value={f.finished} onChange={set("finished")} /></Field>
          <Field label="Base weights"><Input value={f.base} onChange={set("base")} /></Field>
          <Field label="GPU hours" required error={err.gpuHours}><Input type="number" value={f.gpuHours} onChange={set("gpuHours")} /></Field>
          <Field label="Epochs" required error={err.epochs}><Input type="number" value={f.epochs} onChange={set("epochs")} /></Field>
          <Field label="imgsz" required error={err.imgsz}><Input type="number" value={f.imgsz} onChange={set("imgsz")} /></Field>
          <Field label="Batch" required error={err.batch}><Input type="number" value={f.batch} onChange={set("batch")} /></Field>
          <Field label="Hardware"><Input value={f.hardware} onChange={set("hardware")} placeholder="1× A100" /></Field>
          <div className="sm:col-span-4"><Field label="Experiment link" error={err.exp}><Input value={f.exp} onChange={set("exp")} placeholder="https://…" /></Field></div>
          <div className="sm:col-span-4"><Field label="Notes"><Textarea value={f.notes} onChange={set("notes")} /></Field></div>
        </section>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------
export function EvaluationModal({ open, onClose, versionId }: { open: boolean; onClose: () => void; versionId: ID }) {
  const { ix } = useStore();
  const a = useActions();
  const mutate = useMutate();
  const v = ix.version.get(versionId)!;
  const parentEval = v.parentId ? ix.versionEval(v.parentId) : undefined;
  const [f, setF] = useState({
    evaluatedAt: TODAY,
    evalSetLabel: parentEval?.evalSetLabel ?? "",
    evalSetRef: "",
    evalImages: "",
    sameSetAsParent: !!parentEval,
    map50: "",
    map5095: "",
    precision: "",
    recall: "",
    customAccuracy: "",
    customAccuracyDef: parentEval?.customAccuracyDef ?? "",
    reportLink: "",
  });
  const [err, setErr] = useState<Errors>({});
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    const e = clean({
      evalSetLabel: req(f.evalSetLabel),
      evalImages: isNum(f.evalImages, 1),
      map50: isNum(f.map50, 0, 100),
      map5095: isNum(f.map5095, 0, 100),
      precision: isNum(f.precision, 0, 100),
      recall: isNum(f.recall, 0, 100),
      customAccuracy: f.customAccuracy ? isNum(f.customAccuracy, 0, 100) : "",
      customAccuracyDef: f.customAccuracy && !f.customAccuracyDef ? "Describe how the accuracy is measured" : "",
      evalSetRef: isUrl(f.evalSetRef),
      reportLink: isUrl(f.reportLink),
    });
    setErr(e);
    if (Object.keys(e).length) return;
    const p = Number(f.precision) / 100;
    const r = Number(f.recall) / 100;
    const ok = await mutate(
      a.addEvaluation({
        versionId,
        evaluatedAt: f.evaluatedAt,
        evalSetLabel: f.evalSetLabel,
        evalSetRef: f.evalSetRef,
        evalImages: Number(f.evalImages),
        sameSetAsParent: f.sameSetAsParent && f.evalSetLabel === parentEval?.evalSetLabel,
        map50: Number(f.map50) / 100,
        map5095: Number(f.map5095) / 100,
        precision: p,
        recall: r,
        f1: p + r ? (2 * p * r) / (p + r) : 0,
        customAccuracy: f.customAccuracy ? Number(f.customAccuracy) / 100 : null,
        customAccuracyDef: f.customAccuracyDef,
        reportLink: f.reportLink,
      }),
      `Evaluation recorded for ${v.label}`,
    );
    if (ok) onClose();
  };
  return (
    <Modal open={open} onClose={onClose} wide title={`Record evaluation — ${v.label}`} footer={<Footer onCancel={onClose} onSubmit={submit} label="Save evaluation" />}>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Evaluated on" required><Input type="date" value={f.evaluatedAt} onChange={set("evaluatedAt")} /></Field>
        <Field label="Test set name" required error={err.evalSetLabel} hint={parentEval ? `Previous: ${parentEval.evalSetLabel}` : undefined}><Input value={f.evalSetLabel} onChange={set("evalSetLabel")} /></Field>
        <Field label="Test images" required error={err.evalImages}><Input type="number" value={f.evalImages} onChange={set("evalImages")} /></Field>
        <Field label="Test set link" error={err.evalSetRef}><Input value={f.evalSetRef} onChange={set("evalSetRef")} /></Field>
        {parentEval && (
          <label className="flex items-center gap-2 text-[13px] sm:col-span-4">
            <input type="checkbox" checked={f.sameSetAsParent} onChange={(e) => setF({ ...f, sameSetAsParent: e.target.checked })} />
            Same test set as the previous version ({parentEval.evalSetLabel}). Only then is the accuracy change shown as like-for-like.
          </label>
        )}
        <Field label="mAP50 (%)" required error={err.map50}><Input type="number" step="0.1" value={f.map50} onChange={set("map50")} /></Field>
        <Field label="mAP50-95 (%)" required error={err.map5095}><Input type="number" step="0.1" value={f.map5095} onChange={set("map5095")} /></Field>
        <Field label="Precision (%)" required error={err.precision}><Input type="number" step="0.1" value={f.precision} onChange={set("precision")} /></Field>
        <Field label="Recall (%)" required error={err.recall} hint="F1 is calculated"><Input type="number" step="0.1" value={f.recall} onChange={set("recall")} /></Field>
        <Field label="Accuracy report value (%)" error={err.customAccuracy}><Input type="number" step="0.1" value={f.customAccuracy} onChange={set("customAccuracy")} /></Field>
        <div className="sm:col-span-3"><Field label="How the accuracy report is measured" error={err.customAccuracyDef}><Input value={f.customAccuracyDef} onChange={set("customAccuracyDef")} placeholder="e.g. Share of SKU facings correctly identified on 200 audited photos" /></Field></div>
        <div className="sm:col-span-4"><Field label="Accuracy report link" error={err.reportLink}><Input value={f.reportLink} onChange={set("reportLink")} placeholder="https://…" /></Field></div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------
export function DeploymentModal({ open, onClose, modelId, versionId }: { open: boolean; onClose: () => void; modelId: ID; versionId?: ID }) {
  const { ix } = useStore();
  const a = useActions();
  const mutate = useMutate();
  const validators = useUserOptions(ENGINEER_ROLES);
  const candidates = ix.modelVersions(modelId).filter((v) => v.status !== "training" && v.status !== "rolled_back" && v.status !== "deployed");
  const [f, setF] = useState({ versionId: versionId ?? candidates.at(-1)?.id ?? "", environment: "production", deployedAt: TODAY, validationOwnerId: "", notes: "", blob: "" });
  const v = ix.version.get(f.versionId);
  const blob = f.blob || (v ? `https://<account>.blob.core.windows.net/${v.weightsBlobPath}` : "");
  const [err, setErr] = useState<Errors>({});
  const hasEval = v ? !!ix.versionEval(v.id) : false;
  const submit = async () => {
    const e = clean({ versionId: req(f.versionId), validationOwnerId: req(f.validationOwnerId), blob: req(blob) });
    setErr(e);
    if (Object.keys(e).length) return;
    const ok = await mutate(
      a.addDeployment({ versionId: f.versionId, environment: f.environment as "production" | "staging", blobPath: blob, deployedAt: f.deployedAt, validationOwnerId: f.validationOwnerId, notes: f.notes }),
      `Deployment recorded for ${v?.label}. Complete the checklist to mark it live.`,
    );
    if (ok) onClose();
  };
  return (
    <Modal open={open} onClose={onClose} title="Record deployment" footer={<Footer onCancel={onClose} onSubmit={submit} label="Record deployment" />}>
      {candidates.length === 0 ? (
        <div className="text-[13px] text-ink-2">No undeployed versions. Register and evaluate a new version first.</div>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Version" required error={err.versionId}>
              <Select value={f.versionId} onChange={(x) => setF({ ...f, versionId: x })} options={candidates.map((c) => ({ value: c.id, label: c.label }))} />
            </Field>
            <Field label="Environment" required>
              <Select value={f.environment} onChange={(x) => setF({ ...f, environment: x })} options={[{ value: "production", label: "Production" }, { value: "staging", label: "Staging" }]} />
            </Field>
            <Field label="Deployed on" required><Input type="date" value={f.deployedAt} onChange={(e) => setF({ ...f, deployedAt: e.target.value })} /></Field>
            <Field label="Validation owner" required error={err.validationOwnerId}>
              <Select value={f.validationOwnerId} onChange={(x) => setF({ ...f, validationOwnerId: x })} options={validators} placeholder="Select…" />
            </Field>
          </div>
          {!hasEval && <div className="rounded-md bg-warn-soft px-3 py-2 text-[12px] text-warn">This version has no evaluation recorded yet.</div>}
          <Field label="Blob URL" required error={err.blob} hint="Where the weights were uploaded">
            <Input value={blob} onChange={(e) => setF({ ...f, blob: e.target.value })} className="font-mono text-[12px]" />
          </Field>
          <Field label="Notes"><Textarea value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
          <p className="text-[12px] text-ink-3">The previous production version is kept as the rollback target. Nothing is overwritten.</p>
        </div>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------
export function ImageBatchModal({ open, onClose, modelId, cycleId }: { open: boolean; onClose: () => void; modelId?: ID; cycleId?: ID }) {
  const { ix } = useStore();
  const a = useActions();
  const mutate = useMutate();
  const owners = useUserOptions();
  const [f, setF] = useState({
    modelId: modelId ?? "",
    cycleId: cycleId ?? "",
    purpose: "general" as CollectionPurpose,
    collectedFrom: addDays(TODAY, -7),
    collectedTo: TODAY,
    collected: "",
    annotated: "0",
    rejected: "0",
    annotationStatus: "not_started" as AnnotationStatus,
    ownerId: "",
    sourceLink: "",
    notes: "",
  });
  const [err, setErr] = useState<Errors>({});
  const m = ix.model.get(f.modelId);
  const cycles = f.modelId ? ix.modelCycles(f.modelId).filter((c) => c.status !== "completed" && c.status !== "cancelled") : [];
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    const c = Number(f.collected), an = Number(f.annotated), rj = Number(f.rejected);
    const e = clean({
      modelId: req(f.modelId),
      collected: isNum(f.collected, 1),
      annotated: isNum(f.annotated) || (an + rj > c ? "Annotated + rejected cannot exceed collected" : ""),
      rejected: isNum(f.rejected),
      ownerId: req(f.ownerId),
      collectedTo: f.collectedTo < f.collectedFrom ? "Before start date" : "",
      sourceLink: isUrl(f.sourceLink),
    });
    setErr(e);
    if (Object.keys(e).length || !m) return;
    const ok = await mutate(
      a.addImageBatch({ companyId: m.companyId, modelId: f.modelId, cycleId: f.cycleId || null, datasetVersionId: null, purpose: f.purpose, collectedFrom: f.collectedFrom, collectedTo: f.collectedTo, collected: c, annotated: an, rejected: rj, annotationStatus: f.annotationStatus, ownerId: f.ownerId, sourceLink: f.sourceLink, notes: f.notes }),
      `Logged ${c} images`,
    );
    if (ok) onClose();
  };
  return (
    <Modal open={open} onClose={onClose} wide title="Log image collection" footer={<Footer onCancel={onClose} onSubmit={submit} label="Save batch" />}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Model" required error={err.modelId}>
          <Select value={f.modelId} onChange={(x) => setF({ ...f, modelId: x, cycleId: "" })} options={ix.models.map((x) => ({ value: x.id, label: ix.modelLabel(x) }))} placeholder="Select…" />
        </Field>
        <Field label="Retraining cycle" hint="Link if collected for a cycle">
          <Select value={f.cycleId} onChange={(x) => setF({ ...f, cycleId: x })} options={cycles.map((c) => ({ value: c.id, label: `${c.code} — ${c.summary}` }))} placeholder="None" />
        </Field>
        <Field label="Purpose" required>
          <Select value={f.purpose} onChange={(x) => setF({ ...f, purpose: x as CollectionPurpose })} options={Object.entries(PURPOSE_LABEL).map(([value, label]) => ({ value, label }))} />
        </Field>
        <Field label="Collected from" required><Input type="date" value={f.collectedFrom} onChange={set("collectedFrom")} /></Field>
        <Field label="Collected to" required error={err.collectedTo}><Input type="date" value={f.collectedTo} onChange={set("collectedTo")} /></Field>
        <Field label="Annotation owner" required error={err.ownerId}><Select value={f.ownerId} onChange={(x) => setF({ ...f, ownerId: x })} options={owners} placeholder="Select…" /></Field>
        <Field label="Images collected" required error={err.collected}><Input type="number" value={f.collected} onChange={set("collected")} /></Field>
        <Field label="Images annotated" required error={err.annotated}><Input type="number" value={f.annotated} onChange={set("annotated")} /></Field>
        <Field label="Images rejected" required error={err.rejected}><Input type="number" value={f.rejected} onChange={set("rejected")} /></Field>
        <Field label="Annotation status" required>
          <Select value={f.annotationStatus} onChange={(x) => setF({ ...f, annotationStatus: x as AnnotationStatus })} options={Object.entries(ANNOTATION_LABEL).map(([value, label]) => ({ value, label }))} />
        </Field>
        <div className="sm:col-span-2"><Field label="Roboflow batch / source link" error={err.sourceLink}><Input value={f.sourceLink} onChange={set("sourceLink")} placeholder="https://app.roboflow.com/…" /></Field></div>
        <div className="sm:col-span-3"><Field label="Notes"><Textarea value={f.notes} onChange={set("notes")} /></Field></div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------
export function RaiseRequestModal({ open, onClose, modelId }: { open: boolean; onClose: () => void; modelId?: ID }) {
  const { ix, db } = useStore();
  const a = useActions();
  const mutate = useMutate();
  const [f, setF] = useState({
    modelId: modelId ?? "",
    title: "",
    reasons: [] as RetrainReason[],
    description: "",
    whereObserved: "",
    affectedSkuIds: [] as ID[],
    isRecurring: false,
    businessImpact: "",
    priority: "medium" as Priority,
    evidence: [{ label: "", url: "" }] as LinkT[],
  });
  const [skuQuery, setSkuQuery] = useState("");
  const [err, setErr] = useState<Errors>({});
  const m = ix.model.get(f.modelId);
  const skus = m ? db.skus.filter((s) => s.companyId === m.companyId) : [];
  const submit = async () => {
    const ev = f.evidence.filter((x) => x.url.trim());
    const e = clean({
      modelId: req(f.modelId),
      title: req(f.title),
      reasons: req(f.reasons),
      description: req(f.description),
      whereObserved: req(f.whereObserved),
      evidence: ev.some((x) => isUrl(x.url)) ? "Links must start with http(s)://" : "",
    });
    setErr(e);
    if (Object.keys(e).length) return;
    const ok = await mutate(
      a.raiseRequest({ modelId: f.modelId, title: f.title.trim(), reasons: f.reasons, description: f.description, whereObserved: f.whereObserved, affectedSkuIds: f.affectedSkuIds, isRecurring: f.isRecurring, businessImpact: f.businessImpact, priority: f.priority, evidence: ev.map((x) => ({ label: x.label || "Evidence", url: x.url.trim() })) }),
      "Request raised. The CV team will review it.",
    );
    if (ok) onClose();
  };
  return (
    <Modal open={open} onClose={onClose} wide title="Request retraining" footer={<Footer onCancel={onClose} onSubmit={submit} label="Submit request" />}>
      <div className="space-y-3">
        <p className="text-[12px] text-ink-2">Describe what you saw in production. An admin reviews every request; if it is valid it becomes part of a retraining cycle and you will be notified.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Model" required error={err.modelId}>
            <Select value={f.modelId} onChange={(x) => setF({ ...f, modelId: x, affectedSkuIds: [] })} options={ix.models.map((x) => ({ value: x.id, label: ix.modelLabel(x) }))} placeholder="Select…" />
          </Field>
          <Field label="Priority" required>
            <Select value={f.priority} onChange={(x) => setF({ ...f, priority: x as Priority })} options={Object.entries(PRIORITY_LABEL).map(([value, label]) => ({ value, label }))} />
          </Field>
        </div>
        <Field label="Short title" required error={err.title}><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. New 1L bottle not detected" /></Field>
        <Field label="Reason(s)" required error={err.reasons}>
          <MultiToggle options={REASONS.map((r) => ({ value: r, label: REASON_LABEL[r] }))} value={f.reasons} onChange={(reasons) => setF({ ...f, reasons })} />
        </Field>
        <Field label="What did you observe?" required error={err.description}><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Where was it observed?" required error={err.whereObserved} hint="Outlets, region, route, client"><Input value={f.whereObserved} onChange={(e) => setF({ ...f, whereObserved: e.target.value })} /></Field>
          <Field label="Business impact"><Input value={f.businessImpact} onChange={(e) => setF({ ...f, businessImpact: e.target.value })} /></Field>
        </div>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={f.isRecurring} onChange={(e) => setF({ ...f, isRecurring: e.target.checked })} /> This issue has happened before
        </label>
        {m && m.type === "sku" && (
          <Field label={`Affected SKUs (${f.affectedSkuIds.length} selected)`}>
            <Input value={skuQuery} onChange={(e) => setSkuQuery(e.target.value)} placeholder="Filter SKUs…" className="mb-2" />
            <div className="max-h-32 overflow-y-auto rounded-md border border-line p-2">
              {skus.filter((s) => !skuQuery || s.className.includes(skuQuery.toLowerCase()) || s.displayName.toLowerCase().includes(skuQuery.toLowerCase())).slice(0, 60).map((s) => (
                <label key={s.id} className="flex items-center gap-2 py-0.5 text-[12px]">
                  <input
                    type="checkbox"
                    checked={f.affectedSkuIds.includes(s.id)}
                    onChange={(e) => setF({ ...f, affectedSkuIds: e.target.checked ? [...f.affectedSkuIds, s.id] : f.affectedSkuIds.filter((x) => x !== s.id) })}
                  />
                  <span className="font-mono">{s.className}</span>
                </label>
              ))}
            </div>
          </Field>
        )}
        <Field label="Evidence links" error={err.evidence} hint="Links to photos, screenshots or reports (Drive, SharePoint…)">
          <div className="space-y-2">
            {f.evidence.map((l, i) => (
              <div key={i} className="flex gap-2">
                <Input value={l.label} placeholder="Label" className="w-40" onChange={(e) => setF({ ...f, evidence: f.evidence.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
                <Input value={l.url} placeholder="https://…" onChange={(e) => setF({ ...f, evidence: f.evidence.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })} />
                <Button variant="ghost" size="sm" onClick={() => setF({ ...f, evidence: f.evidence.filter((_, j) => j !== i) })} aria-label="Remove link"><Trash2 size={13} /></Button>
              </div>
            ))}
            <Button size="sm" variant="ghost" onClick={() => setF({ ...f, evidence: [...f.evidence, { label: "", url: "" }] })}><Plus size={13} /> Add link</Button>
          </div>
        </Field>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------
export function ProposeCycleModal({ open, onClose, modelId, requestIds = [] }: { open: boolean; onClose: () => void; modelId?: ID; requestIds?: ID[] }) {
  const { ix, db } = useStore();
  const a = useActions();
  const mutate = useMutate();
  const engineers = useUserOptions(ENGINEER_ROLES);
  const preReqs = db.requests.filter((r) => requestIds.includes(r.id));
  const [f, setF] = useState({
    modelId: modelId ?? preReqs[0]?.modelId ?? "",
    summary: preReqs[0]?.title ?? "",
    reasons: [...new Set(preReqs.flatMap((r) => r.reasons))] as RetrainReason[],
    priority: (preReqs[0]?.priority ?? "medium") as Priority,
    assignedEngineerId: "",
    imagesRequired: "",
    requestIds,
    effort: Object.fromEntries(EFFORT_STAGES.map((s) => [s, s === "training" || s === "evaluation" || s === "deployment" ? "1" : "5"])) as Record<string, string>,
  });
  const [err, setErr] = useState<Errors>({});
  const linkable = db.requests.filter((r) => r.modelId === f.modelId && (r.status === "open" || r.status === "accepted"));
  const submit = async () => {
    const e = clean({
      modelId: req(f.modelId),
      summary: req(f.summary),
      reasons: req(f.reasons),
      assignedEngineerId: req(f.assignedEngineerId),
      imagesRequired: isNum(f.imagesRequired),
      effort: EFFORT_STAGES.some((s) => isNum(f.effort[s], 0, 365)) ? "Enter days for each stage" : "",
    });
    setErr(e);
    if (Object.keys(e).length) return;
    const ok = await mutate(
      a.proposeCycle(
        { modelId: f.modelId, summary: f.summary, reasons: f.reasons, priority: f.priority, assignedEngineerId: f.assignedEngineerId, imagesRequired: Number(f.imagesRequired), effort: EFFORT_STAGES.map((s) => ({ stage: s, estimatedDays: Number(f.effort[s]), actualDays: null })) },
        f.requestIds,
      ),
      "Retraining proposed. A Super Admin needs to approve it.",
    );
    if (ok) onClose();
  };
  return (
    <Modal open={open} onClose={onClose} wide title="Propose retraining cycle" footer={<Footer onCancel={onClose} onSubmit={submit} label="Propose for approval" />}>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Model" required error={err.modelId}>
            <Select value={f.modelId} onChange={(x) => setF({ ...f, modelId: x, requestIds: [] })} options={ix.models.map((x) => ({ value: x.id, label: ix.modelLabel(x) }))} placeholder="Select…" />
          </Field>
          <Field label="Assigned engineer" required error={err.assignedEngineerId}>
            <Select value={f.assignedEngineerId} onChange={(x) => setF({ ...f, assignedEngineerId: x })} options={engineers} placeholder="Select…" />
          </Field>
          <Field label="Priority" required>
            <Select value={f.priority} onChange={(x) => setF({ ...f, priority: x as Priority })} options={Object.entries(PRIORITY_LABEL).map(([value, label]) => ({ value, label }))} />
          </Field>
        </div>
        <Field label="Summary (what and why)" required error={err.summary}><Input value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} /></Field>
        <Field label="Reason(s)" required error={err.reasons}>
          <MultiToggle options={REASONS.map((r) => ({ value: r, label: REASON_LABEL[r] }))} value={f.reasons} onChange={(reasons) => setF({ ...f, reasons })} />
        </Field>
        {linkable.length > 0 && (
          <Field label="Requests this cycle resolves">
            <div className="space-y-1 rounded-md border border-line p-2">
              {linkable.map((r) => (
                <label key={r.id} className="flex items-center gap-2 text-[12px]">
                  <input type="checkbox" checked={f.requestIds.includes(r.id)} onChange={(e) => setF({ ...f, requestIds: e.target.checked ? [...f.requestIds, r.id] : f.requestIds.filter((x) => x !== r.id) })} />
                  <span className="font-mono text-ink-3">{r.code}</span> {r.title}
                </label>
              ))}
            </div>
          </Field>
        )}
        <div className="grid gap-3 sm:grid-cols-6">
          <Field label="Images needed" required error={err.imagesRequired}><Input type="number" value={f.imagesRequired} onChange={(e) => setF({ ...f, imagesRequired: e.target.value })} /></Field>
          {EFFORT_STAGES.map((s) => (
            <Field key={s} label={`${EFFORT_STAGE_LABEL[s]} (days)`}>
              <Input type="number" value={f.effort[s]} onChange={(e) => setF({ ...f, effort: { ...f.effort, [s]: e.target.value } })} />
            </Field>
          ))}
        </div>
        {err.effort && <div className="text-[11px] text-bad">{err.effort}</div>}
      </div>
    </Modal>
  );
}
