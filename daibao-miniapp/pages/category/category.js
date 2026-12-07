const store = require('../../utils/store.js')
const cats = require('../../utils/categories.js')
const ui = require('../../utils/ui.js')

Page({
  data: {
    padTop: 56,
    mode: 'select',
    keyword: '',
    selected: '',
    recent: [],
    list: []
  },

  onLoad(q) {
    const mode = q && q.mode === 'manage' ? 'manage' : 'select'
    this.setData({
      padTop: getApp().globalData.statusBarHeight + 9,
      mode: mode,
      selected: (q && q.cur) || '',
      recent: store.recentCats()
    })
    this.refresh()
  },

  refresh() {
    const counts = {}
    store.query({ status: 'all' }).forEach(function (p) {
      counts[p.cat_l1] = (counts[p.cat_l1] || 0) + 1
    })

    const custom = store.settings().customCats || []
    const all = cats.listL1().concat(custom.filter(function (c) {
      return cats.listL1().indexOf(c) < 0
    }))

    const kw = String(this.data.keyword || '').trim()
    const list = all.filter(function (l1) {
      if (!kw) return true
      if (l1.indexOf(kw) >= 0) return true
      // 搜「洗护」「家具」这种子类词，也要把对应大类带出来
      if (cats.l2Of(l1).some(function (s) { return s.indexOf(kw) >= 0 })) return true
      // 卡片副标题（「洗护 家清」）是用户眼前看到的字，照着它搜也必须能搜到，
      // 否则「看得见却搜不着」比搜不到更气人
      return String(cats.metaOf(l1).sub || '').indexOf(kw) >= 0
    }).map(function (l1) {
      const m = cats.metaOf(l1)
      return { l1: l1, glyph: m.glyph, sub: m.sub, count: counts[l1] || 0 }
    })

    this.setData({ list: list })
  },

  onSearch(e) {
    this.setData({ keyword: e.detail.value }, this.refresh)
  },

  pick(e) {
    const cat = e.currentTarget.dataset.cat
    if (this.data.mode === 'manage') {
      // 管理模式：点一下看这类有几件，不进选择流程
      const c = this.data.list.filter(function (x) { return x.l1 === cat })[0]
      ui.toast(cat + '：' + (c ? c.count : 0) + ' 件')
      return
    }
    this.setData({ selected: cat })
  },

  confirm() {
    const cat = this.data.selected
    if (!cat) {
      ui.toast('先选一个类目')
      return
    }
    store.pushRecentCat(cat)
    const ch = this.getOpenerEventChannel && this.getOpenerEventChannel()
    if (ch && ch.emit) ch.emit('picked', cat)
    wx.navigateBack()
  },

  addCat() {
    const that = this
    wx.showModal({
      title: '新增行业大类',
      editable: true,
      placeholderText: '大类名，例如「非遗手作」',
      confirmColor: '#F0638A',
      success(res) {
        if (!res.confirm) return
        const name = String(res.content || '').trim()
        if (!name) return
        const custom = (store.settings().customCats || []).slice()
        if (custom.indexOf(name) >= 0 || cats.listL1().indexOf(name) >= 0) {
          ui.toast('这个类目已经有了')
          return
        }
        custom.push(name)
        store.saveSettings({ customCats: custom })
        that.refresh()
        ui.ok('已添加')
      }
    })
  },

  onLongPress(e) {
    if (this.data.mode !== 'manage') return
    const cat = e.currentTarget.dataset.cat
    const custom = store.settings().customCats || []
    if (custom.indexOf(cat) < 0) {
      ui.toast('内置类目不能改，可以新增一个自己的')
      return
    }
    const that = this
    ui.chooseAction(['改名', '删除该类目']).then(function (i) {
      if (i === 0) that.renameCat(cat)
      if (i === 1) that.deleteCat(cat)
    })
  },

  renameCat(cat) {
    const that = this
    wx.showModal({
      title: '类目改名',
      editable: true,
      content: cat,
      confirmColor: '#F0638A',
      success(res) {
        if (!res.confirm) return
        const name = String(res.content || '').trim()
        if (!name || name === cat) return
        const custom = (store.settings().customCats || []).map(function (c) {
          return c === cat ? name : c
        })
        store.saveSettings({ customCats: custom })
        // 已用这个类目的商品一起改名
        store.query({ status: 'all' }).forEach(function (p) {
          if (p.cat_l1 === cat) store.update(p.id, { cat_l1: name })
        })
        that.refresh()
      }
    })
  },

  deleteCat(cat) {
    const that = this
    ui.confirm('删除类目「' + cat + '」？', '这个类目下的商品会被移到「其他」').then(function (yes) {
      if (!yes) return
      const custom = (store.settings().customCats || []).filter(function (c) { return c !== cat })
      store.saveSettings({ customCats: custom })
      store.query({ status: 'all' }).forEach(function (p) {
        if (p.cat_l1 === cat) store.update(p.id, { cat_l1: '其他' })
      })
      that.refresh()
      ui.toast('已删除')
    })
  },

  close() {
    wx.navigateBack({
      fail() { wx.switchTab({ url: '/pages/home/home' }) }
    })
  }
})
