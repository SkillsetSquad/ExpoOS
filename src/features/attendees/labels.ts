import type { Fields } from './api';

const SOURCES = ['Manual', 'Import', 'Registration', 'Web', 'Partner', 'Referral', 'API'];
export const SOURCE_OPTIONS = SOURCES.map((source) => ({ value: source, label: source }));

/** Stored sources differ in case, such as "manual" and "Manual". */
export function sourceLabel(source: string) {
  return SOURCES.find((known) => known.toLowerCase() === source.toLowerCase()) ?? source;
}

export const FIELD_LABELS: Record<Exclude<keyof Fields, 'companyId' | 'source'>, string> = {
  firstName: 'First name',
  lastName: 'Last name',
  email: 'Email',
  phone: 'Phone',
  company: 'Company',
  jobTitle: 'Job title',
  industry: 'Industry',
  country: 'Country',
  state: 'State',
  city: 'City',
  socials: 'Socials',
  tags: 'Tags',
  consent: 'Marketing consent'
};
