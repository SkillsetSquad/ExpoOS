'use client';

import { Autocomplete } from '@base-ui/react/autocomplete';
import { IconSelector } from '@tabler/icons-react';

import { controlClass, itemClass, listClass, popupClass } from '@/components/ui/picker-styles';
import { cn } from '@/lib/utils';

type Props = {
  suggestions: string[];
  value: string;
  onValueChange: (value: string) => void;
  maxLength?: number;
};

/** A text field that suggests from a list and still accepts anything typed. */
function SuggestInput({ suggestions, value, onValueChange, maxLength }: Props) {
  const { contains } = Autocomplete.useFilter();
  return (
    // One box in the parent's eyes, so its spacing skips the hidden elements beside the trigger.
    <div className='contents'>
      <Autocomplete.Root
        items={suggestions}
        value={value}
        onValueChange={(next, details) => {
          // Escape on a closed list empties the field by default, losing the saved answer.
          if (details.reason === 'escape-key') details.cancel();
          else onValueChange(next);
        }}
        // A finished answer shows the whole list again, so it can be changed by picking.
        filter={(item, query) => suggestions.includes(query) || contains(item, query)}
        openOnInputClick
      >
        <div className='relative'>
          <Autocomplete.Input maxLength={maxLength} className={cn(controlClass, 'pr-9')} />
          {/* A pointer shortcut for what the field already does. Hidden so that it stays out of
              the name a surrounding label gives the field. */}
          <Autocomplete.Trigger
            aria-hidden
            className='text-muted-foreground absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-lg disabled:pointer-events-none disabled:opacity-50'
          >
            <IconSelector className='size-4' aria-hidden />
          </Autocomplete.Trigger>
        </div>
        <Autocomplete.Portal>
          <Autocomplete.Positioner
            className='isolate z-50 outline-none'
            sideOffset={4}
            align='start'
          >
            <Autocomplete.Popup
              className={cn(
                popupClass,
                'w-(--anchor-width) max-w-(--available-width) data-empty:hidden'
              )}
            >
              <Autocomplete.List className={listClass}>
                {(item: string) => (
                  <Autocomplete.Item key={item} value={item} className={itemClass}>
                    {item}
                  </Autocomplete.Item>
                )}
              </Autocomplete.List>
            </Autocomplete.Popup>
          </Autocomplete.Positioner>
        </Autocomplete.Portal>
      </Autocomplete.Root>
    </div>
  );
}

export { SuggestInput };
