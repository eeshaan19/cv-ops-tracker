// Read-only view of model weights in Azure Blob Storage.
//
// Only lists blob names and properties; never downloads, writes or deletes. Give the app a
// read-only credential anyway (a SAS with Read + List only).
//
//   AZURE_STORAGE_CONNECTION_STRING  connection string or "BlobEndpoint=...;SharedAccessSignature=..."
//   AZURE_BLOB_CONTAINERS            optional, comma-separated containers to scan (default: all)
//   AZURE_BLOB_PREFIX                optional, only scan names starting with this
//
// Layout understood: .../<companyid>/weights/v11/<file> and .../<companyid>/weights/<file>.
// If the "weights" folder is at the top of a container, the container name is the company id.
// When a company has files in weights/v11, that folder is its source of truth and the files
// directly in weights/ are shown as superseded.

import "server-only";
import { BlobServiceClient } from "@azure/storage-blob";

export type WeightSource = "v11" | "weights" | "other";
export interface WeightFile {
  path: string; // container/name
  file: string;
  companyId: string;
  source: WeightSource;
  folder: string; // folder under weights/, "" when directly inside
  size: number;
  lastModified: string;
  md5: string | null;
}
export interface CompanyWeights {
  companyId: string;
  sourceOfTruth: WeightSource;
  current: WeightFile[];
  superseded: WeightFile[];
}
export interface BlobScan {
  scannedAt: string;
  account: string;
  containers: string[];
  blobsSeen: number;
  truncated: boolean;
  companies: CompanyWeights[];
}

const WEIGHT_EXT = /\.(pt|pth|onnx|engine|tflite|torchscript|safetensors|mlmodel)$/i;
const MAX_BLOBS = 100_000;
const CACHE_MS = 10 * 60_000;
const RANK: Record<WeightSource, number> = { v11: 0, weights: 1, other: 2 };

export const blobConfigured = () => !!process.env.AZURE_STORAGE_CONNECTION_STRING?.trim();

/** Turn one blob name into a weights entry, or null when it isn't a weights file. */
export function parseWeightPath(container: string, name: string): Omit<WeightFile, "size" | "lastModified" | "md5"> | null {
  if (!WEIGHT_EXT.test(name)) return null;
  const seg = name.split("/").filter(Boolean);
  const i = seg.findIndex((s) => s.toLowerCase() === "weights");
  if (i < 0 || i === seg.length - 1) return null;
  const companyId = i > 0 ? seg[i - 1] : container;
  const rest = seg.slice(i + 1);
  const folder = rest.slice(0, -1).join("/");
  const source: WeightSource = folder === "" ? "weights" : rest[0].toLowerCase() === "v11" ? "v11" : "other";
  return { path: `${container}/${seg.join("/")}`, file: rest.at(-1)!, companyId, source, folder };
}

export function groupByCompany(files: WeightFile[]): CompanyWeights[] {
  const by = new Map<string, WeightFile[]>();
  for (const f of files) by.set(f.companyId, [...(by.get(f.companyId) ?? []), f]);
  return [...by.entries()]
    .map(([companyId, fs]) => {
      const best = fs.reduce<WeightSource>((b, f) => (RANK[f.source] < RANK[b] ? f.source : b), "other");
      const sort = (a: WeightFile, b: WeightFile) => b.lastModified.localeCompare(a.lastModified);
      return {
        companyId,
        sourceOfTruth: best,
        current: fs.filter((f) => f.source === best).sort(sort),
        superseded: fs.filter((f) => f.source !== best).sort(sort),
      };
    })
    .sort((a, b) => a.companyId.localeCompare(b.companyId, undefined, { numeric: true }));
}

const g = globalThis as unknown as { __cvopsBlob?: { at: number; scan: BlobScan } };

/** Never let a credential reach a log line or the browser. */
function redact(s: string) {
  return s.replace(/(sig|AccountKey|SharedAccessSignature)=[^;&\s"]+/gi, "$1=…");
}

export async function scanWeights(force = false): Promise<BlobScan> {
  if (!blobConfigured()) throw new Error("Azure Blob Storage is not connected. Set AZURE_STORAGE_CONNECTION_STRING on the server.");
  if (!force && g.__cvopsBlob && Date.now() - g.__cvopsBlob.at < CACHE_MS) return g.__cvopsBlob.scan;

  try {
    const svc = BlobServiceClient.fromConnectionString(process.env.AZURE_STORAGE_CONNECTION_STRING!.trim());
    const wanted = (process.env.AZURE_BLOB_CONTAINERS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const containers: string[] = wanted.length ? wanted : [];
    if (!containers.length) for await (const c of svc.listContainers()) containers.push(c.name);

    const prefix = process.env.AZURE_BLOB_PREFIX?.trim() || undefined;
    const files: WeightFile[] = [];
    let seen = 0;
    let truncated = false;
    outer: for (const c of containers) {
      for await (const b of svc.getContainerClient(c).listBlobsFlat({ prefix })) {
        if (++seen > MAX_BLOBS) {
          truncated = true;
          break outer;
        }
        const p = parseWeightPath(c, b.name);
        if (!p) continue;
        const md5 = b.properties.contentMD5 ? Buffer.from(b.properties.contentMD5).toString("hex") : null;
        files.push({ ...p, size: b.properties.contentLength ?? 0, lastModified: (b.properties.lastModified ?? new Date(0)).toISOString(), md5 });
      }
    }
    const scan: BlobScan = {
      scannedAt: new Date().toISOString(),
      account: svc.accountName,
      containers,
      blobsSeen: Math.min(seen, MAX_BLOBS),
      truncated,
      companies: groupByCompany(files),
    };
    g.__cvopsBlob = { at: Date.now(), scan };
    return scan;
  } catch (e) {
    const err = e as { statusCode?: number; code?: string; message?: string };
    console.error("[blob] scan failed:", redact(`${err.statusCode ?? ""} ${err.code ?? ""} ${err.message ?? e}`));
    const hint =
      err.statusCode === 403 ? "Access was refused. Check that the credential allows Read and List and has not expired."
      : err.statusCode === 404 ? "A container in AZURE_BLOB_CONTAINERS was not found."
      : "Could not reach Azure Blob Storage. Check the connection string.";
    throw new Error(hint);
  }
}
