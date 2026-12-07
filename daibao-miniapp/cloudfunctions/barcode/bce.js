/* ============================================================
   百度 BCE V1 签名（独立模块）
   ------------------------------------------------------------
   抽出来是为了让云函数和本地测试脚本共用同一份实现，
   免得「云端一套、本地一套」，签错了还对不上。

   规则：
     authPrefix   = bce-auth-v1/{ak}/{时间}/{有效期秒}
     signingKey   = HMAC-SHA256-HEX(sk, authPrefix)     ← 十六进制串当下一把钥匙
     canonicalReq = 方法 \n URI \n 排序后查询串 \n 规范化头
     signature    = HMAC-SHA256-HEX(signingKey, canonicalReq)
     Authorization= authPrefix/{signedHeaders}/{signature}

   注意：规范化头里的值要 URL 编码（日期里的冒号变 %3A），
   signedHeaders 与实际参与签名的头必须完全一致，否则网关报 401。
   ============================================================ */

const crypto = require('crypto')

function hmacHex(key, data) {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest('hex')
}

function uriEncode(s) {
  return encodeURIComponent(String(s)).replace(/[!'()*]/g, function (c) {
    return '%' + c.charCodeAt(0).toString(16).toUpperCase()
  })
}

/**
 * @param {Object} opt
 *   ak / sk     密钥
 *   host        如 brbarcode.api.bdymkt.com
 *   path        如 /barcode/get
 *   method      GET / POST
 *   query       参与签名的参数对象
 *   signedHeaders 默认 host;x-bce-date
 *   date        ISO 时间，测试时想固定可传
 * @returns {{authorization:string, date:string}}
 */
function bceAuth(opt) {
  const ts = opt.date || new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  const expire = opt.expire || 1800
  const signHeaders = opt.signedHeaders || 'host;x-bce-date'
  const authPrefix = 'bce-auth-v1/' + opt.ak + '/' + ts + '/' + expire
  const signingKey = hmacHex(opt.sk, authPrefix)

  const query = opt.query || {}
  const canonicalQuery = Object.keys(query).sort().map(function (k) {
    return uriEncode(k) + '=' + uriEncode(query[k])
  }).join('&')

  const headerMap = { host: opt.host, 'x-bce-date': ts }
  const canonicalHeaders = signHeaders.split(';').map(function (k) {
    return uriEncode(k.toLowerCase()) + ':' + uriEncode(headerMap[k] || '')
  }).join('\n')

  const canonicalRequest = [opt.method, opt.path, canonicalQuery, canonicalHeaders].join('\n')
  const signature = hmacHex(signingKey, canonicalRequest)

  return {
    date: ts,
    authorization: authPrefix + '/' + signHeaders + '/' + signature
  }
}

module.exports = { bceAuth: bceAuth, uriEncode: uriEncode, hmacHex: hmacHex }
