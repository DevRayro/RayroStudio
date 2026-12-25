// Sampled from the supplied vertical clips, outside the silhouette and captions.
// Wall, midtone and floor are independent colours. Never mix them with the UI theme.
export const studios = [
  ['Sky', '#5d7da6', '#7499c1', '#bcd7e9'],
  ['Rose', '#853370', '#9f428a', '#e085c2'],
  ['Coral', '#b33d3c', '#ca524d', '#f59d85'],
  ['Orchid', '#8f2fcf', '#a942e4', '#e989fc'],
  ['Lime', '#54d835', '#69f448', '#b5ff81'],
  ['Ruby', '#360000', '#430003', '#8b0311'],
  ['Indigo', '#202d5d', '#283b74', '#6178b0'],
  ['Gold', '#918a05', '#a5a105', '#e6e606'],
  ['Night', '#020408', '#02030b', '#23222c'],
  ['Sand', '#8f6b4d', '#a68361', '#e5c59e'],
] as const
export function normalizeHex(value: string) {
  const result = /^#?([a-f0-9]{6}|[a-f0-9]{3})$/i.exec(value.trim())?.[1]
  return result
    ? '#' + (result.length === 3 ? [...result].map((c) => c + c).join('') : result).toLowerCase()
    : undefined
}
function mix(a: string, b: string, t: number) {
  return (
    '#' +
    [1, 3, 5]
      .map((i) =>
        Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
export function studioStops(hex: string): [number, string][] {
  const c = normalizeHex(hex) || studios[0][2]
  const studio = studios.find((s) => s[2] === c)
  const wall = studio?.[1] || mix(c, '#060511', 0.21),
    floor = studio?.[3] || mix(c, '#fffaff', 0.36)
  return [
    [0, wall],
    [0.28, mix(wall, c, 0.72)],
    [0.46, c],
    [0.54, mix(c, floor, 0.025)],
    [0.58, mix(c, floor, 0.12)],
    [0.6, mix(c, floor, 0.28)],
    [0.62, mix(c, floor, 0.49)],
    [0.65, mix(c, floor, 0.76)],
    [0.7, mix(c, floor, 0.92)],
    [0.98, floor],
  ]
}
// In the references the avatar pauses facing the camera on both sides of the turn.
export function showcaseTurn(t: number) {
  const x = Math.min(1, Math.max(0, (t - 0.105) / 0.79))
  const ramp = 0.09
  const edge = Math.min(x, 1 - x)
  const f = (edge < ramp ? (edge * edge) / (2 * ramp) : edge - ramp / 2) / (1 - ramp)
  return x <= 0.5 ? f : 1 - f
}
