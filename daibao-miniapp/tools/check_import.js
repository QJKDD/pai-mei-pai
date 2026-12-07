/* 导入 / 导出往返自检：假 wx 跑一遍
   用法：node tools/check_import.js
   覆盖：CSV 往返、引号逗号换行、编码识别、列顺序打乱、去重两种模式、
        状态只升不降、类目反查、JSON 备份搬家、撤销 */
const mem = {}
const files = {}
let downloads = []
let bad = 0
let total = 0

function clone(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v))
}

const USER = 'http://usr'

const fsApi = {
  readFile: function (opt) {
    const data = files[opt.filePath]
    if (data === undefined) {
      opt.fail && opt.fail({ errMsg: 'no such file' })
      return
    }
    opt.success && opt.success({ data: data })
  },
  readFileSync: function (p) {
    if (files[p] === undefined) throw new Error('no such file ' + p)
    return files[p]
  },
  writeFileSync: function (p, data) {
    files[p] = data
  },
  accessSync: function (p) {
    if (files[p] === undefined) throw new Error('no such file ' + p)
  }
}

global.wx = {
  env: { USER_DATA_PATH: USER },
  getStorageSync: function (k) { return mem[k] === undefined ? '' : mem[k] },
  setStorageSync: function (k, v) { mem[k] = clone(v) },
  removeStorageSync: function (k) { delete mem[k] },
  getFileSystemManager: function () { return fsApi },
  showToast: function () {},
  cloud: {
    downloadFile: function (opt) {
      downloads.push(opt.fileID)
      const tmp = USER + '/dl_' + downloads.length + '.jpg'
      files[tmp] = 'IMG(' + opt.fileID + ')'
      setTimeout(function () { opt.success({ tempFilePath: tmp }) }, 0)
    }
  }
}

const store = require('../utils/store.js')
const csv = require('../utils/csv.js')
const transfer = require('../utils/transfer.js')

function ok(cond, msg) {
  total++
  console.log((cond ? '  ✅ ' : '  ❌ ') + msg)
  if (!cond) bad++
}

function seed(list) {
  mem['db_products_v1'] = clone(list)
}
function current() {
  return mem['db_products_v1'] || []
}
function byCode(code) {
  return current().filter(function (p) { return p.barcode === code && !p.deleted })[0]
}

function rec(code, opt) {
  return Object.assign({
    id: 'p' + code,
    barcode: code,
    name: '商品' + code.slice(-2),
    brand: '',
    spec: '',
    merchant: '',
    image_url: '',
    image_source: 'none',
    cat_l1: '食品饮料',
    cat_l2: '休闲食品',
    status: 'unshot',
    first_scan_at: new Date(2026, 10, 30, 9, 30, 0).getTime(),
    scan_count: 1,
    shot_at: 0,
    note: '',
    data_source: 'manual',
    deleted: false,
    demo: false,
    created_at: new Date(2026, 10, 30, 9, 30, 0).getTime(),
    updated_at: new Date(2026, 10, 30, 9, 30, 0).getTime()
  }, opt || {})
}

/** 文本 → UTF-8 字节（自己编，不依赖 Buffer 的编码行为） */
function utf8Bytes(str) {
  const out = []
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i)
    if (c < 0x80) {
      out.push(c)
    } else if (c < 0x800) {
      out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F))
    } else if (c >= 0xD800 && c <= 0xDBFF) {
      const c2 = str.charCodeAt(++i)
      c = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00)
      out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 0x3F), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F))
    } else {
      out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F))
    }
  }
  return new Uint8Array(out)
}

function bytesToBuf(u8) {
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength)
}

async function main() {
  /* ============================================================ */
  console.log('\n【一】导出的 CSV 能原样导回来')
  seed([
    rec('6900000000011', { name: '氨基酸净澈洗发水 500ml', brand: '花漾', spec: '500ml', merchant: '花漾日化', cat_l1: '个护家清', cat_l2: '个人护理', note: '待补图' }),
    rec('6900000000028', { name: '婴儿山茶油面霜', merchant: '小熊母婴', cat_l1: '母婴宠物', cat_l2: '母婴用品', status: 'shot', shot_at: new Date(2026, 10, 30, 15, 0, 0).getTime() }),
    rec('6900000000035', { name: '燕麦代餐奶昔', scan_count: 4 })
  ])
  const out = store.exportCsv()
  const head = out.split('\r\n')[0]
  ok(head.split(',').length === 13, '表头 13 列（多出来的第 13 列是云图ID）')
  ok(head.indexOf('"云图ID"') >= 0, '表头有「云图ID」')

  seed([])
  let r = store.importCsv(out)
  ok(r.ok && r.added === 3 && r.failed === 0, '3 条全部导进来，没有失败行')
  const p1 = byCode('6900000000011')
  ok(p1 && p1.name === '氨基酸净澈洗发水 500ml', '商品名回来了')
  ok(p1 && p1.cat_l1 === '个护家清' && p1.cat_l2 === '个人护理', '大类子类都在')
  ok(p1 && p1.note === '待补图' && p1.merchant === '花漾日化', '备注和商家都在')
  ok(p1 && p1.first_scan_at === new Date(2026, 10, 30, 9, 30, 0).getTime(), '收样时间还原成时间戳（周月年统计靠它）')
  const p2 = byCode('6900000000028')
  ok(p2 && p2.status === 'shot' && p2.shot_at === new Date(2026, 10, 30, 15, 0, 0).getTime(), '已拍状态和拍摄时间都在')
  ok(byCode('6900000000035').scan_count === 4, '被扫次数没丢')

  /* ============================================================ */
  console.log('\n【二】字段里有逗号、引号、换行也不会串行')
  seed([])
  const tricky = [
    ['条码', '商品名称', '备注'],
    ['6900000000042', '洗发水, 大瓶装', '他说"很好用"'],
    ['6900000000059', '面霜\n第二行', '']
  ]
  r = store.importCsv(csv.stringify(tricky[0], tricky.slice(1)))
  ok(r.ok && r.added === 2, '两行都进来了')
  ok(byCode('6900000000042').name === '洗发水, 大瓶装', '逗号留在字段里了')
  ok(byCode('6900000000042').note === '他说"很好用"', '双引号转义正确')
  ok(byCode('6900000000059').name === '面霜\n第二行', '字段里的换行没被当成分行')

  /* ============================================================ */
  console.log('\n【三】同一条码导入两次不会翻倍')
  seed([])
  store.importCsv(out)
  const before = current().length
  r = store.importCsv(out)
  ok(current().length === before, '第二次导入条数不变')
  ok(r.added === 0 && r.kept === 3, '全部识别成「已有」')

  /* ============================================================ */
  console.log('\n【四】「覆盖」模式：状态只升不降')
  seed([rec('6900000000073', { name: '旧名字', status: 'shot', shot_at: 111 })])
  const older = csv.stringify(
    ['条码', '商品名称', '状态', '收样时间'],
    [['6900000000073', '新名字', '未拍摄', '2026-01-05 08:00']]
  )
  r = store.importCsv(older, { mode: 'skip' })
  ok(byCode('6900000000073').name === '旧名字', '默认「只补缺」连名字都不改')
  ok(r.updated === 0, 'skip 模式不产生更新')

  r = store.importCsv(older, { mode: 'update' })
  const upd = byCode('6900000000073')
  ok(r.updated === 1, 'update 模式改到 1 条')
  ok(upd.name === '新名字', '名字被表里的覆盖了')
  ok(upd.status === 'shot', '表里写「未拍摄」，已拍状态没被打回去 ← 关键')
  ok(upd.shot_at === 111, '拍摄时间也保住了')

  // 反过来：未拍 → 已拍，要能升上去，而且补上拍摄时间
  seed([rec('6900000000080', { status: 'unshot', shot_at: 0 })])
  store.importCsv(csv.stringify(
    ['条码', '状态', '拍摄时间'],
    [['6900000000080', '已拍摄', '2026-11-29 18:20']]
  ), { mode: 'update' })
  const up2 = byCode('6900000000080')
  ok(up2.status === 'shot' && up2.shot_at === new Date(2026, 10, 29, 18, 20, 0).getTime(), '没拍的能升成已拍，拍摄时间写对了')

  /* ============================================================ */
  console.log('\n【五】在 Excel 里调了列顺序也认得出')
  seed([])
  r = store.importCsv(
    '"商品名称","状态","条码","行业大类","备注"\r\n' +
    '"测试面霜","已拍摄","6900000000097","美妆","手改过"\r\n'
  )
  ok(r.ok && r.added === 1, '列顺序打乱照样导入')
  const p5 = byCode('6900000000097')
  ok(p5.name === '测试面霜' && p5.cat_l1 === '美妆' && p5.status === 'shot', '按表头名字认列，不按位置')

  /* ============================================================ */
  console.log('\n【六】时间格式通吃')
  const times = [
    ['2026-11-30 14:05', new Date(2026, 10, 30, 14, 5, 0).getTime()],
    ['2026/11/30 14:05', new Date(2026, 10, 30, 14, 5, 0).getTime()],
    ['2026/11/30', new Date(2026, 10, 30, 0, 0, 0).getTime()],
    ['2026年11月30日 14:05', new Date(2026, 10, 30, 14, 5, 0).getTime()],
    ['2026-11-30T14:05:33', new Date(2026, 10, 30, 14, 5, 33).getTime()],
    ['', 0],
    ['瞎写的', 0]
  ]
  times.forEach(function (t) {
    ok(store.parseTime(t[0]) === t[1], '「' + (t[0] || '空') + '」解析正确')
  })

  /* ============================================================ */
  console.log('\n【七】类目：认得的用、旧名搬过来、认不得的猜')
  seed([])
  store.importCsv(csv.stringify(
    ['条码', '商品名称', '行业大类', '子类目'],
    [
      ['6900000000103', '某洗面奶', '个护家清', '个人护理'],
      ['6900000000110', '老类目商品', '家居日用', '收纳'],       // 旧版自造类目
      ['6900000000127', '不知道是啥的洗发水', '', ''],           // 靠猜
      ['6900000000134', '纯瞎编的东西', '', '']
    ]
  ))
  ok(byCode('6900000000103').cat_l1 === '个护家清', '新口径大类直接用')
  ok(byCode('6900000000110').cat_l1 === '智能家居', '旧类目「家居日用」搬到「智能家居」')
  ok(byCode('6900000000127').cat_l1 === '个护家清', '没填类目时按商品名猜出来')
  ok(byCode('6900000000134').cat_l1 === '其他', '猜不到就归「其他」，不乱塞')

  /* ============================================================ */
  console.log('\n【八】表头没条码 → 直接拒')
  seed([rec('6900000000141')])
  const n0 = current().length
  r = store.importCsv('"商品名称","备注"\r\n"随便","x"')
  ok(!r.ok && r.reason.indexOf('条码') >= 0, '缺条码列时给明确原因')
  ok(current().length === n0, '被拒的导入不动库')

  /* ============================================================ */
  console.log('\n【九】编码：UTF-8 放行、GBK 拦住')
  const gbk = new Uint8Array([0xCC, 0xF5, 0xC2, 0xEB, 0x2C, 0xC9, 0xCC, 0xC6, 0xB7, 0x0D, 0x0A])
  const d1 = csv.decode(bytesToBuf(gbk))
  ok(!d1.ok && d1.encoding === 'gbk', 'GBK 字节被认出来（不当乱码进库）')
  ok(d1.reason.indexOf('UTF-8') >= 0, '提示里告诉用户另存为 UTF-8')

  const withBom = utf8Bytes('\ufeff条码,商品名称\r\n6900000000158,带BOM的\r\n')
  const d2 = csv.decode(bytesToBuf(withBom))
  ok(d2.ok && d2.encoding === 'utf-8' && d2.text.charAt(0) === '条', 'BOM 被剥掉，第一格不是空白')

  const d3 = csv.decode(bytesToBuf(utf8Bytes('条码,商品名称\r\n6900000000165,没BOM\r\n')))
  ok(d3.ok && d3.text.indexOf('条码') === 0, '不带 BOM 的 UTF-8 也认')

  // 走一遍 transfer.load：模拟从聊天记录选到文件
  files[USER + '/from_chat.csv'] = bytesToBuf(utf8Bytes('\ufeff条码,商品名称,状态\r\n6900000000172,聊天里选的,未拍摄\r\n'))
  const loaded = await transfer.load({ path: USER + '/from_chat.csv', name: '带货小助手.csv', size: 100 })
  ok(loaded.ok && loaded.kind === 'csv', 'transfer.load 认出是 CSV')
  const pv = transfer.preview(loaded, 'skip')
  ok(pv.ok && pv.added === 1, '预览算出新增 1 条')
  ok(current().filter(function (p) { return p.barcode === '6900000000172' }).length === 0, '预览不落库')

  /* ============================================================ */
  console.log('\n【十】备份文件搬家：图从 fileID 走，本机路径丢掉')
  seed([
    rec('6900000000189', {
      image_url: USER + '/bcimg_6900000000189.jpg',
      cloud_image: 'cloud://env.abc/daibao-img/6900000000189.jpg',
      cloud_image_src: USER + '/bcimg_6900000000189.jpg'
    }),
    rec('6900000000196', { deleted: true, name: '回收站里的' }),
    rec('6900000000202', { name: '没图的' })
  ])
  const before10 = current().length
  const jf = store.exportBackup()
  const parsed = JSON.parse(jf)
  ok(parsed.products.length === 3, '备份文件含 3 条（回收站那条也带上）')
  const inFile = parsed.products.filter(function (p) { return p.barcode === '6900000000189' })[0]
  ok(inFile.image_url === '', '本机路径被清空（换手机那路径不存在，会裂图）')
  ok(inFile.cloud_image === 'cloud://env.abc/daibao-img/6900000000189.jpg', '云图 fileID 留在文件里')

  // 换一台"干净"的手机
  seed([])
  downloads = []
  const rFile = transfer.preview({ ok: true, kind: 'json', name: 'b.json', text: jf }, 'skip')
  ok(rFile.added === 3, '预览出 3 条要新增')
  const applied = await transfer.apply({ ok: true, kind: 'json', name: 'b.json', text: jf }, 'skip')
  ok(applied.ok && current().length === 3, '导完本地 3 条（含回收站）')
  ok(downloads.length === 1, '只去下载有云图的那 1 张')
  const got = current().filter(function (p) { return p.barcode === '6900000000189' })[0]
  ok(got.image_url && got.image_url !== inFile.image_url, '图落地成本机文件了')
  ok(require('../utils/view.js').imgOk(got.image_url) === true, '界面能显示这张图')
  ok(byCode('6900000000196') === undefined, '回收站那条仍是删除状态（不在正常列表里）')
  ok(current().filter(function (p) { return p.barcode === '6900000000196' })[0].deleted === true, '回收站记录还在库里，能恢复')

  /* ============================================================ */
  console.log('\n【十一】CSV 也带图：靠第 13 列云图ID')
  seed([rec('6900000000219', {
    cloud_image: 'cloud://env.abc/daibao-img/6900000000219.jpg'
  })])
  const c1 = store.exportCsv()
  ok(c1.indexOf('cloud://env.abc/daibao-img/6900000000219.jpg') >= 0, '导出的 CSV 里带云图ID')
  seed([])
  downloads = []
  const applied2 = await transfer.apply({ ok: true, kind: 'csv', name: 'c.csv', text: c1 }, 'skip')
  ok(applied2.ok && downloads.length === 1, 'CSV 导入后去云端取了 1 张图')
  ok(current()[0].image_url.indexOf(USER) === 0, '图落到本机目录')

  /* ============================================================ */
  console.log('\n【十二】撤销：一键退回导入前')
  const snap = current().length
  const more = csv.stringify(['条码', '商品名称'], [
    ['6900000000226', '导入后多出来的'],
    ['6900000000233', '也是多出来的']
  ])
  store.importCsv(more)
  ok(current().length === snap + 2, '导入后多了 2 条')
  const n = store.undoImport()
  ok(n >= 0, '撤销拿到快照')
  ok(current().length === snap, '退回导入前的条数')
  ok(byCode('6900000000226') === undefined, '多出来的那 2 条没了')

  /* ============================================================ */
  console.log('\n【十三】导出前的体检：图没上云要能算出来')
  seed([
    rec('6900000000240', { image_url: USER + '/x.jpg', cloud_image: 'cloud://e/a.jpg' }),
    rec('6900000000257', { image_url: USER + '/y.jpg' }),
    rec('6900000000264', {})
  ])
  const gap = store.cloudGap()
  ok(gap.withImg === 2, '有图的 2 件')
  ok(gap.onCloud === 1, '上过云的 1 件')
  ok(gap.gap === 1, '还差 1 件没上云 ← 导出前要提醒')

  console.log('\n' + (bad === 0 ? '全部通过 ✅（共 ' + total + ' 项）' : '有 ' + bad + '/' + total + ' 项没过 ❌'))
  process.exit(bad === 0 ? 0 : 1)
}

main().catch(function (e) {
  console.error('跑挂了：', e && (e.stack || e.message))
  process.exit(1)
})
