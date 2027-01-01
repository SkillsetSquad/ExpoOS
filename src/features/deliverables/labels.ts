export const STATUS_OPTIONS = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'COMPLETED', label: 'Completed' }
];

export const APPROVAL_LABELS: Record<string, string> = {
  NOT_SUBMITTED: 'Not submitted',
  IN_REVIEW: 'In review',
  APPROVED: 'Approved',
  CHANGES_REQUESTED: 'Changes needed'
};

export const DEPARTMENTS = ['Sales', 'Development', 'Marketing', 'Operations', 'Event manager'];

export const statusLabel = (status: string) =>
  STATUS_OPTIONS.find((option) => option.value === status)?.label ?? status;

/** Names a chosen owner who has since been disabled, so a picker never shows a raw ID. */
export const inactiveOwnerLabel = (members: { id: string }[], ownerId: string) =>
  ownerId && !members.some((member) => member.id === ownerId) ? 'Inactive member' : undefined;
