export function PageLoading({ dashboard = false }: { dashboard?: boolean }) {
  return (
    <div role="status" aria-label="正在加载页面" className="loading-layout dashboard-layout min-w-0 space-y-4">
      <div className="flex h-10 items-center justify-between gap-3">
        <div className="placeholder h-7 w-32 rounded-lg bg-slate-200" />
        <div className="placeholder h-10 w-28 rounded-lg bg-slate-200" />
      </div>
      {dashboard ? (
        <div className="ui-panel dashboard-tasks grid grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="space-y-3 p-4">
              <div className="placeholder h-3.5 w-20 rounded bg-slate-200" />
              <div className="placeholder h-6 w-1/2 rounded bg-slate-200" />
              <div className="placeholder hidden h-3 w-2/3 rounded bg-slate-100 xl:block" />
            </div>
          ))}
        </div>
      ) : (
        <div className="ui-panel grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => <div key={i} className="placeholder h-10 rounded-lg bg-slate-100" />)}
        </div>
      )}
      <div className="ui-panel p-4">
        <div className="placeholder mb-4 h-10 w-full max-w-sm rounded-lg bg-slate-100" />
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="grid h-16 grid-cols-3 items-center gap-6 border-t border-slate-100 sm:grid-cols-5">
            <div className="placeholder h-4 w-4/5 rounded bg-slate-200" />
            <div className="placeholder h-4 rounded bg-slate-100" />
            <div className="placeholder hidden h-4 rounded bg-slate-100 sm:block" />
            <div className="placeholder hidden h-4 w-2/3 rounded bg-slate-100 sm:block" />
            <div className="placeholder ml-auto h-7 w-3/4 rounded-lg bg-slate-100" />
          </div>
        ))}
      </div>
    </div>
  );
}
