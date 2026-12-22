import type { Film } from '../app/film'
import { isId } from '../shared/model'
import { check } from './roblox'

export const fileId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const file = (s: unknown) => typeof s === 'string' && fileId.test(s)
const point = (x: unknown, a: number, b: number) =>
  typeof x === 'number' && Number.isFinite(x) && x >= a && x <= b
const vector = (v: unknown, n = 3) =>
  Array.isArray(v) && v.length === n && v.every((x) => point(x, -500, 500))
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

export function requireFilmFiles(film: Film, sql: SqlStorage) {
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
      }
    }
  }
  const ids = [...needs.keys()]
  for (let n = 0; n < ids.length; n += 75) {
    const part = ids.slice(n, n + 75)
    const rows = sql
      .exec<{ id: string; kind: string }>(
        'SELECT id,kind FROM blobs WHERE id IN (' + part.map(() => '?').join(',') + ')',
        ...part,
      )
      .toArray()
    check(
      rows.length === part.length && rows.every((row) => needs.get(row.id)?.has(row.kind)),
      'Un fichier de ce montage est indisponible. Réimporte la photo, la tenue ou la piste concernée.',
      404,
    )
  }
}

export function validateFilm(value: unknown): asserts value is Film {
  const f = value as Film
  const reason = 'Ce montage contient une tenue ou un fichier non valide.'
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
    for (const i of c.items) {
      check(
        i &&
          text(i.name, 512) &&
          link(i.image) &&
          price(i.price) &&
          ['mask', 'object', 'poster', 'rigid'].includes(i.mode),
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
      if (i.mode === 'object' || i.mode === 'rigid') check(isId(i.id), reason)
      if (i.mode === 'rigid') {
        const m = i.mount
        check(
          m &&
            isId(m.mesh) &&
            (!m.texture || isId(m.texture)) &&
            text(m.anchor, 90) &&
            vector(m.frame, 12) &&
            vector(m.offset) &&
            vector(m.scale) &&
            (!m.size || vector(m.size)) &&
            vector(m.tint),
          reason,
        )
      }
    }
  }
}
