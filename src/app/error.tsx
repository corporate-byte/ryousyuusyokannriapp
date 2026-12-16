"use client";

// 画面の表示中にエラーが起きたとき、白い画面にせず内容を出す
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
      <h1 className="text-lg font-bold">エラーが起きました</h1>
      <p className="rounded bg-red-50 p-3 text-sm text-red-800">{error.message || "原因不明のエラー"}</p>
      {error.digest && <p className="text-xs text-neutral-500">エラー番号：{error.digest}</p>}
      <button className="btn-primary" onClick={reset}>もう一度</button>
      <a className="btn-secondary text-center" href="/login">ログイン画面へ</a>
    </main>
  );
}
