import { OperationError } from '@/server/entrypoint-policy';
function invalid(message: string): never {
  throw new OperationError(400, message);
}
export async function readAttachment(file: FormDataEntryValue | null) {
  if (!(file instanceof File) || !file.size || file.size > 5 * 1024 * 1024)
    invalid('Choose a file up to 5 MB.');
  const data = Buffer.from(await file.arrayBuffer());
  const mime =
    data.subarray(0, 5).toString() === '%PDF-'
      ? 'application/pdf'
      : data.subarray(0, 3).toString('hex') === 'ffd8ff'
        ? 'image/jpeg'
        : data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
          ? 'image/png'
          : null;
  const name = file.name.replace(/[\\/]/g, '_').trim();
  if (
    !mime ||
    !name ||
    name.length > 240 ||
    !{ 'application/pdf': /\.pdf$/i, 'image/jpeg': /\.jpe?g$/i, 'image/png': /\.png$/i }[mime].test(
      name
    )
  )
    invalid('Choose a PDF, JPEG or PNG with a matching extension.');
  return { data, mime, name };
}
