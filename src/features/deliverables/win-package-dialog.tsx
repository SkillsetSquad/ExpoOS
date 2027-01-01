'use client';

import { useEffect, useState } from 'react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import type { Deal } from '@/features/sales/api';
import type { Offer } from '@/features/sponsorship/api';
import { apiClient } from '@/lib/api-client';

/** Says what marking a package deal won will reserve, and blocks it when it would fail. */
export function WinPackageDialog({
  eventId,
  deal,
  manager,
  onConfirm,
  onCancel
}: {
  eventId: string;
  deal: Deal;
  manager: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const p = deal.proposal!;
  const linked = !!p.assignmentId && !p.assignmentCancelled;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deliverableCount, setDeliverableCount] = useState<number | null>(null);
  const [members, setMembers] = useState<string[]>([]);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [startDate, setStartDate] = useState<string | null>(null);

  useEffect(() => {
    if (linked) {
      apiClient<{ items: { id: string; deliverables: unknown[] }[] }>(
        `/events/${eventId}/companies/assignments?companyId=${deal.companyId}`
      )
        .then((r) => {
          const a = r.items.find((x) => x.id === p.assignmentId);
          setDeliverableCount(a ? a.deliverables.length : null);
        })
        .catch(() => setError('Failed to load assignment details.'))
        .finally(() => setLoading(false));
    } else {
      if (!manager) {
        return;
      }
      apiClient<{ items: Offer[]; members: { id: string }[]; startDate: string | null }>(
        `/events/${eventId}/companies/packages`
      )
        .then((r) => {
          setStartDate(r.startDate);
          setMembers(r.members.map((m) => m.id));
          const o = r.items.find((x) => x.id === p.packageId);
          setOffer(o ?? null);
        })
        .catch(() => setError('Failed to load package details.'))
        .finally(() => setLoading(false));
    }
  }, [eventId, deal.companyId, p.assignmentId, p.packageId, linked, manager]);

  let description = '';
  let confirmDisabled = loading;

  if (p.assignmentCancelled) {
    // Saving the proposal again drops the link to the cancelled agreement.
    description =
      'The earlier agreement was cancelled. Save the proposal again before marking this deal won.';
    confirmDisabled = true;
  } else if (!linked && !manager) {
    description = 'An owner or admin must confirm the package before Sales can mark this deal won.';
    confirmDisabled = true;
  } else if (error) {
    description = error;
    confirmDisabled = true;
  } else if (loading) {
    description = 'Loading details…';
  } else if (linked && deliverableCount === null) {
    description = 'Reload the agreement before marking this deal won.';
    confirmDisabled = true;
  } else if (linked) {
    description = `Use the confirmed ${p.name} × ${p.units} agreement and keep its ${deliverableCount} deliverable${deliverableCount === 1 ? '' : 's'}. Inventory stays unchanged.`;
  } else {
    const issues: string[] = [];
    if (!offer) {
      issues.push('The selected package could not be found.');
    } else {
      if (offer.archived) issues.push('This package has been archived.');
      if (offer.revision !== p.revision)
        issues.push(
          'The package has been updated since the proposal was created. Refresh the proposal.'
        );
      if (offer.remaining !== null && offer.remaining < p.units)
        issues.push(
          `Insufficient inventory. ${offer.remaining} unit(s) remaining, ${p.units} required.`
        );
      for (const d of offer.deliverables) {
        if (!d.ownerId || !members.includes(d.ownerId) || !d.department)
          issues.push(`A deliverable is missing an owner or department assignment.`);
        if (!d.deadline && (d.deadlineOffsetDays == null || !startDate))
          issues.push(`Set a deadline for every deliverable in the package.`);
      }
    }
    if (issues.length > 0) {
      description = [...new Set(issues)].join(' ');
      confirmDisabled = true;
    } else {
      const remaining = offer!.remaining !== null ? offer!.remaining - p.units : null;
      description = `Reserve ${p.name} × ${p.units} and create ${offer!.deliverables.length} deliverable${offer!.deliverables.length === 1 ? '' : 's'}? ${remaining !== null ? `Remaining inventory will decrease to ${remaining}.` : 'This package has unlimited inventory.'}`;
    }
  }

  return (
    <ConfirmDialog
      title='Mark deal as won'
      description={description}
      confirmLabel='Mark won'
      confirmDisabled={confirmDisabled}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
