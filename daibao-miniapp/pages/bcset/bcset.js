const store = require('../../utils/store.js')
const barcode = require('../../utils/barcode.js')
const ui = require('../../utils/ui.js')

/* 「百度云市场」和「云函数」是同一个东西：这家网关要 AK/SK 做 HMAC 签名，
   签名只能在服务端算，所以前端统一走云函数，只是名字对用户直说成百度云市场。 */
const PROVIDERS = [
  { k: 'off', n: '不开启' },
  { k: 'cloud', n: '百度云市场' },
  { k: 'market', n: '阿里云市场' },
  { k: 'jisu', n: '极速数据' },
  { k: 'mxnzp', n: 'Roll 数据' }
]

/* 复制到云开发控制台就能直接用的三行 */
const ENV_TEXT = 'BC_PROVIDER=baidu\nBC_AK=你的AccessKey\nBC_SK=你的SecretKey'

const METHODS = [
  { k: 'POST', n: 'POST' },
  { k: 'GET', n: 'GET' }
]

const BODIES = [
  { k: 'form', n: 'form 表单' },
  { k: 'json', n: 'JSON' }
]

Page({
  data: {
    padTop: 56,
    providers: PROVIDERS,
    methods: METHODS,
    bodies: BODIES,
    provider: 'off',
    // 阿里云市场
    marketUrl: '',
    appCode: '',
    marketParam: 'code',
    marketMethod: 'POST',
    marketBody: 'form',
    // 其它通道
    key: '',
    appId: '', // 本小程序自己的 AppID，只读展示，诊断云环境时用
    rollAppId: '', // Roll 数据那边的 app_id，跟上面不是一回事，必须分开存
    appSecret: '',
    cloudFn: 'barcode',
    env: '',
    ak: '',
    sk: '',
    testCode: '6942404210057',
    testing: false,
    testRes: null,
    testMsg: ''
  },

  onLoad() {
    const bc = store.settings().bc || {}
    let appId = ''
    try {
      const info = wx.getAccountInfoSync ? wx.getAccountInfoSync() : null
      appId = (info && info.miniProgram && info.miniProgram.appId) || ''
    } catch (e) {}
    this.setData({
      appId: appId,
      padTop: getApp().globalData.statusBarHeight + 9,
      provider: bc.provider || 'off',
      marketUrl: bc.marketUrl || '',
      appCode: bc.appCode || '',
      marketParam: bc.marketParam || 'code',
      marketMethod: bc.marketMethod || 'POST',
      marketBody: bc.marketBody || 'form',
      key: bc.key || '',
      // 注意：这里**不能**再写 appId。以前第二行 setData 用 bc.appId 把真实 AppID 盖掉了，
      // 结果诊断时「当前 AppID」显示成 Roll 的 app_id 甚至「未知」，排查云环境被带偏
      rollAppId: bc.appId || '',
      appSecret: bc.appSecret || '',
      cloudFn: bc.cloudFn || 'barcode',
      env: bc.env || '',
      ak: bc.ak || '',
      sk: bc.sk || ''
    })
  },

  goBack() {
    wx.navigateBack({
      fail() { wx.switchTab({ url: '/pages/mine/mine' }) }
    })
  },

  pickProvider(e) {
    this.setData({
      provider: e.currentTarget.dataset.k,
      testRes: null,
      testMsg: ''
    })
  },

  pickMethod(e) {
    this.setData({ marketMethod: e.currentTarget.dataset.k, testRes: null, testMsg: '' })
  },

  pickBody(e) {
    this.setData({ marketBody: e.currentTarget.dataset.k, testRes: null, testMsg: '' })
  },

  onMarketUrl(e) { this.setData({ marketUrl: e.detail.value }) },
  onAppCode(e) { this.setData({ appCode: e.detail.value }) },
  onMarketParam(e) { this.setData({ marketParam: e.detail.value }) },
  onKey(e) { this.setData({ key: e.detail.value }) },
  onRollAppId(e) { this.setData({ rollAppId: e.detail.value }) },
  onAppSecret(e) { this.setData({ appSecret: e.detail.value }) },
  onCloudFn(e) { this.setData({ cloudFn: e.detail.value }) },
  onEnv(e) { this.setData({ env: e.detail.value }) },
  onAk(e) { this.setData({ ak: e.detail.value }) },
  onSk(e) { this.setData({ sk: e.detail.value }) },
  onTestCode(e) { this.setData({ testCode: e.detail.value }) },

  /**
   * 连不上云函数时先探一下：随便编一个函数名去调，
   * 如果同样报「函数不存在」，说明环境是通的、只是名字/部署的问题；
   * 如果报环境类错误，那就是云开发没开通或环境 ID 不对。
   * 调不存在的函数不产生云函数计费。
   */
  diagnose() {
    const that = this
    if (!wx.cloud || !wx.cloud.callFunction) {
      this.setData({ testRes: null, testMsg: '这个基础库没有 wx.cloud，云开发用不了。调试基础库升到 2.2.3 以上再试。' })
      return
    }
    const fn = String(this.data.cloudFn || '').trim() || 'barcode'
    this.setData({ testRes: null, testMsg: '正在探测云环境，稍等…' })
    wx.cloud.callFunction({
      name: '__probe_' + Date.now(),
      data: { probe: 1 },
      success() {
        that.setData({
          testMsg: '探测结果：随便编的函数名都能调通，说明云函数的兜底路由被改过，检查是否有同名函数或中间层。\n当前 AppID：' + (that.data.appId || '未知')
        })
      },
      fail(err) {
        const raw = String((err && err.errMsg) || '')
        const code = (raw.match(/errCode:\s*(-?\d+)/) || [])[1] || ''
        let out = ''
        if (code === '-505005' || code === '-501000') {
          out = '结论：云环境是通的，问题只在函数名 / 部署这一层。\n' +
            '· 当前 AppID：' + (that.data.appId || '未知') + '\n' +
            '· 你填的函数名：' + fn + '\n' +
            '去云开发控制台 → 云函数，看列表里到底叫什么；一个都没有就是还没传上去（右键 cloudfunctions/barcode → 上传并部署：云端安装依赖）。'
        } else if (/-601001|-601002|-501023/.test(code)) {
          out = '结论：环境本身连不上，跟函数名无关。\n' +
            '· 当前 AppID：' + (that.data.appId || '未知') + '\n' +
            '开发者工具左上「云开发」看开通了没有、左上角环境名是什么；有多套环境的把「云环境 ID」填上，重启小程序再试。'
        } else {
          out = '探测返回' + (code ? '（errCode ' + code + '）' : '') + '：\n' + raw
        }
        that.setData({ testMsg: out })
      }
    })
  },

  /** 报错太长了手机上不好抄，一键复制出来发人看 */
  copyErr() {
    const t = String(this.data.testMsg || '')
    if (!t) return
    wx.setClipboardData({
      data: t,
      success() { ui.toast('已复制') }
    })
  },

  /** 把三行环境变量丢进剪贴板，云开发控制台里直接粘 */
  copyEnv() {
    wx.setClipboardData({
      data: ENV_TEXT,
      success() { ui.toast('已复制，粘到云函数的环境变量里') }
    })
  },

  /** 用当前输入拼一份临时配置，测通了再保存 */
  tempConf() {
    return {
      provider: this.data.provider,
      marketUrl: String(this.data.marketUrl || '').trim(),
      appCode: String(this.data.appCode || '').trim(),
      marketParam: String(this.data.marketParam || '').trim() || 'code',
      marketMethod: this.data.marketMethod || 'POST',
      marketBody: this.data.marketBody || 'form',
      key: String(this.data.key || '').trim(),
      appId: String(this.data.rollAppId || '').trim(),
      appSecret: String(this.data.appSecret || '').trim(),
      cloudFn: String(this.data.cloudFn || '').trim() || 'barcode',
      env: String(this.data.env || '').trim(),
      ak: String(this.data.ak || '').trim(),
      sk: String(this.data.sk || '').trim()
    }
  },

  /** 必填项没填全时给一句人话，返回空串表示可以继续 */
  check(conf) {
    if (conf.provider === 'market') {
      if (!conf.marketUrl) return '先填接口地址'
      if (!/^https?:\/\//i.test(conf.marketUrl)) return '接口地址要以 https:// 开头'
      if (!conf.appCode) return '先填 APPCODE'
    }
    if (conf.provider === 'jisu' && !conf.key) return '先填 appkey'
    if (conf.provider === 'mxnzp' && (!conf.appId || !conf.appSecret)) return 'app_id 和 app_secret 都要填'
    if (conf.provider === 'cloud' && (!!conf.ak !== !!conf.sk)) return 'AK 和 SK 要成对填'
    return ''
  },

  runTest() {
    const that = this
    const code = String(this.data.testCode || '').replace(/\s/g, '')
    if (!code) {
      ui.toast('先填个条码')
      return
    }
    const conf = this.tempConf()
    if (conf.provider === 'off') {
      ui.toast('先选一家数据来源')
      return
    }
    const bad = this.check(conf)
    if (bad) {
      ui.toast(bad)
      return
    }

    this.setData({ testing: true, testRes: null, testMsg: '' })
    barcode.lookup(code, { fresh: true, conf: conf }).then(function (res) {
      that.setData({ testing: false })
      if (res.status === 'hit') {
        const d = res.data || {}
        const hasImg = !!d.image
        // 图链多半是 http，小程序 3.x 的 <image> 已经不认 http 了，
        // 直接塞进去只会报协议错误加裂图；先空着，等落到本地再换上来
        that.setData({
          testRes: Object.assign({}, d, { image: '' }),
          testMsg: '通了，名称已取到' + (hasImg ? '，正在把商品图存到本机…' : '（这家库没给图片）') +
            (d.brand ? ' · 品牌 ' + d.brand : '')
        })
        if (!hasImg) return
        // 图链普遍会过期（百度这家只给 2 小时），当场落到本地再显示，看到的才是真图
        barcode.cacheImage(d.image).then(function (local) {
          if (!local) {
            that.setData({
              testMsg: '名称取到了，但商品图没存下来：' + (barcode.lastImageError() || '原因不明') +
                '\nhttp 图床只能靠云函数代取，确认云函数已部署最新代码（右键 → 上传并部署 → 所有文件）'
            })
            return
          }
          that.setData({
            testRes: Object.assign({}, d, { image: local }),
            testMsg: '通了：名称、商品图都拿到了，图已存到本机（以后扫同一件不再下载）'
          })
        })
        return
      }
      if (res.status === 'miss') {
        that.setData({ testMsg: '接口通了，但这条码库里查不到：' + (res.msg || '无信息') })
        return
      }
      if (res.status === 'off') {
        that.setData({ testMsg: '配置没填全，先把上面的必填项补上' })
        return
      }
      that.setData({ testMsg: res.msg || '查询失败' })
    })
  },

  save() {
    const conf = this.tempConf()
    const bad = this.check(conf)
    if (bad) {
      ui.toast(bad)
      return
    }
    const old = store.settings().bc || {}
    store.saveSettings({
      bc: Object.assign({}, old, {
        provider: conf.provider,
        marketUrl: conf.marketUrl,
        appCode: conf.appCode,
        marketParam: conf.marketParam,
        marketMethod: conf.marketMethod,
        marketBody: conf.marketBody,
        key: conf.key,
        appId: conf.appId,
        appSecret: conf.appSecret,
        cloudFn: conf.cloudFn,
        env: conf.env,
        ak: conf.ak,
        sk: conf.sk
      }),
      barcodeApi: conf.provider !== 'off'
    })
    ui.ok(conf.env !== old.env ? '已保存，重启小程序生效' : '已保存')
    setTimeout(this.goBack, 500)
  }
})
