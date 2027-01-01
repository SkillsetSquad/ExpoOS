import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { decodeImport, joinImportList, splitImportList } from '@/features/attendees/transfer';

const file = (name: string) => new File([], name);

test('CSV imports short and extra rows for per-row validation', async () => {
  const rows = await decodeImport(
    file('people.csv'),
    Buffer.from('firstName,email,company\nA,a@example.test\nB,b@example.test,Co,extra')
  );
  assert.deepEqual(
    rows.map((row) => row.cells.length),
    [3, 2, 4]
  );
  assert.deepEqual(
    rows.map((row) => row.row),
    [1, 2, 3]
  );
});

test('list values containing delimiters round trip', () => {
  const values = ['Gold | VIP', 'One, Two', 'A "quote"'];
  assert.deepEqual(splitImportList(joinImportList(values)), values);
  assert.deepEqual(splitImportList(joinImportList(['["vip"]'])), ['["vip"]']);
  assert.equal(joinImportList(['vip', 'speaker']), 'vip|speaker');
  assert.deepEqual(splitImportList('Gold | VIP'), ['Gold', 'VIP']);
});

test('XLSX ignores blank styled rows and merged ranges and preserves physical row numbers', async () => {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('People');
  sheet.addRow(['firstName', 'email']);
  sheet.getCell('A7').value = 'Lee';
  sheet.getCell('B7').value = 'lee@example.test';
  sheet.getCell('A900').font = { bold: true };
  sheet.mergeCells('C7:D7');
  const bytes = Buffer.from(await book.xlsx.writeBuffer());
  const rows = await decodeImport(file('people.xlsx'), bytes);
  assert.deepEqual(rows, [
    { row: 1, cells: ['firstName', 'email'] },
    { row: 7, cells: ['Lee', 'lee@example.test'] }
  ]);
});

test('XLSX rejects out-of-bounds sparse cell coordinates before loading', async () => {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('People').addRow(['firstName', 'email']);
  const zip = await JSZip.loadAsync(await book.xlsx.writeBuffer());
  const path = 'xl/worksheets/sheet1.xml';
  const xml = await zip.file(path)!.async('string');
  zip.file(path, xml.replace('r="A1"', 'r="A10001"'));
  const bytes = Buffer.from(await zip.generateAsync({ type: 'uint8array' }));
  await assert.rejects(decodeImport(file('people.xlsx'), bytes), /Invalid or oversized/);
});

test('CSV rows are numbered as a spreadsheet shows them', async () => {
  const rows = await decodeImport(
    file('people.csv'),
    Buffer.from('firstName,email\n\n"A\nB",a@example.test\nC,c@example.test')
  );
  assert.deepEqual(
    rows.map((row) => row.row),
    [1, 3, 4]
  );
});

/** A workbook saved by ExcelJS, with one part rewritten. */
async function rewritten(path: string, change: (xml: string) => string) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('People');
  sheet.addRow(['firstName', 'email', 'company']);
  sheet.addRow(['Lee', { text: 'lee@example.test', hyperlink: 'mailto:lee@example.test' }]);
  const zip = await JSZip.loadAsync(await book.xlsx.writeBuffer());
  zip.file(path, change(await zip.file(path)!.async('string')));
  return Buffer.from(await zip.generateAsync({ type: 'uint8array' }));
}

test('XLSX keeps linked addresses and pads blank trailing cells', async () => {
  const rows = await decodeImport(
    file('people.xlsx'),
    await rewritten('xl/workbook.xml', (x) => x)
  );
  assert.deepEqual(rows[1].cells, ['Lee', 'lee@example.test', '']);
});

test('XLSX named ranges are dropped, not expanded into cells', { timeout: 10_000 }, async () => {
  const bytes = await rewritten('xl/workbook.xml', (xml) =>
    xml.replace(
      '</sheets>',
      '</sheets><definedNames><definedName name="all">People!$A$1:$XFD$1048576</definedName></definedNames>'
    )
  );
  assert.equal((await decodeImport(file('people.xlsx'), bytes)).length, 2);
});
