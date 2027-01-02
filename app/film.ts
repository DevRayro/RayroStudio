export type Format = '9:16' | '1:1' | '16:9'
export type Layer = 'shirt' | 'pants' | 'graphic'
export type Pose = 'static' | 'idle' | 'walk' | 'wave' | 'spin' | 'float'
export const surfaceMaps = ['normal', 'roughness', 'metalness', 'emissive'] as const
export type MapName = (typeof surfaceMaps)[number]
export type Maps = Partial<Record<MapName, { id: string; file?: string }>>
export type Wrap = {
  inner: string
  outer: string
  reference: number[]
  cage: number[]
  bind: number[]
  file?: string
}
export type MeshSpec = {
  mesh: string
  texture: string
  offset: number[]
  scale: number[]
  size?: number[]
  tint: number[]
  maps?: Maps
  // Roblox SurfaceAppearance.AlphaMode. A plain mesh has no SurfaceAppearance.
  alphaMode?: 0 | 1 | 2 | 3
  partColor?: number[]
  opacity?: number
}
export const maxPieces = 12
export type MeshPiece = MeshSpec & { frame: number[]; modelFile?: string; privateFile?: string }
export type Mount = MeshSpec & { anchor: string; frame: number[]; pieces?: MeshPiece[]; wrap?: Wrap }
export type Garment = { file: string; name: string; id?: string; price?: number | null; thumb?: string }
// Catalogue AssetType numbers differ from the BodyPart enum in a CharacterMesh.
export const characterKinds = [17, 27, 29, 28, 30, 31] as const
export const bodySlots = ['head', 'torso', 'leftarm', 'rightarm', 'leftleg', 'rightleg'] as const
export const bodyLabels = ['Head', 'Torso', 'Left arm', 'Right arm', 'Left leg', 'Right leg']
// Roblox ships a static SpecialMesh for compatible DynamicHead assets on R6.
// The catalogue ID/type stays intact. A classic and dynamic head share one slot.
export const bodyIndex = (kind: number) => (kind === 79 ? 0 : characterKinds.findIndex((v) => v === kind))
export const bodyMatches = (catalogueKind: number, modelKind: number) =>
  bodyIndex(catalogueKind) >= 0 && bodyIndex(catalogueKind) === bodyIndex(modelKind)
export const headSockets = ['FaceCenterAttachment', 'FaceFrontAttachment', 'HatAttachment', 'HairAttachment']
export const segmentSockets = [
  headSockets,
  [
    'LeftHipRigAttachment',
    'RightHipRigAttachment',
    'LeftShoulderRigAttachment',
    'RightShoulderRigAttachment',
    'NeckRigAttachment',
    'WaistCenterAttachment',
    'WaistBackAttachment',
    'WaistFrontAttachment',
    'BodyFrontAttachment',
    'BodyBackAttachment',
    'LeftCollarAttachment',
    'RightCollarAttachment',
    'NeckAttachment',
  ],
  ['LeftShoulderAttachment', 'LeftGripAttachment'],
  ['RightShoulderAttachment', 'RightGripAttachment'],
  ['LeftFootAttachment'],
  ['RightFootAttachment'],
]
// One complete chain occupies one body slot. The frame of every segment
// is relative to that slot's motor, including the wrist or ankle.
export type Segment = MeshPiece & { target?: { mesh: string; frame: number[]; file?: string } }
export type Assembly = { pieces: Segment[]; sockets: Record<string, number[]> }
export type BodyMesh = {
  mesh: string
  assembly?: Assembly
  base?: string
  overlay?: string
  baseFile?: string
  overlayFile?: string
  sockets?: Record<string, number[]>
  scale?: number[]
  offset?: number[]
}
export type EditItem = {
  id: string
  name: string
  image: string
  kind: number
  mode: 'mask' | 'object' | 'poster' | 'rigid' | 'body' | 'layered'
  body?: BodyMesh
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
  reveal?: boolean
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
// Keep a neutral unanimated base for stills, the fitting room and title cards.
export function clip(n = 0): Clip {
  const colors = { top: '#e5e4df', pants: '#e5e4df', skin: '#e5e4df', bg: '#7499c1' }
  return {
    id: crypto.randomUUID(),
    title: 'Outfit ' + (n + 1),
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
export function outfit(n = 0): Clip {
  return { ...clip(n), pose: 'idle', turns: 1, duration: 8, showPrice: true }
}
export const slotNames: Record<EditItem['slot'], string> = {
  Tête: 'Head',
  Visage: 'Face',
  Dos: 'Back',
  Torse: 'Chest',
  Taille: 'Waist',
  Épaules: 'Shoulders',
  Main: 'Hand',
}
export function bodyParts(c: Pick<Clip, 'torso' | 'classicArms'>) {
  // Keep the stored 'girl' key for the fitted Woman torso (48474356). The separate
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
  if (kind === 42 || kind === 18 || kind === 76 || kind === 77) return 'Visage'
  if (kind === 43 || kind === 45 || [64, 65, 67, 68].includes(kind)) return 'Torse'
  if ([66, 69, 70, 71, 72].includes(kind)) return 'Taille'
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
export function intro(picture = ''): Clip {
  return {
    ...clip(),
    card: 'intro',
    reveal: true,
    picture,
    title: 'Intro',
    duration: 2.1,
    text: 'OUTFITS',
    textPos: 'center',
  }
}
// Resolve on every edit so changes to the first outfit also change the opening.
// Existing title cards keep their independent background and typography.
export function leadOutfit(clips: Clip[], index: number) {
  return clips.find((c, i) => i > index && !c.card) || clips.find((c) => !c.card)
}

export function card(kind: 'intro' | 'outro', group: string, picture: string): Clip {
  const open = kind === 'intro'
  return {
    ...clip(),
    card: kind,
    picture,
    title: open ? 'Introduction' : 'End screen',
    duration: open ? 2.4 : 3,
    text: group,
    subtitle: open ? 'My Roblox outfits' : 'Join the group on Roblox',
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
  throw Error('There are no outfits in this project.')
}
export function size(format: Format, short: number) {
  const long = 2 * Math.round((short * 8) / 9)
  return format === '1:1' ? [short, short] : format === '9:16' ? [short, long] : [long, short]
}
export function removeClip(f: Film, index: number) {
  if (index < 0 || index >= f.clips.length) return
  f.clips.splice(index, 1)
  if (!f.clips.length) f.clips.push(outfit())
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
