'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [result, setResult] = useState('');
  return (
    <Button
      type='button'
      variant='outline'
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setResult('Copied');
        } catch {
          setResult('Select and copy by hand');
        }
        setTimeout(() => setResult(''), 2000);
      }}
    >
      <span aria-live='polite'>{result || label}</span>
    </Button>
  );
}

export function CodeBlock({ title, code }: { title: string; code: string }) {
  return (
    <section className='bg-card min-w-0 overflow-hidden rounded-xl border' aria-label={title}>
      <div className='flex items-center justify-between gap-2 border-b px-4 py-2'>
        <h2 className='text-base font-semibold'>{title}</h2>
        <CopyButton text={code} />
      </div>
      <pre className='bg-muted max-h-[32rem] overflow-auto p-4 text-xs leading-relaxed'>
        <code>{code}</code>
      </pre>
    </section>
  );
}
