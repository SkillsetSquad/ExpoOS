// Autofill and typing before hydration can update the DOM without a React change event.
export function syncSubmittedFields(
  fields: FormData,
  setValue: (key: 'name' | 'email' | 'password' | 'code', value: string) => void
) {
  for (const key of ['name', 'email', 'password', 'code'] as const) {
    const submitted = fields.get(key);
    if (typeof submitted === 'string') setValue(key, submitted);
  }
}
