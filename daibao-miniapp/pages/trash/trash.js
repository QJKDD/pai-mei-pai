const store = require('../../utils/store.js')
const view = require('../../utils/view.js')
const ui = require('../../utils/ui.js')

Page({
  data: {
    padTop: 56,
    list: []
  },

  onLoad() {
    this.setData({ padTop: getApp().globalData.statusBarHeight + 9 })
  },

  onShow() {
    this.refresh()
  },

  refresh() {
    this.setData({ list: view.decorateList(store.trash()) })
  },

  restore(e) {
    const id = e.currentTarget.dataset.id
    store.restore(id)
    ui.ok('已恢复')
    this.refresh()
  },

  purge(e) {
    const id = e.currentTarget.dataset.id
    const that = this
    ui.confirm('彻底删除？', '删了就找不回来了').then(function (yes) {
      if (!yes) return
      store.purge(id)
      that.refresh()
      ui.toast('已删除')
    })
  },

  goBack() {
    wx.navigateBack({
      fail() { wx.switchTab({ url: '/pages/mine/mine' }) }
    })
  }
})
