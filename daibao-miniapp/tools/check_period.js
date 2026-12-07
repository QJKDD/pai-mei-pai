/* 区间自检：任意周 / 任意月 / 任意年的边界与统计
   用法：node tools/check_period.js */
const mem = {}
global.wx = {
  getStorageSync: function (k) { return mem[k] === undefined ? '' : mem[k] },
  setStorageSync: function (k, v) { mem[k] = JSON.parse(JSON.stringify(v)) },
  showToast: function () {}
}

const T = require('../utils/time.js')
const store = require('../utils/store.js')

let bad = 0
function ok(cond, msg) {
  console.log((cond ? '  ✅ ' : '  ❌ ') + msg)
  if (!cond) bad++
}

function fmt(ts) {
  const d = new Date(ts)
  const p = function (n) { return n < 10 ? '0' + n : '' + n }
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
    ' ' + p(d.getHours()) + ':' + p(d.getMinutes())
}

console.log('一、区间边界')
// 2026-11-30 是周一，2026-12-02 是周三，两天应落在同一周
const mon = new Date(2026, 10, 30, 10, 0).getTime()
const wed = new Date(2026, 11, 2, 15, 30).getTime()
const w1 = T.periodOf('week', mon)
const w2 = T.periodOf('week', wed)
ok(w1.start === w2.start && w1.end === w2.end, '同周的两天算出同一个区间')
ok(fmt(w1.start) === '2026-11-30 00:00', '周起点是周一 00:00 → ' + fmt(w1.start))
ok(fmt(w1.end) === '2026-12-06 23:59', '周终点是周日 23:59 → ' + fmt(w1.end))
ok(w1.current === true, '含今天的那一周标记为「当前」')

// 周日应归到同一周，不能滑到下一周
const sun = new Date(2026, 11, 6, 20, 0).getTime()
ok(T.periodOf('week', sun).start === w1.start, '周日的商品算在本周（不会滑到下一周）')

// 跨年周
const ny = T.periodOf('week', new Date(2027, 0, 1, 9, 0).getTime())
ok(T.periodOf('week', new Date(2026, 11, 31, 9, 0).getTime()).start === ny.start,
  '跨年那周（12-31 与 01-01）是同一周 → ' + ny.label)
ok(/~/.test(ny.label) && ny.label.indexOf('2027-01-03') > 0, '跨年周 label 带年份 → ' + ny.label)

// 闰年 2 月
const feb = T.periodOf('month', new Date(2024, 1, 10).getTime())
ok(fmt(feb.start) === '2024-02-01 00:00' && fmt(feb.end) === '2024-02-29 23:59', '2024 年 2 月到 29 号 → ' + fmt(feb.end))
const feb26 = T.periodOf('month', new Date(2026, 1, 10).getTime())
ok(fmt(feb26.end) === '2026-02-28 23:59', '2026 年 2 月到 28 号 → ' + fmt(feb26.end))
ok(feb.label === '2024 年 2 月', '月份 label → ' + feb.label)

// 年
const y25 = T.periodOf('year', new Date(2025, 5, 1).getTime())
ok(fmt(y25.start) === '2025-01-01 00:00' && fmt(y25.end) === '2025-12-31 23:59', '整年区间 → ' + y25.label)
ok(y25.current === false, '过去的年份不算「当前」')

console.log('\n二、翻页与选择器')
const prevWeek = T.shiftAnchor('week', mon, -1)
ok(fmt(T.periodOf('week', prevWeek).start) === '2026-11-23 00:00', '周往前翻 → 11-23 那周')
ok(fmt(T.periodOf('month', T.shiftAnchor('month', mon, -3)).start) === '2026-08-01 00:00', '月往前翻 3 个月 → 8 月')
ok(T.periodOf('year', T.shiftAnchor('year', mon, -2)).label === '2024 年', '年往前翻 2 年 → 2024 年')
ok(T.pickValue('week', mon) === '2026-11-30' && T.pickValue('month', mon) === '2026-11' && T.pickValue('year', mon) === '2026',
  '选择器 value 三种粒度格式对')
ok(T.parsePick('week', '2026-03-18') === new Date(2026, 2, 18).getTime(), 'week 选择器回解析')
ok(T.parsePick('month', '2026-03') === new Date(2026, 2, 1).getTime(), 'month 选择器回解析')
ok(T.parsePick('year', '2026') === new Date(2026, 0, 1).getTime(), 'year 选择器回解析')

console.log('\n三、统计口径（跨周 / 跨月的真实数据）')
function rec(id, scanAt, shotAt, cat) {
  return {
    id: id, barcode: '69' + id, name: '样品' + id, brand: '', spec: '', merchant: '',
    image_url: '', image_source: 'none', cat_l1: cat || '食品饮料', cat_l2: '',
    status: shotAt ? 'shot' : 'unshot', first_scan_at: scanAt, scan_count: 1, shot_at: shotAt || 0,
    note: '', data_source: 'manual', deleted: false, demo: false,
    created_at: scanAt, updated_at: scanAt
  }
}
// 2026-11-25（上一周）收 1 件并当天拍掉；2026-11-30（本周一）收 2 件，拍了 1 件
mem['db_products_v1'] = [
  rec('1', new Date(2026, 10, 25, 9, 0).getTime(), new Date(2026, 10, 25, 14, 0).getTime()),
  rec('2', new Date(2026, 10, 30, 8, 0).getTime(), 0),
  rec('3', new Date(2026, 10, 30, 20, 0).getTime(), new Date(2026, 11, 1, 10, 0).getTime())
]
mem['db_settings_v1'] = { seeded: true }

const thisWeek = store.periodStats('week', mon)
const lastWeek = store.periodStats('week', new Date(2026, 10, 26).getTime())
const nov = store.periodStats('month', mon)
ok(thisWeek.inCount === 2 && thisWeek.leftCount === 1, '本周收样 2 件、还没拍 1 件 → ' + JSON.stringify(thisWeek.inCount + '/' + thisWeek.leftCount))
ok(thisWeek.shotCount === 1, '本周已拍 1 件（12-01 拍的那件落在本周内）')
ok(lastWeek.inCount === 1 && lastWeek.shotCount === 1, '上一周收样 1 件、已拍 1 件')
ok(nov.inCount === 3, '11 月整月收样 3 件')
ok(store.periodStats('year', new Date(2026, 0, 1).getTime()).inCount === 3, '2026 年收样 3 件')
ok(store.periodStats('year', new Date(2025, 0, 1).getTime()).inCount === 0, '2025 年 0 件（不串年）')

console.log('\n' + (bad === 0 ? '全部通过 ✅' : '有 ' + bad + ' 项没过 ❌'))
if (bad) process.exitCode = 1
