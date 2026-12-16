export function PageLoading() {
  return (
    <div role="status" aria-label="正在加载页面" className="min-w-0 text-slate-600">
      <div className="mx-auto max-w-[1480px] space-y-5">
        <div className="h-8 w-56 animate-pulse rounded-xl bg-slate-200" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded-xl bg-slate-200" />
        <div className="grid gap-4 md:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          ))}
        </div>
        <div className="h-96 animate-pulse rounded-2xl border border-slate-200 bg-white" />
      </div>
    </div>
  );
}
