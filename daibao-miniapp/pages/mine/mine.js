const store = require('../../utils/store.js')
const cats = require('../../utils/categories.js')
const barcode = require('../../utils/barcode.js')
const sync = require('../../utils/sync.js')
const transfer = require('../../utils/transfer.js')
const ui = require('../../utils/ui.js')
const T = require('../../utils/time.js')

const PERIODS = [
  { k: 'week', n: '周' },
  { k: 'month', n: '月' },
  { k: 'year', n: '年' }
]

// 三种粒度对应的日期选择器字段和起止格式
const PICK = {
  week: { fields: 'day', start: '2020-01-01' },
  month: { fields: 'month', start: '2020-01' },
  year: { fields: 'year', start: '2020' }
}

Page({
  data: {
    padTop: 56,
    nickname: 'Miki',
    initial: 'M',
    periods: PERIODS,
    period: 'week',
    anchor: 0,
    per: { label: '', inCount: 0, shotCount: 0, leftCount: 0 },
    rangeLabel: '',
    rangeCurrent: true,
    pickerFields: 'day',
    pickerValue: '',
    pickerStart: '2020-01-01',
    pickerEnd: '',
    canNext: false,
    stats: { total: 0, unshot: 0, weekShot: 0 },
    catCount: 0,
    trashCount: 0,
    demoCount: 0,
    autoContinue: true,
    apiOn: false,
    apiText: '未接，商品名手填',
    backupText: '含商品图，换手机靠它',
    restoring: false,
    // 导入预览弹层
    imp: {
      show: false,
      name: '',
      kind: 'csv',
      added: 0,
      kept: 0,
      failed: 0,
      cloud: 0,
      mode: 'skip',
      errors: [],
      note: ''
    },
    impBusy: false
  },

  onLoad() {
    const app = getApp()
    const mr = app.globalData.menuRect
    this.setData({
      // 同商品库：整行让到原生胶囊下方，不做横向挤压
      padTop: mr && mr.bottom ? mr.bottom + 6 : app.globalData.statusBarHeight + 9,
      anchor: Date.now()
    })
  },

  onShow() {
    this.refresh()
  },

  refresh() {
    const cfg = store.settings()
    const all = store.query({ status: 'all' })
    const nickname = cfg.nickname || 'Miki'
    const on = barcode.configured()
    this.setData(Object.assign({
      nickname: nickname,
      initial: nickname.slice(0, 1),
      stats: store.stats(),
      catCount: cats.listL1().filter(function (x) { return x !== '其他' }).length + (cfg.customCats || []).length,
      trashCount: store.trash().length,
      demoCount: all.filter(function (p) { return p.demo }).length,
      autoContinue: cfg.autoContinue !== false,
      apiOn: on,
      apiText: on ? '已接入 · ' + barcode.providerName() : '未接，商品名手填',
      backupText: cfg.backupAt
        ? '上次 ' + T.short(cfg.backupAt) + ' · ' + (cfg.backupCount || 0) + ' 件' +
          (cfg.backupImg ? ' · ' + cfg.backupImg + ' 张图' : '')
        : '含商品图，换手机靠它'
    }, this.rangeData(this.data.period, this.data.anchor || Date.now())))
  },

  /**
   * 当前区间的展示数据：统计数、区间文字、日期选择器用的 value / 起止范围。
   * 「下一期」是否可点，看这个区间的末尾是不是已经过了现在。
   */
  rangeData(kind, anchor) {
    const per = store.periodStats(kind, anchor)
    const pick = PICK[kind] || PICK.week
    return {
      period: kind,
      anchor: anchor,
      per: per,
      rangeLabel: per.label,
      rangeCurrent: per.current,
      pickerFields: pick.fields,
      pickerValue: T.pickValue(kind, anchor),
      pickerStart: pick.start,
      pickerEnd: T.pickValue(kind, Date.now()),
      canNext: per.end < Date.now()
    }
  },

  /** 切粒度：保留当前看的时间点，周→月→年 不会跳回今天 */
  pickPeriod(e) {
    const k = e.currentTarget.dataset.k
    if (k === this.data.period) return
    const anchor = this.data.anchor || Date.now()
    const pd = this.rangeData(k, anchor)
    // 锚点已经在未来时（不可能有数据），拉回今天
    if (pd.per.start > Date.now()) {
      this.setData(this.rangeData(k, Date.now()))
      return
    }
    this.setData(pd)
  },

  /** 前后翻一期：周 ±7 天、月 ±1 月、年 ±1 年 */
  shiftRange(e) {
    const delta = Number(e.currentTarget.dataset.delta) || 0
    if (!delta) return
    if (delta > 0 && !this.data.canNext) {
      ui.toast('已经是最新一期了')
      return
    }
    const next = T.shiftAnchor(this.data.period, this.data.anchor || Date.now(), delta)
    const pd = this.rangeData(this.data.period, next)
    // 往前翻过头（未来没数据）就停在原地
    if (pd.per.start > Date.now()) return
    this.setData(pd)
  },

  /** 直接在日期选择器里挑一周 / 一个月 / 一年 */
  onPickDate(e) {
    const ts = T.parsePick(this.data.period, e.detail.value)
    this.setData(this.rangeData(this.data.period, ts))
  },

  /** 回到当前这一周 / 这一月 / 这一年 */
  backToday() {
    this.setData(this.rangeData(this.data.period, Date.now()))
  },

  editNick() {
    const that = this
    wx.showModal({
      title: '改个称呼',
      editable: true,
      content: this.data.nickname,
      confirmColor: '#F0638A',
      success(res) {
        if (!res.confirm) return
        const name = String(res.content || '').trim()
        if (!name) return
        store.saveSettings({ nickname: name })
        that.refresh()
      }
    })
  },

  goCategory() {
    wx.navigateTo({ url: '/pages/category/category?mode=manage' })
  },

  goTrash() {
    wx.navigateTo({ url: '/pages/trash/trash' })
  },

  toggleAuto(e) {
    store.saveSettings({ autoContinue: !!e.detail.value })
  },

  /** 当天日期，做文件名后缀 */
  stamp() {
    const d = new Date()
    return d.getFullYear() + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2)
  },

  /**
   * 导出前的体检：图还在这台手机上、没上云的，换个微信就带不走。
   * 提前问一句，别等导完了到新手机上才发现全是灰块。
   */
  checkCloudThen(what, go) {
    const that = this
    const gap = store.cloudGap()
    if (!gap.gap) {
      go()
      return
    }
    wx.showModal({
      title: '有 ' + gap.gap + ' 张图没上云',
      content: what + '里只有文字和云图ID。商品图现在是存在这台手机上的，没备份到云端的话，换微信后取不到。\n\n建议先点「备份到云端」，再回来导出。',
      confirmText: '仍然导出',
      cancelText: '先去备份',
      confirmColor: '#F0638A',
      cancelColor: '#6B5F57',
      success(res) {
        if (res.confirm) go()
        // 取消就直接把人送去备份，省得来回找菜单
        else that.doBackup()
      }
    })
  },

  /** 导出 CSV：发给文件传输助手，Excel 直接开 */
  exportCsv() {
    const that = this
    const all = store.query({ status: 'all' })
    if (!all.length) {
      ui.toast('还没有商品可以导出')
      return
    }
    this.checkCloudThen('CSV', function () {
      const text = store.exportCsv()
      const fileName = '带货小助手-' + that.stamp() + '.csv'
      const path = transfer.writeFile('\ufeff' + text, fileName)
      if (!path) {
        ui.toast('生成文件失败')
        return
      }
      wx.shareFileMessage({
        filePath: path,
        fileName: fileName,
        success() {
          ui.ok('已发出')
        },
        fail() {
          // 老版本或不支持分享时，退回剪贴板
          wx.setClipboardData({
            data: text,
            success() {
              ui.toast('已复制 CSV 内容，粘贴到 Excel 即可')
            }
          })
        }
      })
    })
  },

  /**
   * 导出整份备份文件（.json）。
   * 比 CSV 完整：回收站、自定义类目、设置、历史 id 全在里面，
   * 而且是程序自己写的格式，不怕编码和列顺序。
   */
  exportBackupFile() {
    const that = this
    const c = store.counts()
    if (!c.all && !store.trash().length) {
      ui.toast('还没有样品可以导出')
      return
    }
    this.checkCloudThen('备份文件', function () {
      const json = store.exportBackup()
      const fileName = '带货小助手备份-' + that.stamp() + '.json'
      const path = transfer.writeFile(json, fileName)
      if (!path) {
        ui.toast('生成文件失败')
        return
      }
      const kb = Math.round(json.length / 1024)
      ui.confirm('导出备份文件？', '共 ' + c.all + ' 件（含回收站 ' + store.trash().length + ' 件），约 ' + kb +
        'KB。发给另一个微信或存到电脑，用「导入数据」就能整份搬过去').then(function (yes) {
        if (!yes) return
        wx.shareFileMessage({
          filePath: path,
          fileName: fileName,
          success() {
            ui.ok('已发出')
          },
          fail() {
            wx.showModal({
              title: '分享没成功',
              content: '文件已经生成在：\n' + path + '\n\n可以在「文件传输助手」里重试，或者改用「导出数据」发 CSV。',
              showCancel: false,
              confirmText: '知道了',
              confirmColor: '#F0638A'
            })
          }
        })
      })
    })
  },

  /* ---------- 导入 ---------- */

  impFail(msg) {
    wx.showModal({
      title: '没导进来',
      content: String(msg || '未知原因'),
      showCancel: false,
      confirmText: '知道了',
      confirmColor: '#F0638A'
    })
  },

  /** 选文件 → 读 → 预演一遍，先看清楚再落库 */
  importData() {
    const that = this
    if (this.data.impBusy) return
    transfer.pick().then(function (f) {
      if (!f) return
      if (f.error) {
        that.impFail(f.error)
        return
      }
      wx.showLoading({ title: '读文件', mask: true })
      return transfer.load(f).then(function (loaded) {
        if (!loaded.ok) {
          wx.hideLoading()
          that.impFail(loaded.reason)
          return
        }
        that.impLoaded = loaded
        const p = transfer.preview(loaded, 'skip')
        wx.hideLoading()
        if (!p.ok) {
          that.impFail(p.reason)
          return
        }
        that.showImp(p)
      })
    }).catch(function (e) {
      wx.hideLoading()
      that.impFail((e && e.message) || '读文件出错了')
    })
  },

  showImp(p) {
    const isCsv = p.kind !== 'json'
    let note
    if (isCsv) {
      note = p.cloud
        ? '表里带 ' + p.cloud + ' 个云图ID，导入后会去云存储把图一张张下回来。'
        : '这个表里没有云图ID，导进来只有文字，图片位置会显示色块占位。'
    } else {
      note = '整份备份：连回收站、自定义类目和设置一起搬。'
      if (p.cloud) note += ' 带 ' + p.cloud + ' 张云图，导完自动下载。'
    }
    if (p.failed) {
      note += '\n有 ' + p.failed + ' 行读不懂，会被跳过。'
    }
    this.setData({
      imp: {
        show: true,
        name: p.name || '',
        kind: p.kind || 'csv',
        added: p.added || 0,
        kept: p.kept || 0,
        failed: p.failed || 0,
        cloud: p.cloud || 0,
        mode: 'skip',
        errors: (p.errors || []).slice(0, 3),
        note: note
      }
    })
  },

  /** 撞到同一条码时怎么办：只补缺 / 用表里的覆盖 */
  impMode(e) {
    const m = e.currentTarget.dataset.m
    if (!m || m === this.data.imp.mode || !this.impLoaded) return
    const p = transfer.preview(this.impLoaded, m)
    if (!p.ok) return
    this.setData({
      'imp.mode': m,
      'imp.added': p.added || 0,
      'imp.kept': p.kept || 0,
      'imp.failed': p.failed || 0,
      'imp.cloud': p.cloud || 0
    })
  },

  impClose() {
    this.setData({ 'imp.show': false })
  },

  /** 真导入：落库 → 下云图 → 结果页给一次撤销机会 */
  impGo() {
    const that = this
    if (this.data.impBusy) return
    const mode = this.data.imp.mode
    this.setData({ 'imp.show': false, impBusy: true })
    wx.showLoading({ title: '导入中', mask: true })
    transfer.apply(this.impLoaded, mode, function (done, total) {
      wx.showLoading({ title: '下载图片 ' + done + '/' + total, mask: true })
    }).then(function (r) {
      wx.hideLoading()
      that.setData({ impBusy: false })
      that.refresh()
      if (!r.ok) {
        that.impFail(r.reason)
        return
      }
      // 一条都没变动就别拿「新增 0 件」糊弄人
      if (!r.added && !r.updated && !r.failed) {
        ui.toast('这些商品都已在库里，没有新数据')
        return
      }
      let content = '新增 ' + r.added + ' 件'
      if (r.updated) content += '，更新 ' + r.updated + ' 件'
      if (r.kept) content += '，已有跳过 ' + r.kept + ' 件'
      if (r.failed) content += '，' + r.failed + ' 行没导进来'
      content += '。现在共 ' + r.total + ' 件。'
      if (r.imgTotal) {
        content += '\n商品图下回本机 ' + r.img + ' 张'
        content += r.imgFail
          ? '，' + r.imgFail + ' 张没取到（云存储权限要设成「所有用户可读」）'
          : ''
        content += '。'
      }
      if (r.errors && r.errors.length) {
        content += '\n\n' + r.errors.join('\n')
      }
      content += '\n\n点「撤销」可以把这次导入整个退回去。'
      wx.showModal({
        title: '导入完成',
        content: content,
        confirmText: '好',
        cancelText: '撤销',
        confirmColor: '#F0638A',
        cancelColor: '#A2978C',
        success(res) {
          if (res.cancel) that.undoImport()
        }
      })
    }).catch(function (e) {
      wx.hideLoading()
      that.setData({ impBusy: false })
      that.impFail((e && e.message) || '导入出错了')
    })
  },

  undoImport() {
    const that = this
    ui.confirm('撤销这次导入？', '会把数据退回到导入之前的样子，导入后新拍的状态也会一起退回').then(function (yes) {
      if (!yes) return
      const n = transfer.undo()
      that.refresh()
      if (n < 0) ui.toast('没有可撤销的记录')
      else ui.ok('已退回 ' + n + ' 件')
    })
  },

  goBcset() {
    wx.navigateTo({ url: '/pages/bcset/bcset' })
  },

  /** 云端操作失败的提示：报错可能长，用弹窗而不是 toast，方便看清怎么修 */
  syncFail(e) {
    const msg = (e && e.message) || '云端操作失败'
    wx.showModal({
      title: '没成功',
      content: msg,
      showCancel: false,
      confirmText: '知道了',
      confirmColor: '#F0638A'
    })
  },

  /** 备份到云端：整库写一条文档 + 商品图传云存储，同一微信号覆盖同一份 */
  doBackup() {
    const that = this
    const c = store.counts()
    if (!c.all) {
      ui.toast('还没有样品可以备份')
      return
    }
    ui.confirm('备份到云端？', '把 ' + c.all + ' 件样品和商品图存到微信云开发。只有你这个微信号能看到，密钥不参与备份').then(function (yes) {
      if (!yes) return
      wx.showLoading({ title: '备份中', mask: true })
      sync.backup({
        withImages: true,
        onProgress: function (done, total) {
          // 图多的时候会传一阵，让进度看得见，不至于以为卡死
          wx.showLoading({ title: '传图 ' + done + '/' + total, mask: true })
        }
      }).then(function (r) {
        wx.hideLoading()
        store.saveSettings({ backupAt: r.at, backupCount: r.count, backupImg: r.img || 0 })
        that.refresh()
        let msg = '已备份 ' + r.count + ' 件'
        if (r.img) msg += ' · ' + r.img + ' 张图'
        if (r.imgFail) msg += '，有 ' + r.imgFail + ' 张图没传上去，下次备份会自动重试'
        ui.ok(msg)
      }).catch(function (e) {
        wx.hideLoading()
        that.syncFail(e)
      })
    })
  },

  /** 从云端恢复：按商品去重合并，本地多出来的不删；商品图一并下回本机 */
  doRestore() {
    const that = this
    if (this.data.restoring) return
    ui.confirm('从云端恢复？', '会按商品去重合并，本地比云端多的不会删掉。商品图会一起下回来。自动备份前的状态也留了一份快照').then(function (yes) {
      if (!yes) return
      that.setData({ restoring: true })
      wx.showLoading({ title: '读取云端', mask: true })
      sync.restore({
        withImages: true,
        onProgress: function (done, total) {
          wx.showLoading({ title: '下载图片 ' + done + '/' + total, mask: true })
        }
      }).then(function (r) {
        wx.hideLoading()
        that.setData({ restoring: false })
        if (r.empty) {
          ui.toast('云端还没有备份')
          return
        }
        store.saveSettings({ backupAt: r.at || 0, backupCount: r.count || 0 })
        that.refresh()
        let content = '新增 ' + r.added + ' 件，更新 ' + r.updated + ' 件，本地已有跳过 ' + r.kept +
          ' 件。当前共 ' + r.total + ' 件。'
        if (r.imgTotal) {
          content += '商品图下回本机 ' + r.img + ' 张' + (r.imgFail ? '，' + r.imgFail + ' 张没下来（联网时仍能显示）' : '') + '。'
        }
        wx.showModal({
          title: '恢复完成',
          content: content,
          showCancel: false,
          confirmText: '好',
          confirmColor: '#F0638A'
        })
      }).catch(function (e) {
        wx.hideLoading()
        that.setData({ restoring: false })
        that.syncFail(e)
      })
    })
  },

  clearDemo() {
    const that = this
    if (!this.data.demoCount) {
      ui.toast('没有示例数据了')
      return
    }
    ui.confirm('清空示例数据？', '会删掉首次内置的 ' + this.data.demoCount + ' 件示例商品，你自己扫的不会动').then(function (yes) {
      if (!yes) return
      store.clearDemo()
      that.refresh()
      ui.ok('已清空')
    })
  }
})
