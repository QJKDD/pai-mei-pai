const store = require('./utils/store.js')

App({
  globalData: {
    appName: '带货小助手',
    // 状态栏高度（px），自定义导航栏各页面共用
    statusBarHeight: 20,
    // 屏幕逻辑宽度（px），兜底换算用
    winWidth: 375,
    // 右上角原生胶囊（返回/收起）的矩形 { top, bottom, left, width, height }。
    // 头部有控件的页面靠它把整行让到胶囊下方，否则按钮被压住点不动。
    menuRect: null,
    // 扫码会话：{ mode: 'in'|'back', items: [productId] }
    session: null
  },

  /** 量右上角原生胶囊；拿不到就按微信各端的常见位置兜底 */
  measureCap() {
    const w = this.globalData.winWidth || 375
    const sb = this.globalData.statusBarHeight

    let rect = null
    try {
      rect = wx.getMenuButtonBoundingClientRect ? wx.getMenuButtonBoundingClientRect() : null
    } catch (e) {
      rect = null
    }

    if (rect && rect.height && rect.bottom) {
      this.globalData.menuRect = rect
      return
    }
    // 兜底：胶囊距右 7px、宽 87px、高 32px，顶边在状态栏下 4px
    this.globalData.menuRect = {
      top: sb + 4,
      bottom: sb + 36,
      left: w - 94,
      width: 87,
      height: 32
    }
  },

  onLaunch() {
    let info = null
    try {
      info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    } catch (e) {
      info = null
    }
    if (info && info.statusBarHeight) {
      this.globalData.statusBarHeight = info.statusBarHeight
    }
    if (info && info.windowWidth) {
      this.globalData.winWidth = info.windowWidth
    }
    this.measureCap()
    store.init()

    // 云开发只在「条码识别 → 云函数」这条通道里用得到。
    // 没开通云开发的环境里 init 会报错，但页面其它功能照常用，所以吞掉。
    try {
      if (wx.cloud) {
        const bc = store.settings().bc || {}
        const opt = { traceUser: true }
        // 账号下有多套云环境时必须指明连哪一套，否则 callFunction 会报 -501000
        if (bc.env) opt.env = bc.env
        wx.cloud.init(opt)
      }
    } catch (e) {}
  }
})
