"use client";

import { useEffect, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Logo from "@/components/Logo";

function safeNext(raw: string | null): string {
  if (raw && raw.startsWith("/") && !raw.startsWith("//")) return raw;
  return "/";
}

function LoginForm() {
  const searchParams = useSearchParams();
  const [checking, setChecking] = useState(true);
  const [isFirstRun, setIsFirstRun] = useState(false);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetch("/api/auth/status")
      .then((r) => r.json())
      .then((data) => setIsFirstRun(!data.hasUser))
      .finally(() => setChecking(false));
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (isFirstRun && password !== confirmPassword) {
      setError("Passwords don't match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(isFirstRun ? "/api/auth/register" : "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Something went wrong.");
      window.location.assign(safeNext(searchParams.get("next")));
    } catch (e: any) {
      setError(e.message);
      setSubmitting(false);
    }
  }

  if (checking) {
    return (
      <div className="flex min-h-[75vh] items-center justify-center">
        <p className="text-sm text-mute">Loading…</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-[80vh] items-center justify-center px-4">
      <div className="gv-surface w-full max-w-md p-7 sm:p-8">
        <div className="mb-6 flex items-center gap-2.5">
          <Logo size={36} />
          <span className="font-display text-2xl font-bold tracking-tight text-parchment">
            Game<span className="text-amber">Vault</span>
          </span>
        </div>

        <h1 className="font-display text-2xl font-bold text-parchment">
          {isFirstRun ? "Create admin account" : "Welcome back"}
        </h1>
        <p className="mt-1 text-sm text-mute">
          {isFirstRun
            ? "Set up the primary administrator account for this GameVault instance."
            : "Sign in to access your collection, trophies, and synced libraries."}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="label">Username</label>
            <input
              className="field"
              required
              autoFocus
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>
          <div>
            <label className="label">Password</label>
            <input
              type="password"
              className="field"
              required
              minLength={isFirstRun ? 8 : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {isFirstRun && (
            <div>
              <label className="label">Confirm password</label>
              <input
                type="password"
                className="field"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
          )}

          {error && (
            <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
              {error}
            </p>
          )}

          <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5">
            {submitting ? "Please wait…" : isFirstRun ? "Create account" : "Sign in"}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<p className="text-mute">Loading…</p>}>
      <LoginForm />
    </Suspense>
  );
}
