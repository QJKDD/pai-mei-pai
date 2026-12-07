/* 以用户视角跑一遍带货小助手：真实页面代码 + 模拟微信 API
   用法：node tools/qa/run.js [分组前缀，如 B]
   输出：每条用例 PASS/FAIL + 汇总 */
'use strict'

const path = require('path')
const fs = require('fs')
const H = require('./harness.js')

const ROOT = H.ROOT
const only = process.argv[2] || ''
const CASES = []
const NOTES = []

function test(id, title, fn) { CASES.push({ id: id, title: title, fn: fn }) }
function note(text) { NOTES.push(text) }

const A = {
  ok(v, msg) { if (!v) throw new Error(msg || '预期为真，实际为假') },
  eq(a, b, msg) {
    if (a !== b) throw new Error((msg || '值不相等') + '｜期望 ' + JSON.stringify(b) + '，实际 ' + JSON.stringify(a))
  },
  has(hay, needle, msg) {
    const s = String(hay === undefined || hay === null ? '' : hay)
    if (s.indexOf(needle) < 0) throw new Error((msg || '文本不包含') + '｜应包含 ' + JSON.stringify(needle) + '，实际 ' + JSON.stringify(s))
  },
  hasNot(hay, needle, msg) {
    const s = String(hay === undefined || hay === null ? '' : hay)
    if (s.indexOf(needle) >= 0) throw new Error((msg || '文本不应包含') + '｜实际 ' + JSON.stringify(s))
  }
}

/* ============================ A 启动与工作台 ============================ */
test('A-01', '首次安装打开：自动铺 6 件示例，未拍 4 / 已拍 2', function () {
  const s = H.boot()
  const c = s.store.counts()
  A.eq(c.all, 6, '示例商品条数')
  A.eq(c.unshot, 4, '未拍条数')
  A.eq(c.shot, 2, '已拍条数')
  A.eq(s.store.settings().seeded, true, '示例只铺一次')
})

test('A-02', '工作台：称呼、三个数字、最近收样都跟库里一致', function () {
  const s = H.boot()
  const p = H.open('pages/home/home')
  A.eq(p.data.name, 'Miki', '默认称呼')
  A.eq(p.data.loaded, true, '首屏加载完成')
  A.eq(p.data.unshot, s.store.counts().unshot, '待拍摄数字')
  A.eq(p.data.recent.length, 6, '最近收样最多 6 条')
  const ts = p.data.recent.map(function (x) { return x.first_scan_at })
  for (let i = 1; i < ts.length; i++) A.ok(ts[i - 1] >= ts[i], '最近收样应按时间倒序')
  A.ok(p.data.recent[0].subText.indexOf('收样') >= 0 || p.data.recent[0].subText.indexOf('拍摄') >= 0, '副标题带状态')
})

test('A-03', '空库状态：清空后工作台不报错、显示 0 件', function () {
  const s = H.boot()
  s.store.clearAll()
  const p = H.open('pages/home/home')
  A.eq(p.data.unshot, 0, '待拍摄 0')
  A.eq(p.data.recent.length, 0, '最近收样为空')
  A.eq(p.data.loaded, true, '仍标记已加载（空状态文案才会出现）')
})

/* ============================ B 收样入库 ============================ */
test('B-01', '扫新条码：弹层自动打开、收样时间自动记录、未配库时给出提示', async function () {
  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'in' })
  H.tap(p, 'onScanCode', {}, { result: '6902538005141' })
  await H.settle()
  A.ok(p.data.draft, '应弹出识别确认层')
  A.eq(p.data.draft.barcode, '6902538005141', '条码写进弹层')
  A.eq(p.data.draft.looking, false, '未配库不应一直转圈')
  A.eq(p.data.draft.lookOff, true, '未配库要给「去设置」入口')
  A.eq(p.data.draft.cat, '其他', '没认出名字先落「其他」')
  A.ok(p.data.draft.timeText, '收样时间要显示')
  A.eq(p.data.draft.hasPhoto, false, '没图时显示品类图标')
  A.eq(s.store.query({ status: 'all' }).length, 6, '此时还没入库')
})

test('B-02', '手填商品名：按名字自动猜品类', async function () {
  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'in' })
  H.tap(p, 'onScanCode', {}, { result: '6902538005141' })
  await H.settle()
  H.input(p, 'onNameInput', '婴儿山茶油面霜 50g')
  A.eq(p.data.draft.cat, '母婴宠物', '「婴儿」应猜成母婴宠物')
  H.input(p, 'onNameInput', '氨基酸净澈洗发水')
  A.eq(p.data.draft.cat, '个护家清', '「洗发」应猜成个护家清')
})

test('B-03', '手动点过品类后，再改名字不能被猜的覆盖', async function () {
  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'in' })
  H.tap(p, 'onScanCode', {}, { result: '6902538005141' })
  await H.settle()
  H.tap(p, 'pickCat', { cat: '美妆' })
  H.input(p, 'onNameInput', '婴儿面霜')
  A.eq(p.data.draft.cat, '美妆', '用户手选的品类应保留')
})

test('B-04', '确认入库：记录落库、收样时间取扫码那一刻、弹层收起', async function () {
  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'in' })
  H.tap(p, 'onScanCode', {}, { result: '6902538005141' })
  await H.settle()
  const scanAt = p.data.draft.scanAt
  H.input(p, 'onNameInput', '氨基酸净澈洗发水 500ml')
  H.input(p, 'onMerchantInput', '花漾日化旗舰店')
  H.tap(p, 'saveConfirm')
  const rec = s.store.find('6902538005141')
  A.ok(rec, '库里应有这条')
  A.eq(rec.name, '氨基酸净澈洗发水 500ml', '名称')
  A.eq(rec.merchant, '花漾日化旗舰店', '商家')
  A.eq(rec.status, 'unshot', '新入库默认未拍')
  A.eq(rec.first_scan_at, scanAt, '收样时间＝扫码时刻')
  A.eq(rec.scan_count, 1, '扫一次算一次')
  A.eq(p.data.sessionItems.length, 1, '本次已入库计数')
  A.eq(p.data.draft, null, '弹层收起')
  A.eq(s.store.settings().lastMerchant, '花漾日化旗舰店', '记住商家')
})

test('B-05', '同一批样品：下一件自动带出上次商家', async function () {
  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'in' })
  H.tap(p, 'onScanCode', {}, { result: '1111111111111' })
  await H.settle()
  H.input(p, 'onMerchantInput', '花漾日化旗舰店')
  H.tap(p, 'saveConfirm')
  H.tap(p, 'onScanCode', {}, { result: '2222222222222' })
  await H.settle()
  A.eq(p.data.draft.merchant, '花漾日化旗舰店', '新弹层应带出上次商家')
})

test('B-06', '商家留空不会把「上次商家」清掉', async function () {
  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'in' })
  H.tap(p, 'onScanCode', {}, { result: '1111111111111' })
  await H.settle()
  H.input(p, 'onMerchantInput', '花漾日化旗舰店')
  H.tap(p, 'saveConfirm')
  H.tap(p, 'onScanCode', {}, { result: '2222222222222' })
  await H.settle()
  H.input(p, 'onMerchantInput', '')
  H.tap(p, 'saveConfirm')
  A.eq(s.store.settings().lastMerchant, '花漾日化旗舰店', '空商家不该覆盖')
})

test('B-07', '重复扫同一件：不新建、只加次数、收样时间不变', async function () {
  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'in' })
  const before = s.store.find('6901234567890')
  p._lastAt = 0
  H.tap(p, 'onScanCode', {}, { result: '6901234567890' })
  await H.settle()
  const after = s.store.find('6901234567890')
  A.eq(s.store.query({ status: 'all' }).length, 6, '条数不变')
  A.eq(after.scan_count, 2, '被扫次数 +1')
  A.eq(after.first_scan_at, before.first_scan_at, '收样时间保持第一次')
  A.eq(p.data.draft, null, '不弹识别层')
  A.has(s.wx.__log.toast.join('|'), '已于', '要告诉用户这件收过了')
})

test('B-08', '同一码 3 秒内连扫两次：只处理一次（防连弹）', async function () {
  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'in' })
  H.tap(p, 'onScanCode', {}, { result: '6902538005141' })
  H.tap(p, 'onScanCode', {}, { result: '6902538005141' })
  await H.settle()
  const heavy = s.wx.__log.vibrate.filter(function (x) { return x === 'heavy' }).length
  A.eq(heavy, 1, '只应震动一次（第二个回调被忽略）')
})

test('B-09', '收样后「撤销上一件」：要确认才删，取消则不动', async function () {
  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'in' })
  H.tap(p, 'onScanCode', {}, { result: '6902538005141' })
  await H.settle()
  H.tap(p, 'saveConfirm')
  A.eq(p.data.sessionItems.length, 1, '先确认入库了')

  // purge 是硬删、回收站也找不回，所以先弹确认；点取消不该动数据
  s.wx.__answerModal([{ confirm: false }])
  H.tap(p, 'undoLast')
  await H.settle()
  A.ok(s.store.find('6902538005141'), '弹窗里选取消，记录还在')
  A.eq(p.data.sessionItems.length, 1, '取消后会话计数不变')

  s.wx.__answerModal([{ confirm: true }])
  H.tap(p, 'undoLast')
  await H.settle()
  A.eq(s.store.find('6902538005141'), null, '确认后记录应被撤销')
  A.eq(p.data.sessionItems.length, 0, '会话计数归零')
})

test('B-10', '【回传模式】点「撤销上一件」不应把已存在的商品彻底删掉', async function () {
  const s = H.boot()
  const target = s.store.find('6901234567890')
  const p = H.open('pages/scan/scan', { mode: 'back' })
  H.tap(p, 'onScanCode', {}, { result: '6901234567890' })
  await H.settle()
  A.eq(p.data.sessionItems.length, 1, '一件已回传')
  H.tap(p, 'closeResult')
  H.tap(p, 'undoLast')
  A.ok(s.store.get(target.id), '用户只想撤销回传（改回未拍），不是删商品')
})

test('B-11', '条码带空格 / 全角：入库前要去干净', async function () {
  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'in' })
  H.tap(p, 'onScanCode', {}, { result: ' 690 2538 005141 \n' })
  await H.settle()
  A.eq(p.data.draft.barcode, '6902538005141', '空格和换行应清掉')
})

test('B-12', '手动输入条码时点了确定但没填：应给提示，不能静默', async function () {
  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'in' })
  s.wx.__answerModal([{ confirm: true, content: '   ' }])
  const before = s.wx.__log.toast.length
  H.tap(p, 'manualInput')
  await H.settle()
  A.ok(s.wx.__log.toast.length > before, '空条码应有「没填条码」类提示')
})

test('B-13', '配了条码库但查不到：给出「手填名字」的提示，不卡在转圈', async function () {
  const s = H.boot()
  const bc = Object.assign({}, s.store.settings().bc, { provider: 'custom', url: 'https://api.example.com/bc/{barcode}' })
  s.store.saveSettings({ bc: bc })
  s.wx.__route(/api\.example\.com/, {})
  const p = H.open('pages/scan/scan', { mode: 'in' })
  H.tap(p, 'onScanCode', {}, { result: '6902538005141' })
  await H.settle(80)
  A.eq(p.data.draft.looking, false, '不应一直转圈')
  A.has(p.data.draft.lookErr, '手动补', '要提示可以手动补名字')
})

test('B-14', '配了条码库且查到：自动带出名称，并按名字猜品类', async function () {
  const s = H.boot()
  const bc = Object.assign({}, s.store.settings().bc, { provider: 'custom', url: 'https://api.example.com/bc/{barcode}' })
  s.store.saveSettings({ bc: bc })
  s.wx.__route(/api\.example\.com/, { name: '氨基酸净澈洗发水 500ml', brand: '花漾' })
  const p = H.open('pages/scan/scan', { mode: 'in' })
  H.tap(p, 'onScanCode', {}, { result: '6902538005149' })
  await H.settle(80)
  A.eq(p.data.draft.name, '氨基酸净澈洗发水 500ml', '名称自动填')
  A.eq(p.data.draft.src, 'api', '数据来源标为接口')
  A.eq(p.data.draft.cat, '个护家清', '按名字猜品类')
  A.has(p.data.draft.subLine, '花漾', '副标题带品牌')
})

test('B-15', '条码接口报错：提示失败原因，不吞掉', async function () {
  const s = H.boot()
  const bc = Object.assign({}, s.store.settings().bc, { provider: 'custom', url: 'https://api.example.com/bc/{barcode}' })
  s.store.saveSettings({ bc: bc })
  s.wx.__route(/api\.example\.com/, { msg: 'boom' }, 500)
  const p = H.open('pages/scan/scan', { mode: 'in' })
  H.tap(p, 'onScanCode', {}, { result: '6902538005141' })
  await H.settle(80)
  A.eq(p.data.draft.looking, false, '不能一直转圈')
  A.has(p.data.draft.lookErr, '手动补', '仍要能继续手填')
})

test('B-16', '扫到二维码 / 链接：不该当成商品入库', async function () {
  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'in' })
  H.tap(p, 'onScanCode', {}, { result: 'https://u.wechat.com/ABCDEFG' })
  await H.settle()
  A.ok(!p.data.draft, '非商品条码应拦下并提示「不是商品条码」')
})

test('B-18', '扫错码：能「放弃这件」，不留记录，还能马上重扫同一个码', async function () {
  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'in' })
  H.tap(p, 'onScanCode', {}, { result: '6902538005141' })
  await H.settle()
  A.ok(p.data.draft, '先弹出确认层')
  const before = s.store.counts().all

  H.tap(p, 'dropDraft')
  A.eq(p.data.draft, null, '放弃后弹层收起')
  A.eq(s.store.counts().all, before, '库里不多东西')
  A.eq(p.data.sessionItems.length, 0, '本次计数不变')

  // 放弃时要把去抖放开，否则同一个码 3 秒内再扫会被当成重复回调吃掉
  H.tap(p, 'onScanCode', {}, { result: '6902538005141' })
  await H.settle()
  A.ok(p.data.draft, '同一个码能立刻重扫')
})

test('B-19', '全角数字条码：要认出来，不能当「不是商品条码」拦掉', async function () {
  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'in' })
  // 中文输入法手动输入常出全角数字
  H.tap(p, 'onScanCode', {}, { result: '６９０２５３８００５１４１' })
  await H.settle()
  A.ok(p.data.draft, '全角 13 位应该正常进确认层')
  A.eq(p.data.draft.barcode, '6902538005141', '存进去要转成半角')
})

test('B-17', '连收两件后看结果：最后扫的排在最上面', async function () {  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'in' })
  H.tap(p, 'onScanCode', {}, { result: '1111111111111' })
  await H.settle()
  H.tap(p, 'saveConfirm')
  H.tap(p, 'onScanCode', {}, { result: '2222222222222' })
  await H.settle()
  H.tap(p, 'finishFromSheet')
  await H.settle(500)
  A.eq(p.data.sessionItems.length, 2, '两件都入库')
  const r = H.open('pages/result/result')
  A.eq(r.data.list.length, 2, '结果页显示 2 件')
  A.eq(r.data.list[0].barcode, '2222222222222', '最后扫的在最上面')
})

/* ============================ C 扫码回传 ============================ */
test('C-01', '回传：扫已收样未拍的商品 → 变已拍摄，写入拍摄时间', async function () {
  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'back' })
  H.tap(p, 'onScanCode', {}, { result: '6901234567890' })
  await H.settle()
  const rec = s.store.find('6901234567890')
  A.eq(rec.status, 'shot', '状态变已拍摄')
  A.ok(rec.shot_at > 0, '拍摄时间已写入')
  A.eq(p.data.result.already, false, '首次回传不算重复')
  A.eq(p.data.sessionItems.length, 1, '本次已回传 1 件')
  A.ok(p.data.result.shotFriendly, '弹层显示拍摄时间')
})

test('C-02', '重复回传：提示「这件已经拍过了」，不刷拍摄时间', async function () {
  const s = H.boot()
  const target = s.store.find('6903456789012') // 示例里已拍
  const shotAt = target.shot_at
  const p = H.open('pages/scan/scan', { mode: 'back' })
  H.tap(p, 'onScanCode', {}, { result: '6903456789012' })
  await H.settle()
  A.eq(p.data.result.already, true, '应标记为重复')
  A.eq(s.store.get(target.id).shot_at, shotAt, '拍摄时间不能被覆盖')
})

test('C-03', '回传时扫到库里没有的：提示先收样，给「立即收样」出口', async function () {
  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'back' })
  H.tap(p, 'onScanCode', {}, { result: '9999999999999' })
  await H.settle()
  A.eq(p.data.missing, '9999999999999', '应记下这个条码')
  H.tap(p, 'collectNow')
  await H.settle()
  A.eq(p.data.draft.barcode, '9999999999999', '转到收样弹层')
  A.eq(p.data.missing, '', '缺件提示收起')
})

test('C-04', '回传「撤销标记」：状态改回未拍，拍摄时间清空', async function () {
  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'back' })
  H.tap(p, 'onScanCode', {}, { result: '6901234567890' })
  await H.settle()
  H.tap(p, 'undoMark')
  await H.settle()
  const rec = s.store.find('6901234567890')
  A.eq(rec.status, 'unshot', '状态回未拍')
  A.eq(rec.shot_at, 0, '拍摄时间清空')
  A.eq(p.data.sessionItems.length, 0, '会话里也移除')
})

/* ============================ D 商品库 ============================ */
test('D-01', '进商品库：默认落在待拍摄，列表与计数一致', function () {
  const s = H.boot()
  const p = H.open('pages/library/library')
  A.eq(p.data.status, 'unshot', '默认待拍摄')
  A.eq(p.data.list.length, 4, '待拍 4 件')
  p.data.list.forEach(function (x) { A.eq(x.status, 'unshot', '列表里不能混已拍') })
  A.eq(p.data.counts.all, 6, '总数')
})

test('D-02', '点状态徽标直接切状态：行从待拍列表消失、计数同步', function () {
  const s = H.boot()
  const p = H.open('pages/library/library')
  const id = p.data.list[0].id
  H.tap(p, 'toggleStatus', { id: id })
  A.eq(s.store.get(id).status, 'shot', '状态已切')
  A.eq(p.data.list.filter(function (x) { return x.id === id }).length, 0, '待拍列表里应移除')
  A.eq(p.data.counts.shot, 3, '已拍计数 +1')
})

test('D-03', '搜索商品名', function () {
  const s = H.boot()
  const p = H.open('pages/library/library')
  H.tap(p, 'pickStatus', { status: 'all' })
  H.input(p, 'onSearch', '洗发')
  A.eq(p.data.list.length, 1, '应只命中洗发水')
  A.has(p.data.list[0].nameText, '洗发', '命中的是对的')
})

test('D-04', '搜索条码', function () {
  const s = H.boot()
  const p = H.open('pages/library/library')
  H.tap(p, 'pickStatus', { status: 'all' })
  H.input(p, 'onSearch', '6903456789012')
  A.eq(p.data.list.length, 1, '按条码应命中 1 条')
})

test('D-05', '搜索寄样商家', function () {
  const s = H.boot()
  const p = H.open('pages/library/library')
  H.tap(p, 'pickStatus', { status: 'all' })
  H.input(p, 'onSearch', '小熊母婴')
  A.eq(p.data.list.length, 2, '同一商家 2 件都应出来')
})

test('D-06', '搜不到：列表为空（由页面空状态兜底）', function () {
  const s = H.boot()
  const p = H.open('pages/library/library')
  H.input(p, 'onSearch', 'zzz不存在')
  A.eq(p.data.list.length, 0, '空结果')
})

test('D-07', '按类目筛选 + 清空搜索', function () {
  const s = H.boot()
  const p = H.open('pages/library/library')
  H.tap(p, 'pickStatus', { status: 'all' })
  H.tap(p, 'pickCat', { cat: '母婴宠物' })
  A.eq(p.data.list.length, 2, '母婴宠物 2 件')
  p.data.list.forEach(function (x) { A.eq(x.cat_l1, '母婴宠物', '类目要对') })
  H.input(p, 'onSearch', '洗发')
  A.eq(p.data.list.length, 0, '类目 + 关键词应同时生效')
  H.tap(p, 'clearSearch')
  A.eq(p.data.keyword, '', '清空关键词')
  A.eq(p.data.list.length, 2, '回到类目全量')
})

test('D-08', '搜索不区分大小写', function () {
  const s = H.boot()
  s.store.create({ barcode: '8888888888888', name: 'CC Cream 素颜霜', cat_l1: '美妆' })
  const p = H.open('pages/library/library')
  H.tap(p, 'pickStatus', { status: 'all' })
  H.input(p, 'onSearch', 'cc cream')
  A.eq(p.data.list.length, 1, '英文名应命中')
})

test('D-09', '当前类目被清空后，筛选自动回落到「全部」', function () {
  const s = H.boot()
  const p = H.open('pages/library/library')
  H.tap(p, 'pickStatus', { status: 'all' })
  H.tap(p, 'pickCat', { cat: '美妆' })
  A.eq(p.data.cat, '美妆', '先选上')
  const target = s.store.query({ status: 'all', cat: '美妆' })[0]
  s.store.remove(target.id)
  H.tap(p, 'pickStatus', { status: 'unshot' })
  A.eq(p.data.cat, 'all', '该类目已无商品，应回落「全部」')
})

/* ============================ E 详情 / 编辑 / 回收站 ============================ */
test('E-01', '详情页：时间轴、商家、规格都对得上', function () {
  const s = H.boot()
  const rec = s.store.find('6903456789012')
  const p = H.open('pages/detail/detail', { id: rec.id })
  A.eq(p.data.item.nameText, rec.name, '名称')
  A.ok(p.data.item.fullScan, '显示收样时间')
  A.ok(p.data.item.fullShot, '已拍的要显示拍摄时间')
  A.eq(p.data.item.merchantText, rec.merchant, '商家')
})

test('E-02', '详情页开关切状态，双向可改', function () {
  const s = H.boot()
  const rec = s.store.find('6901234567890')
  const p = H.open('pages/detail/detail', { id: rec.id })
  H.tap(p, 'toggleFromBar')
  A.eq(s.store.get(rec.id).status, 'shot', '改成已拍')
  A.ok(s.store.get(rec.id).shot_at > 0, '写拍摄时间')
  H.tap(p, 'toggleFromBar')
  A.eq(s.store.get(rec.id).status, 'unshot', '改回未拍')
})

test('E-03', '删除 → 回收站 → 恢复，全链路能回来', async function () {
  const s = H.boot()
  const rec = s.store.find('6901234567890')
  const p = H.open('pages/detail/detail', { id: rec.id })
  s.wx.__answerModal([{ confirm: true }])
  H.tap(p, 'removeItem')
  await H.settle(500)
  A.eq(s.store.find('6901234567890'), null, '商品库不再出现')
  A.eq(s.store.trash().length, 1, '回收站里有 1 件')
  A.ok(s.store.get(rec.id), '还没彻底删，能找回')
  const t = H.open('pages/trash/trash')
  A.eq(t.data.list.length, 1, '回收站列表')
  H.tap(t, 'restore', { id: rec.id })
  A.ok(s.store.find('6901234567890'), '恢复后回到商品库')
  A.eq(s.store.trash().length, 0, '回收站清空')
})

test('E-04', '回收站彻底删除：找不回来了', async function () {
  const s = H.boot()
  const rec = s.store.find('6901234567890')
  s.store.remove(rec.id)
  const t = H.open('pages/trash/trash')
  s.wx.__answerModal([{ confirm: true }])
  H.tap(t, 'purge', { id: rec.id })
  await H.settle()
  A.eq(s.store.get(rec.id), null, '记录已销毁')
  A.eq(t.data.list.length, 0, '列表刷新')
})

test('E-05', '编辑页：名称留空不让保存', async function () {
  const s = H.boot()
  const rec = s.store.find('6901234567890')
  const p = H.open('pages/edit/edit', { id: rec.id })
  H.input(p, 'onInput', '   ', { f: 'name' })
  H.tap(p, 'save')
  await H.settle()
  A.has(s.wx.__log.toast.join('|'), '商品名称', '应提示填名称')
  A.eq(s.store.get(rec.id).name, rec.name, '原名称不能被清空')
  A.eq(s.wx.__log.nav.filter(function (x) { return x.type === 'navigateBack' }).length, 0, '不能退出')
})

test('E-06', '编辑页：改商家 / 备注 / 品类后保存生效', async function () {
  const s = H.boot()
  const rec = s.store.find('6901234567890')
  const p = H.open('pages/edit/edit', { id: rec.id })
  H.input(p, 'onInput', '花漾日化旗舰店', { f: 'merchant' })
  H.input(p, 'onInput', '拍前先洗一遍', { f: 'note' })
  H.tap(p, 'pickL2', { cat: '' })
  H.tap(p, 'save')
  await H.settle(500)
  const after = s.store.get(rec.id)
  A.eq(after.merchant, '花漾日化旗舰店', '商家已存')
  A.eq(after.note, '拍前先洗一遍', '备注已存')
  A.ok(s.wx.__log.nav.some(function (x) { return x.type === 'navigateBack' }), '保存后自动返回')
})

test('E-07', '编辑页有改动时返回：先确认，点「取消」就不走', async function () {
  const s = H.boot()
  const rec = s.store.find('6901234567890')
  const p = H.open('pages/edit/edit', { id: rec.id })
  H.input(p, 'onInput', '改了一半', { f: 'brand' })
  s.wx.__answerModal([{ confirm: false, cancel: true }])
  H.tap(p, 'goBack')
  await H.settle()
  A.ok(s.wx.__log.modal.some(function (x) { return x.title === '放弃修改？' }), '要弹出确认')
  A.eq(s.wx.__log.nav.filter(function (x) { return x.type === 'navigateBack' }).length, 0, '取消后留在页面')
})

test('E-08', '打开不存在的商品：提示后自动返回', async function () {
  const s = H.boot()
  const p = H.open('pages/edit/edit', { id: 'not_exist' })
  await H.settle(600)
  A.has(s.wx.__log.toast.join('|'), '商品不存在', '要提示')
  A.ok(s.wx.__log.nav.some(function (x) { return x.type === 'navigateBack' }), '要退回上一页')
})

test('E-09', '详情更多菜单：复制条码', async function () {
  const s = H.boot()
  const rec = s.store.find('6901234567890')
  const p = H.open('pages/detail/detail', { id: rec.id })
  s.wx.__answerAction([1])
  H.tap(p, 'openMore')
  await H.settle()
  A.eq(s.wx.__log.clipboard[0], '6901234567890', '剪贴板应是条码')
})

test('E-10', '详情补拍 / 换图：存成本地路径，标记为手动图', async function () {
  const s = H.boot()
  const rec = s.store.find('6901234567890')
  const p = H.open('pages/detail/detail', { id: rec.id })
  s.wx.__chooseMedia = 'wxfile://tmp/a.jpg'
  const s2 = H.boot({ mediaPath: 'wxfile://tmp/a.jpg' })
  const rec2 = s2.store.find('6901234567890')
  const p2 = H.open('pages/detail/detail', { id: rec2.id })
  s2.wx.__answerAction([0])
  H.tap(p2, 'openMore')
  await H.settle(80)
  const after = s2.store.get(rec2.id)
  A.ok(after.image_url, '图片路径已写入')
  A.eq(after.image_source, 'manual', '来源标为手动')
  A.eq(p2.data.item.hasPhoto, true, '详情页立刻能显示')
})

/* ============================ F 我的 / 统计 / 导出 ============================ */
function seedFixed(s) {
  const T = s.T
  const w = T.periodOf('week', Date.now())
  s.store.clearAll()
  const a = s.store.create({ barcode: '7000000000001', name: '本周收的 A', cat_l1: '美妆', first_scan_at: w.start + 3600000 })
  s.store.create({ barcode: '7000000000002', name: '本周收的 B 已拍', cat_l1: '美妆', first_scan_at: w.start + 7200000 })
  s.store.setStatus(s.store.find('7000000000002').id, 'shot')
  s.store.create({ barcode: '7000000000003', name: '上周收的 C', cat_l1: '食品饮料', first_scan_at: w.start - 7 * 86400000 })
  return { week: w }
}

test('F-01', '我的：本周收样 / 已拍 / 还没拍 三个数字算得对', function () {
  const s = H.boot()
  const f = seedFixed(s)
  const p = H.open('pages/mine/mine')
  A.eq(p.data.period, 'week', '默认看本周')
  A.eq(p.data.rangeCurrent, true, '默认落在当前周')
  A.eq(p.data.per.inCount, 2, '本周收了 2 件')
  A.eq(p.data.per.shotCount, 1, '本周拍了 1 件')
  A.eq(p.data.per.leftCount, 1, '本周收的还有 1 件没拍')
  A.has(p.data.rangeLabel, '-', '区间要显示起止')
})

test('F-02', '往上翻一周：数据换成那一周，标签跟着变', function () {
  const s = H.boot()
  const f = seedFixed(s)
  const p = H.open('pages/mine/mine')
  const label = p.data.rangeLabel
  H.tap(p, 'shiftRange', { delta: -1 })
  A.ok(p.data.rangeLabel !== label, '标签要变')
  A.eq(p.data.per.inCount, 1, '上周收了 1 件')
  A.eq(p.data.per.leftCount, 1, '上周那件还没拍')
  A.eq(p.data.rangeCurrent, false, '不再标「当前」')
})

test('F-03', '已是最新一期时点「下一期」：给提示，不越界', function () {
  const s = H.boot()
  seedFixed(s)
  const p = H.open('pages/mine/mine')
  A.eq(p.data.canNext, false, '当前周不该允许往后翻')
  const label = p.data.rangeLabel
  H.tap(p, 'shiftRange', { delta: 1 })
  A.eq(p.data.rangeLabel, label, '标签不动')
  A.has(s.wx.__log.toast.join('|'), '最新一期', '要告诉用户到顶了')
})

test('F-04', '周 → 月：不跳回今天，保留当前看的时间点', function () {
  const s = H.boot()
  seedFixed(s)
  const p = H.open('pages/mine/mine')
  const anchor = p.data.anchor
  H.tap(p, 'pickPeriod', { k: 'month' })
  A.eq(p.data.period, 'month', '切到月')
  A.eq(p.data.anchor, anchor, '锚点保持不变')
  A.ok(p.data.rangeLabel.indexOf('年') >= 0, '月份标签带年份')
})

test('F-05', '日期选择器挑一个过去的时间点：区间跟着走', function () {
  const s = H.boot()
  seedFixed(s)
  const p = H.open('pages/mine/mine')
  H.tap(p, 'onPickDate', {}, { value: '2026-03-04' })
  A.eq(p.data.anchor, new Date(2026, 2, 4).getTime(), '锚点＝选中的那天')
  A.has(p.data.rangeLabel, '03-0', '落在那周')
})

test('F-06', '翻走之后点「回到今天」：立刻回到本期', function () {
  const s = H.boot()
  seedFixed(s)
  const p = H.open('pages/mine/mine')
  H.tap(p, 'shiftRange', { delta: -1 })
  A.eq(p.data.rangeCurrent, false, '先翻走')
  H.tap(p, 'backToday')
  A.eq(p.data.rangeCurrent, true, '回到当前')
})

test('F-07', '改称呼：首页和我的同步，空名不生效', async function () {
  const s = H.boot()
  const p = H.open('pages/mine/mine')
  s.wx.__answerModal([{ confirm: true, content: '阿May' }])
  H.tap(p, 'editNick')
  A.eq(p.data.nickname, '阿May', '我的页改名')
  A.eq(p.data.initial, '阿', '头像首字跟着变')
  const home = H.open('pages/home/home')
  A.eq(home.data.name, '阿May', '首页同步')
  s.wx.__answerModal([{ confirm: true, content: '   ' }])
  H.tap(p, 'editNick')
  A.eq(s.store.settings().nickname, '阿May', '空名不覆盖')
})

test('F-08', '导出 CSV：表头 13 列、行数与库一致、带 BOM 防乱码', function () {
  const s = H.boot()
  const p = H.open('pages/mine/mine')
  H.tap(p, 'exportCsv')
  const keys = Object.keys(s.wx.__log.files).filter(function (k) { return /\.csv$/.test(k) })
  A.eq(keys.length, 1, '应生成一个 csv')
  const body = s.wx.__log.files[keys[0]]
  A.eq(body.charCodeAt(0), 0xfeff, '首字符是 BOM')
  const lines = body.replace(/^\ufeff/, '').split('\r\n')
  const cols = lines[0].split('","')
  A.eq(cols.length, 13, '表头 13 列')
  A.eq(lines.length, 1 + s.store.counts().all, '行数＝商品数 + 表头')
  A.has(lines[0], '条码', '有「条码」列')
  A.has(lines[0], '收样时间', '有「收样时间」列')
  A.has(lines[0], '云图ID', '有「云图ID」列（换微信时靠它取图）')
})

test('F-09', '导出时空库：给提示，不生成空文件', function () {
  const s = H.boot()
  s.store.clearAll()
  const p = H.open('pages/mine/mine')
  H.tap(p, 'exportCsv')
  A.has(s.wx.__log.toast.join('|'), '没有商品', '要提示没东西可导')
  A.eq(Object.keys(s.wx.__log.files).length, 0, '不应生成文件')
})

test('F-10', '清空示例数据：只删示例，自己扫的一件不动', async function () {
  const s = H.boot()
  s.store.create({ barcode: '7777777777777', name: '我自己扫的', cat_l1: '美妆' })
  const p = H.open('pages/mine/mine')
  A.eq(p.data.demoCount, 6, '示例 6 件')
  s.wx.__answerModal([{ confirm: true }])
  H.tap(p, 'clearDemo')
  await H.settle()
  A.eq(s.store.query({ status: 'all' }).length, 1, '只剩用户自己那件')
  A.ok(s.store.find('7777777777777'), '用户数据必须保住')
  A.eq(p.data.demoCount, 0, '示例计数归零')
})

/* ============================ G 品类 ============================ */
test('G-01', '选类目：点选 + 确定，把结果带回上一页', function () {
  const s = H.boot()
  const p = H.open('pages/category/category', { mode: 'select' })
  H.tap(p, 'pick', { cat: '美妆' })
  A.eq(p.data.selected, '美妆', '选中态')
  H.tap(p, 'confirm')
  A.eq(p.__events[0].name, 'picked', '要发 picked 事件')
  A.eq(p.__events[0].payload, '美妆', '带回类目')
  A.ok(s.wx.__log.nav.some(function (x) { return x.type === 'navigateBack' }), '选完自动返回')
})

test('G-02', '没选就点确定：不允许直接返回', function () {
  const s = H.boot()
  const p = H.open('pages/category/category', { mode: 'select' })
  H.tap(p, 'confirm')
  A.has(s.wx.__log.toast.join('|'), '先选', '要提示先选')
  A.eq(s.wx.__log.nav.filter(function (x) { return x.type === 'navigateBack' }).length, 0, '不能返回')
})

test('G-03', '搜卡片上看到的词也能带出大类（卡片副标题写着「洗护 家清」）', function () {
  const s = H.boot()
  const p = H.open('pages/category/category', { mode: 'select' })
  H.input(p, 'onSearch', '洗护')
  A.ok(p.data.list.some(function (x) { return x.l1 === '个护家清' }), '卡片副标题显示「洗护」，搜它却搜不到（只匹配了 l1 和 l2）')
})

test('G-04', '新增自定义大类：加得进去，重名加不进去', async function () {
  const s = H.boot()
  const p = H.open('pages/category/category', { mode: 'manage' })
  s.wx.__answerModal([{ confirm: true, content: '非遗手作' }])
  H.tap(p, 'addCat')
  await H.settle()
  A.ok(s.store.settings().customCats.indexOf('非遗手作') >= 0, '已写入设置')
  A.ok(p.data.list.some(function (x) { return x.l1 === '非遗手作' }), '列表里出现')
  s.wx.__answerModal([{ confirm: true, content: '非遗手作' }])
  H.tap(p, 'addCat')
  await H.settle()
  A.has(s.wx.__log.toast.join('|'), '已经有了', '重名要拦')
  A.eq(s.store.settings().customCats.filter(function (x) { return x === '非遗手作' }).length, 1, '不重复写')
})

test('G-05', '管理模式点类目：只看件数，不进选择流程', function () {
  const s = H.boot()
  const p = H.open('pages/category/category', { mode: 'manage' })
  H.tap(p, 'pick', { cat: '母婴宠物' })
  A.has(s.wx.__log.toast.join('|'), '2 件', '要报件数')
  A.eq(p.data.selected, '', '不进入选中态')
})

test('G-06', '删掉自定义大类：类下商品自动落到「其他」', async function () {
  const s = H.boot()
  s.store.saveSettings({ customCats: ['非遗手作'] })
  const rec = s.store.create({ barcode: '6666666666666', name: '竹编小筐', cat_l1: '非遗手作' })
  const p = H.open('pages/category/category', { mode: 'manage' })
  s.wx.__answerModal([{ confirm: true }])
  s.wx.__answerAction([1])
  H.tap(p, 'onLongPress', { cat: '非遗手作' })
  await H.settle()
  A.eq(s.store.settings().customCats.indexOf('非遗手作'), -1, '类目已删')
  A.eq(s.store.get(rec.item.id).cat_l1, '其他', '商品落到其他')
})

test('G-07', '长按内置大类：提示不能改', async function () {
  const s = H.boot()
  const p = H.open('pages/category/category', { mode: 'manage' })
  H.tap(p, 'onLongPress', { cat: '美妆' })
  A.has(s.wx.__log.toast.join('|'), '不能改', '要说明内置类目不可改')
})

/* ============================ H 边界与数据安全 ============================ */
test('H-01', '存储写满：不能一边提示「已入库」一边把数据丢了', async function () {
  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'in' })
  s.wx.__failWrites = true
  H.tap(p, 'onScanCode', {}, { result: '6902538005141' })
  await H.settle()
  H.tap(p, 'saveConfirm')
  await H.settle()
  const saved = !!s.store.find('6902538005141')
  const saidOk = s.wx.__log.toast.some(function (x) { return x === '已入库' })
  A.ok(!(saidOk && !saved), '存储失败时不能报「已入库」还说本次已入库')
})

test('H-02', '超长商品名：JS 层也要有上限兜底', async function () {
  const s = H.boot()
  const p = H.open('pages/scan/scan', { mode: 'in' })
  H.tap(p, 'onScanCode', {}, { result: '6902538005141' })
  await H.settle()
  H.input(p, 'onNameInput', new Array(121).join('长'))
  A.ok(p.data.draft.name.length <= 40, 'JS 层应截到 40 字以内（当前只有 input 的 maxlength）')
})

test('H-03', '条码和收样时间是禁区：update 改不动', function () {
  const s = H.boot()
  const rec = s.store.find('6901234567890')
  s.store.update(rec.id, { barcode: '0000000000000', first_scan_at: 1, name: '新名字' })
  const after = s.store.get(rec.id)
  A.eq(after.barcode, '6901234567890', '条码不可改')
  A.eq(after.first_scan_at, rec.first_scan_at, '收样时间不可改')
  A.eq(after.name, '新名字', '其它字段正常改')
})

test('H-04', '云恢复合并：同条码不翻倍，同 id 取更新的', function () {
  const s = H.boot()
  const local = s.store.find('6901234567890')
  const r1 = s.store.merge({
    products: [
      { id: 'other-id', barcode: '6901234567890', name: '云端重复件', status: 'unshot', deleted: false, updated_at: Date.now() + 1000 },
      { id: local.id, barcode: '6901234567890', name: '云端更新过的名字', status: 'shot', deleted: false, updated_at: Date.now() + 5000 }
    ],
    settings: {}
  })
  A.eq(r1.added, 0, '同条码不新增')
  A.eq(s.store.get(local.id).name, '云端更新过的名字', '同 id 取更新的')
  A.eq(s.store.query({ status: 'all' }).length, 6, '总数没翻倍')
})

test('H-05', '合并后能撤销，回到合并前', function () {
  const s = H.boot()
  s.store.merge({ products: [{ id: 'x1', barcode: '123', name: '新来的', updated_at: Date.now() }], settings: {} })
  A.eq(s.store.query({ status: 'all' }).length, 7, '合并进来了')
  const n = s.store.undoMerge()
  A.eq(n, 6, '快照条数')
  A.eq(s.store.query({ status: 'all' }).length, 6, '还原成功')
})

test('H-06', '跨年那一周：标签两边都带年份', function () {
  const T = require(path.join(ROOT, 'utils', 'time.js'))
  const p = T.periodOf('week', new Date(2026, 11, 31).getTime())
  A.has(p.label, '2026-12-28', '起点带年份')
  A.has(p.label, '2027-01-03', '终点跨年也要带年份')
})

test('H-07', '空条码重复入库：不该出现两条同样的「待补录商品」', function () {
  const s = H.boot()
  s.store.create({ name: '', cat_l1: '其他' })
  s.store.create({ name: '', cat_l1: '其他' })
  const empties = s.store.query({ status: 'all' }).filter(function (x) { return !x.barcode })
  A.ok(empties.length <= 1, '没条码的重复件应合并或拦住，实际 ' + empties.length + ' 条')
})

/* ============================ I 条码识别设置 ============================ */
test('I-01', '没选数据来源就点「测一条」：提示先选', async function () {
  const s = H.boot()
  const p = H.open('pages/bcset/bcset')
  H.tap(p, 'runTest')
  await H.settle()
  A.has(s.wx.__log.toast.join('|'), '先选一家', '要拦住')
})

test('I-02', '阿里云市场缺 APPCODE：点「测一条」提示补必填', async function () {
  const s = H.boot()
  const p = H.open('pages/bcset/bcset')
  H.tap(p, 'pickProvider', { k: 'market' })
  H.input(p, 'onMarketUrl', 'https://x.market.alicloudapi.com/bc')
  H.tap(p, 'runTest')
  await H.settle()
  A.has(s.wx.__log.toast.join('|'), 'APPCODE', '要指出缺哪项')
  A.eq(p.data.testing, false, '不能卡在测试中')
})

test('I-03', '配置正确且接口有返回：当场给出「通了」+ 商品名', async function () {
  const s = H.boot()
  s.wx.__route(/market\.alicloudapi\.com/, { name: '测试商品 洗衣液', brand: '净白' })
  const p = H.open('pages/bcset/bcset')
  H.tap(p, 'pickProvider', { k: 'market' })
  H.input(p, 'onMarketUrl', 'https://x.market.alicloudapi.com/bc')
  H.input(p, 'onAppCode', 'abc123')
  H.tap(p, 'runTest')
  await H.settle(80)
  A.has(p.data.testMsg, '通了', '要告诉用户通了')
  A.eq(p.data.testRes.name, '测试商品 洗衣液', '显示出商品名')
  A.eq(p.data.testing, false, '测试结束')
})

test('I-04', '接口通了但查不到这条码：区分「配置错」和「库里没有」', async function () {
  const s = H.boot()
  s.wx.__route(/market\.alicloudapi\.com/, { code: 404, msg: 'no data' })
  const p = H.open('pages/bcset/bcset')
  H.tap(p, 'pickProvider', { k: 'market' })
  H.input(p, 'onMarketUrl', 'https://x.market.alicloudapi.com/bc')
  H.input(p, 'onAppCode', 'abc123')
  H.tap(p, 'runTest')
  await H.settle(80)
  A.has(p.data.testMsg, '查不到', '要说清楚是库里没有，不是配置错')
})

test('I-05', '保存配置：落库、识别开关生效、自动返回', async function () {
  const s = H.boot()
  const p = H.open('pages/bcset/bcset')
  H.tap(p, 'pickProvider', { k: 'market' })
  H.input(p, 'onMarketUrl', 'https://x.market.alicloudapi.com/bc')
  H.input(p, 'onAppCode', 'abc123')
  H.tap(p, 'save')
  await H.settle(600)
  A.eq(s.store.settings().bc.provider, 'market', '通道已存')
  A.eq(s.barcode.configured(), true, '识别已生效')
  A.ok(s.wx.__log.nav.some(function (x) { return x.type === 'navigateBack' }), '保存后返回')
})

test('I-06', '换数据来源时，已填的地址不会被清空', function () {
  const s = H.boot()
  const p = H.open('pages/bcset/bcset')
  H.input(p, 'onMarketUrl', 'https://x.market.alicloudapi.com/bc')
  H.input(p, 'onAppCode', 'abc123')
  H.tap(p, 'pickProvider', { k: 'jisu' })
  A.eq(p.data.marketUrl, 'https://x.market.alicloudapi.com/bc', '换通道不该清掉已填内容')
})

test('I-07', '设置页「当前 AppID」应显示真实小程序 AppID', function () {
  const s = H.boot()
  const p = H.open('pages/bcset/bcset')
  A.eq(p.data.appId, 'wx0000000000000000', 'onLoad 里 appId 被 bc.appId 覆盖了，诊断时会显示「未知」')
})

/* ============================ J 云备份（没开通时） ============================ */
test('J-01', '没开通云开发就点「备份到云端」：给人话弹窗，不静默失败', async function () {
  const s = H.boot()
  const p = H.open('pages/mine/mine')
  s.wx.__answerModal([{ confirm: true }])
  H.tap(p, 'doBackup')
  await H.settle(120)
  const box = s.wx.__log.modal.filter(function (x) { return x.title === '没成功' })[0]
  A.ok(box, '应弹窗告知失败')
  A.has(box.content, '云开发', '要说明是没开通云开发')
})

test('J-02', '恢复失败后按钮要能再点，不能一直卡在「恢复中」', async function () {
  const s = H.boot()
  const p = H.open('pages/mine/mine')
  s.wx.__answerModal([{ confirm: true }])
  H.tap(p, 'doRestore')
  await H.settle(150)
  A.eq(p.data.restoring, false, '失败后要复位')
})

/* ============================ S 静态检查 ============================ */
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8') }

test('S-01', 'app.json 里每个页面都有 js/json/wxml/wxss 四件套', function () {
  const app = JSON.parse(read('app.json'))
  app.pages.forEach(function (p) {
    ;['.js', '.json', '.wxml', '.wxss'].forEach(function (ext) {
      A.ok(fs.existsSync(path.join(ROOT, p + ext)), p + ext + ' 缺失')
    })
  })
})

test('S-02', 'tabBar 图标都在包里', function () {
  const app = JSON.parse(read('app.json'))
  app.tabBar.list.forEach(function (t) {
    A.ok(fs.existsSync(path.join(ROOT, t.iconPath)), '缺图标 ' + t.iconPath)
    A.ok(fs.existsSync(path.join(ROOT, t.selectedIconPath)), '缺选中图标 ' + t.selectedIconPath)
  })
})

test('S-03', 'WXML 里绑定的事件处理函数都在 JS 里存在', function () {
  const app = JSON.parse(read('app.json'))
  const missing = []
  app.pages.forEach(function (route) {
    const wxml = read(route + '.wxml')
    const js = read(route + '.js')
    const re = /(?:bind|catch)[a-zA-Z]+="([A-Za-z0-9_]+)"/g
    let m
    while ((m = re.exec(wxml))) {
      const fn = m[1]
      const has = new RegExp('(^|[^A-Za-z0-9_])' + fn + '\\s*[:(]').test(js)
      if (!has) missing.push(route + ' → ' + fn)
    }
  })
  A.eq(missing.join(', '), '', '有绑定了但没实现的处理函数')
})

test('S-04', '所有跳转地址都在 app.json 注册过', function () {
  const app = JSON.parse(read('app.json'))
  const missing = []
  app.pages.forEach(function (route) {
    const js = read(route + '.js')
    const re = /url:\s*'(\/pages\/[^'?]+)/g
    let m
    while ((m = re.exec(js))) {
      const target = m[1].replace(/^\//, '')
      if (app.pages.indexOf(target) < 0 && missing.indexOf(target) < 0) missing.push(target)
    }
  })
  A.eq(missing.join(', '), '', '跳到了没注册的页面')
})

test('S-05', 'WXML 引用的图片资源都在包里', function () {
  const app = JSON.parse(read('app.json'))
  const missing = []
  app.pages.forEach(function (route) {
    const wxml = read(route + '.wxml')
    const re = /src="(\/assets\/[^"{}]+)"/g
    let m
    while ((m = re.exec(wxml))) {
      if (!fs.existsSync(path.join(ROOT, m[1].replace(/^\//, '')))) missing.push(route + ' → ' + m[1])
    }
  })
  A.eq(missing.join(', '), '', '引用了不存在的图片')
})

test('S-06', '云函数不依赖 npm 包（避免云端缺包）', function () {
  const pkg = JSON.parse(read('cloudfunctions/barcode/package.json'))
  A.eq(Object.keys(pkg.dependencies || {}).length, 0, '依赖必须为空')
})

test('S-07', '版本号文案一致（我的页脚 vs README）', function () {
  const readme = read('README.md')
  const footer = read('pages/mine/mine.wxml')
  const v = (readme.match(/带货小助手 · 微信小程序 (v[\d.]+)/) || [])[1] || ''
  A.ok(v, 'README 里找不到版本号')
  A.ok(footer.indexOf(v) >= 0, '我的页脚版本号与 README 不一致：页脚是 v1.2，README 是 ' + v)
})

test('S-08', '「扫码后自动继续」开关要有实际作用', function () {
  const files = []
  function walk(dir) {
    fs.readdirSync(path.join(ROOT, dir)).forEach(function (n) {
      const rel = dir + '/' + n
      if (fs.statSync(path.join(ROOT, rel)).isDirectory()) walk(rel)
      else if (/\.(js|wxml)$/.test(n)) files.push(rel)
    })
  }
  walk('pages')
  walk('utils')
  const users = files.filter(function (f) {
    if (f.indexOf('pages/mine/mine') === 0) return false
    if (f === 'utils/store.js') return false
    return /autoContinue/.test(read(f))
  })
  A.ok(users.length > 0, '开关只写不发：打开/关闭没有任何代码读取此设置')
})

test('S-09', '首页头图文案不承诺「今天」的口径', function () {
  const w = read('pages/home/home.wxml')
  // 那个数是全库未拍（含前几天剩的），写「今天还有」用户按字面理解就对不上账
  A.ok(w.indexOf('今天还有') < 0, '首页写「今天还有 N 件」，但 N 是全库未拍')
  A.ok(w.indexOf('件样品') >= 0, '应改成不含时间口径的说法')
})

test('S-10', '删除文案不承诺「7 天内可找回」', function () {
  const d = read('pages/detail/detail.js')
  // 回收站没有过期清理，翻多久都还在。文案只能比实际松，不能比实际严
  A.ok(d.indexOf('7 天内') < 0, '删了不会过期，别写「7 天内」')
  A.ok(d.indexOf('回收站') >= 0, '仍要告诉用户去哪找回')
})

test('S-11', '「我的」页三个统计数字要说清口径', function () {
  const w = read('pages/mine/mine.wxml')
  // 收样按 first_scan_at、已拍按 shot_at、没拍是"收样里还没拍的"，三个数不同批
  A.ok(w.indexOf('不是同一批货') >= 0, '收样 / 已拍 / 没拍 口径不同批，并列容易误读，要写一句说明')
})

/* ============================ 执行 ============================ */
;(async function main() {
  let pass = 0
  const failed = []
  let group = ''
  for (const c of CASES) {
    if (only && c.id.indexOf(only) !== 0) continue
    const g = c.id.slice(0, 1)
    if (g !== group) {
      group = g
      console.log('\n' + '━'.repeat(64))
    }
    try {
      await c.fn()
      pass++
      console.log('  ✅ ' + c.id + '  ' + c.title)
    } catch (e) {
      failed.push({ id: c.id, title: c.title, msg: e.message })
      console.log('  ❌ ' + c.id + '  ' + c.title)
      console.log('     └─ ' + e.message)
    }
  }
  console.log('\n' + '='.repeat(64))
  console.log('用例：' + (pass + failed.length) + '　通过 ' + pass + '　失败 ' + failed.length)
  if (failed.length) {
    console.log('\n失败清单：')
    failed.forEach(function (f) { console.log('  ' + f.id + ' ' + f.title + ' → ' + f.msg) })
  }
  if (NOTES.length) {
    console.log('\n观察记录：')
    NOTES.forEach(function (n) { console.log('  · ' + n) })
  }
  process.exit(failed.length ? 1 : 0)
})()
