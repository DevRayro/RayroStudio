import * as T from 'three'
import { api } from './state'
import { makeTexture, loadImage } from './mesh'
import type { EditItem } from './film'

export async function accessory(item: EditItem) {
  const doc = await api<{ obj: string; mtl: string; textures: string[] }>('3d?id=' + item.id)
  const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js')
  const url = (key: string) => '/api/part?key=' + encodeURIComponent(key)
  const [obj, mtl] = await Promise.all(
    [doc.obj, doc.mtl].map(async (k) => {
      const r = await fetch(url(k))
      if (!r.ok) throw Error('Modèle Roblox inaccessible.')
      return r.text()
    }),
  )
  const root = new OBJLoader().parse(obj)
  const palette = new Map<string, T.Material>()
  for (const part of mtl.split(/^newmtl\s+/gm).slice(0, 30)) {
    const name = part.split(/\r?\n/)[0].trim()
    const texture = part.match(/^map_Kd\s+(.+)/m)?.[1]?.trim()
    const key = doc.textures.find((x) => texture?.includes(x)) || doc.textures[0]
    const rgb = part.match(/^Kd\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/m)
    const color = rgb && !key ? new T.Color(+rgb[1], +rgb[2], +rgb[3]) : new T.Color(1, 1, 1)
    if (name)
      palette.set(
        name,
        new T.MeshStandardMaterial({
          map: key ? makeTexture(await loadImage(url(key)), true) : null,
          color,
          side: T.DoubleSide,
          alphaTest: 0.1,
        }),
      )
  }
  root.traverse((o) => {
    if (o instanceof T.Mesh) {
      const convert = (m: T.Material) => palette.get(m.name) || m
      o.material = Array.isArray(o.material) ? o.material.map(convert) : convert(o.material)
    }
  })
  const box = new T.Box3().setFromObject(root)
  const size = box.getSize(new T.Vector3())
  const k =
    (item.scale *
      (item.slot === 'Visage' ? 1.28 : item.slot === 'Dos' ? 2.5 : item.slot === 'Torse' ? 2 : 1.6)) /
    Math.max(size.x, size.y, size.z, 0.001)
  const center = box.getCenter(new T.Vector3())
  root.position.copy(center.negate())
  const group = new T.Group()
  group.add(root)
  group.scale.setScalar(k)
  const loc: Record<EditItem['slot'], number[]> = {
    Visage: [0, 0.58],
    Tête: [0.6, -0.03],
    Dos: [0, -0.82],
    Torse: [0, 0.57],
    Taille: [-0.9, 0],
    Épaules: [0.75, 0],
    Main: [-1.1, 0.33],
  }
  const [y, z] = loc[item.slot]
  group.position.set(0, y + item.y, z + item.z)
  group.rotation.y = (item.angle * Math.PI) / 180
  return group
}
