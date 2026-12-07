/* ============================================================
   云备份 / 云恢复（换手机不丢数据，含商品图）
   ------------------------------------------------------------
   为什么用数据库而不是云函数：
   · 小程序端 wx.cloud.database() 直接读写，微信自动按 _openid 隔离，
     集合权限设「仅创建者可读写」，就是一人一份，别人看不到；
   · 同一个微信号在不同手机上 openid 相同，所以换手机能拉回同一份；
   · 完全不碰 barcode 那个云函数（它现在零依赖，别往里塞东西）。

   商品图走云存储（不是数据库）：
   记录里的 image_url 是本机文件路径，换台手机就不存在了。
   所以备份时逐张传上云存储 daibao-img/，记录里只留 cloud_image（fileID）；
   恢复时再逐张下回本机，落成 bcimg_{条码}.jpg，跟条码识别那套命名一致。

   需要手动做一次（只做一次）：
   云开发控制台 → 数据库 → 新建集合，名字 backups，权限「仅创建者可读写」。
   存储不用建，第一次上传会自动建目录。
   ============================================================ */

const store = require('./store.js')
const imgcloud = require('./imgcloud.js')

const COLL = 'backups'
const DOC_MAX = 480 * 1024 // 单条文档留点余量，别顶到上限

const CODE = {
  '-502005': '云数据库里还没有 backups 集合',
  '-502003': 'backups 集合的权限不允许写',
  '-502001': '数据库请求失败',
  '-601002': '云开发还没开通',
  '-601001': '云环境不存在',
  '-501023': '云开发初始化失败'
}

const SETUP_TIP = '去 云开发控制台 → 数据库 → 新建集合，名字填 backups，权限选「仅创建者可读写」，然后回来再点一次。'

function ready() {
  return !!(wx.cloud && wx.cloud.database)
}

function db() {
  return wx.cloud.database()
}

/** 把云端/网络的报错翻成人话，带上该去哪修 */
function human(e) {
  const raw = String((e && (e.errMsg || e.message)) || '').trim()
  const m = raw.match(/errCode:?\s*(-?\d+)/)
  const code = m ? m[1] : ''
  const base = CODE[code] || raw || '云端操作失败'
  if (code === '-502005' || code === '-502003') return base + '。' + SETUP_TIP
  if (code === '-601002' || code === '-601001' || code === '-501023') {
    return base + '。先按「条码识别 → 百度云市场」里那两步开通云开发。'
  }
  return base
}

function wrap(e) {
  const err = new Error(human(e))
  err.raw = e
  return err
}

/** 最近一条备份文档（云端只保留最新一份，每次备份覆盖它） */
function latestDoc() {
  return db().collection(COLL).orderBy('updated_at', 'desc').limit(1).get()
    .then(function (res) {
      return (res && res.data && res.data[0]) || null
    })
}

/**
 * 把本地图逐张传到云存储，并把这轮的 fileID 写回记录和快照。
 * 只传「有本地文件 + 没传过或图换过」的，重复备份不会重复上传。
 */
function uploadImages(dump, onProgress) {
  if (!imgcloud.hasCloud()) return Promise.resolve({ ok: 0, fail: 0, total: 0, skipped: true })
  const jobs = dump.products.filter(function (p) {
    if (!p || p.deleted) return false // 回收站里的不传，省流量
    if (!imgcloud.isLocalFile(p.image_url)) return false
    // 传过、而且本地图没换过，就不用再传
    if (imgcloud.isCloud(p.cloud_image) && p.cloud_image_src === p.image_url) return false
    return imgcloud.exists(p.image_url)
  })
  const total = jobs.length
  if (!total) return Promise.resolve({ ok: 0, fail: 0, total: 0 })

  let done = 0

  function mark(p, fid) {
    p.cloud_image = fid
    p.cloud_image_src = p.image_url
    // 记到本地，下次备份直接跳过这张
    store.setCloudImage(p.id, fid, p.image_url)
  }

  return imgcloud.pool(jobs, function (p) {
    return imgcloud.uploadOne(p.image_url, imgcloud.cloudPathOf(p)).then(function (fid) {
      if (fid) {
        mark(p, fid)
        return true
      }
      // 个别环境不让覆盖同名文件，换个带时间戳的路径再试一次
      return imgcloud.uploadOne(p.image_url, imgcloud.altPathOf(p)).then(function (fid2) {
        if (fid2) mark(p, fid2)
        return !!fid2
      })
    }).then(function (good) {
      done++
      if (onProgress) onProgress(done, total)
      return good
    })
  }).then(function (r) {
    return { ok: r.ok, fail: r.fail, total: total }
  })
}

/**
 * 备份：文字写数据库一条文档，商品图传云存储。
 * opt.withImages 默认 true；opt.onProgress(done, total) 用来刷"传图 3/12"。
 * 返回 {count, size, at, img, imgFail, imgTotal}
 */
function backup(opt) {
  const o = opt || {}
  const withImg = o.withImages !== false
  const onProgress = typeof o.onProgress === 'function' ? o.onProgress : null

  if (!ready()) {
    return Promise.reject(new Error('云开发还没开通。先按「条码识别 → 百度云市场」里那两步开通，再回来备份。'))
  }

  const dump = store.dump()
  const up = withImg ? uploadImages(dump, onProgress) : Promise.resolve({ ok: 0, fail: 0, total: 0 })

  return up.then(function (u) {
    // 本机路径不上云，跨设备只认 cloud_image
    dump.products.forEach(function (p) {
      if (!imgcloud.isCloud(p.image_url)) p.image_url = ''
    })
    const json = JSON.stringify(dump)
    if (json.length > DOC_MAX) {
      throw new Error('样品太多，一次存不下（' + Math.round(json.length / 1024) + 'KB，上限 ' +
        Math.round(DOC_MAX / 1024) + 'KB）。文字记录每件约 0.4KB，几万件都够；商品图存在云存储里，不占这个额度。')
    }
    const at = Date.now()
    const doc = {
      kind: 'daibao.backup',
      version: dump.version,
      updated_at: at,
      count: dump.products.length,
      size: json.length,
      img_count: u.ok,
      payload: json
    }

    return latestDoc().then(function (old) {
      if (old && old._id) {
        return db().collection(COLL).doc(old._id).update({ data: doc })
      }
      return db().collection(COLL).add({ data: doc })
    }).then(function () {
      return {
        count: dump.products.length,
        size: json.length,
        at: at,
        img: u.ok,
        imgFail: u.fail,
        imgTotal: u.total,
        imgSkipped: !!u.skipped
      }
    })
  }).catch(function (e) {
    if (e && e.raw) throw e
    throw e instanceof Error ? e : wrap(e)
  })
}

/** 读云端最近一份备份，没有返回 null */
function pull() {
  return new Promise(function (resolve, reject) {
    if (!ready()) {
      reject(new Error('云开发还没开通。先按「条码识别 → 百度云市场」里那两步开通。'))
      return
    }
    latestDoc().then(function (doc) {
      if (!doc || !doc.payload) {
        resolve(null)
        return
      }
      let payload
      try {
        payload = JSON.parse(doc.payload)
      } catch (e) {
        reject(new Error('云端那份备份读不出来（数据损坏），重新备份一次即可覆盖它。'))
        return
      }
      resolve({ payload: payload, at: doc.updated_at || 0, count: doc.count || 0 })
    }).catch(function (e) {
      reject(wrap(e))
    })
  })
}

/**
 * 把云图下回本机。只下"有 cloud_image、但本地文件不在"的，
 * 所以同一台手机反复恢复不会重复下载。
 */
function localizeImages(onProgress) {
  const list = store.dump().products.filter(function (p) {
    if (!p || p.deleted) return false
    if (!imgcloud.isCloud(p.cloud_image)) return false
    // 本地图还在（且不是 cloud:// 占位）就跳过
    if (p.image_url && !imgcloud.isCloud(p.image_url) && imgcloud.exists(p.image_url)) return false
    return true
  })
  const total = list.length
  if (!total) return Promise.resolve({ ok: 0, fail: 0, total: 0 })

  let done = 0
  return imgcloud.pool(list, function (p) {
    return imgcloud.downloadOne(p.cloud_image, imgcloud.localNameOf(p)).then(function (local) {
      if (local) {
        store.setLocalImage(p.id, local)
        done++
        if (onProgress) onProgress(done, total)
        return true
      }
      // 下不下来也先挂 cloud://，<image> 认 fileID，联网时照样能看
      store.setLocalImage(p.id, p.cloud_image)
      done++
      if (onProgress) onProgress(done, total)
      return false
    })
  }).then(function (r) {
    return { ok: r.ok, fail: r.fail, total: total }
  })
}

/**
 * 恢复：拉云端快照合进本地，再把云图下回本机。
 * opt.withImages 默认 true；opt.onProgress(done, total)
 * 返回 {empty:true} 或 {added, updated, kept, total, at, count, img, imgFail, imgTotal}
 */
function restore(opt) {
  const o = opt || {}
  const withImg = o.withImages !== false
  const onProgress = typeof o.onProgress === 'function' ? o.onProgress : null

  return pull().then(function (remote) {
    if (!remote) return { empty: true }
    const r = store.merge(remote.payload)
    r.at = remote.at
    r.count = remote.count
    if (!withImg) return r
    return localizeImages(onProgress).then(function (im) {
      r.img = im.ok
      r.imgFail = im.fail
      r.imgTotal = im.total
      return r
    })
  })
}

/** 只查云端有没有备份（用于界面显示"云端共 N 件 · 备份于 …"），不下载 payload */
function info() {
  return new Promise(function (resolve, reject) {
    if (!ready()) {
      reject(new Error('云开发还没开通'))
      return
    }
    latestDoc().then(function (doc) {
      resolve(doc ? {
        count: doc.count || 0,
        at: doc.updated_at || 0,
        size: doc.size || 0,
        img: doc.img_count || 0
      } : null)
    }).catch(function (e) {
      reject(wrap(e))
    })
  })
}

module.exports = {
  backup: backup,
  restore: restore,
  pull: pull,
  info: info,
  ready: ready,
  human: human,
  // 导入后也要把云图下回本机，跟云恢复是同一件事，别写第二套
  localizeImages: localizeImages
}
