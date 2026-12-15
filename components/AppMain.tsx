"use client";

import { usePathname } from "next/navigation";

export default function AppMain({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAuthPage = pathname === "/login" || pathname.startsWith("/invite/");

  return (
    <main className={`gv-main ${isAuthPage ? "gv-main-auth" : ""}`}>
      <div className="mx-auto w-full max-w-[1680px]">{children}</div>
    </main>
  );
}
