export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startCapacityWorker } = await import('./features/tickets/capacity-worker');
    startCapacityWorker();
  }
}
