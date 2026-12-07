/* 云备份/云恢复自检：假 wx + 假云数据库，跑一遍备份、合并、恢复的完整链路
   用法：node tools/check_sync.js */
const mem = {}
let cloudDocs = []
let failCode = ''

function clone(v) {
  return JSON.parse(JSON.stringify(v))
}

function dbApi() {
  return {
    collection: function () {
      const api = {
        _order: '',
        _desc: false,
        _limit: 0,
        orderBy: function (k, d) {
          this._order = k
          this._desc = d === 'desc'
          return this
        },
        limit: function (n) {
          this._limit = n
          return this
        },
        get: function () {
          if (failCode) {
            return Promise.reject({ errMsg: 'errCode: ' + failCode + ' database collection not exists' })
          }
          let rows = clone(cloudDocs)
          if (this._order) {
            const k = this._order
            const desc = this._desc
            rows.sort(function (a, b) { return desc ? (b[k] || 0) - (a[k] || 0) : (a[k] || 0) - (b[k] || 0) })
          }
          if (this._limit) rows = rows.slice(0, this._limit)
          return Promise.resolve({ data: rows })
        },
        add: function (opt) {
          if (failCode) return Promise.reject({ errMsg: 'errCode: ' + failCode + ' xx' })
          const doc = Object.assign({ _id: 'doc' + (cloudDocs.length + 1), _openid: 'me' }, opt.data)
          cloudDocs.push(doc)
          return Promise.resolve({ _id: doc._id })
        },
        doc: function (id) {
          return {
            update: function (opt) {
              if (failCode) return Promise.reject({ errMsg: 'errCode: ' + failCode + ' xx' })
              const i = cloudDocs.map(function (d) { return d._id }).indexOf(id)
              if (i < 0) return Promise.reject({ errMsg: 'doc not exist' })
              cloudDocs[i] = Object.assign({}, cloudDocs[i], opt.data)
              return Promise.resolve({ stats: { updated: 1 } })
            }
          }
        }
      }
      return api
    }
  }
}

global.wx = {
  getStorageSync: function (k) { return mem[k] === undefined ? '' : mem[k] },
  setStorageSync: function (k, v) { mem[k] = clone(v) },
  showToast: function () {},
  cloud: { database: dbApi }
}

const store = require('../utils/store.js')
const sync = require('../utils/sync.js')

let bad = 0
function ok(cond, msg) {
  console.log((cond ? '  ✅ ' : '  ❌ ') + msg)
  if (!cond) bad++
}

function rec(id, code, upd, extra) {
  return Object.assign({
    id: id, barcode: code, name: '样品' + id, brand: '', spec: '', merchant: '',
    image_url: '', image_source: 'none', cat_l1: '食品饮料', cat_l2: '',
    status: 'unshot', first_scan_at: 1000, scan_count: 1, shot_at: 0,
    note: '', data_source: 'manual', deleted: false, demo: false,
    created_at: 1000, updated_at: upd
  }, extra || {})
}

mem['db_settings_v1'] = {
  seeded: true,
  nickname: 'Miki',
  customCats: ['汽车用品'],
  bc: { provider: 'cloud', cloudFn: 'barcode', env: 'prod-1', ak: 'SECRET_AK_123', sk: 'SECRET_SK_456' }
}
mem['db_products_v1'] = [rec('p1', '6900001', 100), rec('p2', '6900002', 50)]

console.log('一、快照内容')
const dump = store.dump()
ok(dump.schema === 'daibao.backup' && dump.version === 2, '快照带 schema 和版本号（v2 起商品图另走云存储）')
ok(dump.products.length === 2, '商品全量带走（含回收站）')
const json = JSON.stringify(dump)
ok(json.indexOf('SECRET_AK_123') < 0 && json.indexOf('SECRET_SK_456') < 0, '密钥不进备份（AK/SK 不落云）')
ok(dump.settings.cloudFn === 'barcode' && dump.settings.env === 'prod-1', '云函数名和环境 ID 带上了（换手机不用重填）')
ok(dump.settings.customCats.length === 1, '自定义类目带上了')

console.log('\n二、合并规则')
// 云端：p1 更新过（200）、p3 全新、还有一条同条码不同 id（6900002）
const remote = {
  schema: 'daibao.backup',
  version: 1,
  products: [
    rec('p1', '6900001', 200, { name: '改过名的样品1' }),
    rec('p3', '6900003', 300),
    rec('px', '6900002', 400) // 本地已有同条码的 p2，应跳过
  ],
  settings: { nickname: '', customCats: ['宠物用品'], cloudFn: 'barcode', env: 'prod-1' }
}
const r1 = store.merge(remote)
ok(r1.updated === 1, '同 id 且云端更新 → 更新 1 件')
ok(r1.added === 1, '云端有、本地没有 → 新增 1 件（p3）')
ok(r1.kept === 1, '同条码不同 id → 跳过 1 件（不重复建）')
ok(r1.total === 3, '合并后共 3 件（p1/p2/p3）')
const got = store.get('p1')
ok(got && got.name === '改过名的样品1', '更新的那件确实换成了云端版本')
ok(!!store.find('6900002'), '本地原有的 6900002 还在（恢复不删本地数据）')
ok(store.settings().customCats.indexOf('宠物用品') >= 0, '自定义类目取并集')
ok(store.settings().bc.ak === 'SECRET_AK_123', '备份恢复不动本地密钥')

console.log('\n三、撤销合并')
const undone = store.undoMerge()
ok(undone === 2 && !store.find('6900003'), '撤销后回到合并前的 2 件')

console.log('\n四、备份到云端')
const before = JSON.stringify(mem['db_products_v1'])
sync.backup().then(function (b1) {
  ok(b1.count === 2 && cloudDocs.length === 1, '首次备份：云端 1 条文档，2 件')
  ok(typeof cloudDocs[0].payload === 'string' && cloudDocs[0].payload.length > 20, '快照以 JSON 字符串存在 payload 字段')
  ok(cloudDocs[0]._openid === 'me', '文档自动带 _openid（同一微信号换手机仍是这个值）')
  // 本机再改一件，重新备份 → 应覆盖同一条，不新增
  store.update('p1', { name: '本机又改了一次' })
  return sync.backup()
}).then(function (b2) {
  ok(cloudDocs.length === 1, '再次备份是覆盖，不会越备越多（仍是 1 条）')
  ok(b2.at >= cloudDocs[0].updated_at - 1, '云端 updated_at 是新的')
  return sync.info()
}).then(function (info) {
  ok(info && info.count === 2, 'info() 能拿到云端条数')
  // 模拟换手机：清空本地，再恢复
  mem['db_products_v1'] = []
  mem['db_settings_v1'] = { seeded: true, nickname: 'Miki', customCats: [], bc: {} }
  return sync.restore()
}).then(function (r) {
  ok(r.added === 2 && r.total === 2, '换手机后恢复：新增 2 件')
  ok(store.get('p1').name === '本机又改了一次', '恢复的是最后一次备份的内容')
  ok(store.settings().bc.ak === undefined || !store.settings().bc.ak, '云端的密钥不会把本机配的密钥覆盖掉')
  return sync.restore()
}).then(function (r) {
  ok(r.added === 0 && r.kept === 2 && r.total === 2, '重复恢复幂等：不新增、不翻倍')
  console.log('\n五、出错提示')
  failCode = '-502005'
  return sync.backup().catch(function (e) { return e })
}).then(function (e) {
  ok(e instanceof Error && e.message.indexOf('backups') >= 0, '集合不存在时提示去建 backups 集合')
  ok(e.message.indexOf('新建集合') >= 0, '提示里带具体操作路径')
  failCode = ''
  cloudDocs = []
  return sync.restore()
}).then(function (r) {
  ok(r.empty === true, '云端没有备份时返回 empty，界面提示"还没有备份"')
  console.log('\n' + (bad === 0 ? '全部通过 ✅' : '有 ' + bad + ' 项没过 ❌'))
  if (bad) process.exitCode = 1
}).catch(function (e) {
  console.log('❌ 测试崩了：' + (e && e.message))
  process.exitCode = 1
})
