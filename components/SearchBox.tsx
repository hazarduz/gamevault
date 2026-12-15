"use client";

import { useEffect, useRef, useState } from "react";

// Icon-only by default — expands into a text field on click (or stays
// expanded if a search is already active) rather than taking up a
// permanent row of its own. A real <form> GET to "/", so it works without
// JS too; only the open/closed animation is client-side.
export default function SearchBox({
  initialQuery,
  keep,
}: {
  initialQuery: string;
  keep: Record<string, string>;
}) {
  const [open, setOpen] = useState(!!initialQuery);
  const inputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  return (
    <form ref={formRef} action="/" className="flex items-center">
      {Object.entries(keep).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <input
        ref={inputRef}
        type="text"
        name="q"
        defaultValue={initialQuery}
        placeholder="Search your collection…"
        onBlur={(e) => {
          if (!e.target.value) setOpen(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.currentTarget.value = "";
            setOpen(false);
            e.currentTarget.blur();
          }
        }}
        className={`field h-9 py-0 transition-all duration-300 ease-out ${
          open
            ? "mr-2 w-48 px-3 opacity-100 sm:w-64"
            : "pointer-events-none mr-0 w-0 border-0 px-0 opacity-0"
        }`}
      />
      {/* Always type="button" — toggling it to "submit" on the same click
          that opens the box was the bug: React applying that DOM change
          synchronously mid-click let the browser treat that very click as
          a submit too, instantly posting the (empty) form and collapsing
          the box right back. Pressing Enter in the field still submits
          normally (a lone text field does that natively); a second click
          on the icon while already open submits explicitly instead. */}
      <button
        type="button"
        onClick={() => {
          if (!open) setOpen(true);
          else formRef.current?.requestSubmit();
        }}
        aria-label="Search your collection"
        className="btn-secondary flex h-9 w-9 flex-shrink-0 items-center justify-center p-0"
      >
        <svg
          viewBox="0 0 20 20"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="9" cy="9" r="6" />
          <path d="m17 17-4.35-4.35" />
        </svg>
      </button>
    </form>
  );
}
