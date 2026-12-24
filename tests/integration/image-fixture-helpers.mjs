import zlib from 'node:zlib'

function chunk(type, data = Buffer.alloc(0)) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(zlib.crc32(body))
  return Buffer.concat([length, body, crc])
}

// A 1x1 PNG of the given color type. The account runtime's images carry a metadata chunk before IDAT.
export function png(colorType, { trns = false, metadata = false } = {}) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(1, 0)
  header.writeUInt32BE(1, 4)
  header[8] = 8
  header[9] = colorType
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[colorType]
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header),
    ...(metadata ? [chunk('caBX', Buffer.alloc(64, 7))] : []), ...(trns ? [chunk('tRNS', Buffer.from([0, 0]))] : []),
    chunk('IDAT', zlib.deflateSync(Buffer.alloc(1 + channels))), chunk('IEND')])
}
