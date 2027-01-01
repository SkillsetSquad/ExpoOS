import 'server-only';
import { z } from 'zod';
import { internationalPhoneNumber } from '@/lib/phone-number';
import { OperationError } from '@/server/entrypoint-policy';
import { currencies, recordId } from '@/features/workspace/validation';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null);

const email = optionalText(254)
  .refine((value) => !value || z.email().safeParse(value).success, 'Enter a valid email.')
  .transform((value) => value?.toLowerCase() ?? null);

const whatsappFields = {
  whatsapp: optionalText(64),
  whatsappCountry: z.string().trim().toUpperCase().max(2).nullish()
};

export function whatsappNumber(value: string | null, country?: string | null) {
  if (!value) return null;
  const number = internationalPhoneNumber(value, country ?? '');
  if (!number)
    throw new OperationError(
      400,
      'Choose a country code and enter a phone number, or enter the full number starting with +.'
    );
  return number;
}

function isHttpWebsite(value: string) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

const website = optionalText(2048)
  .transform((value) =>
    value && !/^[a-z][a-z\d+.-]*:\/\//i.test(value) ? 'https://' + value : value
  )
  .refine((value) => !value || isHttpWebsite(value), 'Enter a valid HTTP or HTTPS website.')
  .transform((value) => value && new URL(value).href);

export const companyId = z.object({ companyId: recordId });
export const revision = z.int().nonnegative();
export const companyFields = z.object({
  name: z.string().trim().min(1).max(160),
  website,
  industry: optionalText(100),
  country: optionalText(100),
  email,
  ...whatsappFields,
  billingName: optionalText(160),
  billingTaxId: optionalText(100),
  billingEmail: email,
  billingAddress: optionalText(1000),
  billingCountry: optionalText(100).optional(),
  billingCity: optionalText(120).optional(),
  billingPostalCode: optionalText(32).optional(),
  managerId: recordId.nullish().transform((value) => value ?? null),
  allowDuplicate: z.boolean().optional()
});

export const companyUpdate = companyFields.extend({ ...companyId.shape, revision });

const contactDetails = z.object({
  name: z.string().trim().min(1).max(160),
  title: optionalText(120),
  email,
  ...whatsappFields
});

export const contactFields = contactDetails.extend(companyId.shape);
export const contactUpdate = contactFields.extend({ contactId: recordId, revision });
export const companyCreationContacts = z.object({
  contacts: z.array(contactDetails).max(100, 'Add up to 100 contacts at a time.').default([])
});

export const pageSize = 50;
export const page = z.object({ after: recordId.optional() });
export const search = page.extend({
  q: z.string().trim().max(160).default('')
});

export const companySearchPage = search.extend({ after: z.string().max(84).optional() });

export const directory = companySearchPage.extend({
  industry: z.string().trim().min(1).max(100).optional(),
  country: z.string().trim().min(1).max(100).optional(),
  eventId: recordId.optional(),
  managerId: recordId.optional(),
  status: z.enum(['active', 'archived', 'all']).default('active')
});

export const linkFields = companyId.extend({
  role: z.enum(['SPONSOR', 'EXHIBITOR', 'BOTH']),
  revision: revision.optional()
});

export const assignment = companyId.extend({
  revision,
  contactIds: z
    .array(recordId)
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length)
});

export const interactionFields = companyId.extend({
  contactId: recordId.nullish(),
  channel: z.enum(['NOTE', 'EMAIL', 'WHATSAPP', 'CALL', 'MEETING', 'OTHER']),
  summary: z.string().trim().min(1).max(4000),
  occurredAt: z.iso.datetime({ offset: true }).optional()
});

const currency = z
  .string()
  .trim()
  .toUpperCase()
  .refine((value) => currencies.includes(value), 'Choose a valid currency.');

export const receiptQuery = companyId.extend({ ...page.shape, currency });

export const paymentFields = companyId.extend({
  requestId: z.uuid().transform((value) => value.toLowerCase()),
  currency,
  amount: z
    .string()
    .regex(/^\d{1,15}(?:\.\d{1,3})?$/)
    .refine((value) => /[1-9]/.test(value), 'Enter an amount above zero.'),
  paidOn: z.iso.date(),
  reference: optionalText(200),
  receiptId: recordId.nullish().transform((value) => value ?? null)
});
