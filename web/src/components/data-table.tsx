"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Download, Search } from "lucide-react";
import { Button, cx, EmptyState } from "./ui";
import { exportCsv, exportXlsx, type Row } from "@/lib/export";

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  /** Value used for sorting, search and export. */
  value?: (row: T) => string | number | null | undefined;
  align?: "left" | "right";
  width?: string;
  hideExport?: boolean;
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  href,
  searchPlaceholder = "Search…",
  exportName,
  toolbar,
  defaultSort,
  emptyTitle = "Nothing here yet",
  emptyBody,
  pageSize = 25,
  dense,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  href?: (row: T) => string;
  searchPlaceholder?: string | false;
  exportName?: string;
  toolbar?: React.ReactNode;
  defaultSort?: { key: string; dir: "asc" | "desc" };
  emptyTitle?: string;
  emptyBody?: string;
  pageSize?: number;
  dense?: boolean;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [sort, setSort] = useState(defaultSort);
  const [limit, setLimit] = useState(pageSize);

  const filtered = useMemo(() => {
    let out = rows;
    if (q.trim()) {
      const needle = q.trim().toLowerCase();
      out = out.filter((r) => columns.some((c) => String(c.value?.(r) ?? "").toLowerCase().includes(needle)));
    }
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      if (col?.value) {
        out = [...out].sort((a, b) => {
          const av = col.value!(a);
          const bv = col.value!(b);
          if (av === bv) return 0;
          if (av === null || av === undefined) return 1;
          if (bv === null || bv === undefined) return -1;
          const r = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
          return sort.dir === "asc" ? r : -r;
        });
      }
    }
    return out;
  }, [rows, q, sort, columns]);

  const toRows = (): Row[] =>
    filtered.map((r) => Object.fromEntries(columns.filter((c) => !c.hideExport && c.value).map((c) => [c.header, c.value!(r) ?? ""])));

  return (
    <div>
      {(searchPlaceholder !== false || toolbar || exportName) && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {searchPlaceholder !== false && (
            <div className="relative w-full max-w-xs">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={searchPlaceholder}
                className="h-8 w-full rounded-md border border-line bg-surface pl-8 pr-2.5 text-[13px] placeholder:text-ink-3 focus:border-accent focus:outline-none"
              />
            </div>
          )}
          {toolbar}
          <div className="ml-auto flex items-center gap-2">
            <span className="text-[12px] text-ink-3">
              {filtered.length} {filtered.length === 1 ? "row" : "rows"}
            </span>
            {exportName && (
              <>
                <Button size="sm" onClick={() => exportCsv(toRows(), exportName)} disabled={!filtered.length}>
                  <Download size={13} /> CSV
                </Button>
                <Button size="sm" onClick={() => exportXlsx([{ name: exportName, rows: toRows() }], exportName)} disabled={!filtered.length}>
                  <Download size={13} /> Excel
                </Button>
              </>
            )}
          </div>
        </div>
      )}
      {filtered.length === 0 ? (
        <EmptyState title={q ? "No matches" : emptyTitle} body={q ? "Try a different search or clear filters." : emptyBody} />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-line bg-head">
                {columns.map((c) => {
                  const active = sort?.key === c.key;
                  return (
                    <th
                      key={c.key}
                      style={{ width: c.width }}
                      className={cx("whitespace-nowrap px-3 py-2 text-[12px] font-medium text-ink-2", c.align === "right" ? "text-right" : "text-left")}
                    >
                      {c.value ? (
                        <button
                          className={cx("inline-flex items-center gap-1 hover:text-ink", active && "text-ink")}
                          onClick={() => setSort(active && sort!.dir === "desc" ? { key: c.key, dir: "asc" } : { key: c.key, dir: "desc" })}
                        >
                          {c.header}
                          {active && (sort!.dir === "asc" ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                        </button>
                      ) : (
                        c.header
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, limit).map((r) => (
                <tr
                  key={rowKey(r)}
                  onClick={href ? (e) => { if (!(e.target as HTMLElement).closest("a,button")) router.push(href(r)); } : undefined}
                  className={cx("border-b border-line last:border-0", href && "cursor-pointer hover:bg-hover")}
                >
                  {columns.map((c) => (
                    <td key={c.key} className={cx("px-3 align-middle", dense ? "py-1.5" : "py-2.5", c.align === "right" && "tnum text-right")}>
                      {c.cell(r)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length > limit && (
            <div className="border-t border-line p-2 text-center">
              <Button size="sm" variant="ghost" onClick={() => setLimit((l) => l + pageSize * 2)}>
                Show more ({filtered.length - limit} remaining)
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
