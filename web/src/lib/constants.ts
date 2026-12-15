import type {
  AnnotationStatus,
  ChecklistKey,
  CollectionPurpose,
  CoverageStatus,
  CycleStatus,
  DeploymentStatus,
  EffortStage,
  ModelStatus,
  ModelType,
  Priority,
  RequestStatus,
  RetrainReason,
  Role,
  VersionStatus,
} from "./types";

// The "as of" date for the sample dataset. Fixed so renders are deterministic.
// Today in India time; all "days ago" and month math uses it.
/** Calendar date in India (the team’s time zone), YYYY-MM-DD. */
export function todayIST(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
/** Date when this module loaded. Server code that may run for days should call todayIST(). */
export const TODAY = todayIST();

export const ROLE_LABEL: Record<Role, string> = {
  super_admin: "Super Admin",
  admin: "Admin",
  manager: "Manager",
  viewer: "Viewer",
};

export const MODEL_TYPE_LABEL: Record<ModelType, string> = {
  sku: "SKU detection",
  competition: "Competition",
  object: "Object",
  asset: "Asset",
  rack: "Rack",
};

export const MODEL_STATUS_LABEL: Record<ModelStatus, string> = {
  development: "Development",
  testing: "Testing",
  live: "Live",
  retired: "Retired",
};

export const VERSION_STATUS_LABEL: Record<VersionStatus, string> = {
  training: "Training",
  trained: "Trained, not evaluated",
  evaluated: "Evaluated",
  approved: "Approved",
  deployed: "Live",
  superseded: "Superseded",
  rolled_back: "Rolled back",
  rejected: "Rejected",
};

export const REASON_LABEL: Record<RetrainReason, string> = {
  accuracy_degradation: "Accuracy degradation",
  false_positive: "False positives",
  false_negative: "False negatives",
  camera_orientation: "Camera orientation change",
  incorrect_capture: "Incorrect image capture",
  image_quality: "Image quality / lighting",
  new_sku: "New SKU addition",
  packaging_change: "SKU packaging change",
  new_category: "New product category",
  new_outlet_expansion: "New outlet expansion",
  general_improvement: "General improvement",
  production_feedback: "Production feedback",
  dataset_imbalance: "Dataset imbalance",
  other: "Other",
};
export const REASONS = Object.keys(REASON_LABEL) as RetrainReason[];

export const PURPOSE_LABEL: Record<CollectionPurpose, string> = {
  initial: "Initial training",
  accuracy: "Accuracy improvement",
  orientation: "Orientation correction",
  lighting: "Lighting / environment",
  new_sku: "New SKU",
  packaging: "Packaging change",
  false_positive: "False-positive correction",
  false_negative: "False-negative correction",
  general: "General retraining",
};

export const ANNOTATION_LABEL: Record<AnnotationStatus, string> = {
  not_started: "Not started",
  in_progress: "In progress",
  review: "In review",
  done: "Done",
};

export const COVERAGE_LABEL: Record<CoverageStatus, string> = {
  planned: "Planned",
  data_collection: "Data collection",
  annotation: "Annotation",
  training: "Training",
  testing: "Testing",
  deployed: "Deployed",
  live: "Live",
  on_hold: "On hold",
};

export const CYCLE_STATUS_LABEL: Record<CycleStatus, string> = {
  proposed: "Awaiting approval",
  approved: "Approved",
  data_collection: "Data collection",
  annotation: "Annotation",
  training: "Training",
  evaluation: "Evaluation",
  deployment: "Deployment",
  completed: "Completed",
  cancelled: "Cancelled",
};
export const CYCLE_FLOW: CycleStatus[] = [
  "proposed",
  "approved",
  "data_collection",
  "annotation",
  "training",
  "evaluation",
  "deployment",
  "completed",
];

export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  open: "Open",
  accepted: "Accepted",
  rejected: "Rejected",
  merged: "Merged into cycle",
};

export const DEPLOYMENT_STATUS_LABEL: Record<DeploymentStatus, string> = {
  planned: "Planned",
  in_progress: "In progress",
  validated: "Validated",
  live: "Live",
  superseded: "Superseded",
  rolled_back: "Rolled back",
  failed: "Failed",
};

export const PRIORITY_LABEL: Record<Priority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  critical: "Critical",
};

export const EFFORT_STAGE_LABEL: Record<EffortStage, string> = {
  data_collection: "Data collection",
  annotation: "Annotation",
  training: "Training",
  evaluation: "Evaluation",
  deployment: "Deployment",
};
export const EFFORT_STAGES = Object.keys(EFFORT_STAGE_LABEL) as EffortStage[];

export const CHECKLIST_LABEL: Record<ChecklistKey, string> = {
  artifact_verified: "Model artifact verified",
  version_confirmed: "Correct model version confirmed",
  config_verified: "Configuration verified",
  deployment_completed: "Deployment completed",
  sanity_checks: "Initial sanity checks completed",
  sample_inference: "Sample inference validated",
  field_validation: "Field / outlet-level validation completed",
  production_confirmed: "Production status confirmed",
};
export const CHECKLIST_KEYS = Object.keys(CHECKLIST_LABEL) as ChecklistKey[];

// Attention rules
export const RULES = {
  staleEvalDays: 60,
  map50DropPts: 3,
  untriagedRequestDays: 14,
  checklistOpenDays: 7,
};

// Chart palette: validated categorical palette, fixed order. Dark steps are the same hues tuned for the dark surface.
export const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
export const SERIES_DARK = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
