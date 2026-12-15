"use client";

import Link from "next/link";
import { useState } from "react";
import {
  CheckCircle2,
  CircleDot,
  Database,
  FlaskConical,
  GitBranchPlus,
  MessageSquareWarning,
  PackagePlus,
  Rocket,
  ShieldCheck,
  Undo2,
  Cpu,
  Sparkles,
} from "lucide-react";
import type { TimelineEvent, TimelineKind } from "@/lib/derive";
import { fmtDate } from "@/lib/dates";
import { useStore } from "@/lib/store";
import { Button, cx, EmptyState } from "./ui";

const ICON: Record<TimelineKind, { icon: typeof Rocket; cls: string; label: string }> = {
  model_created: { icon: Sparkles, cls: "text-ink-2 bg-sunken", label: "Model created" },
  data_collected: { icon: Database, cls: "text-violet bg-violet-soft", label: "Data collection" },
  training: { icon: Cpu, cls: "text-violet bg-violet-soft", label: "Training" },
  evaluation: { icon: FlaskConical, cls: "text-info bg-info-soft", label: "Evaluation" },
  deployment: { icon: Rocket, cls: "text-good bg-good-soft", label: "Deployment" },
  rollback: { icon: Undo2, cls: "text-bad bg-bad-soft", label: "Rollback" },
  request: { icon: MessageSquareWarning, cls: "text-warn bg-warn-soft", label: "Request" },
  cycle_proposed: { icon: GitBranchPlus, cls: "text-warn bg-warn-soft", label: "Retraining proposed" },
  cycle_approved: { icon: ShieldCheck, cls: "text-info bg-info-soft", label: "Retraining approved" },
  cycle_completed: { icon: CheckCircle2, cls: "text-good bg-good-soft", label: "Retraining completed" },
  new_skus: { icon: PackagePlus, cls: "text-info bg-info-soft", label: "New classes" },
  comment: { icon: CircleDot, cls: "text-ink-2 bg-sunken", label: "Note" },
};
export const TIMELINE_KINDS = Object.entries(ICON).map(([k, v]) => ({ value: k as TimelineKind, label: v.label }));

export function Timeline({ events, showModel, pageSize = 40 }: { events: TimelineEvent[]; showModel?: boolean; pageSize?: number }) {
  const { ix } = useStore();
  const [limit, setLimit] = useState(pageSize);
  if (!events.length) return <EmptyState title="No activity yet" body="Lifecycle events appear here as records are added." />;
  return (
    <div>
      <ol className="relative">
        {events.slice(0, limit).map((e, i) => {
          const meta = ICON[e.kind];
          const Icon = meta.icon;
          const m = ix.model.get(e.modelId);
          const showDate = i === 0 || events[i - 1].date !== e.date;
          return (
            <li key={e.id} className="relative flex gap-3 pb-4 last:pb-0">
              {i < Math.min(limit, events.length) - 1 && <span className="absolute left-[13px] top-7 h-[calc(100%-20px)] w-px bg-line" />}
              <span className={cx("relative z-10 flex h-[27px] w-[27px] shrink-0 items-center justify-center rounded-full", meta.cls)}>
                <Icon size={14} strokeWidth={2} />
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="text-[13px] font-medium text-ink">
                    {e.href ? (
                      <Link href={e.href} className="hover:underline">
                        {e.title}
                      </Link>
                    ) : (
                      e.title
                    )}
                  </span>
                  {(e.fromVersion || e.toVersion) && (
                    <span className="font-mono text-[11px] text-ink-3">
                      {e.fromVersion ?? "—"} → {e.toVersion ?? "—"}
                    </span>
                  )}
                  {e.metric && <span className={cx("text-[12px] font-medium", e.metric.startsWith("+") ? "text-good" : e.metric.startsWith("-") ? "text-bad" : "text-ink-2")}>{e.metric}</span>}
                </div>
                {e.detail && <div className="mt-0.5 break-words text-[12px] text-ink-2">{e.detail}</div>}
                <div className="mt-0.5 text-[11px] text-ink-3">
                  <span className={cx(!showDate && "opacity-70")}>{fmtDate(e.date)}</span>
                  {e.actorId && <> · {ix.userName(e.actorId)}</>}
                  {showModel && m && (
                    <>
                      {" · "}
                      <Link href={`/models/${m.id}`} className="hover:text-ink hover:underline">
                        {ix.modelLabel(m)}
                      </Link>
                    </>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      {events.length > limit && (
        <div className="mt-3 text-center">
          <Button size="sm" variant="ghost" onClick={() => setLimit((l) => l + 60)}>
            Show older ({events.length - limit} more)
          </Button>
        </div>
      )}
    </div>
  );
}
