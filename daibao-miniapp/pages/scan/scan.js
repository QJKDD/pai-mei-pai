const store = require('../../utils/store.js')
const view = require('../../utils/view.js')
const cats = require('../../utils/categories.js')
const barcode = require('../../utils/barcode.js')
const T = require('../../utils/time.js')
const ui = require('../../utils/ui.js')

/**
 * 收样弹层里的快捷品类：两行四列，第 8 格固定是「更多类目」。
 * 顺序是产品定的，不要按使用频率重排。
 * ⚠️ 第 6 格原话写的是「食品饮料」，跟第 3 格重复，这里先放「母婴宠物」占位，
 *    要换成智能家居 / 服饰内衣 / 生鲜，只改这个数组的第六项即可。
 */
const QUICK_CATS = ['个护家清', '美妆', '食品饮料', '滋补保健', '医疗健康', '母婴宠物', '其他']

/** 商品条码的形态：8~14 位纯数字。二维码、网址、乱码都不算 */
const BARCODE_RE = /^\d{8,14}$/

function isProductBarcode(code) {
  return BARCODE_RE.test(String(code || ''))
}

/** 中文输入法下手动输入常出全角数字，先转成半角再判断 */
function toHalfWidth(s) {
  return String(s || '').replace(/[\uFF10-\uFF19]/g, function (c) {
    return String.fromCharCode(c.charCodeAt(0) - 0xFEE0)
  })
}

Page({
  data: {
    mode: 'in',
    padTop: 56,
    flash: 'off',
    cameraReady: true,
    camError: '',
    sessionItems: [],
    catChips: QUICK_CATS,
    draft: null,
    result: null,
    missing: '',
    lastMerchant: '',
    imgFailed: false,
    autoContinue: true
  },

  onLoad(q) {
    const mode = q && q.mode === 'back' ? 'back' : 'in'
    const cfg = store.settings()
    this.setData({
      mode: mode,
      padTop: getApp().globalData.statusBarHeight + 12,
      catChips: QUICK_CATS,
      lastMerchant: cfg.lastMerchant || '',
      autoContinue: cfg.autoContinue !== false
    })
    this._lastCode = ''
    this._lastAt = 0
    this._lookSeq = 0
    getApp().globalData.session = { mode: mode, ids: [] }
  },

  onShow() {
    // 从「条码识别设置」页回来时，把刚才没认出来的那条重查一次
    const d = this.data.draft
    if (d && !d.name && !d.looking && d.lookOff && barcode.configured()) {
      this.runLookup(d.barcode)
    }
  },

  /* ---------------- 扫码 ---------------- */
  onScanCode(e) {
    const code = (e && e.detail && e.detail.result) || ''
    this.handleCode(code)
  },

  onCameraError(e) {
    const msg = (e && e.detail && e.detail.errMsg) || ''
    this.setData({
      cameraReady: false,
      camError: '相机权限被拒绝了，可以在微信「设置 - 权限」里重新打开，也可以先用下面的方式录入'
    })
  },

  fallbackScan() {
    const that = this
    wx.scanCode({
      onlyFromCamera: true,
      scanType: ['barCode', 'qrCode'],
      success(res) {
        that.handleCode(res.result)
      },
      fail() {
        ui.toast('没有扫到条码')
      }
    })
  },

  manualInput() {
    const that = this
    wx.showModal({
      title: '手动输入条码',
      editable: true,
      placeholderText: '输入包装上的数字条码',
      confirmColor: '#F0638A',
      success(res) {
        if (!res.confirm) return
        const v = String(res.content || '').replace(/\s/g, '')
        // 点了确定却什么都没填：以前是静默什么都不发生，用户以为卡住了
        if (!v) {
          ui.toast('没填条码，这次不算')
          return
        }
        that.handleCode(v)
      }
    })
  },

  /**
   * 扫到的东西不像商品条码（公众号二维码、网址、乱码）时先问一句。
   * 样品包装上常印着公众号二维码，一不留神就扫进来一条打不开的"商品"。
   */
  askOddCode(code) {
    const that = this
    const shown = code.length > 28 ? code.slice(0, 28) + '…' : code
    wx.showModal({
      title: '这不是商品条码',
      content: shown + '\n\n看着像二维码或网址。商品条码一般是 8~14 位数字，印在包装背面。\n\n确实要收录这件，点「仍要录入」。',
      confirmText: '仍要录入',
      cancelText: '重扫',
      confirmColor: '#F0638A',
      cancelColor: '#6B5F57',
      success(res) {
        if (!res.confirm) return
        if (that.data.mode === 'in') that.collect(code)
        else that.markBack(code)
      }
    })
  },

  /** 所有扫码入口的最后一道：查重 → 收样 / 回传 */
  handleCode(raw) {
    const code = toHalfWidth(raw).replace(/\s/g, '')
    if (!code) return

    // 同一个条码短时间内重复回调，直接忽略，避免连弹
    if (code === this._lastCode && Date.now() - this._lastAt < 3000) return
    this._lastCode = code
    this._lastAt = Date.now()

    if (!isProductBarcode(code)) {
      this.askOddCode(code)
      return
    }

    if (this.data.mode === 'in') {
      this.collect(code)
    } else {
      this.markBack(code)
    }
  },

  /* ---------------- 收样 ---------------- */
  collect(code) {
    const hit = store.find(code)
    if (hit) {
      store.touch(hit.id)
      ui.buzz()
      if (this.data.autoContinue) {
        ui.toast('已于 ' + T.short(hit.first_scan_at) + ' 收样，不重复建')
        return
      }
      // 关掉「扫码后自动继续」：撞到旧件就停下来让人核对，
      // 免得以为收的是新货，其实手里拿的是上次那件
      wx.showModal({
        title: '这件已经收过样',
        content: '条码 ' + code + '\n收样时间 ' + T.full(hit.first_scan_at) +
          '\n\n没有重复建记录，只是被扫次数 +1。',
        confirmText: '看详情',
        cancelText: '继续扫',
        confirmColor: '#F0638A',
        success(res) {
          if (res.confirm) wx.navigateTo({ url: '/pages/detail/detail?id=' + hit.id })
        }
      })
      return
    }
    ui.vibrate('heavy')
    this.openDraft(code)
  },

  openDraft(code) {
    const ts = Date.now()
    const cfg = store.settings()
    const draft = {
      barcode: code,
      name: '',
      brand: '',
      spec: '',
      merchant: cfg.lastMerchant || '', // 一批样品通常同一个商家，先带上次的
      image_url: '',
      cat: '其他',
      scanAt: ts,
      timeText: T.full(ts),
      looking: false,
      lookErr: '',
      lookOff: false,
      src: 'manual'
    }
    this._catTouched = false
    this.setData({ draft: this.decorateDraft(draft), result: null, missing: '', imgFailed: false })
    this.runLookup(code)
  },

  /** 按条码查名称/图片，结果直接填进当前弹层（用户已经打了字的不覆盖） */
  runLookup(code) {
    const that = this
    const seq = ++this._lookSeq

    if (!barcode.configured()) {
      this.setData({
        draft: this.decorateDraft(Object.assign({}, this.data.draft, { looking: false, lookOff: true, lookErr: '' }))
      })
      return
    }

    this.setData({
      draft: this.decorateDraft(Object.assign({}, this.data.draft, { looking: true, lookOff: false, lookErr: '' }))
    })

    barcode.lookup(code).then(function (res) {
      // 期间用户可能已经存了这件又扫下一件，过期结果直接丢
      if (seq !== that._lookSeq) return
      const d = that.data.draft
      if (!d || d.barcode !== code) return

      if (res.status === 'hit') {
        const info = res.data || {}
        // 只有 https 的原链能直接给 image 用；百度这家给的是 http，
        // 先空着显示品类图标，等 localizeImage 把图落到本地再换上来，免得先闪一张裂图
        const remote = info.image || ''
        const showRemote = /^https:/i.test(remote) ? remote : ''
        const next = Object.assign({}, d, {
          looking: false,
          lookOff: false,
          lookErr: '',
          name: d.name || info.name || '',
          brand: d.brand || info.brand || '',
          spec: d.spec || info.spec || '',
          image_url: d.image_url || showRemote,
          supplier: info.supplier || '',
          src: 'api'
        })
        if (!that._catTouched && next.name) {
          const g = cats.guess(next.name)
          if (g) next.cat = g
        }
        that.setData({ draft: that.decorateDraft(next), imgFailed: false })
        if (info.image) that.localizeImage(code, info.image)
        return
      }

      const msg = res.status === 'error'
        ? (res.msg || '查询失败') + '，名字手动补一次就行'
        : '条码库里没这件，名字手动补一次，下次同条码直接认'
      that.setData({
        draft: that.decorateDraft(Object.assign({}, d, { looking: false, lookOff: false, lookErr: msg }))
      })
    })
  },

  /** 图链会过期（这家只给 2 小时），能落到本地就换成本地路径，失败就退回品类图标 */
  localizeImage(code, url) {
    const that = this
    barcode.cacheImage(url).then(function (local) {
      const d = that.data.draft
      if (!d || d.barcode !== code) return
      if (!local) return
      // 图换上了要把上次的加载失败标记清掉，否则还是显示品类图标
      that.setData({
        draft: that.decorateDraft(Object.assign({}, d, { image_url: local })),
        imgFailed: false
      })
    })
  },

  onImgError() {
    this.setData({ imgFailed: true })
  },

  goBcset() {
    wx.navigateTo({ url: '/pages/bcset/bcset' })
  },

  decorateDraft(draft) {
    const th = view.thumbOf(draft.cat)
    draft.thumbBg = th.bg
    draft.glyph = th.glyph
    draft.hasPhoto = !!draft.image_url
    // 猜出来的品类可能不在快捷格里（比如「酒类」），这时界面要单独提示一句，
    // 否则用户看不出到底存到哪个品类，稀里糊涂就保存了
    draft.catInQuick = QUICK_CATS.indexOf(draft.cat) >= 0
    draft.subLine = '条码 ' + draft.barcode +
      (draft.brand ? ' · ' + draft.brand : '') +
      (draft.spec ? ' · ' + draft.spec : '')
    return draft
  },

  onNameInput(e) {
    let name = String(e.detail.value || '')
    // input 的 maxlength 在部分安卓输入法下会被绕过，JS 层再兜一道
    if (name.length > 40) {
      name = name.slice(0, 40)
      ui.toast('商品名最多 40 字')
    }
    const draft = Object.assign({}, this.data.draft, { name: name })
    // 没手选过类目时，按名字猜一个，猜不到保留「其他」
    if (!this._catTouched) {
      const g = cats.guess(name)
      if (g) draft.cat = g
    }
    this.setData({ draft: this.decorateDraft(draft) })
  },

  onMerchantInput(e) {
    const draft = Object.assign({}, this.data.draft, { merchant: e.detail.value })
    this.setData({ draft: this.decorateDraft(draft) })
  },

  useLastMerchant() {
    const last = this.data.lastMerchant
    if (!last) return
    this.setData({ draft: this.decorateDraft(Object.assign({}, this.data.draft, { merchant: last })) })
  },

  pickCat(e) {
    const cat = e.currentTarget.dataset.cat
    this._catTouched = true
    this.setData({ draft: this.decorateDraft(Object.assign({}, this.data.draft, { cat: cat })) })
  },

  moreCat() {
    const that = this
    wx.navigateTo({
      url: '/pages/category/category?mode=select&from=scan',
      events: {
        picked(cat) {
          that._catTouched = true
          that.setData({ draft: that.decorateDraft(Object.assign({}, that.data.draft, { cat: cat })) })
        }
      }
    })
  },

  /** 落库：收样时间用第一次扫到的那一分钟 */
  saveConfirm() {
    const d = this.data.draft
    if (!d) return
    const merchant = String(d.merchant || '').trim()
    const res = store.create({
      barcode: d.barcode,
      name: d.name || '待补录商品',
      brand: d.brand || '',
      spec: d.spec || '',
      merchant: merchant,
      image_url: d.image_url || '',
      image_source: d.image_url ? (d.src === 'api' ? 'api' : 'manual') : 'none',
      cat_l1: d.cat,
      first_scan_at: d.scanAt,
      data_source: d.src === 'api' ? 'api' : 'manual'
    })

    // 存储写失败（手机满了）：一步都不能往下走。
    // 以前这里照样提示「已入库」还计入本次件数，用户以为存上了，退出去就没了。
    if (res.action === 'fail') {
      ui.toast('没存上：手机空间不够，清理一下再试')
      return
    }
    if (res.action === 'dup') {
      // 弹层停留期间这件已经从别处存过一次，别重复建
      this.afterSaved(res.item)
      ui.toast('这件已经在库里了')
      return
    }

    if (merchant) {
      store.saveSettings({ lastMerchant: merchant })
      this.setData({ lastMerchant: merchant })
    }
    store.pushRecentCat(d.cat)
    this.afterSaved(res.item)
    ui.ok('已入库')
  },

  skipName() {
    const d = this.data.draft
    if (!d) return
    this.saveConfirm()
  },

  /** 放弃这件：扫错码了，既不想存也不想退出整个扫码页 */
  dropDraft() {
    if (!this.data.draft) return
    this.setData({ draft: null, imgFailed: false })
    ui.toast('已放弃这件')
    // 放开去抖，同一个码能马上重扫
    this._lastCode = ''
    this._lastAt = 0
  },

  afterSaved(item) {
    const session = getApp().globalData.session || { mode: 'in', ids: [] }
    session.ids.push(item.id)
    getApp().globalData.session = session

    const items = this.data.sessionItems.concat([view.decorate(item)])

    this.setData({
      sessionItems: items,
      draft: null,
      result: null,
      missing: '',
      catChips: QUICK_CATS
    })
  },

  /**
   * 撤销上一件。
   * ⚠️ 两种模式含义完全不同，绝不能共用一个动作：
   *   · 收样：撤销的是本次刚扫进来、还没拍的临时件，删掉是合理的（但要问一句，硬删没退路）
   *   · 回传：session 里装的是**库里早就存在的商品**，只该把状态改回未拍，碰数据就是事故
   */
  undoLast() {
    const items = this.data.sessionItems.slice()
    if (!items.length) return
    const last = items.pop()
    const that = this

    function forget() {
      const session = getApp().globalData.session
      if (session && session.ids) {
        session.ids = session.ids.filter(function (id) { return id !== last.id })
      }
      that.setData({ sessionItems: items })
      that._lastCode = ''
      that._lastAt = 0
    }

    if (this.data.mode === 'back') {
      store.setStatus(last.id, 'unshot')
      forget()
      ui.toast('已撤销回传，商品还在')
      return
    }

    ui.confirm('撤销这一件？', '条码 ' + (last.barcode || '（没有条码）') +
      ' 会从商品库里删掉，回收站里也找不回。').then(function (yes) {
      if (!yes) return
      store.purge(last.id)
      forget()
      ui.toast('已撤销上一件')
    })
  },

  finishFromSheet() {
    this.saveConfirm()
    const that = this
    setTimeout(function () { that.finish() }, 260)
  },

  finish() {
    if (!this.data.sessionItems.length) {
      this.goBack()
      return
    }
    wx.redirectTo({ url: '/pages/result/result' })
  },

  /* ---------------- 回传 ---------------- */
  markBack(code) {
    const hit = store.find(code)
    if (!hit) {
      ui.buzz()
      this.setData({ missing: code, result: null })
      return
    }
    if (hit.status === 'shot') {
      ui.vibrate('medium')
      this.setData({ result: this.decorateResult(hit, true), missing: '' })
      return
    }
    store.setStatus(hit.id, 'shot')
    const fresh = store.get(hit.id)
    ui.vibrate('medium')
    this.setData({ result: this.decorateResult(fresh, false), missing: '' })

    const session = getApp().globalData.session || { mode: 'back', ids: [] }
    session.ids.push(hit.id)
    getApp().globalData.session = session
    this.setData({ sessionItems: this.data.sessionItems.concat([view.decorate(fresh)]) })
  },

  decorateResult(item, already) {
    const d = view.decorate(item)
    d.already = already
    d.shotFriendly = item.shot_at ? T.short(item.shot_at) : ''
    return d
  },

  closeResult() {
    this.setData({ result: null, missing: '' })
  },

  undoMark() {
    const r = this.data.result
    if (!r) return
    store.setStatus(r.id, 'unshot')
    const items = this.data.sessionItems.filter(function (x) { return x.id !== r.id })
    this.setData({ result: null, sessionItems: items })
    ui.toast('已撤销标记')
  },

  openDetail() {
    const r = this.data.result
    if (!r) return
    this.setData({ result: null })
    wx.navigateTo({ url: '/pages/detail/detail?id=' + r.id })
  },

  collectNow() {
    const code = this.data.missing
    this.setData({ missing: '' })
    this.openDraft(code)
  },

  /* ---------------- 其他 ---------------- */
  toggleFlash() {
    this.setData({ flash: this.data.flash === 'torch' ? 'off' : 'torch' })
  },

  goBack() {
    if (this.data.sessionItems.length > 0) {
      wx.redirectTo({ url: '/pages/result/result' })
      return
    }
    wx.navigateBack({
      fail() { wx.switchTab({ url: '/pages/home/home' }) }
    })
  }
})
