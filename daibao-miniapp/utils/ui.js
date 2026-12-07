/* 轻交互：toast / 震动 / 确认框，统一在这里，页面不各写一套 */

function toast(title, icon) {
  wx.showToast({ title: String(title || ''), icon: icon || 'none', duration: 1600 })
}

function ok(title) {
  wx.showToast({ title: String(title || ''), icon: 'success', duration: 1400 })
}

function vibrate(type) {
  try {
    wx.vibrateShort({ type: type || 'medium' })
  } catch (e) {}
}

/** 双段震动：重复扫到 / 校验失败时用 */
function buzz() {
  vibrate('medium')
  setTimeout(function () { vibrate('medium') }, 140)
}

function confirm(title, content, confirmText) {
  return new Promise(function (resolve) {
    wx.showModal({
      title: title,
      content: content || '',
      confirmText: confirmText || '确定',
      confirmColor: '#F0638A',
      cancelColor: '#6B5F57',
      success: function (res) { resolve(!!res.confirm) },
      fail: function () { resolve(false) }
    })
  })
}

function chooseAction(list) {
  return new Promise(function (resolve) {
    wx.showActionSheet({
      itemList: list,
      success: function (res) { resolve(res.tapIndex) },
      fail: function () { resolve(-1) }
    })
  })
}

module.exports = {
  toast: toast,
  ok: ok,
  vibrate: vibrate,
  buzz: buzz,
  confirm: confirm,
  chooseAction: chooseAction
}
