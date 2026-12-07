const store = require('../../utils/store.js')
const view = require('../../utils/view.js')
const T = require('../../utils/time.js')

Page({
  data: {
    padTop: 56,
    greeting: '下午好',
    name: 'Miki',
    unshot: 0,
    todayIn: 0,
    weekShot: 0,
    recent: [],
    loaded: false
  },

  onLoad() {
    const app = getApp()
    const cfg = store.settings()
    this.setData({
      padTop: app.globalData.statusBarHeight + 9,
      name: cfg.nickname || 'Miki',
      greeting: T.greeting()
    })
  },

  onShow() {
    this.refresh()
  },

  onPullDownRefresh() {
    this.refresh()
    wx.stopPullDownRefresh()
  },

  refresh() {
    const s = store.stats()
    const list = store.query({ status: 'all' }).slice(0, 6)
    this.setData({
      unshot: s.unshot,
      todayIn: s.todayIn,
      weekShot: s.weekShot,
      recent: view.decorateList(list),
      greeting: T.greeting(),
      loaded: true
    })
  },

  goScanIn() {
    wx.navigateTo({ url: '/pages/scan/scan?mode=in' })
  },

  goScanBack() {
    wx.navigateTo({ url: '/pages/scan/scan?mode=back' })
  },

  goLibrary() {
    wx.switchTab({ url: '/pages/library/library' })
  },

  goDetail(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    wx.navigateTo({ url: '/pages/detail/detail?id=' + id })
  }
})
