// Domain types. These mirror the database tables (src/server/schema.ts).

export type ID = string;

export type Role = "super_admin" | "admin" | "manager" | "viewer";

export interface User {
  id: ID;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
  createdVia: "self" | "invited" | "seed";
  lastLoginAt: string | null;
}

export type CompanyStatus = "active" | "onboarding" | "paused";
export interface Company {
  id: ID;
  code: string; // the client's companyid
  name: string;
  status: CompanyStatus;
  onboardedAt: string;
  ownerId: ID;
  archived?: boolean;
}

export type ModelType = "sku" | "competition" | "object" | "asset" | "rack";
export type ModelStatus = "development" | "testing" | "live" | "retired";
export interface Model {
  id: ID;
  companyId: ID;
  type: ModelType;
  name: string;
  framework: string; // YOLOv8 / YOLO11 ...
  purpose: string;
  status: ModelStatus;
  ownerId: ID;
  createdAt: string;
  archived?: boolean;
}

export type VersionStatus =
  | "training"
  | "trained"
  | "evaluated"
  | "approved"
  | "deployed"
  | "superseded"
  | "rolled_back"
  | "rejected";
export interface ModelVersion {
  id: ID;
  modelId: ID;
  label: string; // v1, v2, v2.1
  parentId: ID | null;
  cycleId: ID | null; // null = initial training
  datasetVersionId: ID | null;
  status: VersionStatus;
  weightsBlobPath: string;
  weightsSha256: string;
  classNames: string[]; // from data.yaml `names:` in index order
  createdAt: string;
  createdBy: ID;
  notes: string;
}

export type CoverageStatus =
  | "planned"
  | "data_collection"
  | "annotation"
  | "training"
  | "testing"
  | "deployed"
  | "live"
  | "on_hold";
export interface Sku {
  id: ID;
  companyId: ID;
  className: string; // raw YOLO class name, unique per company
  displayName: string;
  category: string;
  coverageStatus: CoverageStatus;
  firstVersionId: ID | null;
}

export interface TrainingRun {
  id: ID;
  versionId: ID;
  startedAt: string;
  finishedAt: string | null;
  baseWeights: string;
  epochs: number;
  imgsz: number;
  batch: number;
  hardware: string;
  gpuHours: number;
  experimentRef: string;
  trainedBy: ID;
}

export interface Dataset {
  id: ID;
  modelId: ID;
  name: string;
  roboflowUrl: string;
}
export interface DatasetVersion {
  id: ID;
  datasetId: ID;
  label: string;
  roboflowVersion: number;
  trainImages: number;
  valImages: number;
  testImages: number;
  classCount: number;
  createdAt: string;
}

export type CollectionPurpose =
  | "initial"
  | "accuracy"
  | "orientation"
  | "lighting"
  | "new_sku"
  | "packaging"
  | "false_positive"
  | "false_negative"
  | "general";
export type AnnotationStatus = "not_started" | "in_progress" | "review" | "done";
export interface ImageBatch {
  id: ID;
  companyId: ID;
  modelId: ID;
  cycleId: ID | null;
  datasetVersionId: ID | null;
  purpose: CollectionPurpose;
  collectedFrom: string;
  collectedTo: string;
  collected: number;
  annotated: number;
  rejected: number;
  annotationStatus: AnnotationStatus;
  ownerId: ID;
  sourceLink: string;
  notes: string;
}

export interface Evaluation {
  id: ID;
  versionId: ID;
  evaluatedAt: string;
  evalSetLabel: string;
  evalSetRef: string;
  evalImages: number;
  sameSetAsParent: boolean; // drives the like-for-like comparison flag
  map50: number;
  map5095: number;
  precision: number;
  recall: number;
  f1: number;
  customAccuracy: number | null;
  customAccuracyDef: string;
  reportLink: string;
  evaluatedBy: ID;
}
export interface EvalSkuMetric {
  evaluationId: ID;
  skuId: ID;
  precision: number;
  recall: number;
  map50: number;
  instances: number;
}

export type ChecklistKey =
  | "artifact_verified"
  | "version_confirmed"
  | "config_verified"
  | "deployment_completed"
  | "sanity_checks"
  | "sample_inference"
  | "field_validation"
  | "production_confirmed";
export interface ChecklistItem {
  done: boolean;
  by: ID | null;
  at: string | null;
}
export type DeploymentStatus =
  | "planned"
  | "in_progress"
  | "validated"
  | "live"
  | "superseded"
  | "rolled_back"
  | "failed";
export interface Deployment {
  id: ID;
  versionId: ID;
  environment: "production" | "staging";
  blobPath: string;
  deployedAt: string;
  deployedBy: ID;
  validationOwnerId: ID;
  status: DeploymentStatus;
  rollbackTargetVersionId: ID | null;
  rolledBackAt: string | null;
  rollbackReason: string;
  notes: string;
  checklist: Record<ChecklistKey, ChecklistItem>;
}

export type RetrainReason =
  | "accuracy_degradation"
  | "false_positive"
  | "false_negative"
  | "camera_orientation"
  | "incorrect_capture"
  | "image_quality"
  | "new_sku"
  | "packaging_change"
  | "new_category"
  | "new_outlet_expansion"
  | "general_improvement"
  | "production_feedback"
  | "dataset_imbalance"
  | "other";
export type Priority = "low" | "medium" | "high" | "critical";

export interface Link {
  label: string;
  url: string;
}

export type RequestStatus = "open" | "accepted" | "rejected" | "merged";
export interface RetrainingRequest {
  id: ID;
  code: string;
  modelId: ID;
  title: string;
  raisedBy: ID;
  raisedAt: string;
  reasons: RetrainReason[];
  description: string;
  whereObserved: string;
  affectedSkuIds: ID[];
  isRecurring: boolean;
  businessImpact: string;
  priority: Priority;
  status: RequestStatus;
  triagedBy: ID | null;
  triagedAt: string | null;
  triageNote: string;
  cycleId: ID | null;
  evidence: Link[];
}

export type CycleStatus =
  | "proposed"
  | "approved"
  | "data_collection"
  | "annotation"
  | "training"
  | "evaluation"
  | "deployment"
  | "completed"
  | "cancelled";
export type EffortStage =
  | "data_collection"
  | "annotation"
  | "training"
  | "evaluation"
  | "deployment";
export interface EffortLine {
  stage: EffortStage;
  estimatedDays: number;
  actualDays: number | null;
}
export interface RetrainingCycle {
  id: ID;
  code: string;
  modelId: ID;
  fromVersionId: ID;
  toVersionId: ID | null;
  reasons: RetrainReason[];
  summary: string;
  status: CycleStatus;
  priority: Priority;
  proposedBy: ID;
  proposedAt: string;
  approvedBy: ID | null;
  approvedAt: string | null;
  assignedEngineerId: ID;
  imagesRequired: number;
  expectedCompletion: string;
  actualCompletion: string | null;
  issueResolved: "yes" | "partial" | "no" | null;
  outcomeNotes: string;
  effort: EffortLine[];
}

export interface Comment {
  id: ID;
  entity: "request" | "cycle" | "model";
  entityId: ID;
  authorId: ID;
  body: string;
  at: string;
}

export interface AuditEntry {
  id: ID;
  at: string;
  actorId: ID;
  action: "create" | "update" | "archive" | "approve" | "triage" | "rollback";
  entity: string;
  entityId: ID;
  summary: string;
}

export interface DB {
  users: User[];
  companies: Company[];
  models: Model[];
  versions: ModelVersion[];
  skus: Sku[];
  trainingRuns: TrainingRun[];
  datasets: Dataset[];
  datasetVersions: DatasetVersion[];
  imageBatches: ImageBatch[];
  evaluations: Evaluation[];
  evalSkuMetrics: EvalSkuMetric[];
  deployments: Deployment[];
  requests: RetrainingRequest[];
  cycles: RetrainingCycle[];
  comments: Comment[];
  audit: AuditEntry[];
}
