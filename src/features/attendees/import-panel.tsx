'use client';
import { useState } from 'react';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api-client';
import { request, type Preview } from './api';

type Row = Preview['rows'][number];

export default function ImportPanel({
  onClose,
  onSaved
}: {
  onClose: () => void;
  onSaved: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState<number | null>(null);

  const sampleCsv =
    'data:text/csv;charset=utf-8,' +
    encodeURIComponent(
      'firstName,lastName,email,phone,country,state,city,company,jobTitle,industry,socials,tags,source\nJane,Doe,jane@example.com,+1234567890,US,CA,San Francisco,Acme,Engineer,Tech,https://linkedin.com/in/jane|https://twitter.com/jane,vip|speaker,website'
    );

  function handleFile(f: File) {
    setError('');
    setPreview(null);
    setSuccess(null);
    setFile(null);
    if (f.size > 5 * 1024 * 1024) {
      setError('File must be under 5 MB.');
      return;
    }
    const ext = f.name.split('.').pop()?.toLowerCase();
    if (ext !== 'csv' && ext !== 'xlsx') {
      setError('Only CSV or XLSX files are supported.');
      return;
    }
    setFile(f);
  }

  async function handlePreview() {
    if (!file) return;
    setLoading(true);
    setError('');
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await request<Preview>('preview', form);
      setPreview(res);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Preview failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleImport() {
    if (!file || !preview) return;
    setLoading(true);
    setError('');
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('token', preview.token);
      const res = await request<{ count: number }>('import', form);
      setSuccess(res.count);
      setPreview(null);
      setFile(null);
      onSaved();
    } catch (e: unknown) {
      // The directory changed since the preview, so offer a fresh one for the same file.
      if (e instanceof ApiError && e.status === 409) setPreview(null);
      setError(e instanceof Error ? e.message : 'Import failed.');
    } finally {
      setLoading(false);
    }
  }

  const issueRows = preview?.rows.filter((r) => r.issue) ?? [];
  const cleanCount = preview?.ready ?? 0;

  return (
    <Sheet
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <SheetContent
        side='right'
        className='data-[side=right]:w-full data-[side=right]:sm:max-w-2xl w-full max-w-lg overflow-y-auto p-5'
      >
        <SheetHeader>
          <SheetTitle>Import Attendees</SheetTitle>
        </SheetHeader>

        <div className='mt-4 space-y-4'>
          <div className='text-sm text-muted-foreground space-y-1'>
            <p>Upload a CSV or XLSX file (max 5 MB, up to 500 rows).</p>
            <p>
              Required headers: <span className='text-primary font-medium'>firstName, email</span>.
              Optional: lastName, phone, country, state, city, company, jobTitle, industry, socials,
              tags, source.
            </p>
            <p>
              Use <span className='font-medium'>|</span> to separate multiple tags or socials.
            </p>
          </div>

          <a
            href={sampleCsv}
            download='sample_attendees.csv'
            className='inline-flex items-center gap-1 text-sm text-primary underline underline-offset-2'
          >
            Download sample CSV
          </a>

          <label className='relative block border-2 border-dashed rounded-xl p-6 text-center cursor-pointer bg-muted hover:bg-card transition-colors'>
            <input
              type='file'
              disabled={loading}
              accept='.csv,.xlsx'
              aria-label='Spreadsheet'
              className='absolute inset-0 opacity-0 w-full h-full cursor-pointer'
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
                e.target.value = '';
              }}
            />
            {file ? (
              <p className='text-sm font-medium'>
                {file.name}{' '}
                <span className='text-muted-foreground'>({(file.size / 1024).toFixed(1)} KB)</span>
              </p>
            ) : (
              <p className='text-sm text-muted-foreground'>Drag & drop or click to select a file</p>
            )}
          </label>

          {error && (
            <p role='alert' className='text-sm text-destructive'>
              {error}
            </p>
          )}

          {!preview && success === null && (
            <Button className='w-full min-h-11' disabled={!file || loading} onClick={handlePreview}>
              {loading ? 'Previewing…' : 'Preview'}
            </Button>
          )}

          {preview && success === null && (
            <>
              <div className='rounded-xl bg-card border p-4 space-y-2'>
                <p className='text-sm font-medium'>
                  <span className='text-primary'>{cleanCount}</span>{' '}
                  {cleanCount === 1 ? 'row' : 'rows'} ready to import
                  {issueRows.length > 0 && (
                    <span className='text-muted-foreground'> · {issueRows.length} skipped</span>
                  )}
                </p>
                {issueRows.length > 0 && (
                  <div className='max-h-48 overflow-y-auto space-y-1'>
                    {issueRows.map((r: Row) => (
                      <div
                        key={r.row}
                        className='text-xs text-muted-foreground border rounded-lg px-3 py-1.5 bg-muted'
                      >
                        <span className='font-medium'>Row {r.row}</span>
                        {r.name ? ` · ${r.name}` : ''}
                        {r.email ? ` <${r.email}>` : ''} —{' '}
                        <span className='text-destructive'>{r.issue}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className='flex gap-2'>
                <Button
                  variant='outline'
                  className='flex-1 min-h-11'
                  onClick={() => {
                    setPreview(null);
                    setFile(null);
                  }}
                  disabled={loading}
                >
                  Reset
                </Button>
                <Button
                  className='flex-1 min-h-11'
                  disabled={cleanCount === 0 || loading}
                  onClick={handleImport}
                >
                  {loading
                    ? 'Importing…'
                    : `Import ${cleanCount} ${cleanCount === 1 ? 'row' : 'rows'}`}
                </Button>
              </div>
            </>
          )}

          {success !== null && (
            <div className='rounded-xl bg-card border p-4 text-center space-y-3'>
              <p className='text-sm font-medium text-primary'>
                {success} {success === 1 ? 'attendee' : 'attendees'} imported.
              </p>
              <Button className='w-full min-h-11' onClick={onClose}>
                Done
              </Button>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
