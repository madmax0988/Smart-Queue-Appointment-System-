// Times are always shown in the *organization's* timezone (the one its slots are
// defined in), not the visitor's browser timezone, so "9:00 AM" means the same
// thing to everyone.

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

/** 'YYYY-MM-DD' for today in the given timezone. */
export function todayInTz(timeZone = DEFAULT_TIMEZONE) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** 'YYYY-MM-DD' of an instant as seen in the given timezone. */
export function dateInTz(value, timeZone = DEFAULT_TIMEZONE) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
}

export function formatTime(value, timeZone = DEFAULT_TIMEZONE) {
  return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone });
}

export function formatDateTime(value, timeZone = DEFAULT_TIMEZONE) {
  return new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short', timeZone });
}

export function formatDate(value, timeZone = DEFAULT_TIMEZONE) {
  return new Date(value).toLocaleDateString([], { dateStyle: 'medium', timeZone });
}
