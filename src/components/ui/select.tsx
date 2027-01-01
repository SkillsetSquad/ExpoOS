'use client';

import { Select as SelectPrimitive } from '@base-ui/react/select';
import { IconCheck, IconSelector } from '@tabler/icons-react';

import { itemClass, listClass, popupClass, triggerClass } from '@/components/ui/picker-styles';
import { cn } from '@/lib/utils';

export type Option = { value: string; label: string; disabled?: boolean };

type Props = {
  options: Option[];
  /** Keeps the popup inside an enclosing modal when needed. */
  portalContainer?: SelectPrimitive.Portal.Props['container'];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Sends the value with a surrounding form. */
  name?: string;
  /** Lets a separate label point at the control. */
  id?: string;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
};

/** A dropdown for short fixed lists. Long lists use SearchSelect. */
function Select({
  options,
  onValueChange,
  className,
  portalContainer,
  'aria-label': label,
  ...props
}: Props) {
  return (
    // One box in the parent's eyes, so its spacing skips the hidden elements beside the trigger.
    <div className='contents'>
      <SelectPrimitive.Root
        items={options}
        onValueChange={(next) => {
          if (next !== null) onValueChange?.(next);
        }}
        {...props}
      >
        <SelectPrimitive.Trigger
          data-slot='select'
          aria-label={label}
          className={cn(triggerClass, className)}
        >
          <SelectPrimitive.Value className='truncate' />
          <SelectPrimitive.Icon className='text-muted-foreground shrink-0'>
            <IconSelector className='size-4' aria-hidden />
          </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>
        <SelectPrimitive.Portal container={portalContainer}>
          <SelectPrimitive.Positioner
            className='isolate z-50 outline-none'
            sideOffset={4}
            alignItemWithTrigger={false}
          >
            <SelectPrimitive.Popup
              className={cn(popupClass, 'max-w-(--available-width) min-w-(--anchor-width)')}
            >
              <SelectPrimitive.List className={listClass}>
                {options.map((option) => (
                  <SelectPrimitive.Item
                    key={option.value}
                    value={option.value}
                    disabled={option.disabled}
                    className={itemClass}
                  >
                    <SelectPrimitive.ItemText className='break-words'>
                      {option.label}
                    </SelectPrimitive.ItemText>
                    <SelectPrimitive.ItemIndicator className='text-teal shrink-0'>
                      <IconCheck className='size-4' aria-hidden />
                    </SelectPrimitive.ItemIndicator>
                  </SelectPrimitive.Item>
                ))}
              </SelectPrimitive.List>
            </SelectPrimitive.Popup>
          </SelectPrimitive.Positioner>
        </SelectPrimitive.Portal>
      </SelectPrimitive.Root>
    </div>
  );
}

export { Select };
