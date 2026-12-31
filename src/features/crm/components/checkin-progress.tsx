export function CheckInProgress({ arrived, total }: { arrived: number; total: number }) {
  return (
    <div className='flex items-center gap-3'>
      <p className='shrink-0 text-sm' aria-live='polite'>
        <span className='text-xl font-bold tabular-nums'>{arrived}</span>
        <span className='text-muted-foreground'> of {total} checked in</span>
      </p>
      <progress
        aria-label='Checked in'
        value={arrived}
        max={total}
        className='bg-muted [&::-moz-progress-bar]:bg-teal [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-teal block h-3 min-w-0 flex-1 appearance-none overflow-hidden rounded-full'
      />
    </div>
  );
}
