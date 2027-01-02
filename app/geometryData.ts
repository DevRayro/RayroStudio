import * as T from 'three'

// Keep the original origin, units and UVs. Copy the full-detail draw range
// once, without the overlapping triangles of lower levels of detail.
export function geometryData(geo: T.BufferGeometry, limit: number) {
  const { position, uv } = geo.attributes
  if (!uv || !position || uv.count !== position.count)
    throw Error('The UV coordinates of this mesh are missing.')
  const first = geo.drawRange.start
  const count = Math.min(geo.drawRange.count, (geo.index?.count || position.count) - first)
  if (count <= 0 || count % 3 !== 0 || count > limit * 3)
    throw Error('Choose a model with 1 to ' + limit + ' triangles.')
  if (!geo.attributes.normal) geo.computeVertexNormals()
  const { normal } = geo.attributes
  const out = new Float32Array(count * 8)
  const point = new T.Vector3()
  for (let i = 0; i < count; i++) {
    const v = geo.index?.getX(i + first) ?? i + first
    if (v >= position.count) throw Error('Invalid mesh index.')
    point.fromBufferAttribute(position, v)
    out.set(
      [point.x, point.y, point.z, uv.getX(v), uv.getY(v), normal.getX(v), normal.getY(v), normal.getZ(v)],
      i * 8,
    )
  }
  if (!out.every(Number.isFinite)) throw Error('Invalid mesh coordinates.')
  const edge = new T.Vector3(),
    other = new T.Vector3()
  for (let i = 0; i < out.length; i += 24) {
    point.fromArray(out, i)
    edge.fromArray(out, i + 8).sub(point)
    other.fromArray(out, i + 16).sub(point)
    if (edge.cross(other).lengthSq() > 0) return out
  }
  throw Error('This mesh has no visible triangles.')
}
