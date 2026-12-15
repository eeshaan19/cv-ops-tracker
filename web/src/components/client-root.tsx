"use client";

import dynamic from "next/dynamic";
import type { Initial } from "@/lib/store";

// The dashboard renders in the browser (charts, date maths in the viewer's session);
// the server supplies the data snapshot for the signed-in user.
const Inner = dynamic(
  async () => {
    const [{ StoreProvider }, { Shell }] = await Promise.all([import("@/lib/store"), import("./shell")]);
    function Root({ initial, children }: { initial: Initial; children: React.ReactNode }) {
      return (
        <StoreProvider initial={initial}>
          <Shell>{children}</Shell>
        </StoreProvider>
      );
    }
    return Root;
  },
  {
    ssr: false,
    loading: () => <div className="p-8 text-[13px] text-ink-3">Loading…</div>,
  },
);

export function ClientRoot({ initial, children }: { initial: Initial; children: React.ReactNode }) {
  return <Inner initial={initial}>{children}</Inner>;
}
