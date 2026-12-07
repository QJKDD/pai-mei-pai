/* 迁移自检：模拟一台「已经用老版本存过数据」的手机，跑一遍 init 看会不会把类目搬对
   用法：node tools/check_migrate.js */
const mem = {}
global.wx = {
  getStorageSync: function (k) { return mem[k] === undefined ? '' : mem[k] },
  setStorageSync: function (k, v) { mem[k] = JSON.parse(JSON.stringify(v)) },
  showToast: function () {}
}

const store = require('../utils/store.js')

const H = 3600000
const t = Date.now()
function rec(id, name, c1, c2) {
  return {
    id: id, barcode: '69' + id, name: name, brand: '', spec: '', merchant: '老商家',
    image_url: '', image_source: 'none', cat_l1: c1, cat_l2: c2,
    status: 'unshot', first_scan_at: t - 3 * H, scan_count: 1, shot_at: 0,
    note: '', data_source: 'manual', deleted: false, demo: false,
    created_at: t - 3 * H, updated_at: t - 3 * H
  }
}

mem['db_products_v1'] = [
  rec('1', '氨基酸洗发水', '个护家清', '洗护'),
  rec('2', '婴儿面霜', '母婴亲子', '婴儿洗护'),
  rec('3', '猫粮', '宠物用品', '主粮'),
  rec('4', '四件套', '家居日用', '床上用品'),
  rec('5', '充电线', '3C数码', '手机配件'),
  rec('6', '代餐奶昔', '食品饮料', '零食'),
  rec('7', '手工皂', '不存在的类目', '瞎填的')
]
mem['db_settings_v1'] = { seeded: true, customCats: ['母婴亲子', '汽车用品'] }
mem['db_recent_cat_v1'] = ['母婴亲子', '美妆', '汽车用品']

let bad = 0
function ok(cond, msg) {
  console.log((cond ? '  ✅ ' : '  ❌ ') + msg)
  if (!cond) bad++
}

console.log('\n迁移前：')
mem['db_products_v1'].forEach(function (p) { console.log('  ' + p.name + ' → ' + p.cat_l1 + ' / ' + (p.cat_l2 || '-')) })

store.init()

console.log('\n迁移后：')
const rows = mem['db_products_v1']
rows.forEach(function (p) { console.log('  ' + p.name + ' → ' + p.cat_l1 + ' / ' + (p.cat_l2 || '-')) })

console.log('\n校验：')
ok(rows[0].cat_l1 === '个护家清' && rows[0].cat_l2 === '个人护理', '洗护 → 个人护理')
ok(rows[1].cat_l1 === '母婴宠物' && rows[1].cat_l2 === '母婴用品', '母婴亲子 → 母婴宠物 / 母婴用品')
ok(rows[2].cat_l1 === '母婴宠物' && rows[2].cat_l2 === '宠物生活', '宠物用品 → 母婴宠物 / 宠物生活')
ok(rows[3].cat_l1 === '智能家居' && rows[3].cat_l2 === '居家日用', '家居日用 → 智能家居 / 居家日用')
ok(rows[4].cat_l1 === '3C数码家电' && rows[4].cat_l2 === '3C数码及配件', '3C数码 → 3C数码家电 / 3C数码及配件')
ok(rows[5].cat_l1 === '食品饮料' && rows[5].cat_l2 === '休闲食品', '食品饮料的「零食」→ 休闲食品（不是宠物零食）')
ok(rows[6].cat_l1 === '其他' && rows[6].cat_l2 === '', '不认识的类目 → 其他，子类清空')

const cfg = mem['db_settings_v1']
ok(cfg.catVer === 2, 'catVer 写成 2，只迁移一次')
ok(cfg.customCats.join(',') === '汽车用品', '自定义类目里的旧名「母婴亲子」被清掉，自己加的「汽车用品」保留')
ok(mem['db_recent_cat_v1'].join(',') === '美妆,汽车用品', '最近使用里的旧名清掉')

// 再跑一次，确认不重复改
const before = JSON.stringify(mem['db_products_v1'])
store.init()
ok(JSON.stringify(mem['db_products_v1']) === before, '第二次 init 不再改动数据')

console.log('\n' + (bad === 0 ? '全部通过 ✅' : '有 ' + bad + ' 项没过 ❌'))
process.exit(bad === 0 ? 0 : 1)
