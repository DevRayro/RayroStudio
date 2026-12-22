import type { Clip } from '../app/film'
type Frame = Pick<NonNullable<Clip['backdrop']>, 'x' | 'y' | 'scale'>
// Fill the whole frame and preserve the aspect ratio. Crop at the source
// so a panoramic photo never creates a canvas wider than the project.
export function backdropFrame(iw: number, ih: number, w: number, h: number, b: Frame) {
  const ratio = Math.max(w / iw, h / ih) * b.scale
  const width = Math.min(iw, w / ratio),
    height = Math.min(ih, h / ratio)
  return { x: (iw - width) * b.x, y: (ih - height) * b.y, width, height }
}
export const unit = (x: number) => Math.max(0, Math.min(1, x))
export function placeBackdrop(point: number, extent: number) {
  return extent > 1 - 1e-8 ? 0.5 : unit((point - extent / 2) / (1 - extent))
}
export function copyBackdrop(target: Clip, source: Clip) {
  target.bg = source.bg
  target.back = source.back
  if (source.backdrop) target.backdrop = { ...source.backdrop }
  else delete target.backdrop
}
