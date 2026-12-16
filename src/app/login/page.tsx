import { LoginButton } from "./login-button";
import { Disclaimer } from "@/components/disclaimer";

const ERRORS: Record<string, string> = {
  no_refresh: "Googleドライブの許可が取れませんでした。もう一度ログインし、ドライブへのアクセスを許可してください。",
  token_save: "サーバーの設定に問題があります（連携情報を保存できません）。管理者に連絡してください。",
  auth: "ログインの確認に失敗しました。もう一度お試しください。",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-bold">領収書管理</h1>
      <p className="text-sm text-neutral-600">
        撮るだけで帳簿づけ。領収書の画像はあなたのGoogleドライブに保存され、運営者は見られません。
      </p>
      {error && <p className="rounded bg-red-50 p-3 text-sm text-red-700">{ERRORS[error] ?? "ログインに失敗しました。もう一度お試しください。"}（{error}）</p>}
      <LoginButton />
      <p className="text-xs text-neutral-500">
        Googleドライブは「このアプリが作ったファイルだけ」を扱う権限で連携します。ほかのファイルは見えません。
      </p>
      <Disclaimer />
    </main>
  );
}
