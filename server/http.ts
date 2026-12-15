import { NextRequest, NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import { Prisma } from "@prisma/client";
import { getCurrentUser } from "@/lib/session";
import { isAdmin } from "@/lib/tenant";
import { prisma } from "@/lib/prisma";

// --- Structured Error Hierarchy -----------------------------------------

export class AppError extends Error {
  constructor(
    message: string,
    public readonly status: number = 500,
    public readonly code: string = "INTERNAL_ERROR",
    public readonly details?: unknown
  ) {
    super(message);
    this.name = "AppError";
  }
}

export class BadRequestError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 400, "BAD_REQUEST", details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Not signed in.") {
    super(message, 401, "UNAUTHORIZED");
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "You do not have permission to perform this action.") {
    super(message, 403, "FORBIDDEN");
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Not found.") {
    super(message, 404, "NOT_FOUND");
  }
}

export class ConflictError extends AppError {
  constructor(message: string) {
    super(message, 409, "CONFLICT");
  }
}

export class UpstreamError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 502, "UPSTREAM_ERROR", details);
  }
}

// --- Route Wrapper & Validation Helpers ---------------------------------

export function errorResponse(err: unknown): NextResponse {
  if (err instanceof AppError) {
    return NextResponse.json(
      {
        error: err.message,
        code: err.code,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
      { status: err.status }
    );
  }

  if (err instanceof ZodError) {
    const first = err.issues[0];
    const field = first?.path?.length ? `${first.path.join(".")}: ` : "";
    return NextResponse.json(
      {
        error: `${field}${first?.message ?? "Invalid request payload."}`,
        code: "VALIDATION_ERROR",
        details: err.issues,
      },
      { status: 400 }
    );
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      return NextResponse.json(
        { error: "A matching record already exists.", code: "CONFLICT" },
        { status: 409 }
      );
    }
    if (err.code === "P2025") {
      return NextResponse.json(
        { error: "Record not found.", code: "NOT_FOUND" },
        { status: 404 }
      );
    }
  }

  const message = err instanceof Error ? err.message : String(err);
  console.error("[GameVault API Error]", err);
  return NextResponse.json(
    { error: message || "Internal server error.", code: "INTERNAL_ERROR" },
    { status: 500 }
  );
}

export function withApiHandler<TContext = unknown>(
  handler: (req: NextRequest, ctx: TContext) => Promise<Response>
) {
  return async (req: NextRequest, ctx: TContext): Promise<Response> => {
    try {
      return await handler(req, ctx);
    } catch (err) {
      return errorResponse(err);
    }
  };
}

export async function parseJsonBody<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new BadRequestError("Request body must be valid JSON.");
  }
  return schema.parse(raw);
}

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) throw new UnauthorizedError();
  return user;
}

export async function requireAdmin() {
  const user = await requireUser();
  if (!isAdmin(user)) {
    throw new ForbiddenError("Only the site admin can perform this action.");
  }
  return user;
}

export async function requireOwnedGame(gameId: string, userId: string) {
  const game = await prisma.game.findUnique({ where: { id: gameId } });
  if (!game || game.userId !== userId) {
    throw new NotFoundError("Game not found.");
  }
  return game;
}

export function requireCronSecret(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    throw new AppError("CRON_SECRET is not set — scheduled sync is disabled.", 500, "CRON_DISABLED");
  }
  if (req.headers.get("x-cron-secret") !== secret) {
    throw new UnauthorizedError("Invalid cron secret.");
  }
}

// --- Per-Provider Rate Limiter & Resilient HTTP Client ------------------

interface BucketState {
  nextAvailableAt: number;
}

const globalBuckets = globalThis as unknown as {
  __gvRateBuckets?: Map<string, BucketState>;
};

const rateBuckets = globalBuckets.__gvRateBuckets ?? new Map<string, BucketState>();
globalBuckets.__gvRateBuckets = rateBuckets;

const PROVIDER_MIN_GAP_MS: Record<string, number> = {
  steam: 180, // ~5.5 req/s keeps well inside Steam's burst limits
  psn: 220, // ~4.5 req/s avoids Sony throttling
  igdb: 270, // IGDB hard limit is 4 req/s
  ra: 250, // RetroAchievements courtesy throttle
  steamgriddb: 150,
};

export async function acquireRateSlot(provider: string): Promise<void> {
  const gap = PROVIDER_MIN_GAP_MS[provider] ?? 100;
  const now = Date.now();
  const bucket = rateBuckets.get(provider) ?? { nextAvailableAt: now };
  const scheduled = Math.max(now, bucket.nextAvailableAt);
  bucket.nextAvailableAt = scheduled + gap;
  rateBuckets.set(provider, bucket);

  const waitMs = scheduled - now;
  if (waitMs > 0) {
    await sleep(waitMs);
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface ResilientFetchOptions extends RequestInit {
  timeoutMs?: number;
  retries?: number;
  provider?: keyof typeof PROVIDER_MIN_GAP_MS | string;
}

/**
 * HTTP fetch with AbortController timeouts, per-provider pacing, and
 * exponential backoff on 429 / 5xx transient responses.
 */
export async function resilientFetch(
  url: string,
  opts: ResilientFetchOptions = {}
): Promise<Response> {
  const { timeoutMs = 20_000, retries = 2, provider, ...init } = opts;

  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (provider) await acquireRateSlot(provider);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        cache: "no-store",
        ...init,
        signal: controller.signal,
      });
      clearTimeout(timer);

      if ((res.status === 429 || res.status >= 502) && attempt < retries) {
        const retryAfter = Number(res.headers.get("retry-after"));
        const delayMs =
          Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(retryAfter * 1000, 10_000)
            : Math.min(1000 * Math.pow(2, attempt) + Math.random() * 250, 8_000);
        await sleep(delayMs);
        continue;
      }

      return res;
    } catch (err: any) {
      clearTimeout(timer);
      lastErr = err;
      const isAbort = err?.name === "AbortError";
      if (attempt < retries) {
        await sleep(Math.min(750 * Math.pow(2, attempt), 5_000));
        continue;
      }
      if (isAbort) {
        throw new UpstreamError(`Request timed out after ${Math.round(timeoutMs / 1000)}s.`);
      }
      throw err;
    }
  }

  throw lastErr instanceof Error ? lastErr : new UpstreamError("Upstream request failed.");
}

export async function runWithTimeout<T>(
  work: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((_, reject) => {
        timer = setTimeout(
          () => reject(new UpstreamError(`${label} timed out after ${Math.round(ms / 1000)}s.`)),
          ms
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
