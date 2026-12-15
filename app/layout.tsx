import type { Metadata } from "next";
import { Suspense } from "react";
import localFont from "next/font/local";
import "./globals.css";
import Sidebar from "@/components/Sidebar";
import AutoUpdateCheck from "@/components/AutoUpdateCheck";
import { ThemeProvider } from "@/components/ThemeProvider";
import { SyncProvider } from "@/components/SyncProvider";
import AppMain from "@/components/AppMain";

const display = localFont({
  src: [
    { path: "./fonts/SpaceGrotesk-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/SpaceGrotesk-700.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-display",
});

const body = localFont({
  src: "./fonts/Inter-Variable.woff2",
  weight: "100 900",
  variable: "--font-body",
});

export const metadata: Metadata = {
  title: "GameVault",
  description: "Your physical and digital game collection, trophies, and achievements in one vault.",
};

// Blocking pre-paint theme & sidebar init script — prevents flash of wrong theme or layout shift.
const INIT_SCRIPT = `
(function() {
  try {
    var t = localStorage.getItem('gv-theme') || 'dark';
    var resolved = t === 'system'
      ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
      : (t === 'light' ? 'light' : 'dark');
    document.documentElement.setAttribute('data-theme', resolved);
    var c = localStorage.getItem('gv-sidebar-collapsed');
    if (c === 'true' || (c === null && window.innerWidth >= 768 && window.innerWidth < 1180)) {
      document.documentElement.setAttribute('data-sidebar-collapsed', 'true');
    }
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-ink font-body text-parchment antialiased">
        <ThemeProvider>
          <SyncProvider>
            <Suspense fallback={null}>
              <Sidebar />
            </Suspense>
            <AppMain>{children}</AppMain>
            <AutoUpdateCheck />
          </SyncProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
