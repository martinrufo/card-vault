/**
 * Runs the backfill over `dates`, one at a time. A date that fails or has no archive is skipped
 * (logged), and the loop stops by itself once `clock()` passes `deadline`, so the run can still
 * publish what it has before the CI step's time limit.
 * @returns {Promise<{done: number, skipped: number, stopped: boolean}>}
 */
export async function backfillLoop(dates, { loadDay, onDay, checkpoint = async () => {}, every = 20, deadline = Infinity, clock = Date.now, warn = console.warn }) {
  let done = 0;
  let skipped = 0;
  for (const date of dates) {
    if (clock() > deadline) return { done, skipped, stopped: true };
    let rows;
    try {
      rows = await loadDay(date);
    } catch (e) {
      warn(`Skipping ${date}: ${e.message}`);
      skipped++;
      continue;
    }
    if (rows == null) {
      warn(`No archive for ${date}`);
      skipped++;
      continue;
    }
    await onDay(date, rows);
    if (++done % every === 0) await checkpoint(done);
  }
  return { done, skipped, stopped: false };
}
