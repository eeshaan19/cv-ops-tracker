"use client";

import { useState } from "react";
import { useActions, useStore } from "@/lib/store";
import { can } from "@/lib/permissions";
import { fmtDate } from "@/lib/dates";
import { Button, Card, Textarea, useMutate } from "./ui";

export function Comments({ entity, entityId }: { entity: "request" | "cycle" | "model"; entityId: string }) {
  const { db, ix, me } = useStore();
  const a = useActions();
  const mutate = useMutate();
  const [body, setBody] = useState("");
  const list = db.comments.filter((c) => c.entity === entity && c.entityId === entityId).sort((x, y) => x.at.localeCompare(y.at));
  return (
    <Card title={`Discussion (${list.length})`}>
      <div className="space-y-3">
        {list.map((c) => (
          <div key={c.id} className="flex gap-2.5">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sunken text-[10px] font-semibold text-ink-2">
              {ix.userName(c.authorId).split(" ").map((p) => p[0]).join("")}
            </div>
            <div>
              <div className="text-[12px]"><b>{ix.userName(c.authorId)}</b> <span className="text-ink-3">{fmtDate(c.at)}</span></div>
              <div className="whitespace-pre-wrap text-[13px] text-ink">{c.body}</div>
            </div>
          </div>
        ))}
        {list.length === 0 && <div className="text-[13px] text-ink-3">No comments yet.</div>}
        {can(me, "comment.create") && (
          <div className="space-y-2 border-t border-line pt-3">
            <Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Add a comment…" />
            <Button size="sm" disabled={!body.trim()} onClick={async () => (await mutate(a.addComment(entity, entityId, body), "Comment added")) && setBody("")}>
              Comment
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
