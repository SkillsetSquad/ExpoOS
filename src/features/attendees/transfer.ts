import 'server-only';
import { DownloadResult } from '@/server/entrypoint-policy';
import { createHash } from 'node:crypto';
import { parse } from 'csv-parse/sync';
import { organizationId } from '@/features/workspace/model';
import { requireManager, workspaceTransaction, audit } from '@/features/workspace/data';
import { getPrisma } from '@/server/db/prisma';
import { active, fields, invalid, conflict, entry, emailKey } from './common';
import { directoryQuery } from './records';
import type { Fields, Preview } from './api';

const columns = [
  'firstName',
  'lastName',
  'email',
  'phone',
  'country',
  'state',
  'city',
  'company',
  'jobTitle',
  'industry',
  'socials',
  'tags',
  'source'
] as const;
type ImportRow = { row: number; cells: string[] };

// The workbook libraries are large, so only a request that reads or writes XLSX loads them.
const excel = async () => (await import('exceljs')).default;
// The only workbook parts an import reads. Tables, drawings, comments and the rest are left out.
const WORKBOOK_PARTS =
  /^(?:_rels\/\.rels|xl\/workbook\.xml|xl\/_rels\/workbook\.xml\.rels|xl\/sharedStrings\.xml|xl\/styles\.xml|xl\/worksheets\/sheet\d+\.xml)$/;

async function spreadsheet(bytes: Buffer<ArrayBuffer>): Promise<ImportRow[]> {
  // ExcelJS makes one object for every cell in a range, so a tiny file can use all the memory.
  // It is handed a rebuilt workbook: only the parts needed, within limits, without ranges.
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(bytes);
  const safe = new JSZip();
  const parts = Object.values(zip.files);
  if (parts.length > 200) throw new Error();
  let remaining = 16 * 1024 * 1024;
  let totalRows = 0;
  let totalCells = 0;
  for (const part of parts) {
    if (part.dir) continue;
    await new Promise<void>((resolve, reject) => {
      const stream = part.nodeStream();
      stream
        .on('error', reject)
        .on('end', () => resolve())
        .on('data', (chunk) => {
          remaining -= chunk.length;
          if (remaining < 0) {
            stream.pause();
            reject(new Error('Workbook is too large'));
          }
        })
        .resume();
    });
    const name = part.name.replace(/^\//, '');
    if (!WORKBOOK_PARTS.test(name)) continue;
    let xml = await part.async('string');
    if (name.startsWith('xl/worksheets/')) {
      // Limit the number and coordinates of sheet elements before ExcelJS builds a model.
      const rows = xml.match(/<row(?=[\s/>])/g) ?? [];
      const cells = xml.match(/<c(?=[\s/>])/g) ?? [];
      totalRows += rows.length;
      totalCells += cells.length;
      if (totalRows > 10_000 || totalCells > 100_000) throw new Error();
      for (const match of xml.matchAll(/<(?:row|c)\b[^>]*\br\s*=\s*["']([^"']+)["']/g)) {
        const ref = match[1].match(/^([A-Z]*)(\d+)$/i);
        if (!ref || Number(ref[2]) > 10_000) throw new Error();
        let column = 0;
        for (const letter of ref[1].toUpperCase()) column = column * 26 + letter.charCodeAt(0) - 64;
        if (column > 256) throw new Error();
      }
    }
    if (name === 'xl/sharedStrings.xml' || name === 'xl/styles.xml') {
      if ((xml.match(/<[a-zA-Z][^!?/\s>]*(?=[\s/>])/g) ?? []).length > 100_000) throw new Error();
    }
    if (name === 'xl/workbook.xml') {
      xml = xml.replace(/<definedNames\b[^>]*?(?:\/>|>[\s\S]*?<\/definedNames>)/g, '');
      if (/<definedName\b/.test(xml)) throw new Error();
    }
    safe.file(name, xml);
  }
  const ExcelJS = await excel();
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await safe.generateAsync({ type: 'arraybuffer' }), {
    ignoreNodes: [
      'mergeCells',
      'cols',
      'conditionalFormatting',
      'dataValidations',
      'hyperlinks',
      'drawing',
      'legacyDrawing',
      'picture',
      'tableParts'
    ]
  });
  const sheet = book.worksheets[0];
  if (!sheet) throw new Error();
  const rows: ImportRow[] = [];
  sheet.eachRow((worksheetRow, row) => {
    const cells: string[] = [];
    worksheetRow.eachCell((cell, column) => {
      if (cell.type === ExcelJS.ValueType.Formula) throw new Error();
      cells[column - 1] = cell.text.trim();
    });
    if (cells.some(Boolean)) rows.push({ row, cells: Array.from(cells, (cell) => cell ?? '') });
    if (rows.length > 501) throw new Error();
  });
  // A sheet stores nothing for trailing blank cells.
  const width = rows[0]?.cells.length ?? 0;
  for (const { cells } of rows) while (cells.length < width) cells.push('');
  return rows;
}
export async function decodeImport(file: File, bytes: Buffer<ArrayBuffer>): Promise<ImportRow[]> {
  try {
    if (/\.csv$/i.test(file.name))
      return (
        parse(bytes, {
          bom: true,
          trim: true,
          skip_empty_lines: true,
          max_record_size: 65536,
          to: 502,
          relax_column_count: true,
          info: true
        }) as unknown as { record: string[]; info: { records: number; empty_lines: number } }[]
      ).map(({ record, info }) => ({
        cells: record,
        // The row a spreadsheet would show: a quoted line break does not start a new one.
        row: info.records + info.empty_lines
      }));
    if (/\.xlsx$/i.test(file.name)) return await spreadsheet(bytes);
  } catch {
    invalid(
      'Invalid or oversized spreadsheet. Use the template with up to 500 data rows and no formulas.'
    );
  }
  return invalid('Choose a CSV or XLSX file.');
}
/** Keeps `a|b` readable, and switches to JSON only when that could not be read back. */
export function joinImportList(values: string[]) {
  const plain = values.join('|');
  return plain.startsWith('[') || values.some((value) => value.includes('|'))
    ? JSON.stringify(values)
    : plain;
}
export function splitImportList(s?: string) {
  if (!s) return [];
  if (s.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(s);
      if (Array.isArray(parsed) && parsed.every((value) => typeof value === 'string'))
        return parsed;
    } catch {
      // Continue to accept the template's pipe-separated format.
    }
  }
  return s
    .split('|')
    .map((value) => value.trim())
    .filter(Boolean);
}
function key(v: Pick<Fields, 'firstName' | 'lastName' | 'company'>) {
  return v.company ? JSON.stringify([v.firstName, v.lastName, v.company]).toLowerCase() : '';
}
export async function importDirectory(userId: string, body: unknown, commit: boolean) {
  await requireManager(getPrisma(), userId);
  if (!(body instanceof FormData)) return invalid('Choose a file.');
  const file = body.get('file');
  if (!(file instanceof File) || file.size > 5 * 1024 * 1024)
    return invalid('Choose a file up to 5 MB.');
  const bytes = Buffer.from(await file.arrayBuffer());
  const [header, ...lines] = await decodeImport(file, bytes);
  const headers = header?.cells;
  if (
    !headers?.includes('firstName') ||
    !headers.includes('email') ||
    headers.some((h) => !columns.some((c) => c === h)) ||
    new Set(headers).size !== headers.length
  )
    return invalid('Use the template headers including firstName and email.');
  if (!lines.length || lines.length > 500) invalid('Choose 1 to 500 rows.');
  return workspaceTransaction(async (tx) => {
    const { user } = await requireManager(tx, userId);
    const emails = new Set<string>(),
      phones = new Set<string>(),
      names = new Set<string>();
    const existing = await tx.attendee.findMany({
      where: active,
      select: { emailKey: true, phone: true, firstName: true, lastName: true, company: true }
    });
    for (const a of existing) {
      emails.add(a.emailKey);
      phones.add(a.phone);
      names.add(key(a));
    }
    const ready: Fields[] = [];
    const rows: Preview['rows'] = lines.map(({ cells, row }) => {
      const v = Object.fromEntries(headers.map((h, j) => [h, cells[j] ?? '']));
      const result = fields.safeParse({
        ...v,
        phone: v.phone?.replace(/^'(?=\+\d)/, ''),
        tags: splitImportList(v.tags),
        socials: splitImportList(v.socials),
        source: v.source || 'Import'
      });
      let issue = '';
      if (cells.length !== headers.length) issue = 'Wrong number of columns';
      else if (!result.success) issue = 'Invalid ' + String(result.error.issues[0].path[0]);
      else {
        const a = result.data,
          email = emailKey(a.email),
          name = key(a);
        if (emails.has(email)) issue = 'Duplicate email';
        else if ((a.phone && phones.has(a.phone)) || (name && names.has(name)))
          issue = 'Possible duplicate';
        else {
          ready.push(a);
          emails.add(email);
          phones.add(a.phone);
          names.add(name);
        }
      }
      return {
        row,
        name: [v.firstName, v.lastName].join(' ').trim(),
        email: v.email,
        issue
      };
    });
    const token = createHash('sha256')
      .update(userId)
      .update(bytes)
      .update(JSON.stringify(rows))
      .digest('hex');
    if (!commit) return { token, ready: ready.length, rows };
    if (token !== body.get('token')) conflict('The import changed. Preview again.');
    if (!ready.length) invalid('No new attendees to import.');
    const created = await tx.attendee.createManyAndReturn({
      data: ready.map((a) => ({ ...a, organizationId, emailKey: emailKey(a.email) })),
      select: { id: true }
    });
    await tx.attendeeEntry.createMany({
      data: created.map((a) => ({
        attendeeId: a.id,
        ...entry(user, 'Imported profile without marketing consent')
      }))
    });
    await audit(tx, { actor: user, action: 'attendee.import', details: { count: created.length } });
    return { count: created.length };
  });
}
function quote(value: string) {
  const safe = /^(?:\s*[=+@-]|[\t\r\n])/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export async function exportDirectory(userId: string, query: Record<string, unknown>) {
  const { where, orderBy } = directoryQuery(query);
  const records = await workspaceTransaction(async (tx) => {
    const { user } = await requireManager(tx, userId);
    const rows = await tx.attendee.findMany({ where, orderBy });
    await audit(tx, { actor: user, action: 'attendee.export', details: { count: rows.length } });
    return rows;
  });
  const data = records.map((a) =>
    columns.map((k) => (Array.isArray(a[k]) ? joinImportList(a[k]) : a[k]))
  );
  if (query.format === 'xlsx') {
    const ExcelJS = await excel();
    const book = new ExcelJS.Workbook();
    book.addWorksheet('Attendees').addRows([[...columns], ...data]);
    return new DownloadResult(
      new Uint8Array(await book.xlsx.writeBuffer()),
      'attendees.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
  }
  return new DownloadResult(
    Buffer.from('\uFEFF' + [columns, ...data].map((row) => row.map(quote).join(',')).join('\r\n')),
    'attendees.csv',
    'text/csv; charset=utf-8'
  );
}
