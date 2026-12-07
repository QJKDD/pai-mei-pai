/* 把一条记录装饰成页面直接能用的字段（渐变缩略图、状态徽章、时间文案） */

const T = require('./time.js')

/* 类目 → 缩略图底色 / 占位图标。21 个行业大类一个不落，颜色按品类气质靠近 */
const BOTTLE = '/assets/icons/bottle_ffffff.png'
const JAR = '/assets/icons/jar_ffffff.png'
const POUCH = '/assets/icons/pouch_ffffff.png'
const SPARK = '/assets/icons/spark_ffffff.png'

const THUMB = {
  '玩具乐器': { bg: 'linear-gradient(140deg,#FFD6E4,#FFAFCA)', glyph: POUCH },
  '服饰内衣': { bg: 'linear-gradient(140deg,#B9EBD9,#84D6B8)', glyph: POUCH },
  '个护家清': { bg: 'linear-gradient(140deg,#FFD9C4,#FFB59B)', glyph: BOTTLE },
  '智能家居': { bg: 'linear-gradient(140deg,#F6DCC2,#E5BD97)', glyph: JAR },
  '生鲜': { bg: 'linear-gradient(140deg,#D6EFC9,#A9D98F)', glyph: JAR },
  '美妆': { bg: 'linear-gradient(140deg,#E6DBFF,#BCA6F2)', glyph: BOTTLE },
  '母婴宠物': { bg: 'linear-gradient(140deg,#CDE3FF,#A6C7F2)', glyph: JAR },
  '鲜花园艺': { bg: 'linear-gradient(140deg,#E4F0C9,#C4DE8F)', glyph: JAR },
  '本地生活': { bg: 'linear-gradient(140deg,#D8E7FF,#A8C4F0)', glyph: SPARK },
  '食品饮料': { bg: 'linear-gradient(140deg,#FFE5C4,#FFC98F)', glyph: POUCH },
  '3C数码家电': { bg: 'linear-gradient(140deg,#DCD5F5,#B7A9E6)', glyph: BOTTLE },
  '图书教育': { bg: 'linear-gradient(140deg,#E9E1F8,#C7B7E8)', glyph: JAR },
  '鞋靴箱包': { bg: 'linear-gradient(140deg,#EAD6BF,#CDA987)', glyph: POUCH },
  '虚拟充值': { bg: 'linear-gradient(140deg,#FFEFC4,#FFD98F)', glyph: SPARK },
  '运动户外': { bg: 'linear-gradient(140deg,#C9E9F5,#9BD2E8)', glyph: BOTTLE },
  '钟表配饰': { bg: 'linear-gradient(140deg,#DDE4F0,#B7C2D8)', glyph: BOTTLE },
  '珠宝文玩': { bg: 'linear-gradient(140deg,#F0E4C4,#D8BE8F)', glyph: SPARK },
  '医疗健康': { bg: 'linear-gradient(140deg,#D5F0EC,#A5DCD4)', glyph: JAR },
  '酒类': { bg: 'linear-gradient(140deg,#F0D5D5,#DCA8A8)', glyph: BOTTLE },
  '滋补保健': { bg: 'linear-gradient(140deg,#F0E0C9,#DCC09B)', glyph: JAR },
  '原料包装': { bg: 'linear-gradient(140deg,#E0E6DC,#B9C6B3)', glyph: POUCH },
  '其他': { bg: 'linear-gradient(140deg,#E7DFD3,#CFC2AE)', glyph: JAR }
}

const FALLBACK = THUMB['其他']

function thumbOf(cat) {
  return THUMB[cat] || FALLBACK
}

/**
 * 这张图能不能直接丢给 <image>：
 * 本地文件（wxfile / file: / http://usr）、https 原链、云存储 fileID 可以；
 * plain http 从基础库 3.x 起会被直接拒绝，会报「不再支持 HTTP 协议」并显示裂图。
 */
function imgOk(u) {
  const s = String(u || '')
  if (!s) return false
  if (/^https:/i.test(s)) return true
  if (/^cloud:\/\//i.test(s)) return true // 云图没来得及下回本机时先这么显示
  if (/^(wxfile:|file:|http:\/\/usr)/i.test(s)) return true
  return false
}

function decorate(p) {
  const it = Object.assign({}, p)
  const th = thumbOf(p.cat_l1)
  it.thumbBg = th.bg
  it.glyph = th.glyph
  // 老数据里可能存着 http 图链，这种当没图处理，免得渲染时报协议错误
  it.hasPhoto = imgOk(p.image_url)
  if (!it.hasPhoto) it.image_url = ''
  it.nameText = p.name || '待补录商品'
  it.statusText = p.status === 'shot' ? '已拍摄' : '未拍摄'
  it.badge = p.status === 'shot' ? 'done' : 'wait'
  it.catText = p.cat_l2 ? p.cat_l1 + ' · ' + p.cat_l2 : (p.cat_l1 || '其他')
  it.scanText = T.short(p.first_scan_at)
  it.subText = it.catText + ' · ' + it.scanText + (p.status === 'shot' ? ' 拍摄' : ' 收样')
  it.fullScan = T.full(p.first_scan_at)
  it.fullShot = p.shot_at ? T.full(p.shot_at) : ''
  it.merchantText = p.merchant || '未填写'
  return it
}

function decorateList(list) {
  return (list || []).map(decorate)
}

module.exports = {
  decorate: decorate,
  decorateList: decorateList,
  thumbOf: thumbOf,
  imgOk: imgOk
}
