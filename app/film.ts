export type Format = '9:16' | '1:1' | '16:9'
export type Layer = 'shirt' | 'pants' | 'graphic'
export type Pose = 'static' | 'idle' | 'walk' | 'wave' | 'spin' | 'float'
export type Mount = {
  mesh: string
  texture: string
  anchor: string
  frame: number[]
  offset: number[]
  scale: number[]
  size?: number[]
  tint: number[]
}
export type Garment = { file: string; name: string; id?: string; price?: number | null; thumb?: string }
export type EditItem = {
  id: string
  name: string
  image: string
  kind: number
  mode: 'mask' | 'object' | 'poster' | 'rigid'
  price?: number | null
  mount?: Mount
  privateFile?: string
  modelFile?: string
  texture?: string
  slot: 'Tête' | 'Visage' | 'Dos' | 'Torse' | 'Taille' | 'Épaules' | 'Main'
  scale: number
  y: number
  z: number
  angle: number
}
export type Framing = {
  focus: 'body' | 'face' | 'bust'
  zoom: number
  angle: number
  tilt: number
}
export type Clip = Framing & {
  card?: 'intro' | 'outro'
  picture?: string
  subtitle?: string
  code?: string
  price?: number | ''
  showPrice?: boolean
  id: string
  title: string
  duration: number
  items: EditItem[]
  pose: Pose
  torso: 'classic' | 'woman' | 'girl' | 'robloxGirl'
  classicArms?: boolean
  top: string
  pants: string
  skin: string
  arms: string
  clothing?: Partial<Record<Layer, Garment>>
  face?: Garment
  bg: string
  back: 'gradient' | 'solid' | 'grid'
  backdrop?: { file: string; name: string; x: number; y: number; scale: number; shade: number }
  turns: number
  text: string
  ink: string
  textPos: 'top' | 'bottom' | 'center'
  transition: 'cut' | 'flash' | 'fade' | 'push'
  movement: 'still' | 'in' | 'out' | 'path'
  destination?: Framing & { ease: 'smooth' | 'linear' }
  segment?: [number, number]
}
export type Film = {
  format: Format
  clips: Clip[]
  audio?: { file: string; name: string; volume: number; offset: number; fade?: number }
}
export const looks = [
  { name: 'R6 Studio', top: '#e5e4df', pants: '#e5e4df', skin: '#e5e4df', bg: '#c6d5f3' },
  { name: 'Iris', top: '#6753dc', pants: '#252339', skin: '#ffd6b2', bg: '#d9d4ff' },
  { name: 'Matcha', top: '#c6ec7c', pants: '#293733', skin: '#ac6446', bg: '#d8efd1' },
  { name: 'Pêche', top: '#ff8a80', pants: '#77566a', skin: '#ffd1b4', bg: '#ffd5c2' },
  { name: 'Minuit', top: '#242933', pants: '#39445f', skin: '#bb7759', bg: '#92bdf4' },
  { name: 'Nuage', top: '#e7edf8', pants: '#66768f', skin: '#f9ba84', bg: '#dde6f5' },
] as const
export function clip(n = 0): Clip {
  const { name, ...colors } = looks[0]
  return {
    id: crypto.randomUUID(),
    title: 'Tenue ' + (n + 1),
    items: [],
    duration: 3,
    pose: 'static',
    torso: 'classic',
    ...colors,
    arms: colors.skin,
    back: 'gradient',
    angle: 0,
    turns: 0,
    zoom: 1,
    tilt: 0,
    focus: 'body',
    text: '',
    ink: '#ffffff',
    textPos: 'bottom',
    transition: 'cut',
    movement: 'still',
  }
}
export function bodyParts(c: Pick<Clip, 'torso' | 'classicArms'>) {
  // Girl is the classic fitted torso (48474356) with block limbs. The separate
  // ROBLOX Girl bundle (376547767) is available only through explicit ID import.
  const body =
    c.torso === 'woman'
      ? 'woman'
      : c.torso === 'girl'
        ? 'girl'
        : c.torso === 'robloxGirl'
          ? 'girlBody'
          : 'torso'
  const arms = c.classicArms || c.torso === 'classic' || c.torso === 'girl' ? 'classic' : c.torso
  return {
    torso: body,
    leftarm: arms === 'classic' ? 'leftarm' : arms === 'robloxGirl' ? 'girlLeft' : 'womanLeft',
    rightarm: arms === 'classic' ? 'rightarm' : arms === 'robloxGirl' ? 'girlRight' : 'womanRight',
    leftleg: 'leftleg',
    rightleg: 'rightleg',
  } as const
}
export function attach(kind: number): EditItem['slot'] {
  if (kind === 42 || kind === 18) return 'Visage'
  if (kind === 45) return 'Torse'
  if (kind === 46) return 'Dos'
  if (kind === 47) return 'Taille'
  if (kind === 44) return 'Épaules'
  if (kind === 19) return 'Main'
  return 'Tête'
}
export function priceFor(c: Clip) {
  if (typeof c.price === 'number' && Number.isSafeInteger(c.price) && c.price >= 0) return c.price
  let sum = 0
  const items = [...c.items, ...Object.values(c.clothing || {}), ...(c.face ? [c.face] : [])]
  if (!items.length) return null
  for (const item of items) {
    if (item?.price == null || !Number.isSafeInteger(item.price) || item.price < 0) return null
    sum += item.price
  }
  return sum
}
export function card(kind: 'intro' | 'outro', group: string, picture: string): Clip {
  const open = kind === 'intro'
  return {
    ...clip(),
    card: kind,
    picture,
    title: open ? 'Introduction' : 'Écran de fin',
    duration: open ? 2.4 : 3,
    text: group,
    subtitle: open ? 'Mes tenues Roblox' : 'Rejoins le groupe sur Roblox',
    textPos: 'center',
    ink: '#ffffff',
    back: 'solid',
    bg: open ? '#5041af' : '#211f36',
    transition: 'fade',
  }
}
export const total = (f: Film) => f.clips.reduce((s, c) => s + c.duration, 0)
export function position(f: Film, t: number) {
  let start = 0
  for (const [index, c] of f.clips.entries()) {
    if (t < start + c.duration || index === f.clips.length - 1)
      return { index, start, c, fraction: Math.max(0, Math.min(1, (t - start) / c.duration)) }
    start += c.duration
  }
  throw Error('Aucune tenue dans le montage.')
}
export function size(format: Format, short: number) {
  const long = 2 * Math.round((short * 8) / 9)
  return format === '1:1' ? [short, short] : format === '9:16' ? [short, long] : [long, short]
}
export function removeClip(f: Film, index: number) {
  if (index < 0 || index >= f.clips.length) return
  f.clips.splice(index, 1)
  if (!f.clips.length) f.clips.push(clip())
}
export function seconds(value: number) {
  const tenths = Math.max(0, Math.floor(value * 10 + 1e-6))
  return (
    Math.floor(tenths / 600) +
    ':' +
    String(Math.floor(tenths / 10) % 60).padStart(2, '0') +
    '.' +
    (tenths % 10)
  )
}
