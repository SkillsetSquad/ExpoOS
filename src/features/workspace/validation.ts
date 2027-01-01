import 'server-only';
import { z } from 'zod';
import { OperationError } from '@/server/entrypoint-policy';
import { eventStatuses } from './event-types';

export function input<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success)
    throw new OperationError(400, parsed.error.issues[0]?.message ?? 'Invalid input.');
  return parsed.data;
}

export const currencies = Intl.supportedValuesOf('currency');

// Intl lists these zones under their old spellings. Show and store the current IANA names.
const renamedZones: Record<string, string> = {
  'Africa/Asmera': 'Africa/Asmara',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'America/Catamarca': 'America/Argentina/Catamarca',
  'America/Coral_Harbour': 'America/Atikokan',
  'America/Cordoba': 'America/Argentina/Cordoba',
  'America/Godthab': 'America/Nuuk',
  'America/Indianapolis': 'America/Indiana/Indianapolis',
  'America/Jujuy': 'America/Argentina/Jujuy',
  'America/Louisville': 'America/Kentucky/Louisville',
  'America/Mendoza': 'America/Argentina/Mendoza',
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'Europe/Kiev': 'Europe/Kyiv',
  'Pacific/Enderbury': 'Pacific/Kanton',
  'Pacific/Ponape': 'Pacific/Pohnpei',
  'Pacific/Truk': 'Pacific/Chuuk'
};
export function currentTimezone(zone: string) {
  return renamedZones[zone] ?? zone;
}
export const timezones = [
  ...new Set(['UTC', ...Intl.supportedValuesOf('timeZone').map(currentTimezone)])
];

export const organizationSchema = z.object({
  name: z.string().trim().min(1).max(100),
  currency: z.string().refine((value) => currencies.includes(value), 'Choose a valid currency.'),
  timezone: z
    .string()
    .transform(currentTimezone)
    .refine((value) => timezones.includes(value), 'Choose a valid timezone.')
});

const dateOnly = z.iso.date();
export const recordId = z.string().regex(/^[a-z0-9]{20,40}$/);
const amount = z
  .string()
  .regex(
    /^\d{1,15}(?:\.\d{1,3})?$/,
    'Enter a non-negative amount with at most three decimal places.'
  )
  .nullish();
const place = (limit: number) =>
  z
    .string()
    .trim()
    .max(limit)
    .nullish()
    .transform((value) => (value === '' ? null : value));
export const eventSchema = z
  .object({
    name: organizationSchema.shape.name,
    slug: z
      .string()
      .max(100)
      .regex(
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
        'Use lowercase letters, numbers and hyphens for the slug.'
      )
      .optional(),
    startDate: dateOnly.nullable(),
    endDate: dateOnly.nullable(),
    timezone: organizationSchema.shape.timezone.optional(),
    currency: organizationSchema.shape.currency.optional(),
    status: z.enum(eventStatuses).optional(),
    managerId: recordId.nullish(),
    country: place(100),
    city: place(120),
    venue: place(300),
    expectedAttendance: z.int().min(0).max(2147483647).nullish(),
    revenueTarget: amount,
    expenseBudget: amount,
    revision: z.int().nonnegative().optional()
  })
  .refine(
    ({ startDate, endDate }) =>
      (startDate === null && endDate === null) ||
      (startDate !== null && endDate !== null && startDate <= endDate),
    { message: 'Enter a complete date range with the end on or after the start.' }
  );

export const emailAddress = z.string().trim().toLowerCase().max(254).pipe(z.email());
export const invitationToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const roleSchema = z
  .object({
    role: z.enum(['ADMIN', 'STAFF']),
    grants: z
      .array(
        z.object({ eventId: recordId, permission: z.enum(['SALES', 'CHECK_IN', 'ATTENDEES']) })
      )
      .max(500)
  })
  .refine(({ role, grants }) => role === 'STAFF' || !grants.length, {
    message: 'Event assignments apply to staff.'
  });
export const inviteSchema = z.object({ email: emailAddress }).and(roleSchema);
