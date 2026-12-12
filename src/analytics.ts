export type Day = { day: string; opens: number }
export type Period = 'day' | 'week' | 'month'
export type Bucket = { label: string; opens: number }

const dayMs = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const parse = (day: string) => Date.parse(day + 'T00:00:00Z')

// Monday (UTC) of the week containing the given day.
export function weekStart(day: string) {
  const ms = parse(day), weekday = (new Date(ms).getUTCDay() + 6) % 7
  return iso(ms - weekday * dayMs)
}

// Groups daily rows (UTC days) into days, Monday-start weeks or calendar months, newest first.
export function buckets(daily: Day[], period: Period, limit = period === 'day' ? 14 : 12): Bucket[] {
  const totals = new Map<string, number>()
  for (const { day, opens } of daily) {
    const key = period === 'day' ? day : period === 'week' ? weekStart(day) : day.slice(0, 7)
    totals.set(key, (totals.get(key) ?? 0) + opens)
  }
  return [...totals].sort((a, b) => b[0].localeCompare(a[0])).slice(0, limit)
    .map(([key, opens]) => ({ label: period === 'week' ? 'Week of ' + key : key, opens }))
}

// Opens within the last `days` UTC days, counting today.
export function sumSince(daily: Day[], days: number, now = Date.now()) {
  const first = iso(now - (days - 1) * dayMs)
  return daily.reduce((sum, d) => sum + (d.day >= first ? d.opens : 0), 0)
}

// Adds the daily rows of several links into one series.
export function mergeDaily(series: Day[][]): Day[] {
  const totals = new Map<string, number>()
  for (const list of series) for (const { day, opens } of list) totals.set(day, (totals.get(day) ?? 0) + opens)
  return [...totals].map(([day, opens]) => ({ day, opens })).sort((a, b) => b.day.localeCompare(a.day))
}
