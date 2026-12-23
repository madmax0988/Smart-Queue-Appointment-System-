const AVERAGE_SERVICE_MINUTES_FALLBACK = 10;

/**
 * Estimated wait for a customer who is waiting (not yet being served).
 *
 *   wait = remaining time of whoever is IN_SERVICE (0 if nobody is)
 *        + peopleAhead * average service time
 *
 * `peopleAhead` counts only people *waiting* in front of the customer, not the
 * one currently in service (that person is covered by the remaining time).
 * So the first person in an idle queue waits 0 minutes.
 *
 * `inServiceRemainingMinutes` is null/undefined when nobody is in service.
 */
function estimateWaitMinutes({ peopleAhead = 0, averageServiceMinutes, inServiceRemainingMinutes = null }) {
  const avg = averageServiceMinutes || AVERAGE_SERVICE_MINUTES_FALLBACK;
  const remaining = inServiceRemainingMinutes != null ? Math.max(inServiceRemainingMinutes, 0) : 0;
  return Math.max(Math.round(remaining + Math.max(peopleAhead, 0) * avg), 0);
}

/**
 * Minutes left for the entry currently in service, assuming it takes the
 * service's average duration. Never negative (an overrunning customer is
 * "about to finish", not a negative wait for everyone behind them).
 */
function remainingForInService(calledAt, averageServiceMinutes, now = new Date()) {
  const avg = averageServiceMinutes || AVERAGE_SERVICE_MINUTES_FALLBACK;
  if (!calledAt) return avg;
  const elapsed = (now.getTime() - new Date(calledAt).getTime()) / 60000;
  return Math.max(avg - elapsed, 0);
}

/**
 * Average minutes customers actually waited, measured from the start of their
 * booked slot to the moment they were called. (Measuring from when the booking
 * was *created* is meaningless: someone who booked a week ahead would "wait" a
 * week.) Called before the slot time counts as 0, not negative.
 * Each entry: { calledAt: Date, slotStart: Date }.
 */
function computeAverageWaitMinutes(entries) {
  const waits = entries
    .filter((e) => e.calledAt && e.slotStart)
    .map((e) => Math.max((new Date(e.calledAt).getTime() - new Date(e.slotStart).getTime()) / 60000, 0));
  if (!waits.length) return 0;
  return Math.round(waits.reduce((sum, w) => sum + w, 0) / waits.length);
}

module.exports = { estimateWaitMinutes, remainingForInService, computeAverageWaitMinutes, AVERAGE_SERVICE_MINUTES_FALLBACK };
