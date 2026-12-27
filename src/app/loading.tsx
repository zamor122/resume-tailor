/**
 * Route-level loading shell (server component, zero client JS).
 *
 * Shown while a route segment streams in so navigation / first paint is a
 * branded skeleton in the homepage's shape instead of blank white.
 */
export default function Loading() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading page"
      className="container mx-auto max-w-6xl px-4 py-6 sm:px-6 md:px-8 md:py-10"
    >
      <div className="animate-pulse space-y-8">
        <div className="rounded-[28px] border-2 border-[#3A0C22] bg-white p-6 shadow-[0_5px_0_#3A0C22] sm:p-9">
          <div className="space-y-4">
            <div className="h-10 w-3/4 max-w-xl rounded bg-[#E5E0D8]" />
            <div className="h-10 w-1/2 max-w-md rounded bg-[#E5E0D8]" />
            <div className="h-5 w-2/3 max-w-lg rounded bg-[#E5E0D8]" />
            <div className="flex gap-3 pt-2">
              <div className="h-11 w-40 rounded-full bg-[#E5E0D8]" />
              <div className="h-11 w-40 rounded-full bg-[#E5E0D8]" />
            </div>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
          <div className="min-h-[320px] rounded-xl border-2 border-[#1C2028] bg-[#FAF7F0] p-6 shadow-[4px_4px_0px_#1C2028]">
            <div className="space-y-4">
              <div className="h-6 w-1/3 rounded bg-[#E5E0D8]" />
              <div className="h-40 rounded bg-[#E5E0D8]" />
            </div>
          </div>
          <div className="min-h-[320px] rounded-xl border-2 border-[#1C2028] bg-[#FAF7F0] p-6 shadow-[4px_4px_0px_#1C2028]">
            <div className="space-y-4">
              <div className="h-6 w-1/3 rounded bg-[#E5E0D8]" />
              <div className="h-40 rounded bg-[#E5E0D8]" />
            </div>
          </div>
        </div>
      </div>
      <span className="sr-only">Loading page…</span>
    </div>
  );
}
