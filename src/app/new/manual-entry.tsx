"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { TransactionForm, emptyValues, type AccountOption } from "@/components/transaction-form";

export function ManualEntry({ accounts }: { accounts: AccountOption[] }) {
  const router = useRouter();
  const [kind, setKind] = useState<"expense" | "income">("income");
  const [n, setN] = useState(0);
  const [done, setDone] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <div className="chips">
        <button type="button" aria-pressed={kind === "income"} onClick={() => setKind("income")}>売上</button>
        <button type="button" aria-pressed={kind === "expense"} onClick={() => setKind("expense")}>経費（領収書なし）</button>
      </div>
      {done && <p className="rounded bg-green-50 p-2 text-sm text-green-800">保存しました。続けて入力できます。</p>}
      <TransactionForm key={`${kind}-${n}`} accounts={accounts} initial={emptyValues(kind, accounts)}
        onSaved={() => { setDone(true); setN((x) => x + 1); router.refresh(); }} />
    </div>
  );
}
