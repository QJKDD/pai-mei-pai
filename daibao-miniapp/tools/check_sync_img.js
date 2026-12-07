/* 图片上云自检：假 wx（含文件系统 / 云存储 / 云数据库）跑一遍
   备份传图 → 恢复下图 的完整链路
   用法：node tools/check_sync_img.js */
const mem = {}
const files = {} // 本地文件：路径 -> 内容
let cloudDocs = []
let cloudFiles = {} // 云存储：cloudPath/fileID -> true
let uploadCalls = []
let downloadCalls = []
let downloadFail = false

function clone(v) {
  return JSON.parse(JSON.stringify(v))
}

const USER = 'http://usr'

const fsApi = {
  accessSync: function (p) {
    if (files[p] === undefined) throw new Error('no such file ' + p)
  },
  readFileSync: function (p) {
    if (files[p] === undefined) throw new Error('no such file ' + p)
    return files[p]
  },
  writeFileSync: function (p, data) {
    files[p] = data
  },
  saveFileSync: function (p) {
    const dest = USER + '/saved_' + Object.keys(files).length + '.jpg'
    files[dest] = files[p] || 'x'
    return dest
  }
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
          const doc = Object.assign({ _id: 'doc' + (cloudDocs.length + 1) }, opt.data)
          cloudDocs.push(doc)
          return Promise.resolve({ _id: doc._id })
        },
        doc: function (id) {
          return {
            update: function (opt) {
              const i = cloudDocs.map(function (d) { return d._id }).indexOf(id)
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

const cloudApi = {
  database: dbApi,
  uploadFile: function (opt) {
    uploadCalls.push(opt.cloudPath)
    const fid = 'cloud://env.abc/' + opt.cloudPath
    cloudFiles[fid] = true
    // 模拟异步
    return Promise.resolve().then(function () {
      opt.success({ fileID: fid })
    })
  },
  downloadFile: function (opt) {
    downloadCalls.push(opt.fileID)
    return Promise.resolve().then(function () {
      if (downloadFail) {
        opt.fail({ errMsg: 'downloadFile:fail mock' })
        return
      }
      const tmp = USER + '/tmp_' + downloadCalls.length + '.jpg'
      files[tmp] = 'IMG(' + opt.fileID + ')'
      opt.success({ tempFilePath: tmp })
    })
  }
}

global.wx = {
  env: { USER_DATA_PATH: USER },
  getStorageSync: function (k) { return mem[k] === undefined ? '' : mem[k] },
  setStorageSync: function (k, v) { mem[k] = clone(v) },
  getFileSystemManager: function () { return fsApi },
  showToast: function () {},
  cloud: cloudApi
}

const store = require('../utils/store.js')
const sync = require('../utils/sync.js')

let bad = 0
function ok(cond, msg) {
  console.log((cond ? '  ✅ ' : '  ❌ ') + msg)
  if (!cond) bad++
}

function rec(id, code, opts) {
  return Object.assign({
    id: id,
    barcode: code,
    name: '商品' + id,
    brand: '',
    spec: '',
    merchant: '',
    image_url: '',
    image_source: 'none',
    cat_l1: '食品饮料',
    cat_l2: '',
    status: 'unshot',
    first_scan_at: Date.now(),
    scan_count: 1,
    shot_at: 0,
    note: '',
    data_source: 'manual',
    deleted: false,
    demo: false,
    created_at: Date.now(),
    updated_at: Date.now()
  }, opts || {})
}

function seed(products) {
  mem['db_products_v1'] = clone(products)
}

function current() {
  return mem['db_products_v1'] || []
}

async function main() {
  // 本地准备两张图
  files[USER + '/bcimg_6901.jpg'] = 'JPEG-6901'
  files[USER + '/bcimg_6902.jpg'] = 'JPEG-6902'

  seed([
    rec('a', '6901', { image_url: USER + '/bcimg_6901.jpg' }),
    rec('b', '6902', { image_url: USER + '/bcimg_6902.jpg' }),
    rec('c', '6903') // 没图
  ])

  console.log('\n【一】备份：本地图传上云存储')
  let r = await sync.backup({ withImages: true })
  ok(r.img === 2, '上传 2 张图（有图的才传）')
  ok(r.imgFail === 0, '没有失败')
  ok(uploadCalls.length === 2 && uploadCalls.indexOf('daibao-img/6901.jpg') >= 0, '云存储路径按条码命名')

  const payload = JSON.parse(cloudDocs[0].payload)
  const pa = payload.products.filter(function (p) { return p.id === 'a' })[0]
  ok(pa.image_url === '', 'payload 里 image_url 被清空（本机路径不上云）')
  ok(/^cloud:\/\/env\.abc\/daibao-img\/6901\.jpg$/.test(pa.cloud_image), 'payload 里带 cloud_image fileID')
  ok(cloudDocs[0].img_count === 2, '文档记录了图张数')

  const localA = current().filter(function (p) { return p.id === 'a' })[0]
  ok(localA.cloud_image && localA.cloud_image_src === USER + '/bcimg_6901.jpg', '本地记录记下 fileID 与来源图')
  ok(localA.updated_at === pa.updated_at, '写 cloud_image 不改 updated_at（否则合并会误判）')

  console.log('\n【二】再备份一次：不该重复上传')
  uploadCalls = []
  r = await sync.backup({ withImages: true })
  ok(uploadCalls.length === 0, '传过且没换图，0 次上传')
  ok(r.count === 3, '条数不变')

  console.log('\n【三】换了图，只重传那一张')
  uploadCalls = []
  files[USER + '/new_6901.jpg'] = 'JPEG-NEW'
  seed(current().map(function (p) {
    return p.id === 'a' ? Object.assign({}, p, { image_url: USER + '/new_6901.jpg' }) : p
  }))
  await sync.backup({ withImages: true })
  ok(uploadCalls.length === 1 && uploadCalls[0] === 'daibao-img/6901.jpg', '只重传 a 那一张')

  console.log('\n【四】换手机恢复：文字 + 图片都回来')
  // 清空本地，模拟新手机
  mem['db_products_v1'] = []
  Object.keys(files).forEach(function (k) { delete files[k] })
  downloadCalls = []
  r = await sync.restore({ withImages: true })
  ok(r.added === 3, '新增 3 件')
  ok(r.imgTotal === 2 && r.img === 2, '下回 2 张图')

  const cur = current()
  const na = cur.filter(function (p) { return p.id === 'a' })[0]
  ok(/\/bcimg_6901\.jpg$/.test(na.image_url), '图片落地成本地文件，名字 bcimg_6901.jpg')
  ok(files[na.image_url] !== undefined, '这个本地文件真的存在')
  ok(na.cloud_image_src === USER + '/new_6901.jpg', '恢复后仍保留云图来源，下次备份不重传')

  console.log('\n【五】同一台手机再恢复：图不重复下载')
  downloadCalls = []
  r = await sync.restore({ withImages: true })
  ok(downloadCalls.length === 0, '本地已有图，0 次下载')
  ok(r.imgTotal === 0, '无需下图')

  console.log('\n【六】下载失败：退回 cloud:// 占位，联网照样能显示')
  mem['db_products_v1'] = []
  Object.keys(files).forEach(function (k) { delete files[k] })
  downloadFail = true
  r = await sync.restore({ withImages: true })
  downloadFail = false
  ok(r.imgFail === 2 && r.img === 0, '2 张标记为没下来')
  const fb = current().filter(function (p) { return p.id === 'a' })[0]
  ok(/^cloud:\/\//.test(fb.image_url), 'image_url 退成 cloud:// fileID')
  ok(require('../utils/view.js').imgOk(fb.image_url) === true, 'view.imgOk 认 cloud://，界面能显示')
  ok(require('../utils/view.js').decorate(fb).hasPhoto === true, 'decorate 判定有图')

  console.log('\n【七】回收站里的不传图')
  uploadCalls = []
  seed([
    rec('d', '6904', {
      image_url: USER + '/bcimg_6904.jpg',
      deleted: true
    })
  ])
  files[USER + '/bcimg_6904.jpg'] = 'JPEG-6904'
  await sync.backup({ withImages: true })
  ok(uploadCalls.length === 0, '已删除的记录不上传图片')

  console.log('\n【八】关掉图片也能备份（省流量）')
  uploadCalls = []
  seed([rec('e', '6905', { image_url: USER + '/bcimg_6904.jpg' })])
  r = await sync.backup({ withImages: false })
  ok(uploadCalls.length === 0 && r.img === 0, 'withImages:false 时一张都不传')
  ok(r.count === 1, '文字照常备份')

  console.log('\n' + (bad === 0 ? '全部通过 ✅' : '有 ' + bad + ' 项没过 ❌'))
  process.exit(bad === 0 ? 0 : 1)
}

main().catch(function (e) {
  console.error('跑挂了：', e && (e.stack || e.message))
  process.exit(1)
})
