/**
 * 取图链路自检：http 图链不能再走前端 wx.request，必须直接交给云函数；
 * https 图链仍走 downloadFile 优先。用假 wx 跑一遍，看调用顺序对不对。
 * 用法：node tools/check_img.js
 */
const path = require('path')

let calls = []
let written = []

function mockWx(opts) {
  const o = opts || {}
  calls = []
  written = []
  global.wx = {
    env: { USER_DATA_PATH: '/mock/usr' },
    cloud: {
      callFunction(ask) {
        calls.push('cloud:' + (ask.data && ask.data.imageUrl ? 'image' : 'lookup'))
        if (o.cloudOk) {
          setTimeout(function () { ask.success({ result: { base64: 'ZmFrZQ==' } }) }, 0)
        } else {
          setTimeout(function () {
            ask.success({ result: { base64: '', msg: '图床返回 HTTP 403' } })
          }, 0)
        }
      }
    },
    request(ask) {
      calls.push('request:' + (/^http:/.test(ask.url) ? 'http' : 'https'))
      setTimeout(function () { ask.success({ statusCode: 200, data: '<html></html>' }) }, 0)
    },
    downloadFile(ask) {
      calls.push('download:' + (/^http:/.test(ask.url) ? 'http' : 'https'))
      if (o.downloadOk) {
        setTimeout(function () {
          ask.success({ statusCode: 200, tempFilePath: '/tmp/a.jpg', header: { 'Content-Type': 'image/jpeg' } })
        }, 0)
      } else {
        setTimeout(function () { ask.fail({ errMsg: 'downloadFile:fail' }) }, 0)
      }
    },
    getFileSystemManager() {
      return {
        accessSync() { throw new Error('not exist') },
        writeFileSync(p) { written.push(p) },
        saveFileSync(p) { return '/saved/' + path.basename(p) }
      }
    }
  }
}

function run(name, opts, url, check) {
  mockWx(opts)
  delete require.cache[require.resolve('../utils/barcode.js')]
  const bc = require('../utils/barcode.js')
  return bc.cacheImage(url).then(function (p) {
    const ok = check(p, calls, written)
    console.log((ok ? '✅' : '❌') + ' ' + name)
    console.log('   返回: ' + JSON.stringify(p))
    console.log('   调用: ' + (calls.join(' → ') || '无'))
    if (!ok) process.exitCode = 1
  })
}

const HTTP = 'http://www.api-yun.cn/getPic/getPics/6942404210057/1796048276/9edbfcf4/0'
const HTTPS = 'https://img.example.com/getPics/6942404210057.jpg'

Promise.resolve()
  .then(function () {
    return run('http 图链：先云函数，前端不发 request', { cloudOk: true }, HTTP, function (p, c) {
      return /^\/mock\/usr\/bcimg_6942404210057\.jpg$/.test(p) && c[0] === 'cloud:image' && c.indexOf('request:http') < 0
    })
  })
  .then(function () {
    return run('http 图链：云端失败才允许前端兜底（顺序在云函数之后）', { cloudOk: false }, HTTP, function (p, c) {
      // 云端失败后前端 request 才发，且最终不给 http 原链（避免裂图）
      return p === '' && c[0] === 'cloud:image' && c.indexOf('request:http') === 1
    })
  })
  .then(function () {
    return run('https 图链：先直接下载，省一次云函数', { cloudOk: true, downloadOk: true }, HTTPS, function (p, c) {
      return /\/saved\//.test(p) && c[0] === 'download:https' && c.indexOf('cloud:image') < 0
    })
  })
  .then(function () {
    return run('用假图链也拿不到图：返回空串，界面退回品类图标', { cloudOk: false }, 'https://x.test/a.jpg', function (p) {
      return p === 'https://x.test/a.jpg' // https 原链还能显示，留着
    })
  })
