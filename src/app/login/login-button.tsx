"use client";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

export function LoginButton() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="btn-primary"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await supabaseBrowser().auth.signInWithOAuth({
          provider: "google",
          options: {
            redirectTo: `${location.origin}/auth/callback`,
            scopes: "https://www.googleapis.com/auth/drive.file",
            // リフレッシュトークンを毎回受け取るため
            queryParams: { access_type: "offline", prompt: "consent" },
          },
        });
      }}
    >
      {busy ? "移動中…" : "Googleでログイン"}
    </button>
  );
}
