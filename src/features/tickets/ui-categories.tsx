'use client';

import { useState } from 'react';
import { IconArrowDown, IconArrowUp } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { panelClass } from '@/features/workspace/components/form-styles';
import { ticketRequest, type Category } from './api';
import { ErrorText, message } from './ui-shared';

export function CategoryPanel({
  eventId,
  categories,
  onChanged
}: {
  eventId: string;
  categories: Category[];
  onChanged: () => void;
}) {
  const ordered = categories.toSorted((a, b) => a.position - b.position);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<Category | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(operation: string, body: object) {
    if (busy) return false;
    setBusy(true);
    setError('');
    try {
      await ticketRequest(eventId, operation, body);
      onChanged();
      return true;
    } catch (err) {
      setError(message(err, 'Could not update categories.'));
      // The list may have changed elsewhere.
      onChanged();
      return false;
    } finally {
      setBusy(false);
    }
  }

  function move(index: number, by: -1 | 1) {
    const ids = ordered.map((c) => c.id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    void run('reorder-categories', { ids });
  }

  return (
    <section className={panelClass}>
      <div>
        <h2 className='text-base font-semibold'>Categories</h2>
        <p className='text-muted-foreground text-sm'>
          Optional. Group tickets on the public page and put them in order.
        </p>
      </div>
      {ordered.length > 0 && (
        <ul className='flex flex-col gap-2'>
          {ordered.map((category, index) => (
            <li key={category.id} className='flex flex-wrap items-center gap-1'>
              {editing?.id === category.id ? (
                <>
                  <Input
                    aria-label='Category name'
                    className='min-w-0 flex-1'
                    maxLength={60}
                    value={editing.name}
                    onChange={(e) => setEditing({ id: category.id, name: e.target.value })}
                  />
                  <Button
                    disabled={busy || !editing.name.trim()}
                    onClick={async () => {
                      if (await run('category', { id: category.id, name: editing.name.trim() }))
                        setEditing(null);
                    }}
                  >
                    Save
                  </Button>
                  <Button variant='ghost' onClick={() => setEditing(null)}>
                    Cancel
                  </Button>
                </>
              ) : (
                <>
                  <span className='min-w-0 flex-1 font-medium break-words'>{category.name}</span>
                  <Button
                    variant='ghost'
                    size='icon'
                    disabled={busy || index === 0}
                    aria-label={`Move ${category.name} up`}
                    onClick={() => move(index, -1)}
                  >
                    <IconArrowUp aria-hidden />
                  </Button>
                  <Button
                    variant='ghost'
                    size='icon'
                    disabled={busy || index === ordered.length - 1}
                    aria-label={`Move ${category.name} down`}
                    onClick={() => move(index, 1)}
                  >
                    <IconArrowDown aria-hidden />
                  </Button>
                  <button
                    type='button'
                    className='text-primary min-h-11 px-2 text-sm underline'
                    onClick={() => setEditing({ id: category.id, name: category.name })}
                  >
                    Rename
                  </button>
                  <button
                    type='button'
                    className='text-destructive min-h-11 px-2 text-sm underline'
                    onClick={() => setRemoving(category)}
                  >
                    Remove
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        className='flex gap-2'
        onSubmit={async (event) => {
          event.preventDefault();
          if (!name.trim()) return;
          if (await run('category', { name: name.trim() })) setName('');
        }}
      >
        <Input
          aria-label='New category name'
          placeholder='New category'
          maxLength={60}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button type='submit' variant='outline' disabled={busy || !name.trim()}>
          Add
        </Button>
      </form>
      <ErrorText>{error}</ErrorText>
      {removing && (
        <ConfirmDialog
          title={`Remove ${removing.name}?`}
          description='Tickets in this category stay, but lose their category.'
          confirmLabel='Remove category'
          confirmDisabled={busy}
          onCancel={() => setRemoving(null)}
          onConfirm={async () => {
            const target = removing;
            setRemoving(null);
            await run('remove-category', { id: target.id });
          }}
        />
      )}
    </section>
  );
}
