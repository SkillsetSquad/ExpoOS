'use client';

import { Combobox } from '@base-ui/react/combobox';
import { IconCheck, IconSearch, IconSelector } from '@tabler/icons-react';

import { itemClass, listClass, popupClass, triggerClass } from '@/components/ui/picker-styles';
import type { Option } from '@/components/ui/select';
import { cn } from '@/lib/utils';

type Props = {
  options: Option[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Sends the value with a surrounding form. */
  name?: string;
  disabled?: boolean;
  className?: string;
  searchLabel: string;
  portalContainer?: Combobox.Portal.Props['container'];
  /** Forwarded to the trigger button so a <label htmlFor> can target it. */
  id?: string;
  /** Called with the raw search string as the user types; enables server-side
   *  filtering and disables the built-in client filter. */
  onSearchChange?: (query: string) => void;
  /** Shown while nothing is chosen. */
  placeholder?: string;
  /** The chosen option's label, for when a search has left it out of `options`. */
  selectedLabel?: string;
};

/** A dropdown with a search field, for lists too long to scroll. */
function SearchSelect({
  options,
  value,
  defaultValue,
  onValueChange,
  className,
  searchLabel,
  portalContainer,
  id,
  onSearchChange,
  placeholder,
  selectedLabel,
  ...props
}: Props) {
  // A stored value that has left the list stays visible until someone replaces it.
  const find = (wanted: string) =>
    options.find((option) => option.value === wanted) ??
    (wanted || selectedLabel ? { value: wanted, label: selectedLabel ?? wanted } : null);
  const selected = value === undefined ? undefined : find(value);

  return (
    // One box in the parent's eyes, so its spacing skips the hidden elements beside the trigger.
    <div className='contents'>
      <Combobox.Root<Option>
        items={options}
        value={selected}
        defaultValue={defaultValue === undefined ? undefined : find(defaultValue)}
        isItemEqualToValue={(item, current) => item.value === current.value}
        onValueChange={(next) => {
          if (next) onValueChange?.(next.value);
        }}
        onInputValueChange={onSearchChange ? (val) => onSearchChange(val) : undefined}
        // Disable built-in client filter when the caller handles search server-side.
        filter={onSearchChange ? null : undefined}
        autoHighlight
        {...props}
      >
        <Combobox.Trigger id={id} data-slot='search-select' className={cn(triggerClass, className)}>
          <span className='in-data-placeholder:text-muted-foreground truncate'>
            <Combobox.Value placeholder={placeholder} />
          </span>
          <IconSelector className='text-muted-foreground size-4 shrink-0' aria-hidden />
        </Combobox.Trigger>
        <Combobox.Portal container={portalContainer}>
          <Combobox.Positioner className='isolate z-50 outline-none' sideOffset={4} align='start'>
            <Combobox.Popup
              className={cn(popupClass, 'w-(--anchor-width) max-w-(--available-width) min-w-64')}
            >
              <div className='flex items-center gap-2 border-b px-2.5'>
                <IconSearch className='text-muted-foreground size-4 shrink-0' aria-hidden />
                <Combobox.Input
                  aria-label={searchLabel}
                  placeholder={searchLabel}
                  className='placeholder:text-muted-foreground h-9 w-full min-w-0 bg-transparent text-base outline-none md:text-sm pointer-coarse:h-11'
                />
              </div>
              <Combobox.Empty>
                <p className='text-muted-foreground px-3 py-3'>No matches. Try another spelling.</p>
              </Combobox.Empty>
              <Combobox.List className={listClass}>
                {(option: Option) => (
                  <Combobox.Item key={option.value} value={option} className={itemClass}>
                    <span className='break-words'>{option.label}</span>
                    <Combobox.ItemIndicator className='text-teal shrink-0'>
                      <IconCheck className='size-4' aria-hidden />
                    </Combobox.ItemIndicator>
                  </Combobox.Item>
                )}
              </Combobox.List>
            </Combobox.Popup>
          </Combobox.Positioner>
        </Combobox.Portal>
      </Combobox.Root>
    </div>
  );
}

export { SearchSelect };
