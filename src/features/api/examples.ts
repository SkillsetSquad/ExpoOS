import 'server-only';
import { appOrigin } from '@/features/auth/config';
import { apiUrl, sample, type Operation } from './define';

const placeholder = (name: string) =>
  name === 'kind'
    ? 'logo'
    : name === 'slug'
      ? 'funded-expo-2027'
      : sample[name.replace(/Id$/, '') as keyof typeof sample];

const shell = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";

/** A request someone can paste into a terminal, built from the endpoint's definition. */
export function curlExample(operation: Operation, isPublic: boolean) {
  const path = operation.path.replaceAll(/\{(\w+)\}/g, (_, name: string) => placeholder(name));
  const query = operation.example?.query ? '?' + new URLSearchParams(operation.example.query) : '';
  const url = (isPublic ? appOrigin + path : apiUrl(path)) + query;
  const lines = ['curl ' + (operation.method === 'GET' ? '' : '-X ' + operation.method + ' ')];
  lines[0] += '"' + url + '"';
  if (!isPublic) lines.push('-H "Authorization: Bearer $EXPOOS_API_KEY"');
  if (operation.multipart) {
    for (const param of operation.body ?? [])
      lines.push(
        '-F ' +
          (param.type === 'file'
            ? param.name + '=@./your-file'
            : param.name === 'requestId'
              ? 'requestId=' + sample.requestId
              : param.name +
                '=' +
                (param.name === 'revision' ? '0' : 'YOUR_' + param.name.toUpperCase()))
      );
  } else if (operation.example?.body) {
    lines.push('-H "Content-Type: application/json"');
    lines.push('-d ' + shell(JSON.stringify(operation.example.body, null, 2)));
  }
  if (typeof operation.response === 'string') lines.push('-o download');
  return lines.join(' \\\n  ');
}
