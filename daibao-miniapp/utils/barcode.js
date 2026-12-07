/* ============================================================
   条码 → 商品资料（名称 / 图片 / 品牌 / 规格 / 厂商）
   ------------------------------------------------------------
   扫码只给一串数字，商品名和图必须靠外部条码库。
   这里把「用哪家库」抽成可切换的通道，换库只改配置，页面一行不用动：

   market  阿里云市场（APPCODE 认证）—— 小额按次买（2 元/100 次），默认推荐
   jisu    极速数据 barcode2        —— 官方 160 元/1 万次，带图片，appkey
   mxnzp   Roll 数据                —— 名称/品牌/厂商/规格/价格，免费额度
   cloud   百度云市场（9e886a35 商品条码查询）—— 走云开发云函数做 AK/SK 签名，
           最便宜（800 次 ¥10）、返商品图；小程序里不存密钥（cloudfunctions/barcode）
           界面上的「百度云市场」就是这一项，云函数环境变量 BC_PROVIDER=baidu
   custom  自填 URL 模板            —— 接自建后端时用，含 {barcode} 占位

   配置存在 settings.bc 里，入口在「我的 - 条码识别」。
   没配置时所有调用直接返回 off，页面走原来的手动兜底，不会报错。

   三条重要约束：
   1) 请求域名必须在小程序后台 → 开发管理 → 服务器域名 → request 合法域名 里，
      云市场是网关域名（形如 xxxx.market.alicloudapi.com），每家不一样，照商品页抄。
      开发者工具里默认不校验（project.config.json: urlCheck=false），真机必须配。
   2) 商品图域名还要单独加进 downloadFile 合法域名，否则图存不到本机。
   3) 图片链接普遍会过期，能下到本地就下（cacheImage），下不了就用原链，失效后自动退回品类图标。
   ============================================================ */

const store = require('./store.js')

const CACHE_KEY = 'db_bc_cache_v1'
const HIT_TTL = 30 * 24 * 3600 * 1000 // 查到的记 30 天
const MISS_TTL = 6 * 3600 * 1000 // 没查到的记 6 小时，避免反复烧钱
const MAX_CACHE = 500

/* 不同接口字段名五花八门，统一按候选表挑第一个非空值 */
const FIELDS = {
  name: ['name', 'goodsName', 'goods_name', 'goodsname', 'title', 'productName', 'itemName', 'ItemName', 'ename', 'cname'],
  brand: ['brand', 'brandName', 'BrandName', 'brand_name', 'trademark', 'pinpai'],
  spec: ['standard', 'spec', 'specification', 'ItemSpecification', 'model', 'type', 'netcontent', 'netWeight', 'guige'],
  supplier: ['supplier', 'factory', 'FirmName', 'company', 'manufacturer', 'producer', 'brandOwner', 'manuName'],
  price: ['price', 'mallPrice', 'marketPrice', 'referencePrice'],
  // 百度云市场这家是数组：Image:[{Imageurl:'http://...'}]，所以除了字符串字段还要往下钻一层
  image: ['pic', 'img', 'image', 'Image', 'ImageStream', 'Imageurl', 'imgUrl', 'imageUrl', 'picUrl', 'photo', 'picture', 'img_url']
}

/* 错误信息可能挂在任何一层 */
const MSG_KEYS = ['msg', 'message', 'error', 'errmsg', 'errMsg', 'reason', 'description', 'retmsg', 'showapi_res_error']

function cfg() {
  const c = store.settings().bc
  return c && typeof c === 'object' ? c : {}
}

function str(v) {
  if (v === null || v === undefined) return ''
  if (typeof v === 'object') return ''
  return String(v).trim()
}

function pick(obj, keys) {
  if (!obj || typeof obj !== 'object') return ''
  for (let i = 0; i < keys.length; i++) {
    const v = str(obj[keys[i]])
    if (v && v !== 'null' && v !== 'undefined' && v !== '0') return v
  }
  return ''
}

function msgOf(raw) {
  if (!raw || typeof raw !== 'object') return ''
  return pick(raw, MSG_KEYS)
}

function normalizeImage(u) {
  let s = str(u)
  if (!s) return ''
  if (s.indexOf('//') === 0) s = 'https:' + s
  if (!/^https?:\/\//i.test(s)) return ''
  return s
}

/**
 * 图片字段比别的麻烦：有的直接给字符串，有的给数组
 * （百度这家是 Image:[{Imageurl:'http://...'}]，ImageStream 还给一份原图流）。
 */
function pickImage(obj, keys) {
  if (!obj || typeof obj !== 'object') return ''
  for (let i = 0; i < keys.length; i++) {
    const v = obj[keys[i]]
    if (!v) continue
    if (Array.isArray(v)) {
      for (let j = 0; j < v.length; j++) {
        const e = v[j]
        let u = ''
        if (typeof e === 'string') u = e
        else if (e && typeof e === 'object') u = str(e.Imageurl || e.imageurl || e.imgUrl || e.imageUrl || e.url || e.pic || e.src)
        u = normalizeImage(u)
        if (u) return u
      }
    } else {
      const u = normalizeImage(v)
      if (u) return u
    }
  }
  return ''
}

/**
 * 云市场各家的 JSON 嵌套五花八门（data / result / showapi_res_body / goods…），
 * 与其一家家写死，不如往下找第一个「像商品对象」的东西。
 */
function dig(o, d) {
  if (!o || typeof o !== 'object' || d > 3) return null
  if (Array.isArray(o)) {
    for (let i = 0; i < o.length; i++) {
      const r = dig(o[i], d + 1)
      if (r) return r
    }
    return null
  }
  if (pick(o, FIELDS.name) || pickImage(o, FIELDS.image)) return o
  const keys = Object.keys(o)
  for (let i = 0; i < keys.length; i++) {
    const v = o[keys[i]]
    if (v && typeof v === 'object') {
      const r = dig(v, d + 1)
      if (r) return r
    }
  }
  return null
}

/** 把任意结构的返回摊成我们要的六个字段 */
function map(raw, provider) {
  const o = dig(raw, 0) || (raw && typeof raw === 'object' ? raw : {})
  return {
    name: pick(o, FIELDS.name),
    brand: pick(o, FIELDS.brand),
    spec: pick(o, FIELDS.spec),
    supplier: pick(o, FIELDS.supplier),
    price: pick(o, FIELDS.price),
    image: pickImage(o, FIELDS.image),
    provider: provider
  }
}

/* ---------------- HTTP ---------------- */

function netError(err) {
  const m = (err && err.errMsg) || ''
  if (/timeout/i.test(m)) return new Error('接口超时，稍后再试')
  if (/domain|whitelist|合法域名/i.test(m)) {
    return new Error('域名没进白名单，小程序后台加 request 合法域名')
  }
  return new Error('请求发不出去，检查网络和 request 合法域名')
}

function statusError(code, body) {
  const m = msgOf(body)
  const tail = m ? '：' + m : ''
  if (code === 401 || code === 403) {
    return new Error('APPCODE 不对，或没在云市场订阅这个接口（' + code + '）' + tail)
  }
  if (code === 404) return new Error('接口地址不对（404）' + tail)
  if (code === 429) return new Error('调用太频繁，或这个月的次数用完了（429）')
  if (code >= 500) return new Error('对面服务端出错（' + code + '）')
  return new Error('接口返回 ' + code + tail)
}

function httpGet(url, timeout) {
  return new Promise(function (resolve, reject) {
    wx.request({
      url: url,
      method: 'GET',
      timeout: timeout || 8000,
      header: { 'content-type': 'application/json' },
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(res.data)
        else reject(statusError(res.statusCode, res.data))
      },
      fail(err) { reject(netError(err)) }
    })
  })
}

/**
 * 云市场统一走这个：方法、参数名、报文格式都能配，
 * 因为不同服务商的示例一个是 form 一个是 json，参数一个叫 code 一个叫 barcode。
 */
function httpSend(url, opt) {
  return new Promise(function (resolve, reject) {
    wx.request({
      url: url,
      method: opt.method || 'POST',
      data: opt.data || {},
      header: opt.header || {},
      timeout: opt.timeout || 8000,
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(res.data)
        else reject(statusError(res.statusCode, res.data))
      },
      fail(err) { reject(netError(err)) }
    })
  })
}

/* ---------------- 各通道实现：统一返回 {hit, data, msg} ---------------- */
const PROVIDERS = {
  /**
   * 阿里云市场（怜花数科等）：APPCODE 放 Authorization 头。
   * 常见形态：
   *   POST https://xxx.market.alicloudapi.com/xxx
   *   Authorization: APPCODE 你的appcode
   *   code=6902538005141
   */
  market(conf, barcode) {
    const url = str(conf.marketUrl)
    if (!url) return Promise.resolve({ hit: false, msg: '没填接口地址' })
    if (!/^https?:\/\//i.test(url)) {
      return Promise.resolve({ hit: false, msg: '接口地址要以 https:// 开头' })
    }
    const appCode = str(conf.appCode)
    if (!appCode) return Promise.resolve({ hit: false, msg: '没填 APPCODE' })

    const pname = str(conf.marketParam) || 'code'
    const method = str(conf.marketMethod).toUpperCase() === 'GET' ? 'GET' : 'POST'
    const asJson = str(conf.marketBody) === 'json'
    const payload = {}
    payload[pname] = barcode

    return httpSend(url, {
      method: method,
      data: payload,
      header: {
        Authorization: 'APPCODE ' + appCode,
        'content-type': asJson
          ? 'application/json; charset=UTF-8'
          : 'application/x-www-form-urlencoded; charset=UTF-8'
      }
    }).then(function (r) {
      const d = map(r, 'market')
      if (d.name || d.image) return { hit: true, data: d }
      const m = msgOf(r)
      // 200 但报文里说没授权，这属于配置错，不该被当成「查不到」缓存起来
      if (/appcode|未授权|无权|未订阅|未开通|invalid|signature|签名/i.test(m)) {
        throw new Error(m)
      }
      return { hit: false, msg: m || '这家库没这条' }
    })
  },

  /** 极速数据 barcode2：{status:'0', result:{name,pic,brand,type,...}}，210 = 没有信息 */
  jisu(conf, barcode) {
    const url = 'https://api.jisuapi.com/barcode2/query?appkey=' +
      encodeURIComponent(conf.key || '') + '&barcode=' + encodeURIComponent(barcode)
    return httpGet(url).then(function (r) {
      if (!r || String(r.status) !== '0' || !r.result) {
        const msg = r && r.msg ? String(r.msg) : ''
        return { hit: false, msg: /没有|不存在|无信息/.test(msg) ? '条码库里没这条' : (msg || '条码库里没这条') }
      }
      return { hit: true, data: map(r.result, 'jisu') }
    })
  },

  /** Roll 数据 goods/details：{code:1, data:{goodsName,brand,supplier,standard,price}} */
  mxnzp(conf, barcode) {
    const url = 'https://www.mxnzp.com/api/barcode/goods/details?barcode=' + encodeURIComponent(barcode) +
      '&app_id=' + encodeURIComponent(conf.appId || '') +
      '&app_secret=' + encodeURIComponent(conf.appSecret || '')
    return httpGet(url).then(function (r) {
      if (!r || Number(r.code) !== 1 || !r.data) {
        return { hit: false, msg: (r && r.msg) ? String(r.msg) : '条码库里没这条' }
      }
      return { hit: true, data: map(r.data, 'mxnzp') }
    })
  },

  /** 自建/其它接口：URL 里用 {barcode} 占位，字段自动猜 */
  custom(conf, barcode) {
    const url = String(conf.url || '').replace(/\{barcode\}/g, encodeURIComponent(barcode))
    if (!url) return Promise.resolve({ hit: false, msg: '没填接口地址' })
    return httpGet(url).then(function (r) {
      const d = map(r, 'custom')
      if (!d.name && !d.image) return { hit: false, msg: '接口没返回商品名' }
      return { hit: true, data: d }
    })
  },

  /** 微信云开发云函数，Key 放云端环境变量 */
  cloud(conf, barcode) {
    const fn = str(conf.cloudFn) || 'barcode'
    return new Promise(function (resolve, reject) {
      if (!wx.cloud || !wx.cloud.callFunction) {
        reject(new Error('没开通云开发：开发者工具左上角点「云开发」，开通一个环境再看'))
        return
      }
      wx.cloud.callFunction({
        name: fn,
        // AK/SK 填在设置页时随请求带上，云函数优先用它；没填就用云端环境变量
        data: { barcode: barcode, ak: str(conf.ak), sk: str(conf.sk) },
        success(res) {
          const r = res && res.result
          if (r && r.hit) resolve({ hit: true, data: map(r.data || r, 'cloud') })
          else resolve({ hit: false, msg: (r && r.msg) || '云函数没查到' })
        },
        fail(err) {
          reject(new Error(cloudFailText(err, fn)))
        }
      })
    })
  }
}

/**
 * 云函数调用失败时，把微信那串 errCode 翻成人话，并保留原始报文方便对着查。
 * 这几种错占九成：函数名不对、云环境不对、依赖没装、没开通。
 */
function cloudFailText(err, fnName) {
  const raw = String((err && err.errMsg) || (err && err.message) || '')
  const code = (raw.match(/errCode:\s*(-?\d+)/) || [])[1] || String((err && err.errCode) || '')
  const TIPS = {
    '-505005': '云函数「' + fnName + '」在这个云环境里不存在',
    '-501000': '云函数「' + fnName + '」在当前云环境里不存在',
    '-501001': '云函数执行报错，去云开发控制台 → 云函数 → 日志 看具体报错',
    '-501002': '云函数执行超时',
    '-404011': '云函数执行出错，多半是依赖没装全',
    '-404012': '云函数缺依赖（wx-server-sdk），重新上传时勾「云端安装依赖」',
    '-404013': '云函数执行超时，百度接口 8 秒没回，再点一次「测」',
    '-504002': '云函数执行失败：代码报错或依赖没装全',
    '-601001': '云环境不存在，检查「云环境 ID」填得对不对',
    '-601002': '云开发还没开通',
    '-501023': '云开发初始化失败，确认已开通云开发并且环境 ID 正确'
  }
  const human = TIPS[code] || '云函数调用失败'
  // 函数不存在有两种码，-501000 是老版、-505005 是新版，都可能出现
  const tip = (code === '-501000' || code === '-505005')
    ? '三处对一遍：① 云开发控制台 → 云函数 列表里有没有这个函数；② 名字是不是和 cloudfunctions 下的文件夹名一致；③ 云开发环境是不是在同一个 AppID 下开通的（换过 AppID 的，旧环境调不到）'
    : code === '-504002'
      ? '原始信息里出现 Cannot find module，就是依赖没装全。这个云函数只有 index.js + bce.js 两个文件、不需要任何 npm 包，右键重新「上传并部署：所有文件」即可'
      : ''
  return human + (code ? '（errCode ' + code + '）' : '') +
    (tip ? '。' + tip : '') +
    (raw ? '\n原始信息：' + raw : '')
}

/* ---------------- 缓存 ---------------- */
function readCache() {
  try {
    const v = wx.getStorageSync(CACHE_KEY)
    return v && typeof v === 'object' ? v : {}
  } catch (e) {
    return {}
  }
}

function writeCache(obj) {
  try {
    wx.setStorageSync(CACHE_KEY, obj)
  } catch (e) {}
}

function cacheGet(barcode) {
  const all = readCache()
  const c = all[barcode]
  if (!c || !c.at) return null
  const ttl = c.status === 'hit' ? HIT_TTL : MISS_TTL
  if (Date.now() - c.at > ttl) return null
  return c
}

function cacheSet(barcode, res) {
  const all = readCache()
  all[barcode] = { status: res.status, data: res.data || null, msg: res.msg || '', at: Date.now() }
  const keys = Object.keys(all)
  if (keys.length > MAX_CACHE) {
    keys.sort(function (a, b) { return (all[a].at || 0) - (all[b].at || 0) })
    keys.slice(0, keys.length - MAX_CACHE).forEach(function (k) { delete all[k] })
  }
  writeCache(all)
}

function clearCache() {
  try {
    wx.removeStorageSync(CACHE_KEY)
  } catch (e) {}
}

/* ---------------- 对外 ---------------- */

/** 通道是否已经配好（必填项都有才算） */
function ready(conf) {
  const c = conf || {}
  const p = c.provider
  if (p === 'market') return !!str(c.marketUrl) && !!str(c.appCode)
  if (p === 'jisu') return !!str(c.key)
  if (p === 'mxnzp') return !!str(c.appId) && !!str(c.appSecret)
  if (p === 'custom') return !!str(c.url)
  if (p === 'cloud') return true
  return false
}

function configured() {
  return ready(cfg())
}

function providerName(conf) {
  const p = (conf || cfg()).provider
  return {
    market: '阿里云市场',
    jisu: '极速数据',
    mxnzp: 'Roll 数据',
    cloud: '百度云市场',
    custom: '自定义'
  }[p] || '未开启'
}

/**
 * 查一条条码。
 * 返回 Promise<{status:'hit'|'miss'|'error'|'off', data?, msg?}>
 * opt.fresh = true 跳过缓存（设置页「测一条」用，每次真调）
 * opt.conf  = 临时配置，不落库（设置页边填边测）
 */
function lookup(code, opt) {
  const o = opt || {}
  const barcode = str(code).replace(/\s/g, '')
  if (!barcode) return Promise.resolve({ status: 'off', msg: '' })

  const conf = o.conf ? Object.assign({}, cfg(), o.conf) : cfg()
  if (!ready(conf)) return Promise.resolve({ status: 'off', msg: '' })

  if (!o.fresh) {
    const c = cacheGet(barcode)
    if (c) return Promise.resolve(c)
  }

  const fn = PROVIDERS[conf.provider]
  if (!fn) return Promise.resolve({ status: 'off', msg: '' })

  return fn(conf, barcode).then(function (r) {
    const res = r && r.hit
      ? { status: 'hit', data: r.data }
      : { status: 'miss', msg: (r && r.msg) || '' }
    cacheSet(barcode, res)
    return res
  }).catch(function (e) {
    // 网络/Key 类错误不进缓存，下次还能重试
    return { status: 'error', msg: (e && e.message) || '查询失败' }
  })
}

/* ---------------- 商品图落地 ---------------- */

/**
 * 图床有两种脾气：
 *  A. 直接回二进制（Content-Type: image/jpeg），downloadFile 下来就是图；
 *  B. 回一个 HTML 页面，把图以 base64 塞在 <img src="data:image/jpeg;base64,..."> 里
 *     —— 百度云市场这家（api-yun.cn）就是这种，且链接 2 小时过期。
 * 所以取图按 A → B → 云函数 三条路依次试，哪条通用哪条。
 * 拿到图一律写成本地文件，过期问题就绕开了。
 */

function fsManager() {
  try {
    return wx.getFileSystemManager()
  } catch (e) {
    return null
  }
}

function userPath() {
  return (wx.env && wx.env.USER_DATA_PATH) || ''
}

function fileExists(p) {
  if (!p) return false
  try {
    const fs = fsManager()
    if (!fs) return false
    fs.accessSync(p)
    return true
  } catch (e) {
    return false
  }
}

function hashOf(str) {
  let h = 5381
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

/** 用条码当文件名：同一件商品重复扫不重复下，也能让本地文件长期复用 */
function imgFileName(url) {
  const m = /getPics\/(\d{6,14})/i.exec(url)
  return 'bcimg_' + (m ? m[1] : hashOf(url)) + '.jpg'
}

function writeBase64(base64, fileName) {
  const dir = userPath()
  if (!dir || !base64) return ''
  const fs = fsManager()
  if (!fs) return ''
  // 文件名要和 cacheImage 里查缓存用的名字一致，否则第二次扫同一件又下一遍
  const name = fileName || ('bcimg_' + hashOf(base64.slice(0, 96) + base64.length) + '.jpg')
  const p = dir + '/' + name
  try {
    fs.writeFileSync(p, base64, 'base64')
    return p
  } catch (e) {
    return ''
  }
}

/** 从 HTML 里抠出内嵌的 base64 图 */
function extractDataUri(html) {
  if (!html || typeof html !== 'string') return ''
  const m = /data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)/i.exec(html)
  return m ? m[2].replace(/\s+/g, '') : ''
}

/** 路线 B：把图床那个 HTML 抓下来，取出 base64 */
function grabEmbeddedImage(url) {
  return new Promise(function (resolve) {
    if (!wx.request) {
      resolve('')
      return
    }
    wx.request({
      url: url,
      method: 'GET',
      timeout: 15000,
      success(res) {
        if (res.statusCode !== 200) {
          resolve('')
          return
        }
        const html = typeof res.data === 'string' ? res.data : JSON.stringify(res.data || '')
        resolve(extractDataUri(html))
      },
      fail() {
        resolve('')
      }
    })
  })
}

/** 最近一次取图失败的原因，界面拿它给一句人话 */
let lastImgErr = ''

function imgErr(text) {
  lastImgErr = String(text || '').slice(0, 120)
}

/** 路线 C：正式版请求 http 会被拦，交给云函数代取（云端发 http 没有 https 限制） */
function grabViaCloud(url) {
  return new Promise(function (resolve) {
    if (!wx.cloud || !wx.cloud.callFunction) {
      imgErr('云开发没初始化，代取图用不了')
      resolve('')
      return
    }
    const c = cfg()
    wx.cloud.callFunction({
      name: str(c.cloudFn) || 'barcode',
      data: { imageUrl: url },
      success(res) {
        const r = res && res.result
        if (r && r.base64) {
          resolve(String(r.base64))
          return
        }
        imgErr((r && r.msg) || '云函数没返回图片')
        resolve('')
      },
      fail(err) {
        imgErr((err && err.errMsg) || '云函数调用失败')
        resolve('')
      }
    })
  })
}

/** 路线 A：https 图床能直接下二进制，存成本地文件 */
function downloadImage(url) {
  return new Promise(function (resolve) {
    if (!wx.downloadFile) {
      resolve('')
      return
    }
    wx.downloadFile({
      url: url,
      timeout: 15000,
      success(res) {
        const h = res.header || {}
        const ct = h['Content-Type'] || h['content-type'] || ''
        if (res.statusCode !== 200 || !res.tempFilePath || /text\/html/i.test(ct)) {
          resolve('')
          return
        }
        try {
          resolve(wx.getFileSystemManager().saveFileSync(res.tempFilePath) || '')
        } catch (e) {
          resolve('')
        }
      },
      fail() {
        resolve('')
      }
    })
  })
}

/**
 * 图片落地：能把图变成手机里的文件，就返回文件路径；拿不到返回空串，
 * 界面会自动退回品类图标（比显示一张裂图干净）。
 *
 * 顺序按成功率排，关键差异在 http：
 *   小程序 3.x 基础库起，<image> 不再支持 http，wx.request 请求 http 域名在正式版也被拦。
 *   所以 http 图床（百度这家 api-yun.cn 就是）第一手段直接交给云函数代取——云端发 http 没限制。
 *   https 图床仍走「直接下载 → 前端抓内嵌 base64 → 云函数」，省一次云函数调用。
 */
function cacheImage(url) {
  return new Promise(function (resolve) {
    lastImgErr = ''
    const src = normalizeImage(url)
    if (!src) {
      imgErr('图链不是 http/https 开头')
      resolve('')
      return
    }
    // 已经是本地文件
    if (/^(wxfile|file:)|http:\/\/usr/i.test(src)) {
      resolve(src)
      return
    }
    // 同一件商品扫过就复用本地文件（图床 2 小时过期的坑就此绕开）
    const fileName = imgFileName(src)
    const local = userPath() ? userPath() + '/' + fileName : ''
    if (local && fileExists(local)) {
      resolve(local)
      return
    }

    const isHttps = /^https:/i.test(src)

    // 每一步都返回「本地文件路径」或空串
    function asFile(p) {
      return p.then(function (b64) {
        return b64 ? writeBase64(b64, fileName) : ''
      })
    }

    const tries = isHttps
      ? [
        function () { return downloadImage(src) },              // A 直下
        function () { return asFile(grabEmbeddedImage(src)) },  // B 前端抓内嵌 base64
        function () { return asFile(grabViaCloud(src)) }        // C 云函数代取
      ]
      : [
        function () { return asFile(grabViaCloud(src)) },       // http 只能靠云端
        function () { return asFile(grabEmbeddedImage(src)) }   // 开发工具不校验域名时可用
      ]

    let i = 0
    function step() {
      if (i >= tries.length) {
        if (!lastImgErr) imgErr(isHttps ? '下载和云端代取都没取到图' : '云函数没取到图，前端直连也被拦')
        // https 原链还能显示就先用着；http 的给了也是裂图，留空让界面显示品类图标
        resolve(isHttps ? src : '')
        return
      }
      tries[i++]().then(function (p) {
        if (p) resolve(p)
        else step()
      })
    }
    step()
  })
}

module.exports = {
  lookup: lookup,
  configured: configured,
  providerName: providerName,
  cacheImage: cacheImage,
  lastImageError: function () { return lastImgErr },
  clearCache: clearCache,
  cfg: cfg
}
