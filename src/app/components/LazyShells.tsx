"use client";

/**
 * Loading shells for `next/dynamic(..., { ssr: false })` children.
 *
 * Without a `loading` fallback, a lazy child renders literally nothing until
 * its chunk arrives, which reads as a blank white page/panel on slow
 * connections. Every ssr:false dynamic import on the homepage must pass one
 * of these shells so first paint always shows branded structure.
 */

export function ModalShell({ label = "Loading dialog" }: { label?: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    >
      <div className="w-full max-w-md rounded-xl border-2 border-[#1C2028] bg-[#FAF7F0] p-6 shadow-[4px_4px_0px_#1C2028]">
        <div className="animate-pulse space-y-4">
          <div className="h-6 w-1/2 rounded bg-[#E5E0D8]" />
          <div className="h-11 rounded bg-[#E5E0D8]" />
          <div className="h-11 rounded bg-[#E5E0D8]" />
          <div className="h-11 w-2/3 rounded bg-[#E5E0D8]" />
        </div>
        <span className="sr-only">{label}…</span>
      </div>
    </div>
  );
}

export function PanelShell({
  label = "Loading",
  className = "",
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className={`rounded-xl border-2 border-[#1C2028] bg-[#FAF7F0] p-6 shadow-[4px_4px_0px_#1C2028] ${className}`}
    >
      <div className="animate-pulse space-y-4">
        <div className="h-6 w-1/3 rounded bg-[#E5E0D8]" />
        <div className="h-4 w-full rounded bg-[#E5E0D8]" />
        <div className="h-4 w-5/6 rounded bg-[#E5E0D8]" />
        <div className="h-4 w-2/3 rounded bg-[#E5E0D8]" />
      </div>
      <span className="sr-only">{label}…</span>
    </div>
  );
}
