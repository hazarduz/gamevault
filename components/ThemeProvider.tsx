"use client";

import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { usePathname } from "next/navigation";

export type ThemeChoice = "dark" | "light" | "system";
export type ResolvedTheme = "dark" | "light";

interface ThemeContextValue {
  theme: ThemeChoice;
  resolved: ResolvedTheme;
  setTheme: (next: ThemeChoice, persistRemote?: boolean) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: "dark",
  resolved: "dark",
  setTheme: () => {},
});

function resolveTheme(choice: ThemeChoice): ResolvedTheme {
  if (choice === "light" || choice === "dark") return choice;
  if (typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: light)").matches) {
    return "light";
  }
  return "dark";
}

function applyThemeToDom(choice: ThemeChoice): ResolvedTheme {
  const res = resolveTheme(choice);
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", res);
  }
  return res;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAuthPage = pathname === "/login" || pathname.startsWith("/invite/");
  const [theme, setThemeState] = useState<ThemeChoice>("dark");
  const [resolved, setResolved] = useState<ResolvedTheme>("dark");

  useEffect(() => {
    const stored = (localStorage.getItem("gv-theme") as ThemeChoice | null) ?? "dark";
    const valid: ThemeChoice =
      stored === "light" || stored === "dark" || stored === "system" ? stored : "dark";
    setThemeState(valid);
    setResolved(applyThemeToDom(valid));

    if (isAuthPage) return;

    // Sync from server user preferences when signed in.
    fetch("/api/prefs")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.theme === "dark" || d?.theme === "light" || d?.theme === "system") {
          localStorage.setItem("gv-theme", d.theme);
          setThemeState(d.theme);
          setResolved(applyThemeToDom(d.theme));
        }
      })
      .catch(() => {});
  }, [isAuthPage]);

  useEffect(() => {
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => setResolved(applyThemeToDom("system"));
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  const setTheme = useCallback((next: ThemeChoice, persistRemote = true) => {
    setThemeState(next);
    localStorage.setItem("gv-theme", next);
    setResolved(applyThemeToDom(next));
    if (persistRemote) {
      fetch("/api/prefs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme: next }),
      }).catch(() => {});
    }
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, resolved, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
