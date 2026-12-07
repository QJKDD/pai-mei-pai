/* ============================================================
   导入通道（把别的微信 / 电脑上的数据搬进来）
   ------------------------------------------------------------
   为什么只能从聊天记录选文件：
   微信小程序读不到手机文件夹，唯一的口子是 wx.chooseMessageFile，
   所以流程必然是「先发到文件传输助手 → 再从这里选」。这是平台限制。

   两条路，共用一套预览：
   · CSV   —— 文字进库，图靠表里最后一列「云图ID」去云存储取
   · .json —— 整份备份，连回收站、自定义类目、设置一起搬
   图的取法完全一样：记录里存的是 fileID，跟人不跟号，
   只要在同一个云开发环境里，别人拿到 fileID 也能把图下下来。
   ============================================================ */

const store = require('./store.js')
const csv = require('./csv.js')

/** 选一个文件，用户取消给 null */
function pick() {
  return new Promise(function (resolve) {
    if (!wx.chooseMessageFile) {
      resolve({ error: '这个微信版本不支持选文件，请升级微信后再试' })
      return
    }
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['csv', 'json', 'txt'],
      success(res) {
        const f = (res && res.tempFiles && res.tempFiles[0]) || null
        if (!f || !f.path) {
          resolve(null)
          return
        }
        resolve({ path: f.path, name: f.name || '', size: f.size || 0 })
      },
      fail(e) {
        const msg = String((e && e.errMsg) || '')
        if (msg.indexOf('cancel') >= 0) {
          resolve(null)
          return
        }
        resolve({ error: '选文件没成功：' + (msg || '未知原因') })
      }
    })
  })
}

function readBytes(path) {
  return new Promise(function (resolve) {
    try {
      const fs = wx.getFileSystemManager()
      fs.readFile({
        filePath: path,
        success(res) { resolve(res && res.data) },
        fail() { resolve(null) }
      })
    } catch (e) {
      resolve(null)
    }
  })
}

/**
 * 读文件并识破它是什么。
 * 返回 {ok, name, kind:'csv'|'json', text, encoding} 或 {ok:false, reason}
 */
function load(file) {
  if (!file || !file.path) return Promise.resolve({ ok: false, reason: '没拿到文件' })
  if (file.size && file.size > 8 * 1024 * 1024) {
    return Promise.resolve({ ok: false, reason: '文件有 ' + Math.round(file.size / 1024 / 1024) + 'MB，太大了一次读不动（8MB 以内没问题）' })
  }
  return readBytes(file.path).then(function (buf) {
    const dec = csv.decode(buf)
    if (!dec.ok) {
      return { ok: false, name: file.name, reason: dec.reason || '这个文件读不出来' }
    }
    const text = dec.text
    const sniff = String(text || '').replace(/^[\s\u3000]+/, '')
    const byExt = /\.json$/i.test(file.name || '')
    const byContent = sniff.charAt(0) === '{'
    const kind = byExt || byContent ? 'json' : 'csv'
    return {
      ok: true,
      name: file.name || (kind === 'json' ? '备份.json' : '数据.csv'),
      size: file.size || 0,
      kind: kind,
      text: text,
      encoding: dec.encoding || ''
    }
  })
}

/**
 * 预览：只算数不落库。
 * 返回 {ok, kind, name, added, kept, failed, cloud, errors[], reason}
 */
function preview(loaded, mode) {
  if (!loaded || !loaded.ok) {
    return { ok: false, reason: (loaded && loaded.reason) || '文件没读成功' }
  }
  let r
  if (loaded.kind === 'json') {
    r = store.importBackup(loaded.text, { dryRun: true })
  } else {
    r = store.importCsv(loaded.text, { mode: mode || 'skip', dryRun: true })
  }
  r.kind = loaded.kind
  r.name = loaded.name
  r.encoding = loaded.encoding
  return r
}

/**
 * 真导入：落库 → 把云图下回本机。
 * onProgress(done, total) 刷「下载图片 3/12」。
 * 返回预览同结构 + img / imgFail / imgTotal
 */
function apply(loaded, mode, onProgress) {
  if (!loaded || !loaded.ok) {
    return Promise.resolve({ ok: false, reason: (loaded && loaded.reason) || '文件没读成功' })
  }
  let r
  if (loaded.kind === 'json') {
    r = store.importBackup(loaded.text, {})
  } else {
    r = store.importCsv(loaded.text, { mode: mode || 'skip' })
  }
  if (!r.ok) return Promise.resolve(r)

  r.kind = loaded.kind
  r.name = loaded.name

  // 图单独一步：失败了不影响文字，只是没图看
  const sync = require('./sync.js')
  if (!r.cloud) return Promise.resolve(r)
  return sync.localizeImages(onProgress).then(function (im) {
    r.img = im.ok
    r.imgFail = im.fail
    r.imgTotal = im.total
    return r
  }).catch(function () {
    r.img = 0
    r.imgFail = r.cloud
    r.imgTotal = r.cloud
    return r
  })
}

/** 撤销上一次导入，返回还原的条数（-1 表示没有快照） */
function undo() {
  return store.undoImport()
}

/** 把文本写成 .csv / .json 文件，返回路径和文件名 */
function writeFile(text, name) {
  const path = wx.env.USER_DATA_PATH + '/' + name
  try {
    wx.getFileSystemManager().writeFileSync(path, text, 'utf8')
    return path
  } catch (e) {
    return ''
  }
}

module.exports = {
  pick: pick,
  load: load,
  preview: preview,
  apply: apply,
  undo: undo,
  writeFile: writeFile
}
