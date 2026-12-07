/* 假 wx：把页面会用到的接口都做出来，记录调用痕迹，供用例断言
   目的：不装微信开发者工具，也能跑真实页面代码 */
'use strict'

function deepClone(v) {
  if (v === undefined) return undefined
  return JSON.parse(JSON.stringify(v))
}

function createWx(opts) {
  const o = opts || {}
  const storage = new Map()
  const log = {
    toast: [],
    modal: [],
    nav: [],
    loading: [],
    clipboard: [],
    files: {},
    vibrate: [],
    request: [],
    actionSheet: []
  }
  let modalAnswers = []
  let actionAnswers = []
  let routes = []

  const wx = {
    __log: log,
    __storage: storage,
    __answerModal(list) { modalAnswers = modalAnswers.concat(list || []) },
    __answerAction(list) { actionAnswers = actionAnswers.concat(list || []) },
    __route(matcher, data, statusCode) { routes.push({ matcher: matcher, data: data, statusCode: statusCode || 200 }) },
    __resetRoutes() { routes = [] },

    /* ---- 存储 ---- */
    getStorageSync(k) {
      if (!storage.has(k)) return ''
      return deepClone(storage.get(k))
    },
    setStorageSync(k, v) {
      if (o.failWrites || wx.__failWrites) throw new Error('setStorageSync:fail exceed storage max size')
      storage.set(k, deepClone(v))
    },
    removeStorageSync(k) { storage.delete(k) },
    getStorageInfoSync() {
      const keys = Array.from(storage.keys())
      let size = 0
      keys.forEach(function (k) { size += JSON.stringify(storage.get(k)).length })
      return { keys: keys, currentSize: size, limitSize: 10240 }
    },

    /* ---- 设备信息 ---- */
    getWindowInfo() {
      return { statusBarHeight: 20, windowWidth: 375, windowHeight: 667, pixelRatio: 2 }
    },
    getSystemInfoSync() {
      return { statusBarHeight: 20, windowWidth: 375, windowHeight: 667, pixelRatio: 2, platform: 'ios' }
    },
    getMenuButtonBoundingClientRect() {
      return { top: 24, bottom: 56, left: 281, width: 87, height: 32, right: 368 }
    },
    getAccountInfoSync() {
      return { miniProgram: { appId: 'wx0000000000000000', envVersion: 'develop' } }
    },

    /* ---- 交互 ---- */
    showToast(a) { log.toast.push(String(a && a.title)) },
    hideToast() {},
    showLoading(a) { log.loading.push(String(a && a.title)) },
    hideLoading() {},
    showModal(a) {
      log.modal.push({ title: a && a.title, content: a && a.content, editable: !!(a && a.editable) })
      const ans = modalAnswers.length ? modalAnswers.shift() : { confirm: false, cancel: true }
      if (a && a.success) a.success(ans)
    },
    showActionSheet(a) {
      log.actionSheet.push(a && a.itemList)
      const idx = actionAnswers.length ? actionAnswers.shift() : -1
      if (idx < 0) { if (a && a.fail) a.fail({ errMsg: 'cancel' }); return }
      if (a && a.success) a.success({ tapIndex: idx })
    },
    vibrateShort(a) { log.vibrate.push((a && a.type) || 'medium') },

    /* ---- 路由 ---- */
    navigateTo(a) { log.nav.push({ type: 'navigateTo', url: a && a.url }); if (a && a.events) log.nav[log.nav.length - 1].hasEvents = true },
    redirectTo(a) { log.nav.push({ type: 'redirectTo', url: a && a.url }) },
    switchTab(a) { log.nav.push({ type: 'switchTab', url: a && a.url }) },
    reLaunch(a) { log.nav.push({ type: 'reLaunch', url: a && a.url }) },
    navigateBack(a) { log.nav.push({ type: 'navigateBack', delta: (a && a.delta) || 1 }) },

    /* ---- 相机 / 扫码 / 选图 ---- */
    scanCode(a) {
      if (o.scanResult) { a.success({ result: o.scanResult, scanType: 'barCode' }) }
      else if (a.fail) a.fail({ errMsg: 'scanCode:fail cancel' })
    },
    chooseMedia(a) {
      if (o.mediaPath) a.success({ tempFiles: [{ tempFilePath: o.mediaPath }] })
      else if (a.fail) a.fail({ errMsg: 'chooseMedia:fail cancel' })
    },
    previewImage() {},

    /* ---- 文件 ---- */
    env: { USER_DATA_PATH: 'wxfile://usr' },
    getFileSystemManager() {
      return {
        writeFileSync(p, data) { log.files[p] = data },
        saveFile(a) { if (a.success) a.success({ savedFilePath: 'wxfile://usr/saved_' + Date.now() + '.jpg' }) }
      }
    },
    shareFileMessage(a) {
      if (o.shareFails) { if (a.fail) a.fail({ errMsg: 'shareFileMessage:fail' }); return }
      log.files.__shared = a.filePath
      if (a.success) a.success({})
    },
    setClipboardData(a) { log.clipboard.push(a && a.data); if (a.success) a.success({}) },

    /* ---- 网络 ---- */
    request(a) {
      const url = String((a && a.url) || '')
      log.request.push({ url: url, method: a && a.method, data: a && a.data })
      for (let i = 0; i < routes.length; i++) {
        const r = routes[i]
        const hit = typeof r.matcher === 'function' ? r.matcher(url) : (r.matcher instanceof RegExp ? r.matcher.test(url) : url.indexOf(String(r.matcher)) >= 0)
        if (!hit) continue
        if (a && a.success) a.success({ statusCode: r.statusCode, data: r.data })
        return
      }
      if (o.networkFail) { if (a && a.fail) a.fail({ errMsg: 'request:fail timeout' }); return }
      if (a && a.success) a.success({ statusCode: 200, data: {} })
    },

    /* ---- 云开发 ---- */
    cloud: {
      init() {},
      callFunction(a) {
        log.request.push({ url: 'cloud://' + (a && a.name), method: 'callFunction', data: a && a.data })
        if (o.cloudFail) { if (a.fail) a.fail({ errMsg: 'cloud.callFunction:fail errCode: -501000' }); return }
        if (a.success) a.success({ result: (o.cloudResult || { hit: false, msg: '无' }) })
      }
    }
  }
  return wx
}

module.exports = { createWx: createWx, deepClone: deepClone }
