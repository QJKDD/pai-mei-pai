/* 类目表自检：跑一遍口径、迁移、猜类目，避免上手机才发现对不上
   用法：node tools/check_cats.js */
const cats = require('../utils/categories.js')

let bad = 0
function ok(cond, msg) {
  console.log((cond ? '  ✅ ' : '  ❌ ') + msg)
  if (!cond) bad++
}

console.log('\n[1] 行业大类数量与顺序')
const l1 = cats.listL1()
console.log('  共 ' + l1.length + ' 项：' + l1.join(' / '))
ok(l1.length === 22, '21 个行业大类 + 1 个兜底「其他」')
ok(l1[l1.length - 1] === '其他', '兜底类目排最后')
ok(l1.slice(0, 21).every(function (x) { return x !== '其他' }), '前 21 项都不叫「其他」')

console.log('\n[2] 每个大类都要有卡片首字和副标题')
const noMeta = l1.filter(function (x) {
  const m = cats.metaOf(x)
  return !m || !m.glyph || !m.sub
})
ok(noMeta.length === 0, noMeta.length ? '缺 META：' + noMeta.join(',') : '21 类全部齐全')

console.log('\n[3] 子类目不能重复挂两个大类')
const seen = {}
const dup = []
l1.forEach(function (x) {
  cats.l2Of(x).forEach(function (s) {
    if (seen[s]) dup.push(s + '（' + seen[s] + ' / ' + x + '）')
    seen[s] = x
  })
})
ok(dup.length === 0, dup.length ? '重复：' + dup.join('，') : '子类目唯一，共 ' + Object.keys(seen).length + ' 个')

console.log('\n[4] 条码带商品名时猜类目')
const cases = [
  ['百事可乐 2.5L', '食品饮料'],
  ['53度飞天茅台 500ml', '酒类'],
  ['氨基酸净澈洗发水 500ml', '个护家清'],
  ['水光补水精华液 30ml', '美妆'],
  ['婴儿山茶油面霜 50g', '母婴宠物'],
  ['猫粮 全价成猫 2kg', '母婴宠物'],
  ['纯棉四件套 1.8m 床品', '智能家居'],
  ['蓝牙耳机 降噪', '3C数码家电'],
  ['男士运动鞋 透气', '鞋靴箱包'],
  ['阿胶固元膏 300g', '滋补保健'],
  ['一次性医用口罩 50只', '医疗健康'],
  ['儿童积木拼装玩具', '玩具乐器'],
  ['新鲜赣南脐橙 5斤', '生鲜'],
  ['多肉植物 带盆', '鲜花园艺'],
  ['足金999手链', '珠宝文玩'],
  ['机械手表 钢带', '钟表配饰'],
  ['某不知名商品 XYZ', '']
]
cases.forEach(function (c) {
  const got = cats.guess(c[0])
  ok(got === c[1], '「' + c[0] + '」→ ' + (got || '（空）') + (got === c[1] ? '' : '，期望 ' + (c[1] || '空')))
})

console.log('\n[5] 老数据迁移到新口径')
const migrate = [
  ['母婴亲子', '婴儿洗护', '母婴宠物', '母婴用品'],
  ['宠物用品', '主粮', '母婴宠物', '宠物生活'],
  ['家居日用', '床上用品', '智能家居', '居家日用'],
  ['3C数码', '手机配件', '3C数码家电', '3C数码及配件'],
  ['个护家清', '洗护', '个护家清', '个人护理'],
  ['美妆', '护肤', '美妆', '彩妆香水'],
  ['食品饮料', '零食', '食品饮料', '休闲食品'],
  ['食品饮料', '饮料冲调', '食品饮料', '水饮冲调'],
  ['运动户外', '露营', '运动户外', '户外装备'],
  ['个护家清', '瞎写的子类', '个护家清', ''],
  ['不存在的类目', '', '其他', '']
]
migrate.forEach(function (m) {
  const g1 = cats.migrateL1(m[0])
  const g2 = cats.migrateL2(g1, m[1])
  ok(g1 === m[2] && g2 === m[3], m[0] + '(' + (m[1] || '空') + ') → ' + g1 + '(' + (g2 || '空') + ')')
})

console.log('\n[6] 每类都要有缩略图底色（不能全落到兜底灰）')
const view = require('../utils/view.js')
const fb = view.thumbOf('其他')
const noThumb = l1.filter(function (x) { return x !== '其他' && view.thumbOf(x).bg === fb.bg })
ok(noThumb.length === 0, noThumb.length ? '掉兜底：' + noThumb.join(',') : '21 类底色独立')
const seenBg = {}
const sameColor = []
l1.forEach(function (x) {
  const b = view.thumbOf(x).bg
  if (seenBg[b]) sameColor.push(x + ' 和 ' + seenBg[b])
  seenBg[b] = x
})
ok(sameColor.length === 0, sameColor.length ? '撞色：' + sameColor.join('，') : '没有两个类目用同一套渐变')

console.log('\n' + (bad === 0 ? '全部通过 ✅' : '有 ' + bad + ' 项没过 ❌'))
process.exit(bad === 0 ? 0 : 1)
