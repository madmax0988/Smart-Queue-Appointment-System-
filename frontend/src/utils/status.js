// Human labels for the raw status enums the API returns.
const LABELS = {
  CONFIRMED: 'Confirmed',
  PENDING: 'Pending',
  CANCELLED: 'Cancelled',
  RESCHEDULED: 'Rescheduled',
  COMPLETED: 'Completed',
  NO_SHOW: 'No show',
  WAITING: 'Waiting',
  CALLED: 'Called',
  IN_SERVICE: 'Being served',
  SKIPPED: 'Skipped',
};

export function statusLabel(status) {
  return LABELS[status] || String(status || '').replace(/_/g, ' ').toLowerCase();
}
