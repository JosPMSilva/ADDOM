import { useEffect, useState } from 'react'

// The filename is only a fallback when the canvas cannot read the source.
const TRANSPARENT_FORMAT = /\.(png|webp|gif|svg)$/i

// Bound alpha inspection to a thumbnail: decoding a photo must not also allocate and scan a
// full-resolution canvas on the UI thread. Null leaves the filename fallback in charge.
export function hasTransparentPixels(src) {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        const scale = Math.min(1, 256 / Math.max(img.naturalWidth, img.naturalHeight))
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
        for (let i = 3; i < pixels.length; i += 4) {
          if (pixels[i] < 255) { resolve(true); return }
        }
        resolve(false)
      } catch {
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    img.src = src
  })
}

export function useFramedImage(src, label) {
  const fallback = TRANSPARENT_FORMAT.test(String(label || ''))
  const [result, setResult] = useState(null)
  useEffect(() => {
    let cancelled = false
    if (src) {
      hasTransparentPixels(src).then((detected) => {
        if (!cancelled) setResult({ src, fallback, framed: detected ?? fallback })
      })
    }
    return () => { cancelled = true }
  }, [src, fallback])
  // Do not paint a guessed frame and remove it a moment later on opaque PNGs. Key the
  // result to the source so a gallery change never borrows the previous image's frame.
  const ready = result?.src === src && result?.fallback === fallback
  return { framed: ready ? result.framed : false, ready }
}
