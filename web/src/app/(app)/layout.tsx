import { redirect } from "next/navigation";
import { ClientRoot } from "@/components/client-root";
import { currentUser } from "@/server/auth";
import { withSystem } from "@/server/db";
import { snapshotFor } from "@/server/mutate";
import { isSampleMode } from "@/server/seed";

// Every page in this group needs a signed-in, active user. The data each user receives
// is read through row-level security as that user.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await currentUser();
  if (!me) redirect("/login");
  const [db, sample] = await Promise.all([snapshotFor(me), withSystem((q) => isSampleMode(q))]);
  return <ClientRoot initial={{ db, meId: me.id, sample }}>{children}</ClientRoot>;
}
