const store = require('../../utils/store.js')
const view = require('../../utils/view.js')
const cats = require('../../utils/categories.js')
const T = require('../../utils/time.js')
const ui = require('../../utils/ui.js')
const media = require('../../utils/media.js')

Page({
  data: {
    padTop: 56,
    id: '',
    form: {
      barcode: '',
      name: '',
      brand: '',
      spec: '',
      merchant: '',
      cat_l1: '',
      cat_l2: '',
      note: '',
      image_url: ''
    },
    thumbBg: '',
    glyph: '',
    l2List: [],
    scanText: '',
    dirty: false
  },

  onLoad(q) {
    const id = (q && q.id) || ''
    const p = store.get(id)
    if (!p) {
      ui.toast('商品不存在')
      setTimeout(function () { wx.navigateBack() }, 500)
      return
    }
    const th = view.thumbOf(p.cat_l1)
    this.setData({
      padTop: getApp().globalData.statusBarHeight + 9,
      id: id,
      form: {
        barcode: p.barcode,
        name: p.name,
        brand: p.brand,
        spec: p.spec,
        merchant: p.merchant,
        cat_l1: p.cat_l1,
        cat_l2: p.cat_l2,
        note: p.note,
        image_url: view.imgOk(p.image_url) ? p.image_url : ''
      },
      thumbBg: th.bg,
      glyph: th.glyph,
      l2List: cats.l2Of(p.cat_l1),
      scanText: T.full(p.first_scan_at)
    })
  },

  onInput(e) {
    const f = e.currentTarget.dataset.f
    const patch = {}
    patch['form.' + f] = e.detail.value
    this.setData(patch)
    this.setData({ dirty: true })
  },

  pickL2(e) {
    const cat = e.currentTarget.dataset.cat
    const next = this.data.form.cat_l2 === cat ? '' : cat
    this.setData({ 'form.cat_l2': next, dirty: true })
  },

  goCategory() {
    const that = this
    wx.navigateTo({
      url: '/pages/category/category?mode=select&cur=' + encodeURIComponent(this.data.form.cat_l1 || ''),
      events: {
        picked(cat) {
          that.setData({
            'form.cat_l1': cat,
            'form.cat_l2': '',
            l2List: cats.l2Of(cat),
            dirty: true
          }, that.refreshThumb)
        }
      }
    })
  },

  refreshThumb() {
    const th = view.thumbOf(this.data.form.cat_l1)
    this.setData({ thumbBg: th.bg, glyph: th.glyph })
  },

  changePhoto() {
    const that = this
    wx.showActionSheet({
      itemList: ['拍照', '从相册选'],
      success(res) {
        const src = res.tapIndex === 0 ? 'camera' : 'album'
        media.pickImage(src).then(function (path) {
          if (!path) return
          that.setData({ 'form.image_url': path, dirty: true })
        })
      }
    })
  },

  save() {
    const f = this.data.form
    if (!String(f.name || '').trim()) {
      ui.toast('商品名称填一下吧')
      return
    }
    store.update(this.data.id, {
      name: String(f.name).trim(),
      brand: String(f.brand || '').trim(),
      spec: String(f.spec || '').trim(),
      merchant: String(f.merchant || '').trim(),
      cat_l1: f.cat_l1 || '其他',
      cat_l2: f.cat_l2 || '',
      note: String(f.note || '').trim(),
      image_url: f.image_url || '',
      image_source: f.image_url ? 'manual' : 'none'
    })
    ui.ok('已保存')
    setTimeout(function () { wx.navigateBack() }, 420)
  },

  goBack() {
    const that = this
    if (!this.data.dirty) {
      wx.navigateBack()
      return
    }
    ui.confirm('放弃修改？', '刚改的内容还没保存').then(function (yes) {
      if (yes) wx.navigateBack()
    })
  }
})
