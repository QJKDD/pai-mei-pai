# 拍没拍 · 带货样品管理小程序

抖音带货博主的样品管理工具，解决一件事：**商家寄来的样品，哪件拍了、哪件没拍，别再靠记忆。**

纯原生微信小程序（WXML / WXSS / JS，无 npm、无框架），扫码入库 → 自动带出商品名和商品图 → 按待拍/已拍管理 → 统计收样量。数据默认只存手机本地，云开发仅用于备份和条码接口代理。

> 本仓库不含任何密钥。条码数据来自第三方付费接口（百度智能云 · 云市场），需要你自己买、自己填，见 [第三节](#三买商品条码接口必读)。

**一年要花多少钱：¥10。** 理论上除了条码接口，别的都不花钱——小程序注册免费、云开发开发阶段有免费环境、代码 MIT 开源。接口按次买，`800 次 / ¥10` 一年有效，个人一年几百件样品够用（第一年还能先白嫖 50 次 ¥0 档）。唯一的例外是把小程序**正式发布上线**：免费云环境在上线后第 15 天到期，要继续用就得加 19.9 元/月（约 ¥239/年）——自己用、不上线就没有这笔。明细见 [第零节](#0-你要准备的东西)。

---

## 一、能做什么

| 功能 | 说明 |
|---|---|
| 扫码收样 | `camera mode="scanCode"` 常驻预览，扫完不跳页；底部白卡累计件数、缩略图、撤销上一件 |
| 自动认商品 | 条码 → 商品名 / 品牌 / 规格 / 厂商 / 商品图，扫完弹层已填好，只需选类目 + 填寄样商家 |
| 待拍 / 已拍 | 回传扫码、列表徽标、详情开关三处都能双向改状态，拍摄时间自动记 |
| 商品库 | 全部 / 待拍 / 已拍 + 21 个行业大类 + 子类目 + 搜索 |
| 任意区间统计 | 周 / 月 / 年，左右翻页或点中间选日期，区间是完整的（周一到周日、1 号到月末） |
| 导出 / 导入 | CSV（13 列，Excel 可改）+ JSON 整份备份；跨微信号搬家靠云存储 fileID 把图取回 |
| 云备份 / 恢复 | 文字进云数据库、商品图进云存储，同微信号换手机能搬回来 |
| 回收站 | 软删除、可恢复、可彻底删除 |

设计 token 在 `app.wxss` 顶部：奶油底 `#FBF6EC`、品牌粉 `#F0638A`、待拍 `#C07817`、已拍 `#2EA97D`。

---

## 二、跑起来（约 10 分钟）

### 0. 你要准备的东西

| 项 | 说明 | 花钱吗 |
|---|---|---|
| 微信开发者工具 | [下载](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html) 稳定版 | 免费 |
| 小程序 AppID | [mp.weixin.qq.com](https://mp.weixin.qq.com) 注册个人小程序，实名后拿到 AppID。扫码要用相机，**测试号不行** | 免费 |
| 百度智能云账号 | 买条码接口用，需实名 | 50 次免费试用，之后 800 次 ¥10 |
| 云开发环境 | 条码接口必须在服务端签名，所以要开一个云开发环境 | **开发阶段免费**（免费环境）；小程序上线后长期用才需付费 |

> **云开发要花钱吗？** 官方规则：每个还没有云环境的小程序账号可以创建一个**免费环境**，**小程序未发布上线期间不用续费**，配额与基础套餐一致（40,000 资源点/月）。但**一旦发布上线，免费环境在上线后第 15 天到期**，之后要继续用就得转成付费基础套餐（19.9 元/月，原价 39 元）。本项目只用到云函数 + 数据库 + 云存储，个人用量很小。细则以[官方计费页](https://developers.weixin.qq.com/miniprogram/dev/wxcloudservice/wxcloud/billing/Billing_Instructions)为准（免费体验活动官方标注截止 2026-12-31，后续如有调整看该页）。

### 1. 导入工程

微信开发者工具 → 导入项目 → 目录选**本仓库的 `daibao-miniapp/`** → AppID 填**你自己的**（仓库里 `project.config.json` 的 `appid` 已留空，导入时填你自己的；填测试号相机/扫码用不了）。

编译后应看到工作台（粉色头图 + 小熊）。

> `project.config.json` 里 `urlCheck: false`，即开发者工具不校验请求域名，所以电脑上第一次就能跑通。真机/正式版的域名问题见 [第五节](#五真机与正式版必须做的两件事)。

### 2. 开通云开发

开发者工具左上角「云开发」→ 开通 → 新建环境（名字随意，例如 `prod-xxx`）→ 记住环境 ID。

没付过费、也没有旧环境的账号会直接拿到**免费环境**，开发阶段不续费也能用；如果控制台让你选套餐，选最便宜的即可，上线后按需升级。

只做一件事：**云开发控制台 → 数据库 → 新建集合，名字 `backups`，权限选「仅创建者可读写」**（用于云备份；不用备份功能可以跳过）。云存储不用建，第一次传图会自动创建 `daibao-img/`。

### 3. 部署条码云函数

右键 `daibao-miniapp/cloudfunctions/barcode` → **上传并部署：云端安装依赖 → 改为「上传所有文件」**（不要选「云端安装依赖」，原因见 [4.3](#43-为什么这个云函数不用装任何依赖)）。

函数只有 `index.js` + `bce.js` + `package.json`，`dependencies` 是空的，怎么传都不会缺包。

### 4. 填条码接口密钥

小程序内：**我的 → 条码识别 → 数据源选「百度云市场」**，两种填法二选一：

- **省事**：页面上的 AK / SK 直接填，随请求带给云函数签名（存手机本地 storage，不上云、不入库）
- **稳妥**（推荐）：页面留空，改成云函数环境变量 —— 云开发控制台 → 云函数 → `barcode` → 版本与配置 → 环境变量：

```
BC_PROVIDER=baidu
BC_AK=你的AccessKey
BC_SK=你的SecretKey
```

填完点「**测一条**」（默认条码 `6942404210057`），出商品名就通了。

---

## 三、买商品条码接口（必读）

扫码只给一串数字，商品名和图必须靠外部条码库。**本项目用的是百度智能云 · 云市场这家：**

> ### 购买链接（我用的就是这个）
> **https://market.baidu.com/product/detail/9e886a35-58ce-4acf-85ff-bd6c600974b1**
>
> 商品名：`商品条码查询API_进口商品条码_商品条形码识别API`

价格（以页面当期为准）：

| 规格 | 价格 | 适合 |
|---|---|---|
| 50 次 | **¥0**（每账号限购一次，有效期 1 年） | 先验证够不够用 |
| 800 次 | ¥10 | 个人一年几百件，够 |
| 2000 次 | ¥20 | — |
| 1 万次 | ¥88 | 用量大 |
| 5 万 / 10 万 / 50 万 / 100 万 | ¥400 / ¥700 / ¥3000 / ¥5000 | 团队 |

### 怎么买

1. 打开上面的链接（要先登录百度智能云账号，**必须实名**，否则下不了单）
2. 规格选 **50 次 ¥0** 先试（一个账号只能白嫖一次，别浪费在瞎点上）
3. 点「立即购买」→ 同意《云市场服务协议》《商品服务协议》→ 支付（0 元也要走一遍下单）
4. 买完进 **买家中心 → 已购买的服务**，找到这个商品，点进去就是 **API 调试页**

### AK / SK 在哪

在「已购买的服务 → 对应 API」的页面上，那两个值叫 **应用密钥 / AccessKey / SecretKey**，就是本项目要的 `BC_AK` / `BC_SK`。

页面上找不到的话，用百度智能云账号级的密钥也行：控制台右上角 → 用户中心 → 安全认证 → **AccessKey**，同一个账号通用。

> ⚠️ **不要用 AppCode。** 这个商品页写着支持 AppCode，实测塞进签名头会报 `SignatureFormatInvalid`，只能走 AK/SK 做 BCE 签名。

### 接口长什么样

| 项 | 值 |
|---|---|
| 调用地址 | `https://barcode100.api.bdymkt.com/getBarcode` |
| 请求方式 | GET |
| 参数 | `code`（条码，如 `6942404210057`） |
| 认证 | 请求头 `x-bce-date` + `X-Bce-Signature`（BCE V1，HMAC-SHA256） |
| 成功标记 | 返回 `code == "0000"`，商品在 `appdata` 里 |
| 返回字段 | 名称 / 品牌 / 规格 / 厂商 / 产地 / 图片 `Image[0].Imageurl` |

签名算法在 `cloudfunctions/barcode/bce.js`（约 60 行，纯 Node `crypto`，无依赖）：`authPrefix = bce-auth-v1/{ak}/{时间}/{有效期}` → `signingKey = HMAC-SHA256-HEX(sk, authPrefix)` → 规范化请求 → `signature = HMAC-SHA256-HEX(signingKey, canonicalReq)`。

**部署前先在本机验签**（用的就是云函数那份 `bce.js`，本机通了云端基本就通）：

```bash
node daibao-miniapp/tools/test_baidu_barcode.js 你的AK 你的SK
# 换个条码
node daibao-miniapp/tools/test_baidu_barcode.js 你的AK 你的SK 6902538005141
# 买了别家的接口：再传 host、path
node daibao-miniapp/tools/test_baidu_barcode.js 你的AK 你的SK 6902538005141 barcode100.api.bdymkt.com /getBarcode
```

### 实测踩过的三个坑（代码里已经绕过了）

1. **认证头是 `X-Bce-Signature`，不是 `Authorization`。** 放 `Authorization` 里会报「Signature empty」。本项目两个头都发，换别家 BCE 网关也不会挂。
2. **商品图是 http 协议，且链接 2 小时过期。** 返回的 `http://www.api-yun.cn/getPic/...` 不是图片，是一段 HTML，图以 base64 内嵌在 `<img src="data:image...">` 里，解码是一张 300×300 JPEG。所以取图必须走云函数（云端发 http 不受小程序 https 限制），拿到后按 `bcimg_{条码}.jpg` 存本地，永不过期。
3. **查不到也扣次。** 所以查到的条码本地缓存 30 天，查不到的记 6 小时。别对着一个查不到的条码反复点「测一条」。

### 不想买百度这家？

`utils/barcode.js` 是五通道可切换的，换库只改配置，页面一行不用动。云函数里已经写好另外两家：

```
极速数据      BC_PROVIDER=jisu   BC_KEY=appkey
Roll 数据     BC_PROVIDER=mxnzp  BC_APP_ID=xxx  BC_APP_SECRET=xxx
```

| 通道 | 有图 | 费用 | 备注 |
|---|---|---|---|
| 百度云市场（本项目默认） | ✅ | 50 次 ¥0，800 次 ¥10 | 最省钱，但要云函数 |
| 极速数据 | ✅ | 160 元 / 1 万次起 | 用量大 |
| Roll 数据 | ❌ 只有文字 | 免费额度大 | 图自己拍 |
| 阿里云市场（APPCODE） | 看商家 | 2 元 / 100 次起 | 前端直连，不用云函数；但 APPCODE 会打进小程序包，有被盗刷风险 |

**完全不接接口也能用**：扫完手填一次名称，这个条码会被记住，下次同条码直接认出，手动成本递减。查询失败/没查到都走这条路，不会卡流程。

---

## 四、云函数怎么工作

```
小程序 ──callFunction──▶ 云函数 barcode ──HTTPS+签名──▶ barcode100.api.bdymkt.com
                            │
                            └─ imageUrl 分支：代取 http 图床，转 base64 回传
```

- 入参 `{ barcode }` → 返回 `{ hit:true, data:{...} }` 或 `{ hit:false, msg }`
- 入参 `{ imageUrl }` → 返回 `{ base64 }`，前端写成 `bcimg_{条码}.jpg`
- 字段翻译不改在云端，统一由 `utils/barcode.js` 的 `map()` 做，换服务商只改前端映射表
- `process.env.BC_*` 优先于页面传来的 AK/SK 之外没有别的配置

### 4.3 为什么这个云函数不用装任何依赖

早期版本 `require('wx-server-sdk')` 只为了调一次 `cloud.init()`。但函数实际只做两件事：发 HTTP 请求、把图取回转 base64，用 Node 自带 `https` / `http` / `zlib` 就够，不碰数据库、不取 openid。而 `wx-server-sdk` 那棵依赖树（含 `protobufjs`）一旦上传不全就报 `Cannot find module 'protobufjs/minimal'`（errCode -504002）。现在 `dependencies` 是空的，选「上传所有文件」永远不会缺包。

---

## 五、真机与正式版必须做的两件事

### 1. 服务器域名（只在真机/正式版需要）

开发者工具不校验域名，所以电脑上能跑不代表手机上能跑。

- **走云函数**（本项目默认）：小程序只调 `wx.cloud.callFunction`，**不需要配任何域名**
- **走前端直连**（阿里云 APPCODE 那一路）：去 [mp.weixin.qq.com](https://mp.weixin.qq.com) → 开发 → 开发管理 → 开发设置 → 服务器域名：
  ```
  request 合法域名        https://xxxx.market.alicloudapi.com   （照控制台「调用地址」抄）
  downloadFile 合法域名   商品图域名（不配也能显示，只是图存不到本机）
  ```

### 2. 云开发环境 ID

多套环境时，在小程序「我的 → 条码识别 → 云环境 ID」里填清楚。它只在 `wx.cloud.init` 启动时读一次，**改完要重启小程序**。

---

## 六、出问题先看这张表

「测一条」会把微信 errCode 和原始报文原样显示，还带一个「复制这段报错」按钮。

| 现象 / errCode | 原因 | 怎么修 |
|---|---|---|
| `-501000` / `-505005` | 函数在当前环境不存在 | 函数名必须是部署文件夹名 `barcode`；环境要建在**当前 AppID** 下 |
| `-504002` / `Cannot find module 'protobufjs/minimal'` | 云端还跑着依赖 `wx-server-sdk` 的旧代码 | 右键「上传并部署 → 所有文件」重传 |
| `-404013` / `-501002` | 执行超时 | 百度接口 8 秒没回，再点一次；频繁超时把 `BC_METHOD` 改 POST |
| `-601001` | 云环境 ID 填错 | 控制台左上角那串（形如 `prod-8gxxxxx`） |
| `-601023` | 云开发没初始化 | 开通环境后**重新编译** |
| 「没配 AK/SK」 | 函数通了但没密钥 | 设置页填 AK/SK，或配环境变量 `BC_AK` / `BC_SK` |
| `SignatureFormatInvalid` | 用了 AppCode，或签名头不对 | 只用 AK/SK；确认发的是 `X-Bce-Signature` |
| `Signature empty` / 401 | 签名头写在 `Authorization` 里 | 两个头都发（代码已处理），签名头默认 `host;x-bce-date` |
| 有名称没图片，正式版裂图 | 没开云开发，前端取 http 图被拦 | 部署云函数，走 `imageUrl` 分支 |
| 导入 CSV 中文乱码 | Excel「另存为」默认 GBK | 另存为「CSV UTF-8」，导入时会当场拦下提示 |

---

## 七、目录结构

```
daibao-miniapp/
├── app.js / app.json / app.wxss      # 入口、路由、tabBar、全局样式（设计 token 在顶部）
├── project.config.json / sitemap.json
├── assets/                           # 小熊图 + 全部图标 PNG（原生小程序不能内联 SVG）
├── pages/
│   ├── home/      工作台：头图、三格数字、两个大入口、最近收样
│   ├── scan/      扫码 + 收样弹层（自动填名称/图/品牌，选类目、填商家）
│   ├── result/    一次扫完的核对页
│   ├── library/   商品库：全部/待拍/已拍 + 类目横滑 + 搜索
│   ├── detail/    详情：大图、状态开关、收样→拍摄时间轴、补拍、删除
│   ├── edit/      编辑商品
│   ├── category/  21 大类 3 列 + 最近使用 + 搜索，管理模式可增删自定义
│   ├── bcset/     条码识别设置：选数据源、填 AK/SK、测一条、云环境 ID
│   ├── mine/      统计、导出导入、云备份、回收站
│   └── trash/     回收站
├── utils/
│   ├── store.js        数据层（唯一入口）+ 快照 dump / 合并 merge
│   ├── barcode.js      条码 → 商品信息（五通道 + 缓存 + 取图三条路）
│   ├── categories.js   21 大类 / 53 子类、关键词猜类目、老数据迁移
│   ├── csv.js          CSV 读写（RFC4180 子集）+ UTF-8/UTF-16/GBK 识别
│   ├── sync.js         云备份 / 云恢复
│   ├── transfer.js     导入：选文件 → 认编码 → 预演 → 落库 → 下云图
│   ├── imgcloud.js     商品图上下云
│   ├── media.js        选图/拍照落本地永久路径
│   ├── view.js / time.js / ui.js
├── cloudfunctions/barcode/           # 条码代理云函数（零依赖）
│   ├── index.js                      baidu（AK/SK 签名）/ jisu / mxnzp 三通道 + 取图
│   ├── bce.js                        BCE V1 签名（云函数与本地验签共用）
│   └── package.json                  dependencies 为空
└── tools/                            # 纯 Node 回归脚本，不需要装依赖
    ├── test_baidu_barcode.js         本机验签 + 打一条真实请求
    ├── check_img.js                  取图链路四种组合
    ├── check_import.js               CSV/备份文件往返、编码、去重、撤销
    ├── check_sync.js / check_sync_img.js
    ├── check_cats.js / check_migrate.js / check_period.js / check_scan_cats.js
    └── qa/                           打桩跑页面逻辑（mock wx）
```

跑回归：`cd daibao-miniapp && node tools/check_period.js`（同理替换文件名，全部应输出全绿）。

---

## 八、数据与隐私

- **主存手机本地**（`wx.setStorageSync`），云端只做备份，弱网也能用
- 云备份按 `_openid` 隔离，一个人一份；换微信号读不到别人的
- **备份里不含密钥**：`ak / sk / appCode / appSecret` 一律不落云
- 仓库里也没有密钥：真实 AK/SK 只在你的设置页或云函数环境变量里
- 卸载小程序 / 清缓存 = 本地数据清零，换手机请先「备份到云端」或「导出备份文件」

---

## 九、说明

- 本项目只是条码接口的客户端，接口内容、价格、可用性由服务商决定；换服务商按第三节换配置即可
- 与抖音/电商平台无关，不调用任何平台私有接口，纯本地工具
- 商品条码库对**进口货、白牌货、商家自制包装**覆盖有限，查不到是数据源边界，不是 bug
- 未经许可请勿将本项目用于商业代运营或二次售卖接口额度

文档细节（版本变更、云备份与跨号搬家的完整流程、真机验收清单）见 [`daibao-miniapp/README.md`](daibao-miniapp/README.md)。

## License

MIT
