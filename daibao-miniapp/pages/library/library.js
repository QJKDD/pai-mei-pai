const store = require('../../utils/store.js')
const view = require('../../utils/view.js')
const ui = require('../../utils/ui.js')

Page({
  data: {
    padTop: 56,
    status: 'unshot',
    cat: 'all',
    keyword: '',
    searchFocus: false,
    counts: { all: 0, unshot: 0, shot: 0 },
    catList: [],
    list: []
  },

  onLoad() {
    const app = getApp()
    const mr = app.globalData.menuRect
    this.setData({
      // 右上角是微信原生胶囊（返回/收起）。横向让位会把标题行挤扁，
      // 所以整个标题行让到胶囊下方一行，排版保持设计稿原样。
      padTop: mr && mr.bottom ? mr.bottom + 6 : app.globalData.statusBarHeight + 9
    })
  },

  onShow() {
    this.refresh()
  },

  refresh() {
    const c = store.counts()
    const catList = store.cats()
    // 当前选中的类目被清空时回落到全部
    let cat = this.data.cat
    if (cat !== 'all' && !catList.some(function (x) { return x.cat === cat })) cat = 'all'

    const rows = store.query({
      status: this.data.status,
      cat: cat,
      keyword: this.data.keyword
    })

    this.setData({
      counts: c,
      catList: catList,
      cat: cat,
      list: view.decorateList(rows)
    })
  },

  pickStatus(e) {
    const status = e.currentTarget.dataset.status
    if (status === this.data.status) return
    this.setData({ status: status }, this.refresh)
  },

  pickCat(e) {
    const cat = e.currentTarget.dataset.cat
    if (cat === this.data.cat) return
    this.setData({ cat: cat }, this.refresh)
  },

  /** 右上角圆形搜索钮：把焦点丢给搜索框 */
  focusSearch() {
    this.setData({ searchFocus: true })
  },

  onSearchBlur() {
    this.setData({ searchFocus: false })
  },

  onSearch(e) {
    this.setData({ keyword: e.detail.value })
    this.refresh()
  },

  clearSearch() {
    this.setData({ keyword: '' })
    this.refresh()
  },

  /** 列表里点状态标签直接切，不用进详情 */
  toggleStatus(e) {
    const id = e.currentTarget.dataset.id
    const p = store.get(id)
    if (!p) return
    const next = p.status === 'shot' ? 'unshot' : 'shot'
    store.setStatus(id, next)
    ui.vibrate('medium')
    ui.toast(next === 'shot' ? '已标为已拍摄' : '已改回未拍摄')
    this.refresh()
  },

  goDetail(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    wx.navigateTo({ url: '/pages/detail/detail?id=' + id })
  },

  goScan() {
    wx.navigateTo({ url: '/pages/scan/scan?mode=in' })
  }
})
