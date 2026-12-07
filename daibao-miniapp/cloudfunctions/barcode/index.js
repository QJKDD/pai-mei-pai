/* ============================================================
   条码查询云函数
   ------------------------------------------------------------
   为什么要有这一版：第三方条码库的 Key / 密钥如果写在小程序里，
   包一解开就能看到，会被盗刷。放云函数环境变量里最稳妥。
   百度云市场那类接口还要做 HMAC-SHA256 签名，本来也只能在服务端算。

   支持的通道（环境变量 BC_PROVIDER 指定）：

   baidu   百度云市场「商品条码查询」—— AK/SK 签名（BCE V1），最便宜
           BC_AK / BC_SK
           BC_HOST  默认 barcode100.api.bdymkt.com（「商品条码查询 · 进口商品条码」9e886a35 这家）
           BC_PATH  默认 /getBarcode（注意大小写，网关本身不敏感，但照文档抄最稳）
           BC_PARAM 默认 code（条码参数名，有的商品叫 barcode）
           BC_METHOD 默认 GET（POST 也能用，少数商品要求）
           BC_SIGNED_HEADERS 默认 host;x-bce-date（网关若只认 host，改成 host）

   jisu    极速数据 barcode2 —— appkey
           BC_KEY

   mxnzp   Roll 数据 —— app_id + app_secret
           BC_APP_ID / BC_APP_SECRET

   部署步骤：
   1. 开发者工具 → 云开发 → 开通环境（按量付费，有免费额度）
   2. 右键 cloudfunctions/barcode → 上传并部署（选「所有文件」即可，**不用云端装依赖**）
   3. 云函数配置 → 环境变量，按上面填一组（或在小程序设置页直接填 AK/SK）
   4. 小程序「我的 - 条码识别」选「百度云市场」，函数名 barcode，保存即可

   注意：这个函数**故意不依赖 wx-server-sdk**。
   它只往外发 HTTP 请求、不碰数据库、不取 openid，用 Node 自带的 https/http/zlib 就够。
   早先 require 了 wx-server-sdk，结果上传时依赖没装全，报
   「Cannot find module 'protobufjs/minimal'」（errCode -504002）。
   去掉之后函数只有两个文件（index.js + bce.js），怎么传都不会缺依赖。

   返回统一格式：{hit:true, data:{...原始字段}} / {hit:false, msg:'...'}
   字段映射由小程序端 utils/barcode.js 的 map() 负责，这里不当翻译层。
   ============================================================ */

const https = require('https')
const http = require('http')
const zlib = require('zlib')
const bce = require('./bce.js')

function httpGet(url, timeout) {
  return new Promise(function (resolve, reject) {
    const req = https.get(url, function (res) {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', function (c) { body += c })
      res.on('end', function () {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error('HTTP ' + res.statusCode + ' ' + body.slice(0, 160)))
          return
        }
        try {
          resolve(JSON.parse(body))
        } catch (e) {
          reject(new Error('返回不是 JSON'))
        }
      })
    })
    req.on('error', function (e) { reject(e) })
    req.setTimeout(timeout || 8000, function () {
      req.destroy(new Error('接口超时'))
    })
  })
}

/**
 * 百度云市场 · 商品条码查询（9e886a35 那家），BCE V1 签名。
 * AK/SK 优先取小程序传上来的一次性值（用户在设置页填的那种），
 * 没传就用环境变量——两种都行，环境变量更安全。
 */
async function queryBaidu(barcode, ev) {
  const ak = String((ev && ev.ak) || process.env.BC_AK || '')
  const sk = String((ev && ev.sk) || process.env.BC_SK || '')
  if (!ak || !sk) return { hit: false, msg: '没配 AK/SK：要么在设置页填，要么配云函数环境变量 BC_AK / BC_SK' }

  const host = process.env.BC_HOST || 'barcode100.api.bdymkt.com'
  const path = process.env.BC_PATH || '/getBarcode'
  const param = process.env.BC_PARAM || 'code'
  const method = (process.env.BC_METHOD || 'GET').toUpperCase()

  // GET 的参数进查询串，签名里的 canonicalQuery 必须与之一致
  const query = {}
  query[param] = barcode

  const signed = bce.bceAuth({
    ak: ak,
    sk: sk,
    host: host,
    path: path,
    method: method,
    query: query,
    signedHeaders: process.env.BC_SIGNED_HEADERS || 'host;x-bce-date'
  })

  const qs = Object.keys(query).map(function (k) {
    return encodeURIComponent(k) + '=' + encodeURIComponent(query[k])
  }).join('&')

  const headers = {
    'Host': host,
    'x-bce-date': signed.date,
    // 百度云市场这个网关认的是 X-Bce-Signature；
    // 标准 BCE 网关认 Authorization，两个都带上，换服务商不用改
    'X-Bce-Signature': signed.authorization,
    'Authorization': signed.authorization,
    'Content-Type': 'application/json;charset=UTF-8',
    'Accept': 'application/json'
  }
  let body = null
  if (method === 'POST') {
    body = JSON.stringify(query)
    headers['Content-Length'] = Buffer.byteLength(body)
  }

  const r = await new Promise(function (resolve, reject) {
    const req = https.request({
      hostname: host,
      path: qs ? path + '?' + qs : path,
      method: method,
      headers: headers
    }, function (res) {
      let buf = ''
      res.setEncoding('utf8')
      res.on('data', function (c) { buf += c })
      res.on('end', function () {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error('HTTP ' + res.statusCode + ' ' + buf.slice(0, 160)))
          return
        }
        try {
          resolve(JSON.parse(buf))
        } catch (e) {
          reject(new Error('返回不是 JSON'))
        }
      })
    })
    req.on('error', function (e) { reject(e) })
    req.setTimeout(8000, function () { req.destroy(new Error('接口超时')) })
    if (body) req.write(body)
    req.end()
  })

  // 百度这家的成功标记是 code == '0000'，其它算没查到
  if (r && (r.code === '0000' || r.code === 0 || r.code === '0')) {
    return { hit: true, data: r.appdata || r.data || r }
  }
  // 报文里没 code 字段时，交给前端按字段名去找（换服务商也不至于全挂）
  if (!r || !('code' in r)) return { hit: true, data: r }
  return {
    hit: false,
    msg: (r && (r.msg || r.message)) || ('接口返回 code=' + (r && r.code))
  }
}

/* ---------------- 代取商品图 ---------------- */

/**
 * 为什么云函数要管取图：百度这家的商品图是 http 协议（api-yun.cn 没有可用的 https），
 * 而且返回的不是二进制图，是一个 HTML 页，图以 base64 嵌在 <img src="data:image..."> 里。
 * 小程序正式版既不能请求 http、downloadFile 也要求 https，只有云函数能绕开。
 */
function rawGet(url, timeout, depth) {
  return new Promise(function (resolve, reject) {
    const d = depth || 0
    if (d > 3) {
      reject(new Error('跳转次数太多'))
      return
    }
    const mod = /^https:/i.test(url) ? https : http
    const req = mod.get(url, {
      headers: { Accept: '*/*', 'User-Agent': 'Mozilla/5.0 (compatible; daibao/1.0)' }
    }, function (res) {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume()
        const next = res.headers.location
        const abs = /^https?:/i.test(next) ? next : url.replace(/^(https?:\/\/[^/]+).*$/i, '$1') + next
        resolve(rawGet(abs, timeout, d + 1))
        return
      }
      let stream = res
      const enc = String(res.headers['content-encoding'] || '').toLowerCase()
      if (enc === 'gzip') stream = res.pipe(zlib.createGunzip())
      else if (enc === 'deflate') stream = res.pipe(zlib.createInflate())
      const chunks = []
      stream.on('data', function (c) { chunks.push(c) })
      stream.on('end', function () {
        resolve({
          status: res.statusCode,
          type: String(res.headers['content-type'] || ''),
          buf: Buffer.concat(chunks)
        })
      })
      stream.on('error', reject)
    })
    req.on('error', reject)
    req.setTimeout(timeout || 15000, function () {
      req.destroy(new Error('取图超时'))
    })
  })
}

/** 返回图片的 base64；拿不到就抛错，让前端退回品类图标 */
async function fetchImageBase64(url) {
  const u = String(url || '').trim()
  if (!/^https?:\/\//i.test(u)) throw new Error('图片地址不合法')

  const r = await rawGet(u)
  if (r.status < 200 || r.status >= 300) throw new Error('图床返回 HTTP ' + r.status)
  if (!r.buf || !r.buf.length) throw new Error('图床返回空内容')

  // A. 直接是图片
  if (/^image\//i.test(r.type)) return r.buf.toString('base64')

  // B. 是 HTML，图以 base64 内嵌在里面（百度这家就是）
  const html = r.buf.toString('utf8')
  const m = /data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)/i.exec(html)
  if (m) return m[2].replace(/\s+/g, '')

  // C. HTML 里给了个图片地址
  const link = /<img[^>]+src=["'](https?:\/\/[^"']+)["']/i.exec(html)
  if (link) {
    const inner = await rawGet(link[1])
    if (/^image\//i.test(inner.type) && inner.buf.length) return inner.buf.toString('base64')
  }

  // D. 什么都没有：把图床的原话带回去，方便判断是过期还是没图
  const tip = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
  throw new Error(tip || '返回里没有图片')
}

exports.main = async function (event) {
  // 取商品图：前端在正式版请求 http 会被拦，转给这里
  if (event && event.imageUrl) {
    try {
      const base64 = await fetchImageBase64(event.imageUrl)
      return { base64: base64 }
    } catch (e) {
      return { base64: '', msg: (e && e.message) || '取图失败' }
    }
  }

  const barcode = String((event && event.barcode) || '').replace(/\s/g, '')
  if (!barcode) return { hit: false, msg: '缺条码' }

  const provider = process.env.BC_PROVIDER || 'baidu'

  try {
    if (provider === 'baidu') return await queryBaidu(barcode, event)

    if (provider === 'jisu') {
      const key = process.env.BC_KEY || ''
      if (!key) return { hit: false, msg: '云函数没配 BC_KEY' }
      const r = await httpGet('https://api.jisuapi.com/barcode2/query?appkey=' +
        encodeURIComponent(key) + '&barcode=' + encodeURIComponent(barcode))
      if (!r || String(r.status) !== '0' || !r.result) {
        return { hit: false, msg: (r && r.msg) || '条码库里没这条' }
      }
      return { hit: true, data: r.result }
    }

    if (provider === 'mxnzp') {
      const appId = process.env.BC_APP_ID || ''
      const secret = process.env.BC_APP_SECRET || ''
      if (!appId || !secret) return { hit: false, msg: '云函数没配 BC_APP_ID / BC_APP_SECRET' }
      const r = await httpGet('https://www.mxnzp.com/api/barcode/goods/details?barcode=' +
        encodeURIComponent(barcode) + '&app_id=' + encodeURIComponent(appId) +
        '&app_secret=' + encodeURIComponent(secret))
      if (!r || Number(r.code) !== 1 || !r.data) {
        return { hit: false, msg: (r && r.msg) || '条码库里没这条' }
      }
      return { hit: true, data: r.data }
    }

    return { hit: false, msg: 'BC_PROVIDER 只能是 baidu / jisu / mxnzp' }
  } catch (e) {
    return { hit: false, msg: (e && e.message) || '查询失败' }
  }
}
