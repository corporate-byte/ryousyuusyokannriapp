import Link from "next/link";

export function BottomNav() {
  const items = [["/", "ホーム"], ["/transactions", "一覧"], ["/new", "手入力"], ["/settings", "設定"]];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-10 border-t bg-white pb-[env(safe-area-inset-bottom)]">
      <ul className="mx-auto grid max-w-md grid-cols-4 text-center text-sm">
        {items.map(([href, label]) => <li key={href}><Link href={href} className="block py-3">{label}</Link></li>)}
      </ul>
    </nav>
  );
}
