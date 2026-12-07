const store = require('../../utils/store.js')
const view = require('../../utils/view.js')

Page({
  data: {
    padTop: 56,
    mode: 'in',
    list: []
  },

  onLoad() {
    const app = getApp()
    const session = app.globalData.session || { mode: 'in', ids: [] }
    const items = []
    ;(session.ids || []).forEach(function (id) {
      const p = store.get(id)
      if (p) items.push(view.decorate(p))
    })
    // 倒序：最后扫的在最上面
    items.reverse()
    this.setData({
      padTop: app.globalData.statusBarHeight + 9,
      mode: session.mode || 'in',
      list: items
    })
  },

  scanAgain() {
    getApp().globalData.session = { mode: this.data.mode, ids: [] }
    wx.redirectTo({ url: '/pages/scan/scan?mode=' + this.data.mode })
  },

  goHome() {
    getApp().globalData.session = null
    wx.switchTab({ url: '/pages/home/home' })
  },

  goDetail(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    wx.navigateTo({ url: '/pages/detail/detail?id=' + id })
  }
})
