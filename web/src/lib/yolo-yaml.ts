import { parse } from "yaml";

/**
 * Reads the class list from a YOLO data.yaml. Supports both forms:
 *   names: [a, b, c]          and          names: {0: a, 1: b}
 * Returns class names in index order, or an error message.
 */
export function parseYoloNames(text: string): { names: string[] } | { error: string } {
  let doc: unknown;
  try {
    doc = parse(text);
  } catch (e) {
    return { error: `Not valid YAML: ${(e as Error).message.split("\n")[0]}` };
  }
  if (!doc || typeof doc !== "object" || !("names" in doc)) return { error: "No `names:` key found in the YAML." };
  const raw = (doc as { names: unknown }).names;
  let names: string[];
  if (Array.isArray(raw)) names = raw.map(String);
  else if (raw && typeof raw === "object")
    names = Object.entries(raw as Record<string, unknown>)
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([, v]) => String(v));
  else return { error: "`names:` must be a list or an index → name mapping." };
  names = names.map((n) => n.trim()).filter(Boolean);
  if (!names.length) return { error: "`names:` is empty." };
  const dup = names.find((n, i) => names.indexOf(n) !== i);
  if (dup) return { error: `Duplicate class name: ${dup}` };
  const nc = (doc as { nc?: unknown }).nc;
  if (typeof nc === "number" && nc !== names.length)
    return { error: `nc is ${nc} but names has ${names.length} entries.` };
  return { names };
}

export function diffClasses(prev: string[], next: string[]) {
  return {
    added: next.filter((n) => !prev.includes(n)),
    removed: prev.filter((n) => !next.includes(n)),
    kept: next.filter((n) => prev.includes(n)).length,
  };
}
