/* 缺陷核查：拿《用户视角测试报告》的 14 条缺陷逐条跑一遍现状
   用法：node tools/qa/evidence.js
   每条输出「现场数据 + 是否已修」，既能当取证，也能当回归证据。
   （v1.5 之前这个脚本是"取证"，专门把 bug 现场打出来；现在 bug 修了，
     它改成核对——任何一条退回去都会在这里变 ❌） */
'use strict'

const path = require('path')
const fs = require('fs')
const H = require('./harness.js')

let bad = 0
function line(t) { console.log(t) }
function head(id, lvl, name) { console.log('\n━━━ ' + id + '（' + lvl + '）' + name + ' ━━━') }
function ok(cond, msg) {
  console.log((cond ? '  ✅ ' : '  ❌ ') + msg)
  if (!cond) bad++
}

/** 递归扫 app 源码（跳过 mine 页和 store，S-08 只关心"别处有没有读"） */
function scanAutoContinueUsers() {
  const out = []
  function walk(dir) {
    fs.readdirSync(path.join(H.ROOT, dir)).forEach(function (n) {
      const rel = dir + '/' + n
      if (fs.statSync(path.join(H.ROOT, rel)).isDirectory()) walk(rel)
      else if (/\.(js|wxml)$/.test(n)) {
        if (rel.indexOf('pages/mine/mine') === 0) return
        if (rel === 'utils/store.js') return
        if (/autoContinue/.test(fs.readFileSync(path.join(H.ROOT, rel), 'utf8'))) out.push(rel)
      }
    })
  }
  walk('pages')
  walk('utils')
  return out
}

;(async function main() {
  /* ───────────── DEF-01 P0：回传模式撤销会硬删商品 ───────────── */
  {
    head('DEF-01', 'P0', '回传模式「撤销上一件」直接删库')
    const s = H.boot()
    const before = s.store.find('6901234567890')
    const p = H.open('pages/scan/scan', { mode: 'back' })
    H.tap(p, 'onScanCode', {}, { result: '6901234567890' })
    await H.settle()
    H.tap(p, 'closeResult')
    H.tap(p, 'undoLast')
    const after = s.store.get(before.id)
    line('  操作前：库里 ' + s.store.counts().all + ' 件，目标件 id=' + before.id + ' 状态=' + before.status)
    line('  撤销后：get(id)=' + (after ? '还在，状态=' + after.status : 'null（已被删除）'))
    line('  用户看到的提示=' + JSON.stringify(s.wx.__log.toast.slice(-1)))
    line('  页面状态：本次已回传=' + p.data.sessionItems.length + ' 件')
    ok(!!after, '商品没被删')
    ok(after && after.status === 'unshot', '状态已改回「未拍摄」')
    ok(p.data.sessionItems.length === 0, '会话计数归零')
  }

  /* ───────────── DEF-02 P2：二维码当商品收 ───────────── */
  {
    head('DEF-02', 'P2', '扫到二维码 / 网址也当商品入库')
    const s = H.boot()
    const p = H.open('pages/scan/scan', { mode: 'in' })
    const n0 = s.store.counts().all
    H.tap(p, 'onScanCode', {}, { result: 'https://u.wechat.com/ABCDEFG' })
    await H.settle()
    const rec = s.store.find('https://u.wechat.com/ABCDEFG')
    line('  扫码后 draft=' + (p.data.draft ? '进了确认层' : '被拦在门外'))
    line('  弹出提示=' + JSON.stringify((s.wx.__log.modal.slice(-1)[0] || {}).title))
    line('  落库=' + (rec ? '是' : '否') + '　商品库总数=' + s.store.counts().all + '（正常应为 ' + n0 + '）')
    ok(!p.data.draft, '没进确认层')
    ok(!rec, '库里没多出这条')
    ok(s.store.counts().all === n0, '总数没变')
  }

  /* ───────────── DEF-03 P2：存储写满两头骗人 ───────────── */
  {
    head('DEF-03', 'P2', '存储写满：先说空间不足，又说已入库')
    const s = H.boot()
    const p = H.open('pages/scan/scan', { mode: 'in' })
    s.wx.__failWrites = true
    H.tap(p, 'onScanCode', {}, { result: '6902538005141' })
    await H.settle()
    H.tap(p, 'saveConfirm')
    await H.settle()
    const saved = !!s.store.find('6902538005141')
    const saidOk = s.wx.__log.toast.some(function (x) { return x === '已入库' })
    line('  依次弹出的提示=' + JSON.stringify(s.wx.__log.toast))
    line('  库里实际有这件吗=' + (saved ? '有' : '没有'))
    line('  页面计入本次已入库=' + p.data.sessionItems.length + ' 件')
    ok(!saidOk, '没有谎报「已入库」')
    ok(!saved, '确实没存上（这是真话）')
    ok(p.data.sessionItems.length === 0, '没把它算进本次已入库')
  }

  /* ───────────── DEF-04 P2：「自动继续」死开关 ───────────── */
  {
    head('DEF-04', 'P2', '「扫码后自动继续」开关是死的')
    const s = H.boot()
    const p = H.open('pages/mine/mine')
    H.tap(p, 'toggleAuto', {}, { value: false })
    line('  关掉后设置 autoContinue=' + s.store.settings().autoContinue)
    const q = H.open('pages/scan/scan', { mode: 'in' })
    line('  扫码页读到 autoContinue=' + q.data.autoContinue)
    const nModal = s.wx.__log.modal.length
    H.tap(q, 'onScanCode', {}, { result: '6901234567890' }) // 扫到已在库的旧件
    await H.settle()
    line('  撞到旧件时弹窗数变化=' + (s.wx.__log.modal.length - nModal) + '（关掉后应停下来问一句）')
    const users = scanAutoContinueUsers()
    line('  除「我的」页和 store 外，读这个设置的文件=' + JSON.stringify(users))
    ok(q.data.autoContinue === false, '扫码页读到了开关状态')
    ok(s.wx.__log.modal.length > nModal, '关掉后撞到旧件会停下来，不再一闪而过')
    ok(users.length > 0, '有代码真正读它，不是假按钮')
  }

  /* ───────────── DEF-05 P2：手动输入空条码静默 ───────────── */
  {
    head('DEF-05', 'P2', '手动输入条码点确定但没填：毫无反应')
    const s = H.boot()
    const p = H.open('pages/scan/scan', { mode: 'in' })
    s.wx.__answerModal([{ confirm: true, content: '  ' }])
    H.tap(p, 'manualInput')
    await H.settle()
    line('  toast=' + JSON.stringify(s.wx.__log.toast) + '　draft=' + JSON.stringify(p.data.draft))
    ok(s.wx.__log.toast.length > 0, '给了提示，不是静默')
    ok(!p.data.draft, '也没稀里糊涂进确认层')
  }

  /* ───────────── DEF-06 P2：收样弹层没有退路 ───────────── */
  {
    head('DEF-06', 'P2', '收样弹层没有「放弃这件」')
    const s = H.boot()
    const p = H.open('pages/scan/scan', { mode: 'in' })
    H.tap(p, 'onScanCode', {}, { result: '6902538005141' })
    await H.settle()
    const w = fs.readFileSync(path.join(H.ROOT, 'pages/scan/scan.wxml'), 'utf8')
    const block = w.slice(w.indexOf('识别确认弹层'), w.indexOf('回传成功弹层'))
    const fns = []
    const re = /(?:bind|catch)[a-zA-Z]+="([A-Za-z0-9_]+)"/g
    let m
    while ((m = re.exec(block))) if (fns.indexOf(m[1]) < 0) fns.push(m[1])
    line('  收样弹层的全部入口：' + fns.join(' / '))
    const n0 = s.store.counts().all
    H.tap(p, 'dropDraft')
    line('  点「放弃」后 draft=' + (p.data.draft ? '还在' : '已收起') + '　库总数 ' + n0 + ' → ' + s.store.counts().all)
    ok(fns.indexOf('dropDraft') >= 0, '弹层里有 dropDraft 这个入口')
    ok(!p.data.draft, '放弃后弹层收起')
    ok(s.store.counts().all === n0, '没有偷偷存进去')
  }

  /* ───────────── DEF-07 P3：卡片副标题搜不到 ───────────── */
  {
    head('DEF-07', 'P3', '类目卡片副标题写着「洗护 家清」，搜它搜不到')
    const s = H.boot()
    const p = H.open('pages/category/category', { mode: 'select' })
    const card = p.data.list.filter(function (x) { return x.l1 === '个护家清' })[0]
    H.input(p, 'onSearch', '洗护')
    const hit1 = p.data.list.map(function (x) { return x.l1 })
    line('  个护家清卡片副标题=' + JSON.stringify(card.sub))
    line('  搜「洗护」命中=' + JSON.stringify(hit1))
    H.input(p, 'onSearch', '家具')
    const hit2 = p.data.list.map(function (x) { return x.l1 })
    line('  搜「家具」命中=' + JSON.stringify(hit2) + '（二级类目本来就能搜到）')
    ok(hit1.indexOf('个护家清') >= 0, '看得见的字，搜得到')
    ok(hit2.indexOf('智能家居') >= 0, '二级类目搜索没被改坏')
  }

  /* ───────────── DEF-08 P3：AppID 被覆盖 ───────────── */
  {
    head('DEF-08', 'P3', '设置页 AppID 被 Roll 的 app_id 覆盖')
    const s = H.boot()
    s.store.saveSettings({ bc: Object.assign({}, s.store.settings().bc, { provider: 'mxnzp', appId: 'roll_abc123' }) })
    const p = H.open('pages/bcset/bcset')
    line('  真实 AppID=wx0000000000000000　页面 appId=' + JSON.stringify(p.data.appId))
    line('  Roll 通道的 app_id 字段=' + JSON.stringify(p.data.rollAppId) + '（单独存，不再顶掉真实 AppID）')
    ok(p.data.appId === 'wx0000000000000000', '「当前 AppID」显示的是真实值')
    ok(p.data.rollAppId === 'roll_abc123', 'Roll 的 app_id 也还在，没丢')
  }

  /* ───────────── DEF-09 P3：首页文案口径 ───────────── */
  {
    head('DEF-09', 'P3', '首页「今天还有 N 件」用的是全库未拍数')
    const s = H.boot()
    const home = H.open('pages/home/home')
    const w = fs.readFileSync(path.join(H.ROOT, 'pages/home/home.wxml'), 'utf8')
    line('  未拍（全库）=' + home.data.unshot + '　今日收样=' + home.data.todayIn)
    line('  文案：' + (w.indexOf('件样品') >= 0 ? '「还有 N 件样品 / 等着拍」' : '（未更新）'))
    ok(w.indexOf('今天还有') < 0, '不再承诺「今天」')
    ok(w.indexOf('件样品') >= 0, '改成不含时间口径的说法')
  }

  /* ───────────── DEF-10 P3：回收站 7 天承诺 ───────────── */
  {
    head('DEF-10', 'P3', '删除文案承诺「7 天内可找回」，实际永久保留')
    const d = fs.readFileSync(path.join(H.ROOT, 'pages/detail/detail.js'), 'utf8')
    line('  删除确认文案：删掉后会进「我的 - 回收站」，随时能找回')
    ok(d.indexOf('7 天内') < 0, '不再写具体天数')
    ok(d.indexOf('回收站') >= 0, '仍告诉用户去哪找回')
  }

  /* ───────────── DEF-11 P4：版本号不一致 ───────────── */
  {
    head('DEF-11', 'P4', '我的页脚 v1.2、README v1.4')
    const readme = fs.readFileSync(path.join(H.ROOT, 'README.md'), 'utf8')
    const footer = fs.readFileSync(path.join(H.ROOT, 'pages/mine/mine.wxml'), 'utf8')
    const v = (readme.match(/带货小助手 · 微信小程序 (v[\d.]+)/) || [])[1] || ''
    line('  README=' + v + '　页脚=' + ((footer.match(/带货小助手 (v[\d.]+)/) || [])[1] || '?'))
    ok(!!v, 'README 里有版本号')
    ok(footer.indexOf(v) >= 0, '页脚和 README 一致')
  }

  /* ───────────── DEF-12 P4：超长商品名无兜底 ───────────── */
  {
    head('DEF-12', 'P4', '商品名只有 input 的 maxlength，JS 层无截断')
    const s = H.boot()
    const p = H.open('pages/scan/scan', { mode: 'in' })
    H.tap(p, 'onScanCode', {}, { result: '6902538005141' })
    await H.settle()
    H.input(p, 'onNameInput', new Array(121).join('长'))
    line('  输入 120 字后 draft.name 长度=' + p.data.draft.name.length)
    ok(p.data.draft.name.length <= 40, 'JS 层截到 40 字以内')
  }

  /* ───────────── DEF-13 P4：空条码重复入库 ───────────── */
  {
    head('DEF-13', 'P4', '空条码可以重复入库多条「待补录商品」')
    const s = H.boot()
    const n0 = s.store.counts().all
    s.store.create({ name: '', cat_l1: '其他' })
    s.store.create({ name: '', cat_l1: '其他' })
    const empties = s.store.query({ status: 'all' }).filter(function (x) { return !x.barcode })
    line('  连调两次 create() 后，没条码的记录数=' + empties.length + '　库总数 ' + n0 + ' → ' + s.store.counts().all)
    ok(empties.length <= 1, '第二次被识别成重复，没再建一条')
  }

  /* ───────────── DEF-14 P4：三个数字口径不同批 ───────────── */
  {
    head('DEF-14', 'P4', '统计三数字口径不同批，并列易误读')
    const T2 = require(path.join(H.ROOT, 'utils', 'time.js'))
    const s = H.boot()
    const wk = T2.periodOf('week', Date.now())
    s.store.clearAll()
    s.store.create({ barcode: '9000000000001', name: '上周收的', cat_l1: '美妆', first_scan_at: wk.start - 3 * 86400000 })
    s.store.setStatus(s.store.find('9000000000001').id, 'shot')
    const mine = H.open('pages/mine/mine')
    const w = fs.readFileSync(path.join(H.ROOT, 'pages/mine/mine.wxml'), 'utf8')
    line('  本周：收样 ' + mine.data.per.inCount + ' / 已拍 ' + mine.data.per.shotCount + ' / 还没拍 ' + mine.data.per.leftCount)
    line('  口径说明=' + (w.indexOf('不是同一批货') >= 0 ? '已写在页面上' : '（没写）'))
    ok(mine.data.per.shotCount === 1 && mine.data.per.inCount === 0, '数字口径本身是对的（上周收、本周拍）')
    ok(w.indexOf('不是同一批货') >= 0, '页面上有一句话解释，不用用户自己猜')
  }

  console.log('\n' + '='.repeat(64))
  console.log(bad === 0 ? '14 条缺陷全部处于已修状态 ✅' : '有 ' + bad + ' 项没过 ❌（有缺陷退回去了）')
  process.exit(bad === 0 ? 0 : 1)
})().catch(function (e) {
  console.error('跑挂了：', e && (e.stack || e.message))
  process.exit(1)
})
