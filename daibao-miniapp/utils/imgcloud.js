/* ============================================================
   商品图上下云（云存储）
   ------------------------------------------------------------
   为什么图不能跟记录放一起：
   记录里的 image_url 是**这台手机**上的文件路径（wxfile://usr/...），
   换台手机那个路径根本不存在，所以图必须单独走云存储，
   记录里只留一个 cloud:// 的 fileID，恢复时再下回本地。

   云存储路径固定 daibao-img/{条码}.jpg：
   · 同一件商品重复备份只会覆盖同一张，不会堆垃圾；
   · 恢复时本地文件名也用 bcimg_{条码}.jpg，跟条码识别下图的命名一致，
     所以换手机恢复完，后续再扫同一件也能直接复用这张本地图。
   ============================================================ */

const DIR = 'daibao-img'
const POOL = 3 // 同时传/下几张，太多容易在弱网下集体超时

function hasCloud() {
  return !!(wx.cloud && wx.cloud.uploadFile)
}

function userPath() {
  return (wx.env && wx.env.USER_DATA_PATH) || ''
}

function fsManager() {
  try {
    return wx.getFileSystemManager ? wx.getFileSystemManager() : null
  } catch (e) {
    return null
  }
}

function exists(p) {
  if (!p) return false
  const fs = fsManager()
  if (!fs || !fs.accessSync) return false
  try {
    fs.accessSync(p)
    return true
  } catch (e) {
    return false
  }
}

/** 云端 fileID（cloud://环境.xxx/daibao-img/6901234.jpg） */
function isCloud(u) {
  return /^cloud:\/\//i.test(String(u || ''))
}

/** 本机文件路径（换手机就失效的那种） */
function isLocalFile(u) {
  return /^(wxfile:|file:|http:\/\/usr|\/)/i.test(String(u || ''))
}

function safe(s) {
  return String(s || '').replace(/[^0-9A-Za-z_-]/g, '')
}

/** 云存储里的对象名：优先条码，没条码退回 id */
function cloudPathOf(item) {
  const name = safe(item && item.barcode) || safe(item && item.id) || 'x'
  return DIR + '/' + name + '.jpg'
}

/**
 * 备用对象名：固定名传不上去时（个别环境同名文件不让覆盖）换个带时间戳的。
 * 代价是旧图会留在云存储里，但至少这次能传成功。
 */
function altPathOf(item) {
  const name = safe(item && item.barcode) || safe(item && item.id) || 'x'
  return DIR + '/' + name + '_' + Date.now() + '.jpg'
}

/** 落地到本机的文件名，跟 barcode.js 的 imgFileName 保持同一套命名 */
function localNameOf(item) {
  const name = safe(item && item.barcode) || safe(item && item.id) || 'x'
  return 'bcimg_' + name + '.jpg'
}

/** 传一张上去，成功给 fileID */
function uploadOne(local, cloudPath) {
  return new Promise(function (resolve) {
    if (!hasCloud()) {
      resolve('')
      return
    }
    wx.cloud.uploadFile({
      cloudPath: cloudPath,
      filePath: local,
      success(res) {
        resolve((res && res.fileID) || '')
      },
      fail() {
        resolve('')
      }
    })
  })
}

/** 把云端一张图下成本地文件，成功给本地路径 */
function downloadOne(fileID, localName) {
  return new Promise(function (resolve) {
    if (!wx.cloud || !wx.cloud.downloadFile) {
      resolve('')
      return
    }
    wx.cloud.downloadFile({
      fileID: fileID,
      success(res) {
        const tmp = res && res.tempFilePath
        if (!tmp) {
          resolve('')
          return
        }
        // 存成永久文件，temp 目录会被系统清掉
        const fs = fsManager()
        const dir = userPath()
        // 优先按固定名字写进 usr 目录：bcimg_{条码}.jpg，跟条码识别下图的命名一致，
        // 恢复完再扫同一件商品能直接复用这张，不用重下
        if (dir && fs && fs.writeFileSync && fs.readFileSync) {
          try {
            const buf = fs.readFileSync(tmp)
            const p = dir + '/' + (localName || 'bcimg_tmp.jpg')
            fs.writeFileSync(p, buf)
            resolve(p)
            return
          } catch (e) {
            // 写不下就退回系统保存
          }
        }
        if (fs && fs.saveFileSync) {
          try {
            const saved = fs.saveFileSync(tmp)
            if (saved) {
              resolve(saved)
              return
            }
          } catch (e) {}
        }
        // 都存不下就先用临时路径，至少这次能看到图
        resolve(tmp)
      },
      fail() {
        resolve('')
      }
    })
  })
}

/**
 * 限并发跑一批，worker 返回 truthy 算成功。
 * 返回 {ok, fail}，单张失败不影响整批。
 */
function pool(list, worker) {
  return new Promise(function (resolve) {
    const arr = (list || []).slice()
    let cursor = 0
    let ok = 0
    let fail = 0
    let running = 0
    if (!arr.length) {
      resolve({ ok: 0, fail: 0 })
      return
    }
    function next() {
      if (cursor >= arr.length && running === 0) {
        resolve({ ok: ok, fail: fail })
        return
      }
      while (running < POOL && cursor < arr.length) {
        const item = arr[cursor++]
        running++
        Promise.resolve(worker(item)).then(function (r) {
          if (r) ok++
          else fail++
        }).catch(function () {
          fail++
        }).then(function () {
          running--
          next()
        })
      }
    }
    next()
  })
}

module.exports = {
  DIR: DIR,
  hasCloud: hasCloud,
  isCloud: isCloud,
  isLocalFile: isLocalFile,
  cloudPathOf: cloudPathOf,
  altPathOf: altPathOf,
  localNameOf: localNameOf,
  uploadOne: uploadOne,
  downloadOne: downloadOne,
  exists: exists,
  pool: pool
}
