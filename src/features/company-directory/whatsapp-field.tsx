'use client';
import { useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { Field } from '@/features/workspace/components/forms';
import { phoneCountryOptions, splitPhoneNumber } from '@/lib/phone-number';

interface WhatsAppFieldProps {
  /**
   * The full stored value – e.g. "+919876543210" (international) or a bare
   * local number.  `splitPhoneNumber` will decompose it into country + local.
   */
  defaultValue?: string | null;
  /** Called whenever the country selector or number input changes. */
  onChange?: () => void;
  disabled?: boolean;
}

/**
 * Shared WhatsApp field for every company / contact form.
 *
 * Renders two accessible controls:
 *   • A SearchSelect for the country dial code  → `name="whatsappCountry"` (hidden input)
 *   • An `<input type="tel">` for the local number → `name="whatsapp"`
 *
 * The backend accepts either:
 *   – `whatsappCountry` (ISO, e.g. "IN") + `whatsapp` (local number)
 *   – `whatsapp` alone as a full international number (e.g. "+91…")
 *
 * Both values are optional; the field as a whole is never required.
 */
export function WhatsAppField({ defaultValue, onChange, disabled }: WhatsAppFieldProps) {
  const uid = useId();
  const { country: initCountry, nationalNumber: initNumber } = splitPhoneNumber(defaultValue);
  const [country, setCountry] = useState(initCountry);

  const selectedLabel = phoneCountryOptions.find((o) => o.value === country)?.label;

  return (
    /* Stack on mobile, side-by-side from sm upward; items align to the
       bottom so the labels of unequal-height inputs sit at the same level. */
    <div className='flex flex-col gap-2 sm:flex-row sm:items-end'>
      {/* ── Country code picker ───────────────────────── */}
      <div className='sm:w-48 shrink-0'>
        {/* Field wraps SearchSelect with a visible, screen-reader-associated label. */}
        <Field label='WhatsApp country code'>
          <SearchSelect
            searchLabel='Search country code'
            options={phoneCountryOptions}
            value={country}
            selectedLabel={selectedLabel}
            placeholder='Country code'
            onValueChange={(v) => {
              setCountry(v);
              onChange?.();
            }}
            disabled={disabled}
          />
        </Field>
        {/* Hidden input so FormData serialises the ISO selection without
            any extra JS in the parent form's submit handler. */}
        <input type='hidden' name='whatsappCountry' value={country} />
      </div>

      {/* ── Local number input ────────────────────────── */}
      <div className='flex-1 space-y-1'>
        <label htmlFor={uid + '-wa-num'} className='block text-sm font-medium'>
          WhatsApp number
        </label>
        <Input
          id={uid + '-wa-num'}
          name='whatsapp'
          type='tel'
          inputMode='tel'
          defaultValue={initNumber}
          placeholder='Local number'
          maxLength={32}
          onChange={onChange}
          disabled={disabled}
        />
      </div>
    </div>
  );
}
