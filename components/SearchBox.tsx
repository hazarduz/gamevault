"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";

export default function SearchBox({
  initialQuery,
  keep,
}: {
  initialQuery: string;
  keep: Record<string, string>;
}) {
  const router = useRouter();
  const [value, setValue] = useState(initialQuery);
  const inputRef = useRef<HTMLInputElement>(null);

  function submit(nextQuery: string) {
    const params = new URLSearchParams(keep);
    const trimmed = nextQuery.trim();
    if (trimmed) params.set("q", trimmed);
    else params.delete("q");
    const qs = params.toString();
    router.push(qs ? `/?${qs}` : "/");
  }

  return (
    <form
      action="/"
      onSubmit={(e) => {
        e.preventDefault();
        submit(value);
      }}
      className="relative flex w-full min-w-0 items-center lg:max-w-sm lg:flex-1 xl:max-w-md 2xl:max-w-lg"
    >
      {Object.entries(keep).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <Search className="pointer-events-none absolute left-3 h-4 w-4 text-mute" />
      <input
        ref={inputRef}
        type="text"
        name="q"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Search collection…"
        aria-label="Search your collection"
        className="field h-9 pl-9 pr-8 text-sm"
      />
      {value && (
        <button
          type="button"
          onClick={() => {
            setValue("");
            submit("");
            inputRef.current?.focus();
          }}
          aria-label="Clear search"
          className="absolute right-2 rounded p-0.5 text-mute transition hover:text-parchment"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </form>
  );
}
