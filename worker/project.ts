import {
  bodyIndex,
  headSockets,
  segmentSockets,
  maxPieces,
  surfaceMaps,
  type MapName,
  type MeshSpec,
  type Film,
} from '../app/film'
import { isId } from '../shared/model'
import { layeredKinds, rigidKinds } from '../app/imports'
import { check } from './roblox'
import { attachmentKinds } from './fileScope'

export const fileId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const file = (s: unknown) => typeof s === 'string' && fileId.test(s)
const point = (x: unknown, a: number, b: number) =>
  typeof x === 'number' && Number.isFinite(x) && x >= a && x <= b
const vector = (v: unknown, n = 3) =>
  Array.isArray(v) && v.length === n && v.every((x) => point(x, -500, 500))
const meshSpec = (m: MeshSpec) =>
  isId(m.mesh) &&
  (m.texture === undefined || m.texture === '' || isId(m.texture)) &&
  vector(m.offset) &&
  vector(m.scale) &&
  (!m.size || vector(m.size)) &&
  vector(m.tint) &&
  (m.alphaMode === undefined || [0, 1, 2, 3].includes(m.alphaMode)) &&
  (m.partColor === undefined ||
    (m.alphaMode === 0 && vector(m.partColor) && m.partColor.every((v) => point(v, 0, 1)))) &&
  (m.opacity === undefined || point(m.opacity, 0, 1)) &&
  (m.maps === undefined ||
    (!!m.maps &&
      typeof m.maps === 'object' &&
      !Array.isArray(m.maps) &&
      Object.entries(m.maps).every(
        ([key, ref]) => surfaceMaps.includes(key as MapName) && ref && isId(ref.id) && file(ref.file),
      )))
const text = (value: unknown, max = 256) => typeof value === 'string' && value.length <= max
const link = (v: unknown) => {
  if (!v) return true
  if (typeof v !== 'string' || v.length > 2048) return false
  if (v.startsWith('/api/file/')) return file(v.slice(10)) || /^texture-[1-9]\d{0,15}$/.test(v.slice(10))
  try {
    const url = new URL(v)
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      /^([a-z0-9-]+\.)+rbxcdn\.com$/.test(url.hostname)
    )
  } catch {
    return false
  }
}
const price = (v: unknown) => v == null || v === '' || point(v, 0, 1e12)
const color = (v: unknown) => typeof v === 'string' && /^#[a-f0-9]{6}$/i.test(v)

export function requireFilmFiles(film: Film, sql: SqlStorage, group: string) {
  const needs = new Map<string, Set<string>>()
  function need(id: string | undefined, kinds = ['image']) {
    if (!id || !fileId.test(id)) return
    const other = needs.get(id)
    needs.set(id, new Set(kinds.filter((kind) => !other || other.has(kind))))
  }
  function pic(link?: string) {
    if (link?.startsWith('/api/file/')) need(link.slice(10), ['image', 'backdrop'])
  }
  need(film.audio?.file, ['audio'])
  for (const c of film.clips) {
    need(c.backdrop?.file, ['image', 'backdrop'])
    pic(c.picture)
    for (const g of [...Object.values(c.clothing || {}), c.face]) {
      need(g?.file)
      pic(g?.thumb)
    }
    for (const item of c.items) {
      pic(item.image)
      if (item.mode === 'mask') {
        need(item.privateFile)
        need(item.modelFile, ['mesh'])
      } else if (item.mode === 'rigid' || item.mode === 'layered') {
        // The December production editor saved rigid pairs as mesh / image.
        need(item.modelFile, ['rigid', 'mesh'])
        need(item.privateFile, ['surface', 'image'])
        need(item.mount?.wrap?.file, ['wrap'])
        for (const m of [item.mount, ...(item.mount?.pieces || [])]) {
          for (const map of Object.values(m?.maps || {})) need(map.file, ['surface'])
        }
        for (const piece of item.mount?.pieces || []) {
          need(piece.modelFile, ['rigid'])
          need(piece.privateFile, ['surface'])
        }
      } else if (item.mode === 'body') {
        need(item.modelFile, ['rigid'])
        need(item.body?.baseFile, ['surface'])
        need(item.body?.overlayFile, ['surface'])
        for (const piece of item.body?.assembly?.pieces || []) {
          need(piece.modelFile, ['rigid'])
          need(piece.privateFile, ['surface'])
          need(piece.target?.file, ['rigid'])
          for (const map of Object.values(piece.maps || {})) need(map.file, ['surface'])
        }
      }
    }
  }
  const ids = [...needs.keys()]
  for (let n = 0; n < ids.length; n += 75) {
    const part = ids.slice(n, n + 75)
    const rows = attachmentKinds(sql, group, part)
    check(
      rows.length === part.length && rows.every((row) => needs.get(row.id)?.has(row.kind)),
      'A file is missing or has the wrong type. Check the outfit, photo or audio track.',
      404,
    )
  }
}

export function validateFilm(value: unknown): asserts value is Film {
  const f = value as Film
  const reason = 'This project contains an invalid item or file.'
  check(
    ['9:16', '1:1', '16:9'].includes(f?.format) &&
      Array.isArray(f.clips) &&
      f.clips.length > 0 &&
      f.clips.length <= 60,
    reason,
  )
  check(new Set(f.clips.map((c) => c?.id)).size === f.clips.length, reason)
  if (f.audio) {
    const audio = f.audio
    check(
      file(audio.file) &&
        text(audio.name, 512) &&
        point(audio.volume, 0, 1) &&
        point(audio.offset, 0, 600) &&
        point(audio.fade ?? 0, 0, 3),
      reason,
    )
  }
  for (const c of f.clips) {
    check(
      c &&
        file(c.id) &&
        text(c.title) &&
        Array.isArray(c.items) &&
        c.items.length <= 24 &&
        point(c.duration, 0.49, 12),
      reason,
    )
    check(
      ['classic', 'girl', 'woman', 'robloxGirl'].includes(c.torso) &&
        ['body', 'face', 'bust'].includes(c.focus) &&
        ['still', 'in', 'out', 'path'].includes(c.movement),
      reason,
    )
    if (c.movement === 'path' || c.destination !== undefined) {
      const end = c.destination
      check(
        end &&
          !c.card &&
          c.movement === 'path' &&
          ['body', 'face', 'bust'].includes(end.focus) &&
          ['smooth', 'linear'].includes(end.ease) &&
          point(end.zoom, 0.5, 1.75) &&
          point(end.tilt, -30, 30) &&
          point(end.angle, -180, 180),
        reason,
      )
    }
    if (c.segment !== undefined) {
      check(
        Array.isArray(c.segment) &&
          c.segment.length === 2 &&
          c.segment.every((p) => point(p, 0, 1)) &&
          c.segment[1] - c.segment[0] >= 0.000001,
        reason,
      )
    }
    check(
      ['static', 'idle', 'walk', 'wave', 'spin', 'float'].includes(c.pose) &&
        ['cut', 'fade', 'push', 'flash'].includes(c.transition) &&
        ['gradient', 'solid', 'grid'].includes(c.back),
      reason,
    )
    check(
      point(c.turns, -2, 2) &&
        point(c.zoom, 0.5, 1.75) &&
        point(c.angle, -180, 180) &&
        point(c.tilt, -30, 30),
      reason,
    )
    check([c.top, c.pants, c.arms, c.skin, c.bg, c.ink].every(color), reason)
    check(
      text(c.text) &&
        text(c.subtitle ?? '') &&
        text(c.code ?? '') &&
        link(c.picture) &&
        price(c.price) &&
        ['top', 'center', 'bottom'].includes(c.textPos),
      reason,
    )
    check(!c.card || ['intro', 'outro'].includes(c.card), reason)
    check(c.reveal === undefined || (c.reveal === true && c.card === 'intro'), reason)
    if (c.backdrop !== undefined) {
      const b = c.backdrop
      check(
        b &&
          file(b.file) &&
          text(b.name, 256) &&
          point(b.x, 0, 1) &&
          point(b.y, 0, 1) &&
          point(b.scale, 1, 3) &&
          point(b.shade, 0, 0.8),
        reason,
      )
    }
    for (const g of [...Object.values(c.clothing || {}), ...(c.face ? [c.face] : [])]) {
      check(g && file(g.file) && text(g.name, 512) && link(g.thumb) && price(g.price), reason)
    }
    const body = new Set<number>()
    for (const i of c.items) {
      check(
        i &&
          text(i.name, 512) &&
          link(i.image) &&
          price(i.price) &&
          ['mask', 'object', 'poster', 'rigid', 'body', 'layered'].includes(i.mode),
        reason,
      )
      check(isId(i.id) || file(i.id) || /^mask-[1-9]\d{0,15}$/.test(i.id), reason)
      check(
        ['Tête', 'Visage', 'Dos', 'Torse', 'Taille', 'Épaules', 'Main'].includes(i.slot) &&
          point(i.y, -3, 3) &&
          point(i.z, -3, 3) &&
          point(i.angle, -180, 180) &&
          point(i.scale, 0.15, 3),
        reason,
      )
      if (i.mode === 'mask')
        check(
          (!i.modelFile || file(i.modelFile)) &&
            (file(i.privateFile) || isId(i.texture)) &&
            (!i.privateFile || file(i.privateFile)) &&
            (!i.texture || isId(i.texture)),
          reason,
        )
      if (i.mode === 'object' || i.mode === 'rigid' || i.mode === 'layered') check(isId(i.id), reason)
      if (i.mode === 'body') {
        const b = i.body
        const index = bodyIndex(i.kind)
        check(
          b &&
            isId(i.id) &&
            index >= 0 &&
            !body.has(index) &&
            isId(b.mesh) &&
            file(i.modelFile) &&
            (b.base === undefined ? b.baseFile === undefined : isId(b.base) && file(b.baseFile)) &&
            (b.overlay === undefined
              ? b.overlayFile === undefined
              : isId(b.overlay) && file(b.overlayFile)) &&
            (b.scale === undefined || (index === 0 && vector(b.scale) && b.scale.every((v) => v > 0))) &&
            (b.offset === undefined || (index === 0 && vector(b.offset))) &&
            (b.sockets === undefined ||
              (index === 0 &&
                b.sockets &&
                typeof b.sockets === 'object' &&
                !Array.isArray(b.sockets) &&
                Object.entries(b.sockets).every(([key, v]) => headSockets.includes(key) && vector(v)))),
          reason,
        )
        if (b.assembly !== undefined) {
          const a = b.assembly
          check(
            a &&
              !b.base &&
              !b.overlay &&
              !b.scale &&
              !b.offset &&
              !b.sockets &&
              Array.isArray(a.pieces) &&
              a.pieces.length === (index === 0 ? 1 : index === 1 ? 2 : 3) &&
              a.pieces.every(
                (p) =>
                  p &&
                  meshSpec(p) &&
                  vector(p.frame, 12) &&
                  file(p.modelFile) &&
                  (p.texture ? file(p.privateFile) : p.privateFile === undefined) &&
                  (p.target === undefined ||
                    (p.target && file(p.target.file) && isId(p.target.mesh) && vector(p.target.frame, 12))),
              ) &&
              a.pieces[0].mesh === b.mesh &&
              a.pieces[0].modelFile === i.modelFile &&
              a.sockets &&
              typeof a.sockets === 'object' &&
              !Array.isArray(a.sockets) &&
              Object.entries(a.sockets).every(
                ([name, v]) => segmentSockets[index].includes(name) && vector(v, 12),
              ) &&
              (index !== 1 ||
                segmentSockets[1].every((name) => !name.endsWith('RigAttachment') || a.sockets[name])),
            reason,
          )
        }
        body.add(index)
      }
      if (i.mode === 'rigid' || i.mode === 'layered') {
        const m = i.mount
        const w = m?.wrap
        check(
          i.mode === 'layered'
            ? w &&
                (layeredKinds.has(i.kind) || rigidKinds.has(i.kind)) &&
                isId(w.inner) &&
                isId(w.outer) &&
                file(w.file) &&
                file(i.modelFile) &&
                !m?.pieces &&
                vector(w.reference, 12) &&
                vector(w.cage, 12) &&
                vector(w.bind, 12)
            : w === undefined,
          reason,
        )
        // Old projects only have Roblox IDs. A saved copy must be complete.
        check(
          m &&
            (!m.maps || file(i.modelFile)) &&
            ((i.modelFile === undefined && i.privateFile === undefined) ||
              (file(i.modelFile) &&
                (m.texture || i.privateFile !== undefined ? file(i.privateFile) : true))) &&
            meshSpec(m) &&
            text(m.anchor, 90) &&
            vector(m.frame, 12) &&
            (m.pieces === undefined ||
              (file(i.modelFile) &&
                Array.isArray(m.pieces) &&
                m.pieces.length < maxPieces &&
                m.pieces.every(
                  (part) =>
                    part &&
                    meshSpec(part) &&
                    vector(part.frame, 12) &&
                    file(part.modelFile) &&
                    (part.texture ? file(part.privateFile) : part.privateFile === undefined),
                ))),
          reason,
        )
      }
    }
  }
}
