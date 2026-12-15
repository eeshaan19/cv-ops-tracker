"use client";

// Client-side view of the data. The server sends a snapshot of everything the signed-in
// user may see; every change is a server action (see app/(app)/actions.ts) that checks
// the user's session and role, writes through row-level security, and returns a fresh
// snapshot. Nothing here is trusted by the server.

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { mutateAction, refreshAction } from "@/app/(app)/actions";
import type { MutationInput, MutationName } from "@/server/domain";
import { makeIndex, type Index } from "./derive";
import type { DB, ID, User } from "./types";

export type Res = { ok: true } | { ok: false; error: string };

interface StoreValue {
  db: DB;
  ix: Index;
  me: User;
  sample: boolean;
  run: <N extends MutationName>(name: N, args: MutationInput<N>) => Promise<Res>;
}

const Ctx = createContext<StoreValue | null>(null);

export interface Initial {
  db: DB;
  meId: ID;
  sample: boolean;
}

export function StoreProvider({ initial, children }: { initial: Initial; children: React.ReactNode }) {
  const router = useRouter();
  const [db, setDb] = useState<DB>(initial.db);
  const [src, setSrc] = useState(initial);
  // A new snapshot from the server (navigation / refresh) replaces local state.
  if (src !== initial) {
    setSrc(initial);
    setDb(initial.db);
  }

  const me = db.users.find((u) => u.id === initial.meId)!;
  const ix = useMemo(() => makeIndex(db), [db]);

  const run = useCallback<StoreValue["run"]>(async (name, args) => {
    try {
      const r = await mutateAction(name, args);
      if (!r.ok) {
        if (r.signedOut) router.replace("/login");
        return { ok: false, error: r.error };
      }
      setDb(r.db);
      return { ok: true };
    } catch {
      return { ok: false, error: "Couldn't reach the server. Check your connection and try again." };
    }
  }, [router]);

  // Pick up other people's changes when the tab regains focus.
  useEffect(() => {
    const onFocus = () => {
      refreshAction()
        .then((r) => {
          if (r.ok) setDb(r.db);
          else if (r.signedOut) router.replace("/login");
        })
        .catch(() => {});
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [router]);

  return <Ctx.Provider value={{ db, ix, me, sample: initial.sample, run }}>{children}</Ctx.Provider>;
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useStore outside provider");
  return v;
}

/** Same call names as before; each returns a promise of { ok } or { ok: false, error }. */
export function useActions() {
  const { run } = useStore();
  return {
    addCompany: (c: MutationInput<"addCompany">) => run("addCompany", c),
    addModel: (m: MutationInput<"addModel">) => run("addModel", m),
    registerVersion: (v: MutationInput<"registerVersion">) => run("registerVersion", v),
    addEvaluation: (e: MutationInput<"addEvaluation">) => run("addEvaluation", e),
    addDeployment: (d: MutationInput<"addDeployment">) => run("addDeployment", d),
    toggleChecklist: (...a: MutationInput<"toggleChecklist">) => run("toggleChecklist", a),
    rollback: (...a: MutationInput<"rollback">) => run("rollback", a),
    addImageBatch: (b: MutationInput<"addImageBatch">) => run("addImageBatch", b),
    updateBatch: (...a: MutationInput<"updateBatch">) => run("updateBatch", a),
    raiseRequest: (r: MutationInput<"raiseRequest">) => run("raiseRequest", r),
    triageRequest: (...a: MutationInput<"triageRequest">) => run("triageRequest", a),
    proposeCycle: (...a: MutationInput<"proposeCycle">) => run("proposeCycle", a),
    approveCycle: (...a: MutationInput<"approveCycle">) => run("approveCycle", a),
    setCycleStatus: (...a: MutationInput<"setCycleStatus">) => run("setCycleStatus", a),
    updateCycle: (...a: MutationInput<"updateCycle">) => run("updateCycle", a),
    addComment: (...a: MutationInput<"addComment">) => run("addComment", a),
    updateSku: (...a: MutationInput<"updateSku">) => run("updateSku", a),
    archive: (...a: MutationInput<"archive">) => run("archive", a),
    setUser: (...a: MutationInput<"setUser">) => run("setUser", a),
    inviteUser: (...a: MutationInput<"inviteUser">) => run("inviteUser", a),
  };
}
