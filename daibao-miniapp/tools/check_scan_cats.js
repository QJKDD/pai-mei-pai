/* 收样弹层的品类快捷格自检：必须是两行四列、8 格、词都得是真实存在的行业大类
   用法：node tools/check_scan_cats.js */
const fs = require('fs')
const path = require('path')
const cats = require('../utils/categories.js')

const ROOT = path.join(__dirname, '..')
const js = fs.readFileSync(path.join(ROOT, 'pages/scan/scan.js'), 'utf8')
const wxml = fs.readFileSync(path.join(ROOT, 'pages/scan/scan.wxml'), 'utf8')
const wxss = fs.readFileSync(path.join(ROOT, 'pages/scan/scan.wxss'), 'utf8')

let bad = 0
function ok(cond, msg) {
  console.log((cond ? '  ✅ ' : '  ❌ ') + msg)
  if (!cond) bad++
}

const m = /const QUICK_CATS = \[([^\]]+)\]/.exec(js)
ok(!!m, '能读到 QUICK_CATS')

const list = m ? m[1].split(',').map(function (s) { return s.trim().replace(/^['"]|['"]$/g, '') }).filter(Boolean) : []

console.log('\n一、快捷格内容')
ok(list.length === 7, '快捷品类 7 个 + 「更多类目」= 8 格，正好两行四列（实际 ' + list.length + ' 个）')
ok(list[0] === '个护家清' && list[1] === '美妆' && list[2] === '食品饮料', '前三个顺序：个护家清 / 美妆 / 食品饮料')
ok(list[3] === '滋补保健' && list[4] === '医疗健康', '第二行开头：滋补保健 / 医疗健康')
ok(list[6] === '其他', '最后一格是「其他」')
const dup = list.filter(function (v, i) { return list.indexOf(v) !== i })
ok(dup.length === 0, '没有重复项' + (dup.length ? '（重复：' + dup.join('、') + '）' : ''))

console.log('\n二、词都对得上行业大类表')
const all = cats.listL1()
const miss = list.filter(function (v) { return all.indexOf(v) < 0 })
ok(miss.length === 0, miss.length ? '这些不在 21 个行业大类里：' + miss.join('、') : '7 个词全部命中')

console.log('\n三、样式与结构')
ok(/class="catgrid"/.test(wxml), '弹层用的是 catgrid 网格容器')
ok(/更多类目/.test(wxml), '第 8 格是「更多类目」入口')
ok(/\.cchip \{[\s\S]*?width: calc\(\(100% - 36rpx\) \/ 4\)/.test(wxss), '每格宽度 = (100% - 三个间距) / 4，保证一行恰好 4 个')
ok(/\.cchip\.on \{/.test(wxss), '选中态样式在')
ok(/\.cchip\.more \{/.test(wxss), '「更多类目」样式在')
ok(/catInQuick/.test(wxml), '猜出的品类不在快捷格里时会单独提示')

console.log('\n' + (bad === 0 ? '全部通过 ✅' : '有 ' + bad + ' 项没过 ❌'))
process.exit(bad === 0 ? 0 : 1)
