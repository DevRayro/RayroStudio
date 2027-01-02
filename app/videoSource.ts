// The session flag is only a hint. The server verifies the group grant and
// the model's actual child references on every authenticated request.
export async function videoSource<T>(
  linked: boolean,
  anonymous: () => Promise<T>,
  group: () => Promise<T>,
  filename: string,
) {
  function restricted(e: unknown) {
    const status = (e as { status?: number }).status
    if (status !== 403 && status !== 404) throw e
    return (e as Error).message
  }
  try {
    return await (linked ? group : anonymous)()
  } catch (first) {
    const reason = restricted(first)
    try {
      return await (linked ? anonymous : group)()
    } catch (second) {
      const other = restricted(second)
      throw Error((linked ? reason : other) + ' You can also add the original ' + filename + '.')
    }
  }
}

// Only skip canvas conversion for plain, non-interlaced 8-bit PNGs.
// The browser still decodes them and the Worker validates every chunk,
// checksum, pixel row, and dimension before committing a private file.
export function plainPng(data: ArrayBuffer) {
  const view = new DataView(data)
  if (
    data.byteLength < 57 ||
    view.getUint32(0) !== 0x89504e47 ||
    view.getUint32(4) !== 0x0d0a1a0a ||
    view.getUint32(8) !== 13 ||
    view.getUint32(12) !== 0x49484452 ||
    view.getUint8(24) !== 8 ||
    ![0, 2, 4, 6].includes(view.getUint8(25)) ||
    view.getUint16(26) !== 0 ||
    view.getUint8(28) !== 0
  )
    return false
  for (let at = 33, count = 0; at + 12 <= data.byteLength && count < 8191; count++) {
    const length = view.getUint32(at)
    const tag = view.getUint32(at + 4)
    if (tag === 0x49454e44) return count > 0 && !length && at + 12 === data.byteLength // IEND
    if (tag !== 0x49444154) return false // IDAT
    at += 12 + length
  }
  return false
}

// Keep compressed surfaces and verified geometry briefly in memory so that
// fitting, playing and exporting do not each download the same private file.
export class VideoMemory {
  private files = new Map<string, Blob | ArrayBuffer>()
  private bytes = 0
  constructor(private limit = 24 * 1024 * 1024) {}
  get(id: string) {
    return this.files.get(id)
  }
  keep(id: string, value: Blob | ArrayBuffer) {
    const size = value instanceof Blob ? value.size : value.byteLength
    if (!size || size > this.limit || this.files.has(id)) return
    while (this.files.size >= 36 || this.bytes + size > this.limit) {
      const first = this.files.keys().next().value!
      const old = this.files.get(first)!
      this.bytes -= old instanceof Blob ? old.size : old.byteLength
      this.files.delete(first)
    }
    this.files.set(id, value)
    this.bytes += size
  }
}
