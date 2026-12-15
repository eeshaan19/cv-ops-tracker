// SAMPLE DATA — fictional companies, people and numbers for UI development only.
// Generated deterministically from a fixed seed so every reload looks the same.
// Every record is built the same way the real app will write it (versions, runs,
// evaluations, deployments, cycles), so derived dashboards stay consistent.

import { CHECKLIST_KEYS, TODAY } from "./constants";
import { addDays, daysBetween } from "./dates";
import type {
  ChecklistItem,
  ChecklistKey,
  CollectionPurpose,
  Company,
  CycleStatus,
  DB,
  Deployment,
  EffortLine,
  ImageBatch,
  Model,
  ModelType,
  ModelVersion,
  Priority,
  RetrainReason,
  RetrainingCycle,
  RetrainingRequest,
  Sku,
  User,
} from "./types";

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface CyclePlan {
  gap: number; // days after previous deployment that the cycle is proposed
  reasons: RetrainReason[];
  addSkus?: number;
  sameSet?: boolean;
  delta?: number; // mAP50 change vs parent
  status?: CycleStatus; // default completed
  rollback?: boolean;
  checklistIncomplete?: boolean;
  priority?: Priority;
  summary: string;
}
interface ModelPlan {
  type: ModelType;
  name: string;
  framework: string;
  purpose: string;
  start: string;
  classes: number;
  map50: number;
  owner: string;
  status?: "development" | "testing";
  noScale?: boolean; // keep gaps as written (used to create a stale model)
  cycles: CyclePlan[];
}
interface CompanyPlan {
  code: string;
  name: string;
  prefix: string;
  onboarded: string;
  status: Company["status"];
  owner: string;
  products: [string, string][];
  sizes: string[];
  models: ModelPlan[];
}

const USERS: User[] = [
  ["u1", "Aarav Mehta", "super_admin"],
  ["u2", "Priya Nair", "super_admin"],
  ["u3", "Rohan Verma", "admin"],
  ["u4", "Sneha Iyer", "admin"],
  ["u5", "Karan Gupta", "admin"],
  ["u6", "Vikram Rao", "manager"],
  ["u7", "Anita Desai", "manager"],
  ["u8", "Meera Joshi", "viewer"],
  ["u9", "Arjun Singh", "viewer"],
  ["u10", "Divya Pillai", "viewer"],
  ["u11", "Farhan Ali", "viewer"],
].map(([id, name, role], i) => ({
  id,
  name,
  email: `${name.toLowerCase().replace(" ", ".")}@fieldassist.com`,
  role: role as User["role"],
  isActive: id !== "u11",
  createdVia: i < 2 ? "seed" : role === "viewer" ? "self" : "invited",
  lastLoginAt: addDays(TODAY, -((i * 3) % 17)),
}));

const ENGINEERS = ["u1", "u2", "u3", "u4", "u5"];
const REQUESTERS = ["u6", "u7", "u8", "u9", "u10", "u3", "u4"];

const PLANS: CompanyPlan[] = [
  {
    code: "1021",
    name: "Northwind Beverages",
    prefix: "nw",
    onboarded: "2025-02-10",
    status: "active",
    owner: "u3",
    products: [
      ["cola", "Carbonated"], ["cola_zero", "Carbonated"], ["lemon_soda", "Carbonated"],
      ["orange_fizz", "Carbonated"], ["iced_tea_peach", "Tea"], ["iced_tea_lemon", "Tea"],
      ["mango_nectar", "Juice"], ["apple_juice", "Juice"], ["energy_boost", "Energy"],
      ["sparkling_water", "Water"], ["still_water", "Water"], ["tonic", "Mixers"],
    ],
    sizes: ["250ml_can", "330ml_can", "500ml_pet", "1l_pet", "1_5l_pet"],
    models: [
      {
        type: "sku", name: "Northwind SKU detector", framework: "YOLOv8m",
        purpose: "Detect and count Northwind SKUs on shelves and in coolers from retail audit photos",
        start: "2025-02-15", classes: 24, map50: 0.81, owner: "u3",
        cycles: [
          { gap: 70, reasons: ["false_negative", "image_quality"], sameSet: true, delta: 0.035, summary: "Missed detections on low-light cooler shots" },
          { gap: 60, reasons: ["new_sku", "packaging_change"], addSkus: 6, sameSet: false, delta: 0.012, summary: "Summer range launch + new cola can design" },
          { gap: 55, reasons: ["camera_orientation", "incorrect_capture"], sameSet: true, delta: 0.028, summary: "Landscape / tilted captures from new field app build" },
          { gap: 50, reasons: ["new_sku"], addSkus: 4, sameSet: false, delta: -0.021, rollback: true, summary: "Energy range extension", priority: "high" },
          { gap: 12, reasons: ["new_sku", "dataset_imbalance"], sameSet: true, delta: 0.039, summary: "Re-attempt energy range with balanced data" },
          { gap: 45, reasons: ["camera_orientation", "production_feedback"], status: "annotation", summary: "Top-down cooler shots misread at new chain stores", priority: "high" },
        ],
      },
      {
        type: "competition", name: "Northwind competition detector", framework: "YOLOv8s",
        purpose: "Detect competitor beverage brands for share-of-shelf",
        start: "2025-05-01", classes: 14, map50: 0.74, owner: "u4", noScale: true,
        cycles: [
          { gap: 110, reasons: ["general_improvement"], sameSet: true, delta: 0.04, summary: "Scheduled improvement with 3 months of field images" },
        ],
      },
    ],
  },
  {
    code: "1034",
    name: "Lumen Foods",
    prefix: "lm",
    onboarded: "2025-04-02",
    status: "active",
    owner: "u4",
    products: [
      ["noodles_masala", "Noodles"], ["noodles_chicken", "Noodles"], ["pasta_penne", "Pasta"],
      ["pasta_fusilli", "Pasta"], ["ketchup", "Sauces"], ["mayo", "Sauces"], ["oats", "Breakfast"],
      ["cornflakes", "Breakfast"], ["biscuits_marie", "Biscuits"], ["cookies_choco", "Biscuits"],
      ["soup_tomato", "Soups"], ["soup_sweetcorn", "Soups"],
    ],
    sizes: ["70g", "140g", "250g", "500g", "1kg"],
    models: [
      {
        type: "sku", name: "Lumen SKU detector", framework: "YOLO11m",
        purpose: "Detect Lumen packaged-food SKUs on general-trade shelves",
        start: "2025-04-10", classes: 30, map50: 0.79, owner: "u4",
        cycles: [
          { gap: 65, reasons: ["false_positive"], sameSet: true, delta: 0.03, summary: "Noodle variants confused with each other" },
          { gap: 80, reasons: ["new_category", "new_sku"], addSkus: 8, sameSet: false, delta: 0.01, summary: "Soups category added" },
          { gap: 70, reasons: ["accuracy_degradation", "image_quality"], sameSet: true, delta: 0.025, summary: "Accuracy drop after monsoon (glare, wet shelves)" },
          { gap: 50, reasons: ["camera_orientation", "production_feedback"], status: "proposed", summary: "Field team reports vertical-shelf photos cut off top rows", priority: "medium" },
        ],
      },
      {
        type: "rack", name: "Lumen rack & gap detector", framework: "YOLO11s",
        purpose: "Detect shelves, empty gaps and price tags for planogram compliance",
        start: "2025-07-01", classes: 6, map50: 0.86, owner: "u5",
        cycles: [
          { gap: 90, reasons: ["camera_orientation"], sameSet: true, delta: 0.02, summary: "Wide-angle photos from new phones" },
          { gap: 60, reasons: ["general_improvement", "dataset_imbalance"], status: "training", summary: "Rebalance gap class (under-represented)" },
        ],
      },
    ],
  },
  {
    code: "1047",
    name: "Crestline Dairy",
    prefix: "cd",
    onboarded: "2025-06-15",
    status: "active",
    owner: "u5",
    products: [
      ["milk_toned", "Milk"], ["milk_full_cream", "Milk"], ["curd", "Curd"], ["buttermilk", "Beverages"],
      ["lassi_sweet", "Beverages"], ["paneer", "Paneer"], ["butter", "Butter"], ["cheese_slices", "Cheese"],
      ["flavoured_milk_choco", "Beverages"],
    ],
    sizes: ["200ml", "500ml", "1l", "200g", "400g"],
    models: [
      {
        type: "sku", name: "Crestline SKU detector", framework: "YOLO11m",
        purpose: "Detect Crestline dairy SKUs in visi-coolers",
        start: "2025-06-20", classes: 18, map50: 0.83, owner: "u5",
        cycles: [
          { gap: 60, reasons: ["packaging_change"], sameSet: true, delta: 0.015, summary: "Pouch redesign for toned milk" },
          { gap: 70, reasons: ["camera_orientation", "incorrect_capture"], sameSet: true, delta: 0.03, summary: "Photos taken through closed cooler doors" },
          { gap: 60, reasons: ["new_sku"], addSkus: 5, sameSet: false, delta: 0.005, summary: "Flavoured milk range" },
          { gap: 40, reasons: ["false_negative"], status: "evaluation", summary: "Small 200ml packs missed at back of cooler", priority: "medium" },
        ],
      },
    ],
  },
  {
    code: "1052",
    name: "Ridgeway Snacks",
    prefix: "rw",
    onboarded: "2025-08-20",
    status: "active",
    owner: "u3",
    products: [
      ["chips_salted", "Chips"], ["chips_masala", "Chips"], ["chips_cream_onion", "Chips"],
      ["nachos_cheese", "Nachos"], ["peanuts_coated", "Nuts"], ["bhujia", "Namkeen"],
      ["popcorn_butter", "Popcorn"], ["puffs_tomato", "Puffs"],
    ],
    sizes: ["30g", "52g", "90g", "150g"],
    models: [
      {
        type: "sku", name: "Ridgeway SKU detector", framework: "YOLOv8m",
        purpose: "Detect Ridgeway snack packs on strips and shelves",
        start: "2025-08-25", classes: 22, map50: 0.8, owner: "u3",
        cycles: [
          { gap: 60, reasons: ["incorrect_capture"], sameSet: true, delta: 0.02, summary: "Blurry hanging-strip photos" },
          { gap: 75, reasons: ["new_outlet_expansion", "image_quality"], sameSet: true, delta: 0.018, summary: "Expansion to modern-trade stores (different lighting)" },
          { gap: 55, reasons: ["new_sku"], addSkus: 3, sameSet: false, delta: 0.006, checklistIncomplete: true, summary: "Festive packs" },
        ],
      },
      {
        type: "asset", name: "Ridgeway cooler/asset detector", framework: "YOLOv8s",
        purpose: "Detect branded display racks and their placement",
        start: "2025-10-01", classes: 4, map50: 0.89, owner: "u5",
        cycles: [],
      },
    ],
  },
  {
    code: "1068",
    name: "Orchid Personal Care",
    prefix: "oc",
    onboarded: "2025-11-05",
    status: "active",
    owner: "u4",
    products: [
      ["shampoo_anti_dandruff", "Hair care"], ["shampoo_smooth", "Hair care"], ["conditioner", "Hair care"],
      ["soap_sandal", "Soaps"], ["soap_aloe", "Soaps"], ["facewash_neem", "Skin care"],
      ["body_lotion", "Skin care"], ["toothpaste_herbal", "Oral care"], ["deo_fresh", "Deodorants"],
    ],
    sizes: ["80ml", "180ml", "340ml", "75g", "125g"],
    models: [
      {
        type: "sku", name: "Orchid SKU detector", framework: "YOLO11m",
        purpose: "Detect Orchid personal-care SKUs on chemist and grocery shelves",
        start: "2025-11-10", classes: 26, map50: 0.78, owner: "u4",
        cycles: [
          { gap: 55, reasons: ["false_positive", "dataset_imbalance"], sameSet: true, delta: 0.04, summary: "Soap variants over-predicted" },
          { gap: 60, reasons: ["camera_orientation"], sameSet: true, delta: 0.022, summary: "Close-up photos of single shelf" },
          { gap: 70, reasons: ["new_sku"], status: "data_collection", summary: "Men's range launch (3 SKUs)", priority: "high" },
        ],
      },
    ],
  },
  {
    code: "1075",
    name: "Harbor Home Care",
    prefix: "hh",
    onboarded: "2026-09-01",
    status: "onboarding",
    owner: "u5",
    products: [
      ["detergent_powder", "Laundry"], ["detergent_liquid", "Laundry"], ["dishwash_bar", "Dishwash"],
      ["dishwash_gel", "Dishwash"], ["floor_cleaner", "Surface care"], ["toilet_cleaner", "Surface care"],
      ["glass_cleaner", "Surface care"],
    ],
    sizes: ["500ml", "1l", "500g", "1kg"],
    models: [
      {
        type: "sku", name: "Harbor SKU detector", framework: "YOLO11m",
        purpose: "Detect Harbor home-care SKUs (pilot)",
        start: "2026-09-05", classes: 16, map50: 0.72, owner: "u5", status: "testing",
        cycles: [],
      },
    ],
  },
];

const PURPOSE_FOR: Record<RetrainReason, CollectionPurpose> = {
  accuracy_degradation: "accuracy",
  false_positive: "false_positive",
  false_negative: "false_negative",
  camera_orientation: "orientation",
  incorrect_capture: "general",
  image_quality: "lighting",
  new_sku: "new_sku",
  packaging_change: "packaging",
  new_category: "new_sku",
  new_outlet_expansion: "general",
  general_improvement: "general",
  production_feedback: "accuracy",
  dataset_imbalance: "general",
  other: "general",
};

const WHERE = [
  "Kirana stores, Pune west beat",
  "Modern trade chain — 14 stores in Bengaluru",
  "Field audits from Mumbai suburban routes",
  "Distributor feedback, Delhi NCR",
  "Weekly QA sample review",
  "Hyderabad general trade",
];

export function buildSampleData(): DB {
  const r = mulberry32(20261214);
  const rand = (a: number, b: number) => a + (b - a) * r();
  const int = (a: number, b: number) => Math.floor(rand(a, b + 1));
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(r() * 16).toString(16)).join("");
  const round3 = (x: number) => Math.round(x * 1000) / 1000;

  const db: DB = {
    users: USERS,
    companies: [],
    models: [],
    versions: [],
    skus: [],
    trainingRuns: [],
    datasets: [],
    datasetVersions: [],
    imageBatches: [],
    evaluations: [],
    evalSkuMetrics: [],
    deployments: [],
    requests: [],
    cycles: [],
    comments: [],
    audit: [],
  };
  let seq = 0;
  const id = (p: string) => `${p}${++seq}`;
  let reqNo = 100;
  let cycNo = 40;

  const checklist = (date: string, by: string, incomplete = false) =>
    Object.fromEntries(
      CHECKLIST_KEYS.map((k, i) => {
        const done = !(incomplete && i >= 5);
        return [k, { done, by: done ? by : null, at: done ? addDays(date, i < 4 ? 0 : int(0, 2)) : null } as ChecklistItem];
      }),
    ) as Record<ChecklistKey, ChecklistItem>;

  for (const cp of PLANS) {
    const company: Company = {
      id: id("c"),
      code: cp.code,
      name: cp.name,
      status: cp.status,
      onboardedAt: cp.onboarded,
      ownerId: cp.owner,
    };
    db.companies.push(company);

    // Build a deterministic shuffled pool of possible SKU class names.
    const pool: { name: string; category: string; display: string }[] = [];
    for (const [p, cat] of cp.products)
      for (const s of cp.sizes)
        pool.push({
          name: `${cp.prefix}_${p}_${s}`,
          category: cat,
          display: `${cp.prefix.toUpperCase()} ${p.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())} ${s.replace(/_/g, " ").replace("l pet", "L PET").replace("ml", "ml")}`,
        });
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    let poolIdx = 0;
    const skuByName = new Map<string, Sku>();
    const takeSkus = (n: number): string[] => {
      const out: string[] = [];
      for (let i = 0; i < n && poolIdx < pool.length; i++) {
        const p = pool[poolIdx++];
        const sku: Sku = {
          id: id("s"),
          companyId: company.id,
          className: p.name,
          displayName: p.display,
          category: p.category,
          coverageStatus: "planned",
          firstVersionId: null,
        };
        db.skus.push(sku);
        skuByName.set(p.name, sku);
        out.push(p.name);
      }
      return out;
    };

    for (const mp of cp.models) {
      const model: Model = {
        id: id("m"),
        companyId: company.id,
        type: mp.type,
        name: mp.name,
        framework: mp.framework,
        purpose: mp.purpose,
        status: mp.status ?? "live",
        ownerId: mp.owner,
        createdAt: mp.start,
      };
      db.models.push(model);
      const dataset = {
        id: id("ds"),
        modelId: model.id,
        name: `${cp.prefix}-${mp.type}-dataset`,
        roboflowUrl: `https://app.roboflow.com/sample-workspace/${cp.prefix}-${mp.type}`,
      };
      db.datasets.push(dataset);

      const genericClasses: Record<Exclude<ModelType, "sku">, string[]> = {
        competition: Array.from({ length: 30 }, (_, i) => `comp_brand_${String.fromCharCode(97 + (i % 10))}_${["cola", "soda", "juice"][i % 3]}_${i}`),
        rack: ["shelf", "rack_full", "rack_partial", "empty_gap", "price_tag", "shelf_strip", "hanger_strip", "header_board"],
        asset: ["branded_rack", "unbranded_rack", "display_stand", "floor_stack", "dangler"],
        object: ["object"],
      };
      let classes = mp.type === "sku" ? takeSkus(mp.classes) : genericClasses[mp.type].slice(0, mp.classes);

      let totalAnnotated = 0;
      let rfVersion = 0;
      let prevVersion: ModelVersion | null = null;
      let prevEvalSet = "";
      let liveDeployment: Deployment | null = null;
      let map = mp.map50;
      let cursor = mp.start; // date the next piece of work starts
      let major = 1;
      let minor = 0;

      const makeBatch = (purpose: CollectionPurpose, from: string, size: number, cycleId: string | null, status: ImageBatch["annotationStatus"]) => {
        const rejected = Math.round(size * rand(0.03, 0.09));
        const annotated = status === "done" ? size - rejected : status === "not_started" ? 0 : Math.round((size - rejected) * rand(0.3, 0.7));
        const b: ImageBatch = {
          id: id("ib"),
          companyId: company.id,
          modelId: model.id,
          cycleId,
          datasetVersionId: null,
          purpose,
          collectedFrom: from,
          collectedTo: addDays(from, int(4, 10)),
          collected: size,
          annotated,
          rejected: status === "done" ? rejected : Math.round(rejected * 0.5),
          annotationStatus: status,
          ownerId: pick(ENGINEERS),
          sourceLink: `https://app.roboflow.com/sample-workspace/${cp.prefix}-${mp.type}/batch-${seq}`,
          notes: "",
        };
        db.imageBatches.push(b);
        return b;
      };

      // Creates version + dataset version + training run + evaluation; returns version.
      const buildVersion = (opts: {
        label: string;
        cycleId: string | null;
        batches: ImageBatch[];
        trainStart: string;
        evalSame: boolean;
        delta: number;
        status: ModelVersion["status"];
        withEval: boolean;
        engineer: string;
      }) => {
        for (const b of opts.batches) totalAnnotated += b.annotated;
        rfVersion++;
        const dv = {
          id: id("dv"),
          datasetId: dataset.id,
          label: `v${rfVersion}`,
          roboflowVersion: rfVersion,
          trainImages: Math.round(totalAnnotated * 0.75),
          valImages: Math.round(totalAnnotated * 0.15),
          testImages: totalAnnotated - Math.round(totalAnnotated * 0.75) - Math.round(totalAnnotated * 0.15),
          classCount: classes.length,
          createdAt: opts.trainStart,
        };
        db.datasetVersions.push(dv);
        for (const b of opts.batches) b.datasetVersionId = dv.id;

        const v: ModelVersion = {
          id: id("v"),
          modelId: model.id,
          label: opts.label,
          parentId: prevVersion?.id ?? null,
          cycleId: opts.cycleId,
          datasetVersionId: dv.id,
          status: opts.status,
          weightsBlobPath: `cv-models/${cp.code}/${mp.type}/${opts.label}/best.pt`,
          weightsSha256: hex(64),
          classNames: [...classes],
          createdAt: opts.trainStart,
          createdBy: opts.engineer,
          notes: "",
        };
        db.versions.push(v);
        const gpuHours = Math.round(rand(6, 30) * 10) / 10;
        const finished = opts.status === "training" ? null : addDays(opts.trainStart, Math.ceil(gpuHours / 20) + 1);
        db.trainingRuns.push({
          id: id("tr"),
          versionId: v.id,
          startedAt: opts.trainStart,
          finishedAt: finished,
          baseWeights: prevVersion ? `${prevVersion.label}/best.pt` : `${mp.framework.toLowerCase()}.pt (COCO)`,
          epochs: pick([100, 120, 150, 200]),
          imgsz: pick([640, 960, 1280]),
          batch: pick([8, 16, 32]),
          hardware: pick(["1× A100 40GB", "1× L4", "2× T4"]),
          gpuHours,
          experimentRef: `https://wandb.ai/sample-cv/${cp.prefix}-${mp.type}/runs/${hex(8)}`,
          trainedBy: opts.engineer,
        });
        if (opts.withEval && finished) {
          map = Math.min(0.97, Math.max(0.5, map + opts.delta));
          const evalSet = opts.evalSame && prevEvalSet ? prevEvalSet : `${cp.prefix}-${mp.type}-test-${rfVersion}`;
          prevEvalSet = evalSet;
          const p = Math.min(0.98, map + rand(0.01, 0.05));
          const rc = Math.min(0.98, map - rand(0, 0.04));
          const ev = {
            id: id("e"),
            versionId: v.id,
            evaluatedAt: addDays(finished, 1),
            evalSetLabel: evalSet,
            evalSetRef: `https://app.roboflow.com/sample-workspace/${cp.prefix}-${mp.type}/${rfVersion}/test`,
            evalImages: int(180, 450),
            sameSetAsParent: !!prevVersion && opts.evalSame,
            map50: round3(map),
            map5095: round3(map * rand(0.58, 0.66)),
            precision: round3(p),
            recall: round3(rc),
            f1: round3((2 * p * rc) / (p + rc)),
            customAccuracy: mp.type === "sku" ? round3(Math.min(0.99, map + rand(0.04, 0.08))) : null,
            customAccuracyDef:
              mp.type === "sku" ? "Share of SKU facings correctly identified on 200 manually audited shelf photos" : "",
            reportLink: `https://sample-docs.fieldassist.local/accuracy-reports/${cp.code}-${mp.type}-${opts.label}.xlsx`,
            evaluatedBy: pick(ENGINEERS),
          };
          db.evaluations.push(ev);
          if (mp.type === "sku") {
            for (const cn of classes) {
              const s = skuByName.get(cn)!;
              const skuMap = Math.max(0.3, Math.min(0.99, map + rand(-0.22, 0.12)));
              db.evalSkuMetrics.push({
                evaluationId: ev.id,
                skuId: s.id,
                map50: round3(skuMap),
                precision: round3(Math.min(0.99, skuMap + rand(0, 0.06))),
                recall: round3(Math.max(0.2, skuMap - rand(0, 0.06))),
                instances: int(20, 260),
              });
            }
          }
        }
        return v;
      };

      const deploy = (v: ModelVersion, date: string, engineer: string, incomplete = false) => {
        const replaced = liveDeployment ? liveDeployment.versionId : null;
        if (liveDeployment) {
          liveDeployment.status = "superseded";
          const pv = db.versions.find((x) => x.id === liveDeployment!.versionId)!;
          if (pv.status === "deployed") pv.status = "superseded";
        }
        const validator = pick(ENGINEERS.filter((e) => e !== engineer));
        const d: Deployment = {
          id: id("d"),
          versionId: v.id,
          environment: "production",
          blobPath: `https://cvsample.blob.core.windows.net/${v.weightsBlobPath}`,
          deployedAt: date,
          deployedBy: engineer,
          validationOwnerId: validator,
          status: incomplete ? "in_progress" : "live",
          rollbackTargetVersionId: replaced,
          rolledBackAt: null,
          rollbackReason: "",
          notes: "",
          checklist: checklist(date, validator, incomplete),
        };
        db.deployments.push(d);
        v.status = "deployed";
        liveDeployment = d;
        for (const cn of v.classNames) {
          const s = skuByName.get(cn);
          if (s) {
            s.coverageStatus = "live";
            s.firstVersionId ??= v.id;
          }
        }
        db.audit.push({ id: id("a"), at: date, actorId: engineer, action: "create", entity: "deployment", entityId: d.id, summary: `Deployed ${model.name} ${v.label} to production` });
        return d;
      };

      // ---- Initial training ----
      const eng0 = mp.owner;
      const initBatch = makeBatch("initial", cursor, int(1400, 3200), null, "done");
      const annotEnd = addDays(initBatch.collectedTo, int(10, 18));
      const v1 = buildVersion({ label: "v1", cycleId: null, batches: [initBatch], trainStart: annotEnd, evalSame: false, delta: 0, status: "evaluated", withEval: true, engineer: eng0 });
      for (const cn of classes) {
        const s = skuByName.get(cn);
        if (s) { s.coverageStatus = mp.status === "testing" ? "testing" : "training"; s.firstVersionId = v1.id; }
      }
      prevVersion = v1;
      cursor = addDays(annotEnd, 6);
      if (!mp.status) {
        deploy(v1, cursor, eng0);
      } else {
        model.status = mp.status;
      }

      // ---- Retraining cycles ----
      // Spread completed cycles so the history runs up to ~6 weeks before TODAY;
      // in-progress cycles are anchored to recent dates by their stage.
      const done = mp.cycles.filter((c) => !c.status);
      const ANCHOR: Partial<Record<CycleStatus, number>> = { proposed: 6, data_collection: 12, annotation: 20, training: 27, evaluation: 33 };
      const ongoing = mp.cycles.find((c) => c.status);
      const needed = done.reduce((a, c) => a + c.gap + 18, 0);
      const avail = daysBetween(cursor, addDays(TODAY, -((ongoing ? (ANCHOR[ongoing.status!] ?? 10) : 4) + 8)));
      const scale = mp.noScale || needed === 0 ? 1 : Math.max(1, avail / needed);
      for (const cyp of mp.cycles) {
        const status = cyp.status ?? "completed";
        const proposedAt = cyp.status
          ? addDays(TODAY, -(ANCHOR[cyp.status] ?? 10))
          : addDays(cursor, Math.round(cyp.gap * scale));
        if (daysBetween(proposedAt, TODAY) < 3) break;
        const engineer = pick(ENGINEERS);
        const approver = pick(["u1", "u2"]);
        const est: EffortLine[] = [
          { stage: "data_collection", estimatedDays: int(4, 9), actualDays: null },
          { stage: "annotation", estimatedDays: int(4, 8), actualDays: null },
          { stage: "training", estimatedDays: int(1, 3), actualDays: null },
          { stage: "evaluation", estimatedDays: int(1, 2), actualDays: null },
          { stage: "deployment", estimatedDays: 1, actualDays: null },
        ];
        const cycle: RetrainingCycle = {
          id: id("rc"),
          code: `RT-${++cycNo}`,
          modelId: model.id,
          fromVersionId: (liveDeployment ? db.versions.find((x) => x.id === liveDeployment!.versionId)! : prevVersion!).id,
          toVersionId: null,
          reasons: cyp.reasons,
          summary: cyp.summary,
          status,
          priority: cyp.priority ?? pick<Priority>(["medium", "medium", "high", "low"]),
          proposedBy: engineer,
          proposedAt,
          approvedBy: status === "proposed" ? null : approver,
          approvedAt: status === "proposed" ? null : addDays(proposedAt, int(1, 3)),
          assignedEngineerId: engineer,
          imagesRequired: (cyp.addSkus ?? 0) * 150 + int(4, 12) * 100,
          expectedCompletion: addDays(proposedAt, est.reduce((a, e) => a + e.estimatedDays, 0) + 4),
          actualCompletion: null,
          issueResolved: null,
          outcomeNotes: "",
          effort: est,
        };
        db.cycles.push(cycle);
        if (cycle.approvedAt)
          db.audit.push({ id: id("a"), at: cycle.approvedAt, actorId: approver, action: "approve", entity: "cycle", entityId: cycle.id, summary: `Approved ${cycle.code} for ${model.name}` });

        // requests that led to this cycle
        const nReq = int(1, 2);
        for (let i = 0; i < nReq; i++) {
          const raisedAt = addDays(proposedAt, -int(4, 16));
          const raiser = pick(REQUESTERS);
          const req: RetrainingRequest = {
            id: id("rq"),
            code: `RQ-${++reqNo}`,
            modelId: model.id,
            title: i === 0 ? cyp.summary : `Follow-up: ${cyp.summary.toLowerCase()}`,
            raisedBy: raiser,
            raisedAt,
            reasons: i === 0 ? cyp.reasons : [cyp.reasons[0]],
            description: `${cyp.summary}. Observed during routine audit review; detections on affected photos are unreliable and need manual correction.`,
            whereObserved: pick(WHERE),
            affectedSkuIds: classes.slice(0, int(1, 4)).map((cn) => skuByName.get(cn)?.id).filter(Boolean) as string[],
            isRecurring: r() < 0.3,
            businessImpact: pick([
              "Share-of-shelf numbers under-reported for the client's monthly review",
              "Field team re-doing audits manually (~2 h/day)",
              "Client escalated wrong OOS alerts",
              "Planogram compliance score unreliable",
            ]),
            priority: cycle.priority,
            status: status === "proposed" ? "accepted" : "merged",
            triagedBy: engineer,
            triagedAt: addDays(raisedAt, int(1, 3)),
            triageNote: "Valid — merged into retraining cycle.",
            cycleId: cycle.id,
            evidence: [{ label: "Sample failing photos", url: `https://sample-drive.fieldassist.local/evidence/${cp.prefix}-${reqNo}` }],
          };
          db.requests.push(req);
        }

        // data work
        const collectStart = addDays(cycle.approvedAt ?? proposedAt, 1);
        if (status === "proposed") { cursor = proposedAt; continue; }
        const newSkus = cyp.addSkus ? takeSkus(cyp.addSkus) : [];
        const purposes = [...new Set(cyp.reasons.map((x) => PURPOSE_FOR[x]))].slice(0, 2);
        const annStatus: ImageBatch["annotationStatus"] =
          status === "data_collection" ? "not_started" : status === "annotation" ? "in_progress" : "done";
        const batches = purposes.map((p, i) =>
          makeBatch(p, addDays(collectStart, i * 2), Math.round(cycle.imagesRequired * rand(0.45, 0.6)) + newSkus.length * 60, cycle.id, annStatus),
        );
        if (status === "data_collection" && cyp.reasons.includes("new_sku")) {
          // planned SKUs not yet in any version
          const planned = takeSkus(3);
          for (const cn of planned) skuByName.get(cn)!.coverageStatus = "data_collection";
        }
        for (const cn of newSkus) skuByName.get(cn)!.coverageStatus = "annotation";

        const e = cycle.effort;
        e[0].actualDays = Math.max(1, Math.round(e[0].estimatedDays * rand(0.8, 1.6)));
        if (status === "data_collection") { e[0].actualDays = null; cursor = proposedAt; continue; }
        if (status === "annotation") { cursor = proposedAt; continue; }
        e[1].actualDays = Math.max(1, Math.round(e[1].estimatedDays * rand(0.8, 1.7)));
        let trainStart = addDays(collectStart, (e[0].actualDays ?? 0) + (e[1].actualDays ?? 0));
        const latest = addDays(TODAY, status === "evaluation" ? -6 : -4);
        if (status !== "completed" && trainStart > latest) trainStart = latest;
        if (cyp.addSkus) { classes = [...classes, ...newSkus]; major++; minor = 0; } else { minor++; }
        const label = minor === 0 ? `v${major}` : `v${major}.${minor}`;

        const v = buildVersion({
          label,
          cycleId: cycle.id,
          batches,
          trainStart,
          evalSame: cyp.sameSet ?? true,
          delta: cyp.delta ?? rand(0.01, 0.03),
          status: status === "training" ? "training" : "evaluated",
          withEval: status !== "training",
          engineer,
        });
        cycle.toVersionId = v.id;
        for (const cn of newSkus) skuByName.get(cn)!.coverageStatus = status === "training" ? "training" : "testing";
        prevVersion = v;
        if (status === "training" || status === "evaluation") {
          e[2].actualDays = status === "evaluation" ? Math.max(1, Math.round(e[2].estimatedDays * rand(0.8, 1.4))) : null;
          cursor = proposedAt;
          continue;
        }
        e[2].actualDays = Math.max(1, Math.round(e[2].estimatedDays * rand(0.8, 1.4)));
        e[3].actualDays = Math.max(1, Math.round(e[3].estimatedDays * rand(0.8, 1.5)));
        e[4].actualDays = 1;
        const deployDate = addDays(trainStart, (e[2].actualDays ?? 0) + (e[3].actualDays ?? 0) + 1);
        const prevLive = liveDeployment as Deployment | null;
        const d = deploy(v, deployDate, engineer, !!cyp.checklistIncomplete);
        cycle.actualCompletion = deployDate;
        cycle.status = "completed";
        if (cyp.rollback && prevLive) {
          const rbDate = addDays(deployDate, int(4, 8));
          d.status = "rolled_back";
          d.rolledBackAt = rbDate;
          d.rollbackReason = "Field validation showed more misses on existing cola SKUs than the eval set suggested";
          v.status = "rolled_back";
          prevLive.status = "live";
          const pv = db.versions.find((x) => x.id === prevLive.versionId)!;
          pv.status = "deployed";
          liveDeployment = prevLive;
          cycle.issueResolved = "no";
          cycle.outcomeNotes = "Rolled back after 1 week; new SKUs were under-represented. Re-attempted in the next cycle.";
          for (const cn of newSkus) skuByName.get(cn)!.coverageStatus = "testing";
          db.audit.push({ id: id("a"), at: rbDate, actorId: engineer, action: "rollback", entity: "deployment", entityId: d.id, summary: `Rolled back ${model.name} ${v.label}` });
          cursor = rbDate;
        } else {
          cycle.issueResolved = (cyp.delta ?? 0.02) > 0.015 ? "yes" : "partial";
          cycle.outcomeNotes = cycle.issueResolved === "yes" ? "Issue no longer seen in post-deployment spot checks." : "Improved, but a few SKUs still need more data.";
          cursor = deployDate;
        }
      }
    }
  }

  // Requests that are not (yet) linked to a cycle: open, accepted, rejected.
  const liveModels = db.models.filter((m) => m.status === "live");
  const loose: [number, RetrainingRequest["status"], RetrainReason[], string][] = [
    [25, "open", ["false_positive"], "Rack strips detected as SKUs in hanging-strip photos"],
    [4, "open", ["packaging_change"], "New 1L bottle label looks different, detection confidence low"],
    [2, "open", ["production_feedback", "accuracy_degradation"], "Client says counts look low for last two weeks"],
    [9, "open", ["incorrect_capture"], "Photos taken from too far away in rural beats"],
    [40, "rejected", ["camera_orientation"], "Shelf photos rotated 90° from one device"],
    [18, "accepted", ["dataset_imbalance"], "Very few training images for 150g variants"],
  ];
  loose.forEach(([ago, status, reasons, title], i) => {
    const m = liveModels[(i * 2 + 1) % liveModels.length];
    const raisedAt = addDays(TODAY, -ago);
    const by = REQUESTERS[i % REQUESTERS.length];
    db.requests.push({
      id: id("rq"),
      code: `RQ-${++reqNo}`,
      modelId: m.id,
      title,
      raisedBy: by,
      raisedAt,
      reasons,
      description: `${title}. Raised from field observations; see evidence links.`,
      whereObserved: WHERE[i % WHERE.length],
      affectedSkuIds: db.skus.filter((s) => s.companyId === m.companyId).slice(0, 2).map((s) => s.id),
      isRecurring: i === 0,
      businessImpact: "Audit counts need manual correction",
      priority: (["high", "medium", "high", "low", "low", "medium"] as Priority[])[i],
      status,
      triagedBy: status === "open" ? null : "u3",
      triagedAt: status === "open" ? null : addDays(raisedAt, 2),
      triageNote:
        status === "rejected"
          ? "Not a model issue: device camera setting was fixed by the field IT team. No retraining needed."
          : status === "accepted"
            ? "Valid. Will be included in the next scheduled cycle."
            : "",
      cycleId: null,
      evidence: [{ label: "Photos", url: `https://sample-drive.fieldassist.local/evidence/${reqNo}` }],
    });
  });

  // A few planned / on-hold SKUs for coverage pipeline.
  const lumen = db.companies.find((c) => c.code === "1034")!;
  db.skus.push(
    { id: id("s"), companyId: lumen.id, className: "lm_instant_pasta_cup_70g", displayName: "LM Instant Pasta Cup 70g", category: "Pasta", coverageStatus: "planned", firstVersionId: null },
    { id: id("s"), companyId: lumen.id, className: "lm_peanut_butter_340g", displayName: "LM Peanut Butter 340g", category: "Spreads", coverageStatus: "on_hold", firstVersionId: null },
  );

  // Comments
  const firstCycle = db.cycles.find((c) => c.status === "proposed");
  if (firstCycle)
    db.comments.push(
      { id: id("cm"), entity: "cycle", entityId: firstCycle.id, authorId: "u6", body: "Client review is on the 20th. Can we have this live before then?", at: addDays(TODAY, -3) },
      { id: id("cm"), entity: "cycle", entityId: firstCycle.id, authorId: firstCycle.assignedEngineerId, body: "Possible if approved this week. ~900 images needed; field team already has most of them.", at: addDays(TODAY, -2) },
    );

  // Periodic production re-checks: the same live version re-evaluated on the same
  // test set. Two models are deliberately left without one so the "not evaluated
  // recently" rule has something to show.
  const leaveStale = new Set(["Northwind competition detector", "Ridgeway cooler/asset detector"]);
  for (const m of db.models) {
    if (m.status !== "live" || leaveStale.has(m.name)) continue;
    const live = db.deployments
      .filter((d) => d.status === "live" || d.status === "in_progress")
      .map((d) => db.versions.find((v) => v.id === d.versionId)!)
      .find((v) => v.modelId === m.id);
    if (!live) continue;
    const last = db.evaluations.filter((e) => e.versionId === live.id).sort((a, b) => b.evaluatedAt.localeCompare(a.evaluatedAt))[0];
    if (!last || daysBetween(last.evaluatedAt, TODAY) < 45) continue;
    const drift = rand(-0.012, 0.004);
    const at = addDays(TODAY, -int(8, 35));
    const ev = {
      ...last,
      id: id("e"),
      evaluatedAt: at,
      sameSetAsParent: last.sameSetAsParent,
      map50: round3(last.map50 + drift),
      map5095: round3(last.map5095 + drift * 0.7),
      precision: round3(last.precision + drift),
      recall: round3(last.recall + drift),
      f1: round3(last.f1 + drift),
      customAccuracy: last.customAccuracy === null ? null : round3(last.customAccuracy + drift),
      reportLink: last.reportLink.replace(".xlsx", `-recheck-${at.slice(0, 7)}.xlsx`),
    };
    db.evaluations.push(ev);
    for (const sm of db.evalSkuMetrics.filter((x) => x.evaluationId === last.id))
      db.evalSkuMetrics.push({ ...sm, evaluationId: ev.id, map50: round3(Math.max(0.3, sm.map50 + rand(-0.03, 0.015))) });
  }

  return db;
}
