// Israeli public holidays via Hebcal API (free, no key required)
// Cached in localStorage per year: "il_holidays_YYYY" → JSON array of "YYYY-MM-DD" strings

const CACHE_PREFIX = 'il_holidays_'

function hebcalUrl(year) {
  return `https://www.hebcal.com/hebcal?v=1&cfg=json&maj=on&min=off&mod=on&nx=off&year=${year}&month=x&ss=off&mf=off&c=off&il=1&M=on&s=off`
}

export async function getIsraeliHolidays(year) {
  const key = CACHE_PREFIX + year
  const cached = localStorage.getItem(key)
  if (cached) {
    try { return new Set(JSON.parse(cached)) } catch { /* fallthrough */ }
  }
  try {
    const res = await fetch(hebcalUrl(year))
    const data = await res.json()
    const dates = (data.items || [])
      .filter(item => item.category === 'holiday' && item.yomtov)
      .map(item => item.date.substring(0, 10))
    localStorage.setItem(key, JSON.stringify(dates))
    return new Set(dates)
  } catch {
    return new Set()
  }
}

export function countWorkingDays(year, month, upToDay, holidays = new Set()) {
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const limit = upToDay != null ? Math.min(upToDay, daysInMonth) : daysInMonth
  let count = 0
  for (let d = 1; d <= limit; d++) {
    const dow = new Date(year, month, d).getDay()
    if (dow >= 5) continue // Fri=5, Sat=6 → weekend in Israel
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    if (!holidays.has(dateStr)) count++
  }
  return count
}

// localStorage key for manual working-days override per month
export function workingDaysKey(year, month) {
  return `kpi_working_days_${year}_${month}`
}
