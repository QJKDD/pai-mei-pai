/* 选图 / 拍照并落到本地永久路径（临时路径重启就没了，必须 saveFile） */

function pickImage(source) {
  return new Promise(function (resolve) {
    const done = function (tempPath) {
      try {
        wx.getFileSystemManager().saveFile({
          tempFilePath: tempPath,
          success(res) { resolve(res.savedFilePath || tempPath) },
          fail() { resolve(tempPath) }
        })
      } catch (e) {
        resolve(tempPath)
      }
    }

    if (source === 'camera') {
      wx.chooseMedia({
        count: 1,
        mediaType: ['image'],
        sourceType: ['camera'],
        sizeType: ['compressed'],
        camera: 'back',
        success(res) {
          done(res.tempFiles[0].tempFilePath)
        },
        fail() { resolve('') }
      })
      return
    }

    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['camera', 'album'],
      sizeType: ['compressed'],
      camera: 'back',
      success(res) {
        done(res.tempFiles[0].tempFilePath)
      },
      fail() { resolve('') }
    })
  })
}

function preview(path) {
  if (!path) return
  wx.previewImage({ urls: [path], current: path })
}

module.exports = {
  pickImage: pickImage,
  preview: preview
}
