// Client-side avatar processing: the server stores the bytes as-is, so we crop
// to a centered square and shrink to AVATAR_SIZE before uploading.

export const AVATAR_SIZE = 256

export interface ProcessedImage {
  blob: Blob
  filename: string
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('That file doesn’t look like an image we can read.'))
    }
    img.src = url
  })
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

/** Center-crop to a square, resize to 256 px and encode as WebP (JPEG where WebP encoding is unsupported). */
export async function squareAvatar(file: File): Promise<ProcessedImage> {
  // Any image the browser can decode works: it is re-encoded below.
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error('Choose an image file (PNG, JPEG or WebP).')
  }
  const img = await loadImage(file)
  const side = Math.min(img.naturalWidth, img.naturalHeight)
  if (side === 0) throw new Error('That image is empty.')
  const sx = (img.naturalWidth - side) / 2
  const sy = (img.naturalHeight - side) / 2

  const canvas = document.createElement('canvas')
  canvas.width = AVATAR_SIZE
  canvas.height = AVATAR_SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Your browser can’t process images.')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE)

  // Browsers that cannot encode WebP silently return PNG; fall back to JPEG then.
  const webp = await toBlob(canvas, 'image/webp', 0.9)
  if (webp && webp.type === 'image/webp') return { blob: webp, filename: 'avatar.webp' }
  const jpeg = await toBlob(canvas, 'image/jpeg', 0.9)
  if (jpeg) return { blob: jpeg, filename: 'avatar.jpg' }
  throw new Error('Couldn’t process that image.')
}
