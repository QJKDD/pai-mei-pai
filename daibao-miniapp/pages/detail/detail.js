const store = require('../../utils/store.js')
const view = require('../../utils/view.js')
const T = require('../../utils/time.js')
const ui = require('../../utils/ui.js')
const media = require('../../utils/media.js')

Page({
  data: {
    id: '',
    navTop: 54,
    item: null,
    specText: ''
  },

  onLoad(q) {
    const app = getApp()
    const mr = app.globalData.menuRect
    this.setData({
      id: (q && q.id) || '',
      // 右上角是微信原生胶囊（返回 + 收起），悬浮钮一律排到胶囊下方，
      // 免得压在一起点不动；量不到胶囊就按状态栏 + 44 兜底
      navTop: mr && mr.bottom ? mr.bottom + 8 : app.globalData.statusBarHeight + 44
    })
  },

  onShow() {
    this.refresh()
  },

  refresh() {
    const p = store.get(this.data.id)
    if (!p) {
      this.setData({ item: null })
      return
    }
    const vm = view.decorate(p)
    vm.updatedText = T.friendly(p.updated_at)
    const spec = [p.brand, p.spec].filter(Boolean).join(' ')
    this.setData({
      item: vm,
      specText: spec || '未填写'
    })
  },

  switchStatus(e) {
    const s = e.currentTarget.dataset.s
    const cur = this.data.item
    if (!cur || cur.status === s) return
    store.setStatus(cur.id, s)
    ui.vibrate('medium')
    ui.toast(s === 'shot' ? '已标为已拍摄' : '已改回未拍摄')
    this.refresh()
  },

  toggleFromBar() {
    const cur = this.data.item
    if (!cur) return
    const next = cur.status === 'shot' ? 'unshot' : 'shot'
    store.setStatus(cur.id, next)
    ui.vibrate('medium')
    ui.ok(next === 'shot' ? '已标为已拍摄' : '已改回未拍摄')
    this.refresh()
  },

  goEdit() {
    wx.navigateTo({ url: '/pages/edit/edit?id=' + this.data.id })
  },

  editMerchant() {
    const that = this
    const cur = this.data.item
    wx.showModal({
      title: '寄样商家',
      editable: true,
      placeholderText: '商家名，对账用',
      content: cur.merchant || '',
      confirmColor: '#F0638A',
      success(res) {
        if (!res.confirm) return
        store.update(that.data.id, { merchant: String(res.content || '').trim() })
        that.refresh()
        ui.toast('已保存')
      }
    })
  },

  editSpec() {
    this.goEdit()
  },

  openMore() {
    const that = this
    ui.chooseAction(['补拍 / 更换商品图', '复制条码', '删除这件商品']).then(function (i) {
      if (i === 0) that.changePhoto()
      if (i === 1) that.copyBarcode()
      if (i === 2) that.removeItem()
    })
  },

  changePhoto() {
    const that = this
    media.pickImage().then(function (path) {
      if (!path) return
      store.update(that.data.id, { image_url: path, image_source: 'manual' })
      that.refresh()
      ui.ok('图片已更新')
    })
  },

  copyBarcode() {
    const cur = this.data.item
    if (!cur || !cur.barcode) {
      ui.toast('这件没有条码')
      return
    }
    wx.setClipboardData({ data: cur.barcode })
  },

  removeItem() {
    const that = this
    // 别写具体天数：回收站没有过期清理，翻多久都还在。文案只能比实际松，不能比实际严
    ui.confirm('删除这件商品？', '删掉后会进「我的 - 回收站」，随时能找回').then(function (yes) {
      if (!yes) return
      store.remove(that.data.id)
      ui.toast('已删除')
      setTimeout(function () { wx.navigateBack() }, 400)
    })
  },

  previewPhoto() {
    if (this.data.item && this.data.item.image_url) media.preview(this.data.item.image_url)
  },

  goBack() {
    wx.navigateBack({
      fail() { wx.switchTab({ url: '/pages/library/library' }) }
    })
  }
})
