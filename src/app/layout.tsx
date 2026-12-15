import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "領収書管理",
  description: "撮るだけで帳簿づけ。個人事業主・法人向けの領収書管理と確定申告サポート",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "領収書管理", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#1d4ed8",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ja">
      <body className="antialiased">{children}</body>
    </html>
  );
}
