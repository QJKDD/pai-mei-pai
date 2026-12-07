/* ============================================================
   百度云市场条码查询 · 本地验签工具
   ------------------------------------------------------------
   作用：在部署云函数之前，先在电脑上把「签名 + 请求 + 返回字段」验一遍。
   用的签名代码和云函数是同一份（cloudfunctions/barcode/bce.js），
   所以这里通了，云函数部署上去基本就通。

   用法：
     node tools/test_baidu_barcode.js <AK> <SK> [条码] [host] [path]

   例：
     node tools/test_baidu_barcode.js 我的AK 我的SK
     node tools/test_baidu_barcode.js 我的AK 我的SK 6942404210057

   默认打的是「商品条码查询（进口商品条码）」这家：
     host  barcode100.api.bdymkt.com     path  /getBarcode
   买的是别家的，把 host / path 当第 5、6 个参数传进来即可。

   它会打印：HTTP 状态、原始 JSON、取到的名称/品牌/规格/厂商，以及图片地址。
   ============================================================ */

const https = require('https')
const path = require('path')

const bce = require(path.join(__dirname, '..', 'cloudfunctions', 'barcode', 'bce.js'))

const ak = process.argv[2]
const sk = process.argv[3]
const barcode = process.argv[4] || '6942404210057'
const host = process.argv[5] || process.env.BC_HOST || 'barcode100.api.bdymkt.com'
const apiPath = process.argv[6] || process.env.BC_PATH || '/getBarcode'
const param = process.env.BC_PARAM || 'code'
const method = (process.env.BC_METHOD || 'GET').toUpperCase()

if (!ak || !sk) {
  console.log('用法：node tools/test_baidu_barcode.js <AK> <SK> [条码] [host] [path]')
  console.log('AK/SK 在百度云市场控制台 → 已购买的服务 → 对应 API 的「应用密钥」里。')
  process.exit(1)
}

const query = {}
query[param] = barcode

const signed = bce.bceAuth({ ak: ak, sk: sk, host: host, path: apiPath, method: method, query: query })
const qs = Object.keys(query).map(function (k) {
  return encodeURIComponent(k) + '=' + encodeURIComponent(query[k])
}).join('&')

// 签名只作参考，别把完整签名贴到公开地方
console.log('—— 请求 ——')
console.log(method + ' https://' + host + apiPath + '?' + qs)
console.log('x-bce-date:', signed.date)
console.log('X-Bce-Signature:', signed.authorization.slice(0, 46) + '…（已截断）')
console.log('')

const headers = {
  Host: host,
  'x-bce-date': signed.date,
  // 百度云市场网关读 X-Bce-Signature；标准 BCE 网关读 Authorization，都发
  'X-Bce-Signature': signed.authorization,
  Authorization: signed.authorization,
  'Content-Type': 'application/json;charset=UTF-8',
  Accept: 'application/json'
}

let body = null
if (method === 'POST') {
  body = JSON.stringify(query)
  headers['Content-Length'] = Buffer.byteLength(body)
}

const req = https.request({
  hostname: host,
  path: qs ? apiPath + '?' + qs : apiPath,
  method: method,
  headers: headers
}, function (res) {
  let buf = ''
  res.setEncoding('utf8')
  res.on('data', function (c) { buf += c })
  res.on('end', function () {
    console.log('—— 响应 ——')
    console.log('HTTP', res.statusCode)
    let json = null
    try {
      json = JSON.parse(buf)
      console.log(JSON.stringify(json, null, 2))
    } catch (e) {
      console.log(buf.slice(0, 600))
    }

    const code = json && json.code
    if (code === 'SignatureAppInvalid') {
      console.log('')
      console.log('签名格式已经对了，但 AK 没订阅这个接口。两种可能：')
      console.log('1) AK/SK 填的是别的应用（云市场每个商品一个应用）')
      console.log('2) 这个商品还没下单，先去买 ¥0 的 50 次试用档')
      return
    }
    if (code === 'SignatureMismatch' || /does not match/i.test((json && json.message) || '')) {
      console.log('')
      console.log('签名算错了。先试这一条：')
      console.log('  BC_SIGNED_HEADERS=host node tools/test_baidu_barcode.js AK SK')
      return
    }
    if (code === 'SignatureEmpty' || code === 'SignatureFormatInvalid') {
      console.log('')
      console.log('签名头没被识别。确认请求头里有 X-Bce-Signature（百度云市场网关认这个，不认 Authorization）。')
      return
    }

    if (res.statusCode === 401 || res.statusCode === 403) {
      console.log('')
      console.log('签名没过。按顺序排查：')
      console.log('1) AK/SK 有没有贴反（AK 是 access key，SK 是 secret key）')
      console.log('2) 接口是不是这个 host/path（照控制台「调用地址」抄，去掉 https://）')
      console.log('3) 试试 BC_SIGNED_HEADERS=host 再跑一次')
      return
    }

    if (json) {
      const flat = JSON.stringify(json)
      const pickStr = (keys) => {
        for (var i = 0; i < keys.length; i++) {
          var v = json[keys[i]]
          if (typeof v === 'string' && v.trim() && v !== 'null') return v.trim()
        }
        return ''
      }
      // 图片各家字段名不一样：Image / ImageStream 是数组，元素里叫 Imageurl
      const pickImg = (keys) => {
        for (var i = 0; i < keys.length; i++) {
          var v = json[keys[i]]
          if (!v) continue
          if (Array.isArray(v)) {
            for (var j = 0; j < v.length; j++) {
              var e = v[j]
              if (typeof e === 'string' && /^https?:/.test(e)) return e
              if (e && typeof e === 'object') {
                var u = e.Imageurl || e.imageurl || e.imgUrl || e.url || e.pic
                if (u) return String(u)
              }
            }
          } else if (typeof v === 'string' && /^https?:/.test(v)) {
            return v
          }
        }
        return ''
      }

      const name = pickStr(['ItemName', 'itemName', 'name', 'goodsName'])
      const brand = pickStr(['BrandName', 'brandName', 'brand'])
      const spec = pickStr(['ItemSpecification', 'specification', 'spec'])
      const firm = pickStr(['FirmName', 'firmName', 'supplier', 'factory'])
      const cls = pickStr(['ItemClassName', 'itemClassName'])
      const img = pickImg(['Image', 'ImageStream', 'image', 'imgList', 'img', 'pic'])
      const st = pickStr(['status', 'code'])

      console.log('')
      console.log('—— 体检 ——')
      console.log('业务状态：', st || '(没给 status)', ' ', pickStr(['message', 'msg']) || '')
      console.log('商品名称：', name || '❌ 没有')
      console.log('品牌：    ', brand || '—')
      console.log('规格：    ', spec || '—')
      console.log('厂商：    ', firm || '—')
      console.log('类目：    ', cls || '—')
      console.log('商品图：  ', img || '❌ 没有图')
      console.log('')
      if (img) {
        console.log('✅ 这家返图，可以走「扫条码出图 + 名称」。')
        console.log('   注意：图链是 http 的，小程序的 downloadFile 要求 https，')
        console.log('   而且要在小程序后台加 downloadFile 合法域名，否则只能在线显示、无法缓存到本机。')
      } else if (name) {
        console.log('⚠️ 这家有名称但没图。名称可以自动填，图建议自己拍（你本来就要拍视频）。')
      } else {
        console.log('❌ 名称和图片都没取到，确认条码有效、以及买的是这件商品。')
      }
      if (res.statusCode === 200 && !name && !img) {
        console.log('（提示：这家查不到时返回 400 + "查询失败"，条码不在库里属于正常现象，换一个条码再试）')
      }
    }
  })
})

req.on('error', function (e) {
  console.log('请求失败：', e.message)
  console.log('如果是 ENOTFOUND / ETIMEDOUT，先确认这台机器能访问外网和这个域名。')
})

req.setTimeout(10000, function () {
  console.log('超时，10 秒没响应')
  req.destroy()
})

if (body) req.write(body)
req.end()
