const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

// Whether an image can hold transparent pixels, read from its bytes: true, false, or null when
// the format is not one ADDOM reads. A prompt that asks for a transparent background does not
// make the image tool return one, so the model is told what the file holds.
export function imageHasAlpha(bytes, mediaType = '') {
  if (!Buffer.isBuffer(bytes)) return null
  const type = String(mediaType || '').trim().toLowerCase()
  if (type === 'image/jpeg') return false
  if (type === 'image/png') return pngHasAlpha(bytes)
  if (type === 'image/webp') return webpHasAlpha(bytes)
  return null
}

// Color types 4 and 6 carry alpha; any other type is transparent only with a tRNS chunk,
// which comes before the first IDAT.
function pngHasAlpha(bytes) {
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return null
  let offset = 8
  while (offset + 8 <= bytes.length) {
    const length = bytes.readUInt32BE(offset)
    const type = bytes.toString('latin1', offset + 4, offset + 8)
    if (type === 'IHDR') {
      if (offset + 18 > bytes.length) return null
      const colorType = bytes[offset + 17]
      if (colorType === 4 || colorType === 6) return true
    } else if (type === 'tRNS') return true
    else if (type === 'IDAT' || type === 'IEND') return false
    offset += 12 + length
  }
  return null
}

// VP8X has an alpha flag; lossless VP8L has an alpha hint bit; lossy VP8 has no alpha.
function webpHasAlpha(bytes) {
  if (bytes.length < 21 || bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP') return null
  const chunk = bytes.toString('latin1', 12, 16)
  if (chunk === 'VP8X') return (bytes[20] & 0x10) !== 0
  if (chunk === 'VP8L') return bytes.length >= 25 ? ((bytes.readUInt32LE(21) >>> 28) & 1) === 1 : null
  if (chunk === 'VP8 ') return false
  return null
}
