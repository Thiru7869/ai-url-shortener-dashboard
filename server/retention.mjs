const day = 86_400_000
const dayString = ms => new Date(ms).toISOString().slice(0, 10)

// Old rows the service no longer reads. Defaults: daily history past 400 days (the dashboard reads 366),
// resolved reports past 180 days, stale rate-limit counters. Open reports and the moderation log are kept.
// dryRun counts instead of deleting. Callers should back up first.
export async function prune(db, { now = Date.now(), dailyDays = 400, reportDays = 180, dryRun = false } = {}) {
  const jobs = {
    daily: ['FROM daily WHERE day < ?', dayString(now - dailyDays * day)],
    reports: ["FROM reports WHERE status != 'open' AND resolved_at IS NOT NULL AND resolved_at < ?", now - reportDays * day],
    quotas: ['FROM quotas WHERE hour < ?', Math.floor(now / 3_600_000) - 1]
  }
  const result = {}
  for (const [name, [clause, arg]] of Object.entries(jobs)) {
    result[name] = dryRun ? Number((await db.run('SELECT COUNT(*) AS n ' + clause, [arg])).rows[0].n) : (await db.run('DELETE ' + clause, [arg])).changes
  }
  return result
}
