import { Capacitor } from '@capacitor/core'
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

export function isNativePlatform() {
  return Capacitor.isNativePlatform()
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
