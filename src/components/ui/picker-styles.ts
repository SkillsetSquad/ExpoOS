/** The closed control of every picker, matching Input. */
export const controlClass =
  'border-input dark:bg-input/30 focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 data-popup-open:border-ring h-9 w-full min-w-0 rounded-lg border bg-transparent px-2.5 text-base font-normal transition-colors outline-none focus-visible:ring-3 aria-invalid:ring-3 disabled:pointer-events-none disabled:opacity-50 md:text-sm pointer-coarse:h-11';

export const triggerClass = controlClass + ' flex items-center justify-between gap-2 text-left';

/** The floating panel of every picker. */
export const popupClass =
  'bg-popover text-popover-foreground ring-foreground/10 origin-(--transform-origin) rounded-lg text-sm font-normal shadow-md ring-1 duration-100 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95';

export const listClass =
  'max-h-[min(18rem,var(--available-height))] scroll-py-1 overflow-y-auto overscroll-contain p-1 outline-none data-empty:p-0';

export const itemClass =
  'data-highlighted:bg-muted flex min-h-8 cursor-default items-center justify-between gap-3 rounded-md px-2 py-1 outline-none select-none data-disabled:opacity-50 data-selected:font-semibold pointer-coarse:min-h-11';
