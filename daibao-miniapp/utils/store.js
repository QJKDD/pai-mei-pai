/* ============================================================
   数据层（本地存储实现）
   ------------------------------------------------------------
   为什么 V1 用本地存储：
   个人自用、单台手机，扫码入库要「3 秒内零打字」，本地读写无网络等待，
   也不受云开发免费额度政策影响。所有读写都收在这个文件里，
   以后要上云（微信云开发 / 自建后端），只替换本文件实现，页面不用动。

   记录里的写法全部对齐方案文档 4.1 的 products 表字段：
   barcode / name / brand / spec / merchant / image_url / image_source /
   cat_l1 / cat_l2 / status / first_scan_at / scan_count / shot_at /
   note / data_source / deleted / created_at / updated_at
   ============================================================ */

const DB_KEY = 'db_products_v1'
const CFG_KEY = 'db_settings_v1'
const RECENT_CAT_KEY = 'db_recent_cat_v1'
const SNAP_KEY = 'db_pre_merge_v1' // 合并云端数据前的本地快照，合错了能还原

const DEFAULTS = {
  nickname: 'Miki',
  seeded: false,
  barcodeApi: false, // 老字段，保留兼容；真实开关看 bc.provider
  autoContinue: true, // 识别后自动继续扫
  customCats: [], // 自己加的一级类目
  catVer: 0, // 类目表版本，迁移完写 2（见 migrateCats）
  lastMerchant: '', // 上次填的寄样商家，收样时一键带出
  backupAt: 0, // 上次云备份时间
  backupCount: 0, // 上次云备份的条数
  backupImg: 0, // 上次云备份传上去的商品图张数
  // 条码查询通道（详见 utils/barcode.js）
  bc: {
    provider: 'off', // off | market | jisu | mxnzp | cloud | custom
    // 阿里云市场（怜花数科等），APPCODE 认证
    marketUrl: '', // 商品页「调用地址」
    appCode: '', // 控制台里的 AppCode
    marketParam: 'code', // 条码参数名，各家叫法不同（code / barcode / barcodeNo）
    marketMethod: 'POST', // POST | GET
    marketBody: 'form', // form | json
    key: '', // 极速数据 appkey
    appId: '', // Roll 数据 app_id
    appSecret: '', // Roll 数据 app_secret
    url: '', // 自定义接口模板，含 {barcode}
    cloudFn: 'barcode', // 云函数名
    env: '', // 云开发环境 ID，账号下有多套环境时必填
    ak: '', // 百度云市场 Access Key（填了就走云端签名，不配环境变量也行）
    sk: '' // 百度云市场 Secret Key
  }
}

function now() {
  return Date.now()
}

function uid() {
  return 'p' + now().toString(36) + Math.random().toString(36).slice(2, 6)
}

function readRaw() {
  try {
    const v = wx.getStorageSync(DB_KEY)
    return Array.isArray(v) ? v : []
  } catch (e) {
    return []
  }
}

function writeRaw(list) {
  try {
    wx.setStorageSync(DB_KEY, list)
    return true
  } catch (e) {
    wx.showToast({ title: '存储空间不足', icon: 'none' })
    return false
  }
}

function readCfg() {
  try {
    const v = wx.getStorageSync(CFG_KEY)
    const out = v && typeof v === 'object' ? Object.assign({}, DEFAULTS, v) : Object.assign({}, DEFAULTS)
    // bc 是嵌套对象，必须深拷一层，否则改一处会污染默认值
    out.bc = Object.assign({}, DEFAULTS.bc, (v && v.bc) || {})
    if (!Array.isArray(out.customCats)) out.customCats = []
    return out
  } catch (e) {
    const fallback = Object.assign({}, DEFAULTS)
    fallback.bc = Object.assign({}, DEFAULTS.bc)
    return fallback
  }
}

function writeCfg(cfg) {
  try {
    wx.setStorageSync(CFG_KEY, cfg)
  } catch (e) {}
}

/* ---------- 首次启动铺几条示例，方便先看界面 ---------- */
function seed() {
  const cfg = readCfg()
  if (cfg.seeded) return
  if (readRaw().length > 0) {
    cfg.seeded = true
    writeCfg(cfg)
    return
  }
  const H = 3600000
  const t = now()
  const demos = [
    { barcode: '6901234567890', name: '氨基酸净澈洗发水 500ml', cat_l1: '个护家清', cat_l2: '个人护理', merchant: '花漾日化旗舰店', first_scan_at: t - 0.4 * H, status: 'unshot' },
    { barcode: '6902345678901', name: '婴儿山茶油面霜 50g', cat_l1: '母婴宠物', cat_l2: '母婴用品', merchant: '小熊母婴', first_scan_at: t - 1.6 * H, status: 'unshot' },
    { barcode: '6903456789012', name: '水光补水精华液 30ml', cat_l1: '美妆', cat_l2: '彩妆香水', merchant: '初本美妆', first_scan_at: t - 20 * H, status: 'shot', shot_at: t - 5 * H },
    { barcode: '6904567890123', name: '燕麦代餐奶昔 6 袋装', cat_l1: '食品饮料', cat_l2: '水饮冲调', merchant: '谷粒食品', first_scan_at: t - 26 * H, status: 'unshot' },
    { barcode: '6905678901234', name: '儿童吸管保温杯 350ml', cat_l1: '母婴宠物', cat_l2: '母婴用品', merchant: '小熊母婴', first_scan_at: t - 30 * H, status: 'shot', shot_at: t - 2 * H },
    { barcode: '6906789012345', name: '纯棉三件套 床品 1.8m', cat_l1: '智能家居', cat_l2: '居家日用', merchant: '眠白家纺', first_scan_at: t - 52 * H, status: 'unshot' }
  ]
  const list = demos.map(function (d) {
    return {
      id: uid(),
      barcode: d.barcode,
      name: d.name,
      brand: '',
      spec: '',
      merchant: d.merchant || '',
      image_url: '',
      image_source: 'none',
      cat_l1: d.cat_l1,
      cat_l2: d.cat_l2 || '',
      status: d.status,
      first_scan_at: d.first_scan_at,
      scan_count: 1,
      shot_at: d.shot_at || 0,
      note: '',
      data_source: 'manual',
      deleted: false,
      demo: true,
      created_at: d.first_scan_at,
      updated_at: d.first_scan_at
    }
  })
  writeRaw(list)
  cfg.seeded = true
  writeCfg(cfg)
}

function init() {
  seed()
  migrateCats()
}

/* ---------- 类目口径升级（商品品类表：21 个行业大类） ----------
   老版本内置的是「母婴亲子 / 家居日用 / 3C数码」这类自造类目，
   换成表里的口径后，把库里已有记录就地搬过去，只跑一次。
   二级类目对不上新表的就清空，让用户在大类里重选，不瞎猜。 */
const CAT_VER = 2

function migrateCats() {
  const cats = require('./categories.js')
  const cfg = readCfg()
  if (cfg.catVer === CAT_VER) return

  const list = readRaw()
  let changed = false
  list.forEach(function (p) {
    const l1 = cats.migrateL1(p.cat_l1)
    const l2 = cats.migrateL2(l1, p.cat_l2)
    if (l1 !== p.cat_l1 || l2 !== (p.cat_l2 || '')) {
      p.cat_l1 = l1
      p.cat_l2 = l2
      p.updated_at = now()
      changed = true
    }
  })
  if (changed) writeRaw(list)

  // 自定义类目跟行业大类重名的去掉，否则类目页会出现两张同名卡；
  // 老版本的自造类目（母婴亲子 / 家居日用…）也一并清掉
  const builtin = cats.listL1()
  cfg.customCats = (cfg.customCats || []).filter(function (c) {
    return builtin.indexOf(c) < 0 && !cats.isLegacy(c)
  })

  // 「最近用过」里的旧类目名也一起清掉
  try {
    const recent = recentCats().filter(function (c) {
      return builtin.indexOf(c) >= 0 || cfg.customCats.indexOf(c) >= 0
    })
    wx.setStorageSync(RECENT_CAT_KEY, recent.slice(0, 6))
  } catch (e) {}

  cfg.catVer = CAT_VER
  writeCfg(cfg)
}

/* ---------- 读 ---------- */
function alive(list) {
  return list.filter(function (p) { return !p.deleted })
}

function sortByScan(list) {
  return list.sort(function (a, b) { return b.first_scan_at - a.first_scan_at })
}

function query(opt) {
  const o = opt || {}
  const all = alive(readRaw())
  let rows = all
  if (o.status && o.status !== 'all') {
    rows = rows.filter(function (p) { return p.status === o.status })
  }
  if (o.cat && o.cat !== 'all') {
    rows = rows.filter(function (p) { return p.cat_l1 === o.cat })
  }
  const kw = String(o.keyword || '').trim().toLowerCase()
  if (kw) {
    rows = rows.filter(function (p) {
      return String(p.name || '').toLowerCase().indexOf(kw) >= 0 ||
        String(p.barcode || '').indexOf(kw) >= 0 ||
        String(p.merchant || '').toLowerCase().indexOf(kw) >= 0
    })
  }
  return sortByScan(rows.slice())
}

function get(id) {
  return readRaw().filter(function (p) { return p.id === id })[0] || null
}

function find(barcode) {
  if (!barcode) return null
  return alive(readRaw()).filter(function (p) { return p.barcode === barcode })[0] || null
}

function counts() {
  const all = alive(readRaw())
  let unshot = 0
  let shot = 0
  all.forEach(function (p) {
    if (p.status === 'shot') shot++
    else unshot++
  })
  return { all: all.length, unshot: unshot, shot: shot }
}

function stats() {
  const t = require('./time.js')
  const all = alive(readRaw())
  const today = t.startOfToday()
  const week = t.startOfWeek()
  let unshot = 0
  let todayIn = 0
  let weekShot = 0
  all.forEach(function (p) {
    if (p.status === 'shot') {
      if (p.shot_at && p.shot_at >= week) weekShot++
    } else {
      unshot++
    }
    if (p.first_scan_at >= today) todayIn++
  })
  return { unshot: unshot, todayIn: todayIn, weekShot: weekShot, total: all.length }
}

/**
 * 某个区间的收样/已拍/还没拍。
 * kind = week | month | year，anchor = 该区间里的任意时间点（默认今天），
 * 所以可以查「2026 年 3 月第 2 周」这种任意历史区间，不只是本周本月。
 * inCount   这段时间收的样（first_scan_at 落在期间内）
 * shotCount 这段时间拍的（shot_at 落在期间内）
 * leftCount 这段时间收的样里、现在还没拍的
 */
function periodStats(kind, anchor) {
  const t = require('./time.js')
  const p = t.periodOf(kind, anchor)
  const all = alive(readRaw())
  let inCount = 0
  let shotCount = 0
  let leftCount = 0
  all.forEach(function (x) {
    const inThis = x.first_scan_at && x.first_scan_at >= p.start && x.first_scan_at <= p.end
    if (inThis) {
      inCount++
      if (x.status !== 'shot') leftCount++
    }
    if (x.shot_at && x.shot_at >= p.start && x.shot_at <= p.end) shotCount++
  })
  return {
    kind: kind,
    label: p.label,
    start: p.start,
    end: p.end,
    current: p.current,
    inCount: inCount,
    shotCount: shotCount,
    leftCount: leftCount
  }
}

/** 类目分布：[{cat, count}]，按数量倒序 */
function cats() {
  const map = {}
  alive(readRaw()).forEach(function (p) {
    const k = p.cat_l1 || '其他'
    map[k] = (map[k] || 0) + 1
  })
  return Object.keys(map).map(function (k) {
    return { cat: k, count: map[k] }
  }).sort(function (a, b) { return b.count - a.count })
}

/* ---------- 写 ---------- */

/** 没名字的统一当「待补录商品」，判断重复时用得上 */
function nameKey(s) {
  const v = String(s || '').trim()
  return v || '待补录商品'
}

/**
 * 新建一件。
 * 返回 {action:'created'|'dup'|'fail', item}
 *   dup  同一个条码（或同一个没条码的名字）已经在库里
 *   fail 存储写失败（手机满了）—— 调用方**必须**当失败处理，
 *        不能提示「已入库」，否则用户以为存上了，退出就没了
 */
function create(payload) {
  const list = readRaw()
  const barcode = String(payload.barcode || '').trim()

  // 有条码按条码查重；没条码的（条码没扫出来、待补录）按名字查重。
  // 不查的话同一个没码的样品能被扫成好几条，回收站里都分不清谁是谁。
  const dup = barcode
    ? list.filter(function (p) { return p.barcode === barcode && !p.deleted })[0]
    : list.filter(function (p) {
        return !p.barcode && !p.deleted && nameKey(p.name) === nameKey(payload.name)
      })[0]
  if (dup) return { action: 'dup', item: dup }

  const ts = payload.first_scan_at || now()
  const item = {
    id: uid(),
    barcode: barcode,
    name: payload.name || '',
    brand: payload.brand || '',
    spec: payload.spec || '',
    merchant: payload.merchant || '',
    image_url: payload.image_url || '',
    image_source: payload.image_source || (payload.image_url ? 'manual' : 'none'),
    cat_l1: payload.cat_l1 || '其他',
    cat_l2: payload.cat_l2 || '',
    status: 'unshot',
    first_scan_at: ts,
    scan_count: 1,
    shot_at: 0,
    note: payload.note || '',
    data_source: payload.data_source || 'manual',
    deleted: false,
    demo: false,
    created_at: ts,
    updated_at: ts
  }
  list.push(item)
  if (!writeRaw(list)) return { action: 'fail', item: null }
  return { action: 'created', item: item }
}

function update(id, patch) {
  const list = readRaw()
  const i = list.map(function (p) { return p.id }).indexOf(id)
  if (i < 0) return null
  const item = list[i]
  Object.keys(patch || {}).forEach(function (k) {
    if (k === 'id' || k === 'barcode' || k === 'first_scan_at') return // 这三项不允许被改写
    item[k] = patch[k]
  })
  item.updated_at = now()
  list[i] = item
  writeRaw(list)
  return item
}

/** 状态切换：进 shot 写 shot_at，回 unshot 清空 shot_at（V1 简化口径） */
function setStatus(id, status) {
  const patch = { status: status }
  patch.shot_at = status === 'shot' ? now() : 0
  return update(id, patch)
}

/** 重复扫到：只累加次数，不动收样时间 */
function touch(id) {
  const item = get(id)
  if (!item) return null
  return update(id, { scan_count: (item.scan_count || 1) + 1 })
}

function remove(id) {
  return update(id, { deleted: true })
}

function restore(id) {
  return update(id, { deleted: false })
}

function purge(id) {
  const list = readRaw().filter(function (p) { return p.id !== id })
  writeRaw(list)
}

function trash() {
  return sortByScan(readRaw().filter(function (p) { return p.deleted }).slice())
}

/* ---------- 设置 / 最近类目 ---------- */
function settings() {
  return readCfg()
}

function saveSettings(patch) {
  const cfg = Object.assign(readCfg(), patch || {})
  writeCfg(cfg)
  return cfg
}

function recentCats() {
  try {
    const v = wx.getStorageSync(RECENT_CAT_KEY)
    return Array.isArray(v) ? v : []
  } catch (e) {
    return []
  }
}

function pushRecentCat(cat) {
  if (!cat) return
  const list = recentCats().filter(function (c) { return c !== cat })
  list.unshift(cat)
  try {
    wx.setStorageSync(RECENT_CAT_KEY, list.slice(0, 6))
  } catch (e) {}
}

/**
 * 全量快照（云备份用）。
 * 刻意**不带任何密钥**：bc 里的 ak/sk / appCode / appSecret 一个都不传。
 * 换手机后云函数环境变量还在，前端密钥本来就可以留空，没必要把密钥搬上云。
 *
 * 注意：这里的 image_url 仍是本机路径，**原样返回**（上传图片时要用它读文件）。
 * 真正上传云端前由 sync.js 清空，跨设备只认 cloud_image（云存储 fileID）。
 */
function dump() {
  const cfg = readCfg()
  return {
    schema: 'daibao.backup',
    version: 2,
    exported_at: now(),
    products: readRaw(), // 含回收站里的（deleted:true），换手机连回收站一起带走
    settings: {
      nickname: cfg.nickname,
      customCats: (cfg.customCats || []).slice(),
      autoContinue: cfg.autoContinue !== false,
      lastMerchant: cfg.lastMerchant || '',
      bcProvider: (cfg.bc && cfg.bc.provider) || 'off',
      cloudFn: (cfg.bc && cfg.bc.cloudFn) || 'barcode',
      env: (cfg.bc && cfg.bc.env) || ''
    }
  }
}

/**
 * 把云端快照合进本地，规则只有三条，避免"恢复一次多一倍"：
 *   1. 同 id → 谁 updated_at 新用谁
 *   2. 不同 id 但同条码、且本地这件没删 → 视为同一件，跳过
 *   3. 本地有、云端没有 → 保留（恢复绝不删本地数据）
 * 合并前把手上的存一份快照，反悔能还原。
 */
function merge(payload) {
  const current = readRaw()
  const incoming = (payload && payload.products) || []
  if (!Array.isArray(incoming)) {
    return { added: 0, updated: 0, kept: 0, total: alive(current).length }
  }

  // 先存一份"合并前"的快照
  try {
    wx.setStorageSync(SNAP_KEY, current)
  } catch (e) {}

  const list = current.slice()
  const byId = {}
  const byCode = {}
  list.forEach(function (p, i) {
    byId[p.id] = i
    if (p.barcode && !p.deleted) byCode[p.barcode] = i
  })

  let added = 0
  let updated = 0
  let kept = 0
  incoming.forEach(function (p) {
    if (!p || !p.id) return
    const i = byId[p.id]
    if (i !== undefined) {
      if ((p.updated_at || 0) > (list[i].updated_at || 0)) {
        // 云端记录里的 image_url 是空的（本机路径不上云），别把本地现成的图抹掉
        const keepImg = !p.image_url && list[i].image_url ? list[i].image_url : p.image_url
        list[i] = Object.assign({}, p, { image_url: keepImg })
        updated++
      } else {
        // 本地更新就不动它，但云端有云图、本地还没记过，补上，恢复时才有图可下
        if (!list[i].cloud_image && p.cloud_image) {
          list[i] = Object.assign({}, list[i], { cloud_image: p.cloud_image })
        }
        kept++
      }
      return
    }
    if (p.barcode && byCode[p.barcode] !== undefined && !p.deleted) {
      kept++
      return
    }
    byId[p.id] = list.length
    if (p.barcode && !p.deleted) byCode[p.barcode] = list.length
    list.push(p)
    added++
  })
  if (added || updated) writeRaw(list)

  // 设置只补不抢：称呼本地有就留着，自定义类目取并集，密钥类的完全不碰
  const cfg = readCfg()
  const s = (payload && payload.settings) || {}
  if (!cfg.nickname && s.nickname) cfg.nickname = s.nickname
  if (!cfg.lastMerchant && s.lastMerchant) cfg.lastMerchant = s.lastMerchant
  const union = (cfg.customCats || []).slice()
  ;(s.customCats || []).forEach(function (c) {
    if (c && union.indexOf(c) < 0) union.push(c)
  })
  cfg.customCats = union
  writeCfg(cfg)

  return { added: added, updated: updated, kept: kept, total: alive(list).length }
}

/** 撤销上一次合并（回到合并前的本地状态），返回还原的条数，没有快照返回 -1 */
function undoMerge() {
  try {
    const snap = wx.getStorageSync(SNAP_KEY)
    if (Array.isArray(snap)) {
      writeRaw(snap)
      return snap.length
    }
  } catch (e) {}
  return -1
}

/* ---------- 图片字段：只动图和它的来源，**不碰 updated_at** ----------
   备份/恢复是"搬家"不是"修改"，如果顺手把 updated_at 刷成现在，
   下次合并就会误判这条记录更新过，把另一台手机上更新的内容覆盖掉。 */
function patchImage(id, patch) {
  const list = readRaw()
  const i = list.map(function (p) { return p.id }).indexOf(id)
  if (i < 0) return null
  list[i] = Object.assign({}, list[i], patch)
  writeRaw(list)
  return list[i]
}

/** 记下云图 fileID，src 是上传时那张本地图，用来判断"图换了没有" */
function setCloudImage(id, fileID, src) {
  return patchImage(id, { cloud_image: fileID || '', cloud_image_src: src || '' })
}

/** 云图下回本机后改写 image_url */
function setLocalImage(id, path) {
  return patchImage(id, { image_url: path || '' })
}

/* ---------- 导出 / 备份 ---------- */

/* 最后一列「云图ID」是跨微信搬家的关键：
   记录本身过不去（数据按微信号隔离），但云存储里的 fileID 谁拿到谁能读，
   所以把 fileID 写进 CSV，换个人导入时照着它把图一张张下回来。 */
const CSV_HEAD = ['条码', '商品名称', '品牌', '规格', '商家', '行业大类', '子类目',
  '状态', '收样时间', '拍摄时间', '被扫次数', '备注', '云图ID']

function exportCsv() {
  const t = require('./time.js')
  const csv = require('./csv.js')
  const rows = sortByScan(alive(readRaw())).map(function (p) {
    return [
      p.barcode,
      p.name,
      p.brand,
      p.spec,
      p.merchant,
      p.cat_l1,
      p.cat_l2,
      p.status === 'shot' ? '已拍摄' : '未拍摄',
      t.full(p.first_scan_at),
      p.shot_at ? t.full(p.shot_at) : '',
      p.scan_count || 1,
      p.note,
      p.cloud_image || ''
    ]
  })
  return csv.stringify(CSV_HEAD, rows)
}

/**
 * 导出前体检：有几件有图、几件的图还没上云。
 * 页面拿它提醒「先备份到云端，否则图带不过去」。
 */
function cloudGap() {
  let withImg = 0
  let onCloud = 0
  alive(readRaw()).forEach(function (p) {
    if (p.image_url || p.cloud_image) withImg++
    if (p.cloud_image) onCloud++
  })
  return { withImg: withImg, onCloud: onCloud, gap: withImg - onCloud }
}

/* ---------- 导入：CSV ---------- */

/** 收样时间 / 拍摄时间：认几种常见写法，认不出返回 0 */
function parseTime(v) {
  const s = String(v === null || v === undefined ? '' : v).trim()
  if (!s) return 0
  // 2026-11-30 14:05 / 2026/11/30 14:05 / 2026年11月30日 14:05 / 2026-11-30T14:05 都认
  // 日期和小时之间一律用 [\sT]* 过渡：写成 [ T] 配 \s* 会被前面的 \s* 抢走空格，
  // 时间就永远匹配不上，只剩日期（这个坑踩过一次）
  const m = s.match(/^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?[\sT]*(?:(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/)
  if (m) {
    const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]),
      Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0)).getTime()
    return isNaN(t) ? 0 : t
  }
  // 纯时间戳（万一有人在 Excel 里存成数字）
  if (/^\d{13}$/.test(s)) {
    const n = Number(s)
    if (n > 1000000000000 && n < 3000000000000) return n
  }
  if (/^\d{10}$/.test(s)) {
    const n = Number(s)
    if (n > 1000000000 && n < 3000000000) return n * 1000
  }
  // Excel 日期序列号（1900 起算，45000 左右）
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const n = Number(s)
    if (n > 20000 && n < 80000) return Math.round((n - 25569) * 86400000)
  }
  return 0
}

/** 「已拍摄 / 未拍摄 / shot / 1 / 是」通吃，认不出返回空串（表示这列没填） */
function parseStatus(v) {
  const s = String(v === null || v === undefined ? '' : v).trim().toLowerCase()
  if (!s) return ''
  const yes = ['已拍摄', '已拍', '拍了', 'shot', '1', 'true', '是', 'y', 'yes', '✓', '√', '√已拍']
  const no = ['未拍摄', '未拍', '没拍', 'unshot', '0', 'false', '否', 'n', 'no', '×', 'x']
  if (yes.indexOf(s) >= 0) return 'shot'
  if (no.indexOf(s) >= 0) return 'unshot'
  return ''
}

/** 大类：认得就用，是旧类目名就搬过来，都没有就按商品名猜，猜不到归「其他」 */
function normL1(v, name) {
  const cats = require('./categories.js')
  const s = String(v === null || v === undefined ? '' : v).trim()
  if (s) {
    if (cats.hasL1(s)) return s
    if (cats.isLegacy(s)) return cats.migrateL1(s)
  }
  return cats.guess(name) || '其他'
}

function normL2(l1, v) {
  const cats = require('./categories.js')
  const s = String(v === null || v === undefined ? '' : v).trim()
  if (!s) return ''
  if (cats.l2Of(l1).indexOf(s) >= 0) return s
  return cats.migrateL2(l1, s) || ''
}

function cut(s, n) {
  const v = String(s === null || s === undefined ? '' : s).trim()
  return v.length > n ? v.slice(0, n) : v
}

/**
 * CSV 导入（跨微信搬家 / Excel 台账进库）。
 *
 * opt.mode  'skip'（默认）撞到同条码就跳过，绝不覆盖；
 *           'update' 用表里的字段覆盖，但**状态只升不降**——
 *           已拍摄不会被一张旧表打回「未拍摄」，这是最容易被坑的地方。
 * opt.dryRun 只算数不落库，给预览用。
 *
 * 返回 {ok, added, updated, kept, failed, errors[], cloud, total, mode}
 */
function importCsv(text, opt) {
  const o = opt || {}
  const dry = !!o.dryRun
  const mode = o.mode === 'update' ? 'update' : 'skip'
  const csv = require('./csv.js')

  const table = csv.parseTable(text)
  if (!table.head.length) {
    return { ok: false, reason: '这个文件是空的，没读到表头', added: 0, updated: 0, kept: 0, failed: 0, errors: [], cloud: 0, total: 0 }
  }
  const col = csv.mapColumns(table.head)
  if (col.barcode < 0) {
    return {
      ok: false,
      reason: '表头里没找到「条码」列。这个表需要一列叫「条码」，才能判断哪件是哪件。\n当前表头：' +
        table.head.join('、'),
      added: 0, updated: 0, kept: 0, failed: 0, errors: [], cloud: 0, total: 0
    }
  }
  if (!table.rows.length) {
    return { ok: false, reason: '表里只有表头，没有数据行', added: 0, updated: 0, kept: 0, failed: 0, errors: [], cloud: 0, total: 0 }
  }

  const cur = readRaw()
  if (!dry) {
    try {
      wx.setStorageSync(SNAP_KEY, cur) // 导错了能一键撤销
    } catch (e) {}
  }
  const list = cur.slice()
  const byCode = {}
  list.forEach(function (p, i) {
    if (p.barcode && !p.deleted) byCode[p.barcode] = i
  })

  const nowTs = now()
  let added = 0
  let updated = 0
  let kept = 0
  let failed = 0
  let cloud = 0
  const errors = []

  function bad(line, why) {
    failed++
    if (errors.length < 6) errors.push('第 ' + line + ' 行：' + why)
  }

  function val(r, k) {
    const i = col[k]
    return i >= 0 ? String(r[i] === undefined || r[i] === null ? '' : r[i]).trim() : ''
  }

  table.rows.forEach(function (r, idx) {
    const line = idx + 2 // 表头占第 1 行
    const code = val(r, 'barcode')
    if (!code) {
      kept++ // 空行或没填条码，不当错误，静默略过
      return
    }
    if (code.length < 4 || code.length > 40) {
      bad(line, '条码「' + code + '」长度不对')
      return
    }
    if (!/^[0-9A-Za-z_-]+$/.test(code)) {
      bad(line, '条码「' + code + '」里有奇怪的字符')
      return
    }

    const name = cut(val(r, 'name'), 60)
    const l1 = normL1(val(r, 'catL1'), name)
    const l2 = normL2(l1, val(r, 'catL2'))
    const st = parseStatus(val(r, 'status'))
    const ts = parseTime(val(r, 'firstScan'))
    const shotTs = parseTime(val(r, 'shotAt'))
    let cnt = parseInt(val(r, 'scanCount'), 10)
    if (!cnt || cnt < 1) cnt = 1
    if (cnt > 9999) cnt = 9999
    const fidIn = val(r, 'cloudImage')
    const fid = /^cloud:\/\//i.test(fidIn) ? fidIn : ''

    const i = byCode[code]
    if (i === undefined) {
      const item = {
        id: uid(),
        barcode: code,
        name: name,
        brand: cut(val(r, 'brand'), 40),
        spec: cut(val(r, 'spec'), 40),
        merchant: cut(val(r, 'merchant'), 40),
        image_url: '',
        image_source: 'none',
        cat_l1: l1,
        cat_l2: l2,
        status: st === 'shot' ? 'shot' : 'unshot',
        first_scan_at: ts || nowTs,
        scan_count: cnt,
        shot_at: st === 'shot' ? (shotTs || ts || nowTs) : 0,
        note: cut(val(r, 'note'), 200),
        data_source: 'import',
        deleted: false,
        demo: false,
        created_at: ts || nowTs,
        updated_at: nowTs,
        cloud_image: fid,
        cloud_image_src: ''
      }
      byCode[code] = list.length
      list.push(item)
      added++
      if (fid) cloud++
      return
    }

    // 已存在：默认不碰；只有明确选了「覆盖」才改
    if (mode !== 'update') {
      kept++
      // 表里带了云图ID、本地这件还空着，补上——不算修改，只是以后能有图看
      if (fid && !list[i].cloud_image) {
        list[i] = Object.assign({}, list[i], { cloud_image: fid, cloud_image_src: '' })
        cloud++
      }
      return
    }

    const old = list[i]
    const next = Object.assign({}, old)
    // 条码、收样时间、图片路径这三样不由 CSV 决定：
    // 前两个是身份，后一个表里根本没有（图只认云图ID）
    if (name) next.name = name
    if (col.brand >= 0) next.brand = cut(val(r, 'brand'), 40)
    if (col.spec >= 0) next.spec = cut(val(r, 'spec'), 40)
    if (col.merchant >= 0) next.merchant = cut(val(r, 'merchant'), 40)
    if (col.catL1 >= 0) next.cat_l1 = l1
    if (col.catL2 >= 0) next.cat_l2 = l2
    if (col.scanCount >= 0) next.scan_count = cnt
    if (col.note >= 0) next.note = cut(val(r, 'note'), 200)
    if (ts && col.firstScan >= 0) next.first_scan_at = ts

    // 状态只升不降：表里写「未拍摄」而库里已经拍了，就保持已拍
    if (st === 'shot' && old.status !== 'shot') {
      next.status = 'shot'
      next.shot_at = shotTs || ts || nowTs
    } else if (st === 'shot' && !old.shot_at) {
      next.shot_at = shotTs || ts || nowTs
    }
    if (!next.shot_at && next.status === 'shot') next.shot_at = next.first_scan_at

    if (fid && !old.cloud_image) {
      next.cloud_image = fid
      next.cloud_image_src = ''
      cloud++
    }
    next.updated_at = nowTs
    list[i] = next
    updated++
  })

  if (!dry && (added || updated)) writeRaw(list)

  return {
    ok: true,
    added: added,
    updated: updated,
    kept: kept,
    failed: failed,
    errors: errors,
    cloud: cloud,
    total: alive(list).length,
    mode: mode,
    head: table.head
  }
}

/* ---------- 导入 / 导出：整份备份文件 ----------
   为什么不直接甩 dump()：
   记录里的 image_url 是**这台手机**上的路径（wxfile://usr/...），
   原样带到另一台手机就是个死链，<image> 会显示裂图。
   所以导出时把本机路径清掉，跨设备只认 cloud_image（fileID）。 */
function exportBackup() {
  const imgcloud = require('./imgcloud.js')
  const d = dump()
  d.transfer = 'file'
  d.products = (d.products || []).map(function (p) {
    const q = Object.assign({}, p)
    if (imgcloud.isLocalFile(q.image_url)) q.image_url = ''
    return q
  })
  return JSON.stringify(d)
}

/**
 * 整份备份文件导入。合并规则跟云恢复完全一样（同 id 比 updated_at、
 * 同条码视为同一件、本地多的不删），所以两条路可以混着用不会翻倍。
 */
function importBackup(raw, opt) {
  const imgcloud = require('./imgcloud.js')
  let payload = raw
  if (typeof raw === 'string') {
    try {
      payload = JSON.parse(raw.replace(/^\ufeff/, ''))
    } catch (e) {
      return { ok: false, reason: '这个文件不是备份文件（不是合法的 JSON）', added: 0, updated: 0, kept: 0, failed: 0, errors: [], cloud: 0, total: alive(readRaw()).length }
    }
  }
  if (!payload || !Array.isArray(payload.products)) {
    return {
      ok: false,
      reason: '这个 JSON 里没有样品清单。要选「导出备份文件」生成的那个 .json，不是别的文件。',
      added: 0, updated: 0, kept: 0, failed: 0, errors: [], cloud: 0, total: alive(readRaw()).length
    }
  }
  if (payload.schema && payload.schema !== 'daibao.backup') {
    return { ok: false, reason: '这不是带货小助手的备份文件（来源标记是 ' + payload.schema + '）', added: 0, updated: 0, kept: 0, failed: 0, errors: [], cloud: 0, total: alive(readRaw()).length }
  }

  // 老备份里可能还留着另一台手机的本机路径，先清掉免得裂图
  payload.products.forEach(function (p) {
    if (p && imgcloud.isLocalFile(p.image_url)) p.image_url = ''
  })

  const r = merge(payload)
  return {
    ok: true,
    added: r.added,
    updated: r.updated,
    kept: r.kept,
    failed: 0,
    errors: [],
    cloud: payload.products.filter(function (p) { return p && p.cloud_image }).length,
    total: r.total,
    mode: 'file'
  }
}

/** 撤销上一次导入（CSV 导入和文件导入都存了快照） */
function undoImport() {
  return undoMerge()
}

/* ---------- 示例数据清理 ---------- */
function clearDemo() {
  const list = readRaw().filter(function (p) { return !p.demo })
  writeRaw(list)
  return list.length
}

function clearAll() {
  writeRaw([])
  return true
}

module.exports = {
  init: init,
  query: query,
  get: get,
  find: find,
  counts: counts,
  stats: stats,
  periodStats: periodStats,
  cats: cats,
  create: create,
  update: update,
  setStatus: setStatus,
  touch: touch,
  remove: remove,
  restore: restore,
  purge: purge,
  trash: trash,
  settings: settings,
  saveSettings: saveSettings,
  recentCats: recentCats,
  pushRecentCat: pushRecentCat,
  exportCsv: exportCsv,
  exportBackup: exportBackup,
  importCsv: importCsv,
  importBackup: importBackup,
  undoImport: undoImport,
  cloudGap: cloudGap,
  parseTime: parseTime,
  dump: dump,
  merge: merge,
  undoMerge: undoMerge,
  setCloudImage: setCloudImage,
  setLocalImage: setLocalImage,
  clearDemo: clearDemo,
  clearAll: clearAll
}
