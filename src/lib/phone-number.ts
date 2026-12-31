import {
  getCountries,
  getCountryCallingCode,
  isSupportedCountry,
  parsePhoneNumberFromString
} from 'libphonenumber-js';

const countryNames = new Intl.DisplayNames('en', { type: 'region' });
const internationalNumber = /^\+[1-9]\d{6,14}$/;

export const phoneCountryOptions = getCountries()
  .map((country) => ({
    country,
    name: countryNames.of(country) ?? country
  }))
  .toSorted((a, b) => a.name.localeCompare(b.name, 'en'))
  .map(({ country, name }) => ({
    value: country,
    label: '+' + getCountryCallingCode(country) + ' ' + name
  }));

export function splitPhoneNumber(value?: string | null) {
  const number = value ?? '';
  const parsed = parsePhoneNumberFromString(number, { extract: false });
  if (parsed?.country && parsed.number === number)
    return { country: parsed.country, nationalNumber: parsed.nationalNumber };
  return { country: '', nationalNumber: number };
}

export function internationalPhoneNumber(value: string, country: string) {
  const compact = value.replace(/[\s().-]/g, '');
  if (internationalNumber.test(compact)) return compact;
  if (!/^\d+$/.test(compact) || !isSupportedCountry(country)) return undefined;
  const parsed = parsePhoneNumberFromString(compact, { defaultCountry: country, extract: false });
  if (
    parsed?.countryCallingCode === getCountryCallingCode(country) &&
    internationalNumber.test(parsed.number)
  )
    return parsed.number;
  return undefined;
}
