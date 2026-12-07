/* 页面级测试台
   - 每个用例 boot() 一次：清空存储、重装 wx、跑 app.onLaunch（会铺示例数据）
   - open('pages/scan/scan') 拿到真实页面实例，直接调事件处理函数模拟用户操作
   用法见 run.js */
'use strict'

const path = require('path')
const { createWx, deepClone } = require('./mock_wx.js')

const ROOT = path.resolve(__dirname, '..', '..')
let wx = null
let app = null
let captured = null

function clearAppCache() {
  Object.keys(require.cache).forEach(function (k) {
    if (k.indexOf(ROOT) !== 0) return
    if (k.indexOf(path.join(ROOT, 'tools')) === 0) return
    delete require.cache[k]
  })
}

function setByPath(target, keyPath, value) {
  const parts = String(keyPath).split('.')
  let cur = target
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i]
    if (cur[p] === undefined || cur[p] === null) cur[p] = {}
    cur = cur[p]
  }
  cur[parts[parts.length - 1]] = value
}

function instantiate(cfg, route, query) {
  const inst = {}
  Object.keys(cfg).forEach(function (k) {
    if (k === 'data') return
    inst[k] = cfg[k]
  })
  inst.data = deepClone(cfg.data || {})
  inst.route = route
  inst.__query = query || {}
  inst.setData = function (patch, cb) {
    Object.keys(patch || {}).forEach(function (k) { setByPath(inst.data, k, patch[k]) })
    if (typeof cb === 'function') cb.call(inst)
  }
  inst.getOpenerEventChannel = function () {
    return { emit(name, payload) { (inst.__events || (inst.__events = [])).push({ name: name, payload: payload }) } }
  }
  return inst
}

/** 启动一个干净的"用户环境" */
function boot(opts) {
  clearAppCache()
  wx = createWx(opts)
  global.wx = wx
  global.Page = function (cfg) { captured = cfg }
  global.App = function (cfg) { app = cfg }

  require(path.join(ROOT, 'app.js'))
  const instance = Object.assign({}, app)
  instance.globalData = deepClone(app.globalData || {})
  global.getApp = function () { return instance }
  instance.onLaunch()
  app = instance

  return {
    app: instance,
    wx: wx,
    store: require(path.join(ROOT, 'utils', 'store.js')),
    cats: require(path.join(ROOT, 'utils', 'categories.js')),
    T: require(path.join(ROOT, 'utils', 'time.js')),
    view: require(path.join(ROOT, 'utils', 'view.js')),
    barcode: require(path.join(ROOT, 'utils', 'barcode.js'))
  }
}

/** 打开页面（等同 wx.navigateTo + onLoad + onShow） */
function open(route, query, opts) {
  const o = opts || {}
  captured = null
  const file = path.join(ROOT, route + '.js')
  delete require.cache[file]
  require(file)
  if (!captured) throw new Error('页面没有注册 Page()：' + route)
  const page = instantiate(captured, route, query)
  if (o.load !== false && page.onLoad) page.onLoad(query || {})
  if (o.show !== false && page.onShow) page.onShow()
  return page
}

/** 只准备页面实例，不自动跑生命周期 */
function prepare(route, query) {
  return open(route, query, { load: false, show: false })
}

function tap(page, method, dataset, detail) {
  if (typeof page[method] !== 'function') throw new Error('页面上没有这个方法：' + method)
  return page[method]({ currentTarget: { dataset: dataset || {} }, detail: detail || {}, target: { dataset: dataset || {} } })
}

function input(page, method, value, dataset) {
  return tap(page, method, dataset || {}, { value: value })
}

function sleep(ms) {
  return new Promise(function (r) { setTimeout(r, ms || 0) })
}

/** 等异步链路（Promise 微任务 + 定时器）走完 */
async function settle(ms) {
  await sleep(ms === undefined ? 40 : ms)
  await sleep(0)
}

module.exports = {
  boot: boot,
  open: open,
  prepare: prepare,
  tap: tap,
  input: input,
  settle: settle,
  sleep: sleep,
  ROOT: ROOT,
  getWx: function () { return wx },
  getAppInstance: function () { return app }
}
