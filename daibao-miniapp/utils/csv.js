/* ============================================================
   CSV 读写 + 文本编码识别
   ------------------------------------------------------------
   只做「我们导出的表能原样导回来」这件事，不做通用表格引擎：

   · 解析按 RFC 4180 的实用子集：双引号包裹、字段里的逗号/换行、
     连续两个引号表示一个引号、CRLF / LF / CR 三种行尾都认。
   · 编码只认三种：UTF-8（带/不带 BOM）、UTF-16 LE/BE（Excel 的
     「Unicode 文本」）、其余一律判成 GBK 并让用户另存。
     小程序拿不到 GBK 解码器（TextDecoder 不支持 gbk），
     与其乱码进库，不如在门口拦住。
   ============================================================ */

/* ---------- 写 ---------- */

/** 一个单元格。统一加引号最稳，Excel 也认，不用判断要不要转义 */
function cell(v) {
  const s = v === null || v === undefined ? '' : String(v)
  return '"' + s.replace(/"/g, '""') + '"'
}

/** 表头 + 二维数组 → CSV 文本（CRLF 行尾，Windows 下的 Excel 最省心） */
function stringify(head, rows) {
  const lines = [(head || []).map(cell).join(',')]
  ;(rows || []).forEach(function (r) {
    lines.push((r || []).map(cell).join(','))
  })
  return lines.join('\r\n')
}

/* ---------- 读 ---------- */

function trim(s) {
  return String(s === null || s === undefined ? '' : s).replace(/^[\s\u3000]+|[\s\u3000]+$/g, '')
}

/**
 * CSV 文本 → {head: [列名], rows: [[单元格]]}
 * 空行（整行都是空白）直接丢掉，行号只用于报错提示，不在这里还原。
 */
function parseTable(text) {
  const s = String(text || '').replace(/^\ufeff/, '')
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  let started = false // 这一行有没被触碰过，用来区分「空行」和「一个空字段」
  let i = 0

  function endField() {
    row.push(field)
    field = ''
  }

  function endRow() {
    endField()
    // 完全空的一行不要（导出文件末尾常有 CRLF，Excel 另存也可能多出空行）
    const blank = row.length === 1 && trim(row[0]) === ''
    if (!blank) rows.push(row)
    row = []
    started = false
  }

  while (i < s.length) {
    const c = s.charAt(i)
    if (quoted) {
      if (c === '"') {
        if (s.charAt(i + 1) === '"') {
          field += '"'
          i += 2
          continue
        }
        quoted = false
        i++
        continue
      }
      field += c
      i++
      continue
    }
    if (c === '"') {
      quoted = true
      started = true
      i++
      continue
    }
    if (c === ',') {
      endField()
      started = true
      i++
      continue
    }
    if (c === '\r' || c === '\n') {
      if (c === '\r' && s.charAt(i + 1) === '\n') i++
      i++
      endRow()
      continue
    }
    field += c
    started = true
    i++
  }
  // 收尾：最后一行没有换行符时也要落地
  if (field !== '' || row.length || started) endRow()

  if (!rows.length) return { head: [], rows: [] }
  return {
    head: rows[0].map(trim),
    rows: rows.slice(1)
  }
}

/* ---------- 列名认领：按名字找列，不认位置 ----------
   用户在 Excel 里把列前后拖一下、中间插一列「成本价」都很正常，
   位置一挪就对不上了，所以只认表头文字。
   别名表覆盖我们自己导出的叫法 + 常见改法 + 英文原字段名。 */
const ALIAS = {
  barcode: ['条码', '条形码', '商品条码', 'barcode', 'ean', 'upc'],
  name: ['商品名称', '商品名', '名称', '品名', 'name', '标题'],
  brand: ['品牌', 'brand'],
  spec: ['规格', '净含量', 'spec'],
  merchant: ['商家', '店铺', '商家名称', '寄样商家', 'merchant'],
  catL1: ['行业大类', '大类', '一级类目', '品类', 'cat_l1', '行业'],
  catL2: ['子类目', '二级类目', '子类', 'cat_l2'],
  status: ['状态', '拍摄状态', 'status'],
  firstScan: ['收样时间', '入库时间', '收样日期', '收货时间', 'first_scan_at'],
  shotAt: ['拍摄时间', '拍照时间', 'shot_at'],
  scanCount: ['被扫次数', '扫描次数', '扫了几次', 'scan_count'],
  note: ['备注', '说明', 'note', 'remark'],
  cloudImage: ['云图ID', '云图id', '云图', '图片ID', 'fileID', 'cloud_image']
}

/** 表头 → 每个字段落在第几列，找不到给 -1 */
function mapColumns(head) {
  const out = {}
  const h = (head || []).map(function (x) { return trim(x).toLowerCase().replace(/\s+/g, '') })
  Object.keys(ALIAS).forEach(function (k) {
    out[k] = -1
    const names = ALIAS[k]
    for (let i = 0; i < names.length; i++) {
      const want = names[i].toLowerCase().replace(/\s+/g, '')
      const hit = h.indexOf(want)
      if (hit >= 0) {
        out[k] = hit
        return
      }
    }
  })
  return out
}

/* ---------- 编码识别与解码 ---------- */

/** 分块 String.fromCharCode，避免一次 apply 太多参数被引擎拒 */
function codesToString(codes) {
  let out = ''
  const CHUNK = 4096
  for (let i = 0; i < codes.length; i += CHUNK) {
    out += String.fromCharCode.apply(null, codes.slice(i, i + CHUNK))
  }
  return out
}

function decodeUtf8(u8, start) {
  const codes = []
  let i = start || 0
  while (i < u8.length) {
    const b = u8[i]
    if (b < 0x80) {
      codes.push(b)
      i++
      continue
    }
    let n = 0
    let cp = 0
    if (b >= 0xC2 && b <= 0xDF) {
      n = 1
      cp = b & 0x1F
    } else if (b >= 0xE0 && b <= 0xEF) {
      n = 2
      cp = b & 0x0F
    } else if (b >= 0xF0 && b <= 0xF4) {
      n = 3
      cp = b & 0x07
    } else {
      codes.push(0xFFFD)
      i++
      continue
    }
    if (i + n >= u8.length) {
      codes.push(0xFFFD)
      break
    }
    let ok = true
    for (let k = 1; k <= n; k++) {
      const c = u8[i + k]
      if ((c & 0xC0) !== 0x80) {
        ok = false
        break
      }
      cp = (cp << 6) | (c & 0x3F)
    }
    if (!ok) {
      codes.push(0xFFFD)
      i++
      continue
    }
    if (cp > 0xFFFF) {
      cp -= 0x10000
      codes.push(0xD800 + (cp >> 10), 0xDC00 + (cp & 0x3FF))
    } else {
      codes.push(cp)
    }
    i += n + 1
  }
  return codesToString(codes)
}

/** 是不是一份合法的 UTF-8（GBK 中文第二字节常落在 0x40-0x7E，一撞就露馅） */
function validUtf8(u8) {
  let i = 0
  while (i < u8.length) {
    const b = u8[i]
    if (b < 0x80) {
      i++
      continue
    }
    let n = 0
    if (b >= 0xC2 && b <= 0xDF) n = 1
    else if (b >= 0xE0 && b <= 0xEF) n = 2
    else if (b >= 0xF0 && b <= 0xF4) n = 3
    else return false
    if (i + n >= u8.length) return false
    for (let k = 1; k <= n; k++) {
      if ((u8[i + k] & 0xC0) !== 0x80) return false
    }
    i += n + 1
  }
  return true
}

function decodeUtf16(u8, little) {
  const codes = []
  for (let i = 0; i + 1 < u8.length; i += 2) {
    codes.push(little ? u8[i] | (u8[i + 1] << 8) : (u8[i] << 8) | u8[i + 1])
  }
  return codesToString(codes)
}

function toBytes(buf) {
  if (!buf) return null
  if (typeof buf === 'string') return null
  if (typeof ArrayBuffer !== 'undefined' && buf instanceof ArrayBuffer) return new Uint8Array(buf)
  if (buf.buffer && typeof ArrayBuffer !== 'undefined' && buf.buffer instanceof ArrayBuffer) {
    return new Uint8Array(buf.buffer, buf.byteOffset || 0, buf.byteLength || buf.buffer.byteLength)
  }
  return null
}

/**
 * 字节 → 文本。返回 {ok, text, encoding, reason}
 * ok=false 时 reason 是给用户看的话，页面直接弹出来。
 */
function decode(buf) {
  if (typeof buf === 'string') {
    return { ok: true, text: buf.replace(/^\ufeff/, ''), encoding: 'text' }
  }
  const u8 = toBytes(buf)
  if (!u8) return { ok: false, encoding: 'unknown', text: '', reason: '这个文件读不出来' }
  if (!u8.length) return { ok: false, encoding: 'empty', text: '', reason: '文件是空的' }

  // UTF-8 BOM
  if (u8.length >= 3 && u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) {
    return { ok: true, text: decodeUtf8(u8, 3), encoding: 'utf-8' }
  }
  // UTF-16（Excel「Unicode 文本」/ 记事本另存）
  if (u8.length >= 2 && u8[0] === 0xFF && u8[1] === 0xFE) {
    return { ok: true, text: decodeUtf16(u8, true), encoding: 'utf-16le' }
  }
  if (u8.length >= 2 && u8[0] === 0xFE && u8[1] === 0xFF) {
    return { ok: true, text: decodeUtf16(u8, false), encoding: 'utf-16be' }
  }
  // 没有 BOM：能当 UTF-8 读就读，读不了按 GBK 拒
  if (validUtf8(u8)) {
    return { ok: true, text: decodeUtf8(u8, 0), encoding: 'utf-8' }
  }
  return {
    ok: false,
    encoding: 'gbk',
    text: '',
    reason: '这个 CSV 是 GBK 编码（Excel 点「另存为」默认就是它），中文会乱码。\n' +
      '在 Excel 里选「另存为 → CSV UTF-8（逗号分隔）」再试一次。'
  }
}

module.exports = {
  cell: cell,
  stringify: stringify,
  parseTable: parseTable,
  mapColumns: mapColumns,
  decode: decode,
  validUtf8: validUtf8
}
