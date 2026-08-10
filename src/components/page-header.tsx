export function PageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        {/* Steps down on phones so a long title stays on one or two lines
            rather than dominating the first screenful. */}
        <h1 className="truncate text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
          {title}
        </h1>
        {description && (
          <p className="mt-0.5 text-sm text-slate-500 sm:mt-1">{description}</p>
        )}
      </div>
      {/* Actions scroll horizontally instead of wrapping into a tall stack
          that pushes the page content below the fold. */}
      {children && (
        <div className="table-scroll -mx-3 flex gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0 [&>*]:shrink-0">
          {children}
        </div>
      )}
    </div>
  );
}
