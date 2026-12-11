import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import Sidebar from "@/components/Sidebar";
import AutoUpdateCheck from "@/components/AutoUpdateCheck";

// Self-hosted (next/font/local) rather than next/font/google: the Docker
// build was intermittently failing when the Google Fonts CDN fetch that
// next/font/google does at build time didn't come back cleanly — these
// are the exact same files (Space Grotesk 500/700, Inter variable, latin
// subset), just vendored so the build has no live network dependency.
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
  description: "Your physical game collection, catalogued.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body className="bg-ink font-body text-parchment min-h-screen">
        <Sidebar />
        <main className="min-h-screen px-4 pb-24 pt-[68px] sm:px-6 lg:ml-56 lg:px-8 lg:pt-8">
          {children}
        </main>
        <AutoUpdateCheck />
      </body>
    </html>
  );
}
