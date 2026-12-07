/* 时间工具：统一出 YYYY-MM-DD HH:mm，收样时间精确到分 */

function pad(n) {
  return n < 10 ? '0' + n : '' + n
}

function toDate(ts) {
  return ts instanceof Date ? ts : new Date(ts)
}

/** 2026-11-30 16:42 */
function full(ts) {
  if (!ts) return ''
  const d = toDate(ts)
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
    ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

/** 11-30 16:42 */
function short(ts) {
  if (!ts) return ''
  const d = toDate(ts)
  return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

/** 今天 16:42 / 昨天 09:12 / 11-28 20:31 */
function friendly(ts) {
  if (!ts) return ''
  const d = toDate(ts)
  const now = new Date()
  const hm = pad(d.getHours()) + ':' + pad(d.getMinutes())
  const sameDay = d.toDateString() === now.toDateString()
  if (sameDay) return hm
  const yst = new Date(now.getTime() - 86400000)
  if (d.toDateString() === yst.toDateString()) return '昨天 ' + hm
  return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + hm
}

/** 刚刚 / 3 分钟前 / 2 小时前 / 11-28 */
function ago(ts) {
  if (!ts) return ''
  const diff = Date.now() - ts
  if (diff < 60000) return '刚刚'
  if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前'
  const d = new Date(ts)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return Math.floor(diff / 3600000) + ' 小时前'
  return pad(d.getMonth() + 1) + '-' + pad(d.getDate())
}

function startOfToday() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** 本周一 00:00 */
function startOfWeek() {
  const d = new Date()
  const day = d.getDay() === 0 ? 7 : d.getDay()
  d.setHours(0, 0, 0, 0)
  return d.getTime() - (day - 1) * 86400000
}

/** 本月 1 号 00:00 */
function startOfMonth() {
  const d = new Date()
  d.setDate(1)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** 今年 1 月 1 号 00:00 */
function startOfYear() {
  const d = new Date()
  d.setMonth(0, 1)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/**
 * 统计区间：week | month | year
 * 返回 {start, end, label}，end 是「现在」，label 给界面直接显示
 * （老接口，等价于 periodOf(kind, 今天)）
 */
function period(kind) {
  const p = periodOf(kind, Date.now())
  return { start: p.start, end: p.end, label: p.label }
}

/** 某天的 00:00:00.000（本地时区） */
function dayStart(ts) {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d
}

/** 周一为起点的一周；跨年时两边都带年份 */
function weekLabel(s, e) {
  const head = s.getFullYear() + '-' + pad(s.getMonth() + 1) + '-' + pad(s.getDate())
  const tail = (e.getFullYear() !== s.getFullYear() ? e.getFullYear() + '-' : '') +
    pad(e.getMonth() + 1) + '-' + pad(e.getDate())
  return head + ' ~ ' + tail
}

/**
 * 任意区间的统计范围：给一个时间点（锚点），返回它所在的整周 / 整月 / 整年。
 * 区间是**完整**的（周日到周六、1 号到月末、1 月到 12 月），不再截到「现在」，
 * 这样翻到过去任何一周，都能统计到那周的全部数据。
 * 返回 {kind, start, end, label, current}，current 表示「现在」是否落在这个区间里。
 */
function periodOf(kind, anchor) {
  const now = Date.now()
  const a = anchor ? new Date(anchor) : new Date()
  let start
  let end
  let label

  if (kind === 'month') {
    start = new Date(a.getFullYear(), a.getMonth(), 1).getTime()
    end = new Date(a.getFullYear(), a.getMonth() + 1, 1).getTime() - 1
    label = a.getFullYear() + ' 年 ' + (a.getMonth() + 1) + ' 月'
  } else if (kind === 'year') {
    start = new Date(a.getFullYear(), 0, 1).getTime()
    end = new Date(a.getFullYear() + 1, 0, 1).getTime() - 1
    label = a.getFullYear() + ' 年'
  } else {
    const s = dayStart(a)
    const wd = s.getDay() === 0 ? 7 : s.getDay()
    s.setDate(s.getDate() - (wd - 1))
    const e = new Date(s.getTime())
    e.setDate(e.getDate() + 6)
    e.setHours(23, 59, 59, 999)
    start = s.getTime()
    end = e.getTime()
    label = weekLabel(s, e)
  }

  return { kind: kind, start: start, end: end, label: label, current: now >= start && now <= end }
}

/** 区间前后翻页：周 ±7 天、月 ±1 月、年 ±1 年，返回值仍可当新锚点 */
function shiftAnchor(kind, anchor, delta) {
  const d = new Date(anchor || Date.now())
  if (kind === 'month') d.setMonth(d.getMonth() + delta)
  else if (kind === 'year') d.setFullYear(d.getFullYear() + delta)
  else d.setDate(d.getDate() + delta * 7)
  return d.getTime()
}

/** 给日期选择器用的 value，粒度跟区间一致 */
function pickValue(kind, anchor) {
  const d = new Date(anchor || Date.now())
  const m = pad(d.getMonth() + 1)
  if (kind === 'year') return '' + d.getFullYear()
  if (kind === 'month') return d.getFullYear() + '-' + m
  return d.getFullYear() + '-' + m + '-' + pad(d.getDate())
}

/** 把 picker 返回的字符串（YYYY / YYYY-MM / YYYY-MM-DD）解析成时间戳 */
function parsePick(kind, str) {
  const s = String(str || '')
  const p = s.split('-')
  if (kind === 'year') return new Date(Number(p[0]) || 2000, 0, 1).getTime()
  if (kind === 'month') return new Date(Number(p[0]) || 2000, (Number(p[1]) || 1) - 1, 1).getTime()
  return new Date(Number(p[0]) || 2000, (Number(p[1]) || 1) - 1, Number(p[2]) || 1).getTime()
}

function greeting() {
  const h = new Date().getHours()
  if (h < 6) return '凌晨好'
  if (h < 11) return '早上好'
  if (h < 13) return '中午好'
  if (h < 18) return '下午好'
  return '晚上好'
}

module.exports = {
  full: full,
  short: short,
  friendly: friendly,
  ago: ago,
  startOfToday: startOfToday,
  startOfWeek: startOfWeek,
  startOfMonth: startOfMonth,
  startOfYear: startOfYear,
  period: period,
  periodOf: periodOf,
  shiftAnchor: shiftAnchor,
  pickValue: pickValue,
  parsePick: parsePick,
  greeting: greeting
}
