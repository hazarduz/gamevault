"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { ArrowUpDown } from "lucide-react";
import { SORT_OPTIONS, DEFAULT_SORT, type SortValue } from "@/lib/sort-games";

export default function SortSelect({ current }: { current: SortValue }) {
  const router = useRouter();
  const searchParams = useSearchParams();

  function onChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const params = new URLSearchParams(searchParams.toString());
    if (e.target.value === DEFAULT_SORT) params.delete("sort");
    else params.set("sort", e.target.value);
    params.delete("page");
    const qs = params.toString();
    router.push(qs ? `/?${qs}` : "/");
  }

  return (
    <div className="relative flex w-full items-center sm:w-auto">
      <ArrowUpDown className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-mute" />
      <select
        value={current}
        onChange={onChange}
        aria-label="Sort collection"
        className="field h-9 w-full min-w-0 pl-8 pr-7 text-xs sm:w-auto sm:min-w-[10.5rem]"
      >
        {SORT_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
