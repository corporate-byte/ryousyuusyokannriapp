import { appContext } from "@/lib/server/context";
import { ManualEntry } from "./manual-entry";
import { BottomNav } from "@/components/bottom-nav";

export default async function NewPage() {
  const { accounts } = await appContext();
  return (
    <main className="mx-auto max-w-md p-4 pb-28">
      <h1 className="mb-3 text-lg font-bold">手入力</h1>
      <ManualEntry accounts={accounts} />
      <BottomNav />
    </main>
  );
}
