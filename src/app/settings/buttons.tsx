"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";

export function ResyncButton() {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const year = new Date().getFullYear();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex gap-2">
        {[year, year - 1].map((y) => (
          <button key={y} className="btn-secondary flex-1" disabled={busy} onClick={async () => {
            setBusy(true); setMsg(null);
            const res = await fetch("/api/sheets/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ year: y }) });
            const b = await res.json();
            setBusy(false);
            setMsg(res.ok ? `${y}年度の ${b.rows} 件を反映しました` : b.error);
            router.refresh();
          }}>{y}年度を反映</button>
        ))}
      </div>
      {msg && <p className="text-xs">{msg}</p>}
    </div>
  );
}

export function LogoutButton() {
  const router = useRouter();
  return (
    <button className="text-sm text-neutral-500" onClick={async () => { await supabaseBrowser().auth.signOut(); router.push("/login"); }}>
      ログアウト
    </button>
  );
}
