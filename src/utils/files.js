import { Capacitor } from '@capacitor/core'
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

export function isNativePlatform() {
  return Capacitor.isNativePlatform()
}

function base64ToBytes(base64) {
  const clean = String(base64 || '').replace(/^data:[^;]+;base64,/, '')
  if (typeof atob === 'function') {
    const binary = atob(clean)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
    return bytes
  }
  // Node fallback for tests/tools.
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(clean, 'base64'))
  throw new Error('This device cannot decode the file.')
}

// Downloads or shares a file already encoded as base64 (PDF, XLSX, CSV, JSON, ICS).
export async function saveBase64File(filename, base64, mimeType = 'application/octet-stream') {
  const clean = String(base64 || '').replace(/^data:[^;]+;base64,/, '')
  if (!clean) throw new Error('There is no file data to save.')
  if (isNativePlatform()) {
    const result = await Filesystem.writeFile({
      path: filename,
      data: clean,
      directory: Directory.Cache,
      recursive: true
    })
    try {
      await Share.share({
        title: filename,
        text: 'Dawn Planner export',
        url: result.uri,
        dialogTitle: 'Save or share your export'
      })
    } catch {
      // The file stays in the app cache if the share sheet is dismissed.
    }
    return { uri: result.uri, shared: true }
  }

  const bytes = base64ToBytes(clean)
  const blob = new Blob([bytes], { type: mimeType || 'application/octet-stream' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
  return { downloaded: true }
}

export async function saveTextFile(filename, content, mimeType = 'application/json') {
  if (isNativePlatform()) {
    const result = await Filesystem.writeFile({
      path: filename,
      data: String(content),
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
      recursive: true
    })
    try {
      await Share.share({
        title: filename,
        text: 'Dawn Planner export',
        url: result.uri,
        dialogTitle: 'Save or share your export'
      })
    } catch {
      // The file stays in the app cache if the share sheet is dismissed.
    }
    return { uri: result.uri, shared: true }
  }

  const blob = new Blob([String(content)], { type: `${mimeType};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
  return { downloaded: true }
}

export function pickTextFile(accept = '.json,.dawnbackup,application/json') {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.style.position = 'fixed'
    input.style.left = '-9999px'
    input.setAttribute('aria-hidden', 'true')

    const cleanup = () => {
      try {
        input.remove()
      } catch {
        // The element may already be detached.
      }
    }

    input.addEventListener('change', async () => {
      const file = input.files && input.files[0]
      cleanup()
      if (!file) {
        resolve(null)
        return
      }
      try {
        const text = await file.text()
        resolve({ name: file.name, text })
      } catch (error) {
        reject(error)
      }
    })

    input.addEventListener('cancel', () => {
      cleanup()
      resolve(null)
    })

    document.body.appendChild(input)
    input.click()
  })
}

export function pickImageFile(maxSize = 900) {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.style.position = 'fixed'
    input.style.left = '-9999px'

    const cleanup = () => {
      try {
        input.remove()
      } catch {
        // Ignore detached inputs.
      }
    }

    input.addEventListener('change', async () => {
      const file = input.files && input.files[0]
      cleanup()
      if (!file) {
        resolve(null)
        return
      }
      if (!file.type.startsWith('image/')) {
        reject(new Error('Please choose an image file.'))
        return
      }
      if (file.size > 12 * 1024 * 1024) {
        reject(new Error('That image is larger than 12 MB. Choose a smaller one.'))
        return
      }
      try {
        const dataUrl = await resizeImageFile(file, maxSize)
        resolve(dataUrl)
      } catch (error) {
        reject(error)
      }
    })

    input.addEventListener('cancel', () => {
      cleanup()
      resolve(null)
    })

    document.body.appendChild(input)
    input.click()
  })
}

export function pickImageFiles({ multiple = true, camera = false, maxSize = 1600, thumbSize = 360, limit = 10 } = {}) {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    if (multiple && !camera) input.multiple = true
    if (camera) input.setAttribute('capture', 'environment')
    input.style.position = 'fixed'
    input.style.left = '-9999px'
    input.setAttribute('aria-hidden', 'true')

    const cleanup = () => {
      try {
        input.remove()
      } catch {
        // Ignore detached inputs.
      }
    }

    input.addEventListener('change', async () => {
      const files = Array.from(input.files || [])
      cleanup()
      if (!files.length) {
        resolve([])
        return
      }
      if (files.length > limit) {
        reject(new Error(`Choose up to ${limit} photos at a time.`))
        return
      }
      try {
        const results = []
        for (const file of files) {
          if (!file.type.startsWith('image/')) {
            throw new Error('Please choose image files only.')
          }
          if (file.size > 12 * 1024 * 1024) {
            throw new Error('One image is larger than 12 MB. Choose a smaller one.')
          }
          const processed = await processImageFile(file, { maxSize, thumbSize })
          results.push({ ...processed, fileName: file.name || 'photo.jpg' })
        }
        resolve(results)
      } catch (error) {
        reject(error)
      }
    })

    input.addEventListener('cancel', () => {
      cleanup()
      resolve([])
    })

    document.body.appendChild(input)
    input.click()
  })
}

export function processImageFile(file, { maxSize = 1600, thumbSize = 360, quality = 0.82 } = {}) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('The image could not be read.'))
    reader.onload = () => {
      const image = new Image()
      image.onerror = () => reject(new Error('The image could not be opened.'))
      image.onload = () => {
        try {
          const scale = Math.min(1, maxSize / Math.max(image.width, image.height))
          const width = Math.max(1, Math.round(image.width * scale))
          const height = Math.max(1, Math.round(image.height * scale))
          const fullCanvas = document.createElement('canvas')
          fullCanvas.width = width
          fullCanvas.height = height
          const fullCtx = fullCanvas.getContext('2d')
          if (!fullCtx) {
            reject(new Error('Image editing is not available on this device.'))
            return
          }
          fullCtx.fillStyle = '#FFF8EF'
          fullCtx.fillRect(0, 0, width, height)
          fullCtx.drawImage(image, 0, 0, width, height)
          const dataUrl = fullCanvas.toDataURL('image/jpeg', quality)

          const thumbScale = Math.min(1, thumbSize / Math.max(image.width, image.height))
          const thumbWidth = Math.max(1, Math.round(image.width * thumbScale))
          const thumbHeight = Math.max(1, Math.round(image.height * thumbScale))
          const thumbCanvas = document.createElement('canvas')
          thumbCanvas.width = thumbWidth
          thumbCanvas.height = thumbHeight
          const thumbCtx = thumbCanvas.getContext('2d')
          thumbCtx.fillStyle = '#FFF8EF'
          thumbCtx.fillRect(0, 0, thumbWidth, thumbHeight)
          thumbCtx.drawImage(image, 0, 0, thumbWidth, thumbHeight)
          const thumbDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.76)

          const base64 = String(dataUrl).split(',')[1] || ''
          const bytes = Math.max(0, Math.floor((base64.length * 3) / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0))
          resolve({
            dataUrl,
            thumbDataUrl,
            mimeType: 'image/jpeg',
            width,
            height,
            thumbWidth,
            thumbHeight,
            bytes,
            originalSize: file.size || 0,
            originalName: file.name || 'photo.jpg'
          })
        } catch (error) {
          reject(error)
        }
      }
      image.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

export function resizeImageFile(file, maxSize = 900) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('The image could not be read.'))
    reader.onload = () => {
      const image = new Image()
      image.onerror = () => reject(new Error('The image could not be opened.'))
      image.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(image.width, image.height))
        const width = Math.max(1, Math.round(image.width * scale))
        const height = Math.max(1, Math.round(image.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          reject(new Error('Image editing is not available on this device.'))
          return
        }
        ctx.fillStyle = '#FFF8EF'
        ctx.fillRect(0, 0, width, height)
        ctx.drawImage(image, 0, 0, width, height)
        resolve(canvas.toDataURL('image/jpeg', 0.82))
      }
      image.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}
