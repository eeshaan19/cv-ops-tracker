"use client";

import { Badge, type Tone } from "./ui";
import {
  ANNOTATION_LABEL,
  COVERAGE_LABEL,
  CYCLE_STATUS_LABEL,
  DEPLOYMENT_STATUS_LABEL,
  MODEL_STATUS_LABEL,
  PRIORITY_LABEL,
  REQUEST_STATUS_LABEL,
  VERSION_STATUS_LABEL,
} from "@/lib/constants";
import type {
  AnnotationStatus,
  CoverageStatus,
  CycleStatus,
  DeploymentStatus,
  ModelStatus,
  Priority,
  RequestStatus,
  VersionStatus,
} from "@/lib/types";

const M = <K extends string>(m: Record<K, Tone>) => m;

const modelTone = M<ModelStatus>({ development: "violet", testing: "info", live: "good", retired: "neutral" });
const versionTone = M<VersionStatus>({ training: "violet", trained: "warn", evaluated: "info", approved: "info", deployed: "good", superseded: "neutral", rolled_back: "bad", rejected: "bad" });
const cycleTone = M<CycleStatus>({ proposed: "warn", approved: "info", data_collection: "violet", annotation: "violet", training: "violet", evaluation: "info", deployment: "info", completed: "good", cancelled: "neutral" });
const reqTone = M<RequestStatus>({ open: "warn", accepted: "info", rejected: "neutral", merged: "good" });
const depTone = M<DeploymentStatus>({ planned: "neutral", in_progress: "warn", validated: "info", live: "good", superseded: "neutral", rolled_back: "bad", failed: "bad" });
const covTone = M<CoverageStatus>({ planned: "neutral", data_collection: "violet", annotation: "violet", training: "violet", testing: "info", deployed: "info", live: "good", on_hold: "warn" });
const annTone = M<AnnotationStatus>({ not_started: "neutral", in_progress: "violet", review: "info", done: "good" });
const prioTone = M<Priority>({ low: "neutral", medium: "info", high: "warn", critical: "bad" });

export const ModelStatusBadge = ({ s }: { s: ModelStatus }) => <Badge tone={modelTone[s]}>{MODEL_STATUS_LABEL[s]}</Badge>;
export const VersionStatusBadge = ({ s }: { s: VersionStatus }) => <Badge tone={versionTone[s]}>{VERSION_STATUS_LABEL[s]}</Badge>;
export const CycleStatusBadge = ({ s }: { s: CycleStatus }) => <Badge tone={cycleTone[s]}>{CYCLE_STATUS_LABEL[s]}</Badge>;
export const RequestStatusBadge = ({ s }: { s: RequestStatus }) => <Badge tone={reqTone[s]}>{REQUEST_STATUS_LABEL[s]}</Badge>;
export const DeploymentStatusBadge = ({ s }: { s: DeploymentStatus }) => <Badge tone={depTone[s]}>{DEPLOYMENT_STATUS_LABEL[s]}</Badge>;
export const CoverageBadge = ({ s }: { s: CoverageStatus }) => <Badge tone={covTone[s]}>{COVERAGE_LABEL[s]}</Badge>;
export const AnnotationBadge = ({ s }: { s: AnnotationStatus }) => <Badge tone={annTone[s]}>{ANNOTATION_LABEL[s]}</Badge>;
export const PriorityBadge = ({ p }: { p: Priority }) => <Badge tone={prioTone[p]} dot={false}>{PRIORITY_LABEL[p]}</Badge>;

export function DeltaText({ d, likeForLike = true }: { d: number; likeForLike?: boolean }) {
  const pts = d * 100;
  const cls = !likeForLike ? "text-ink-3" : pts > 0.05 ? "text-good" : pts < -0.05 ? "text-bad" : "text-ink-2";
  return (
    <span className={`tnum text-[12px] font-medium ${cls}`} title={likeForLike ? "Same test set as previous version" : "Different test set — not a like-for-like comparison"}>
      {pts >= 0 ? "▲" : "▼"} {Math.abs(pts).toFixed(1)} pts{!likeForLike && " *"}
    </span>
  );
}
