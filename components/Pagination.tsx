import Link from "next/link";

// Plain server-rendered links (no client state needed, unlike SortSelect/
// ViewSelect which drive a <select>/toggle) — Prev/Next just build a new
// `?page=` on top of whatever other params the page already has.
export default function Pagination({
  page,
  totalPages,
  keep,
}: {
  page: number;
  totalPages: number;
  keep: Record<string, string>;
}) {
  if (totalPages <= 1) return null;

  function hrefFor(p: number) {
    const params = new URLSearchParams(keep);
    if (p > 1) params.set("page", String(p));
    const qs = params.toString();
    return qs ? `/?${qs}` : "/";
  }

  const atStart = page <= 1;
  const atEnd = page >= totalPages;

  return (
    <div className="mt-6 flex items-center justify-center gap-3">
      <Link
        href={hrefFor(page - 1)}
        aria-disabled={atStart}
        tabIndex={atStart ? -1 : undefined}
        className={`btn-secondary text-xs ${atStart ? "pointer-events-none opacity-40" : ""}`}
      >
        ← Previous
      </Link>
      <span className="text-sm text-mute">
        Page {page} of {totalPages}
      </span>
      <Link
        href={hrefFor(page + 1)}
        aria-disabled={atEnd}
        tabIndex={atEnd ? -1 : undefined}
        className={`btn-secondary text-xs ${atEnd ? "pointer-events-none opacity-40" : ""}`}
      >
        Next →
      </Link>
    </div>
  );
}
