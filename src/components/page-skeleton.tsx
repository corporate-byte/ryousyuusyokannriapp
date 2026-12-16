import { BottomNav } from "./bottom-nav";

// 画面を切り替えた瞬間に出す仮の表示（データが届くまでの間、押しても反応がないように見えるのを防ぐ）
export function PageSkeleton({ title }: { title: string }) {
  return (
    <main className="mx-auto flex max-w-md flex-col gap-4 p-4 pb-28" aria-busy>
      <h1 className="text-lg font-bold">{title}</h1>
      <div className="h-16 animate-pulse rounded-lg bg-neutral-100" />
      <div className="h-28 animate-pulse rounded-lg bg-neutral-100" />
      <div className="h-40 animate-pulse rounded-lg bg-neutral-100" />
      <BottomNav />
    </main>
  );
}
