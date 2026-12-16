"use client";

import { usePathname } from "next/navigation";

export default function AppMain({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAuthPage = pathname === "/login" || pathname.startsWith("/invite/");

  return (
    <main className={`gv-main ${isAuthPage ? "gv-main-auth" : ""}`}>
      <div className="w-full">{children}</div>
    </main>
  );
}
