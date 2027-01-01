/** The underlined tabs above a record's panels. */
export function TabBar<T extends string>({
  tabs,
  value,
  onChange
}: {
  tabs: readonly T[];
  value: T;
  onChange: (tab: T) => void;
}) {
  return (
    <div className='flex gap-1 border-b' role='tablist'>
      {tabs.map((tab) => (
        <button
          key={tab}
          type='button'
          role='tab'
          aria-selected={value === tab}
          onClick={() => onChange(tab)}
          className={[
            'px-3 py-2 text-sm font-medium rounded-t-md pointer-coarse:min-h-11 -mb-px border-b-2 transition-colors',
            value === tab
              ? 'border-primary text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          ].join(' ')}
        >
          {tab.charAt(0).toUpperCase() + tab.slice(1)}
        </button>
      ))}
    </div>
  );
}
