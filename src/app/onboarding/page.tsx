import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { OnboardingForm } from "./form";

export default async function OnboardingPage() {
  const { supabase, user } = await requireUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("*").eq("user_id", user.id).maybeSingle();
  return (
    <main className="mx-auto max-w-md p-5">
      <h1 className="mb-1 text-xl font-bold">はじめの設定</h1>
      <p className="mb-5 text-sm text-neutral-600">1分で終わります。あとから設定画面で変えられます。</p>
      <OnboardingForm defaults={profile ?? undefined} />
    </main>
  );
}
