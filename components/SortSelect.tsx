"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { SORT_OPTIONS, DEFAULT_SORT, type SortValue } from "@/lib/sort-games";

// The home page is a server component, so reordering happens by pushing
// `?sort=` into the URL and letting it re-render. The current search
// term (`q`) is preserved.
export default function SortSelect({ current }: { current: SortValue }) {
  const router = useRouter();
  // Copies every current param (q, platform, …) so only `sort` changes.
  const searchParams = useSearchParams();

  function onChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const params = new URLSearchParams(searchParams.toString());
    if (e.target.value === DEFAULT_SORT) {
      params.delete("sort");
    } else {
      params.set("sort", e.target.value);
    }
    params.delete("page"); // a re-sorted collection can easily no longer have a page this far in
    const qs = params.toString();
    router.push(qs ? `/?${qs}` : "/");
  }

  return (
    <label className="flex items-center gap-2 text-sm text-mute">
      <span className="whitespace-nowrap">Sort by</span>
      <select value={current} onChange={onChange} className="field sm:w-56">
        {SORT_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
