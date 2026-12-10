import type { EmergencyRequest, UrgencyLevel } from '../types.ts';

const URGENCY_ORDER: Record<UrgencyLevel, number> = {
  Critical: 0,
  High: 1,
  Medium: 2,
  Low: 3,
};

export function sortRequestsByPriority(requests: EmergencyRequest[]): EmergencyRequest[] {
  return [...requests].sort((a, b) => {
    const aDelivered = a.status === 'Delivered' ? 1 : 0;
    const bDelivered = b.status === 'Delivered' ? 1 : 0;
    if (aDelivered !== bDelivered) return aDelivered - bDelivered;

    const uDiff = URGENCY_ORDER[a.urgency] - URGENCY_ORDER[b.urgency];
    if (uDiff !== 0) return uDiff;

    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}
