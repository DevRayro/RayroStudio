import { MESH, isId, type Job } from '../shared/model'
import { check, cloud, Fault, latest, numeric, remote } from './roblox'
import { texturePng } from './texture'
import assemble from './assemble.luau'
import custom from './custom.luau'
import probe from './probe.luau'
import inspect from './inspect.luau'
import match from './match.luau'

export function geometry(data: ArrayBuffer) {
  check(
    data.byteLength >= 96 && data.byteLength % 96 === 0 && data.byteLength <= 96 * 4000,
    'Le modèle doit contenir 1 à 4 000 triangles avec coordonnées UV.',
  )
  const values = new Float32Array(data),
    rows: number[][] = []
  for (let i = 0; i < values.length; i += 8) {
    const row = Array.from(values.slice(i, i + 8))
    check(
      row.every((n) => Number.isFinite(n) && Math.abs(n) < 100),
      'Coordonnées 3D invalides.',
    )
    rows.push(row.slice(0, 5).map((n) => Number(n.toFixed(7))))
  }
  return rows
}
export function encodeConfig(input: unknown) {
  return btoa(
    Array.from(new TextEncoder().encode(JSON.stringify(input)), (v) => String.fromCharCode(v)).join(''),
  )
}
export function luau(
  job: Job,
  mode: NonNullable<Job['stage']>,
  version: string,
  model?: ArrayBuffer,
  diagnostic = false,
) {
  const cfg = encodeConfig({
    id: job.id,
    group: job.group,
    name: job.name,
    mesh: job.mesh,
    image: job.image,
    archive: mode === 'archiving' || (mode === 'verifying' && job.verifyAfter === 'archiving'),
    withdraw: mode === 'withdrawing' || (mode === 'verifying' && job.verifyAfter === 'withdrawing'),
    review: mode === 'verifying',
    marketId: job.marketId,
    expectedMesh: MESH,
  })
  const head =
    'local cfg=game:GetService("HttpService"):JSONDecode(buffer.tostring(game:GetService("EncodingService"):Base64Decode(buffer.fromstring("' +
    cfg +
    '"))))\n' +
    'assert(game.PlaceId==' +
    numeric(job.place) +
    ' and game.GameId==' +
    numeric(job.universe) +
    ' and game.PlaceVersion==' +
    numeric(version) +
    ',"VERSION_MISMATCH")\n'
  if (mode === 'verifying') {
    check(job.verifyAfter, 'Type de sauvegarde inconnu.')
    if (job.verifyAfter === 'assemble')
      return (
        head +
        inspect +
        '\n' +
        assemble +
        '\n' +
        'local review=prepare(workspace,cfg)\nif review.unchanged then\n' +
        'for _,obj in workspace:GetChildren() do if obj:IsA("Accessory") and obj:GetAttribute("RayroId")==cfg.id then local ok,result=pcall(inspectAccessory,obj) if ok then review.inspection=result end break end end\nend\nreturn review'
      )
    return head + assemble + '\nreturn prepare(workspace,cfg)'
  }
  if (mode === 'checking')
    return head + (diagnostic ? inspect + '\n' : 'local inspectAccessory=nil\n') + assemble + '\n' + probe
  if (mode === 'mesh') {
    check(model, 'Maillage introuvable.')
    const coords = JSON.stringify(geometry(model))
    return (
      head +
      custom +
      '\nlocal edit=customMesh(game:GetService("HttpService"):JSONDecode([==[' +
      coords +
      ']==]))\n' +
      'local result,id=game:GetService("AssetService"):CreateAssetAsync(edit,Enum.AssetType.Mesh,{CreatorType=Enum.AssetCreatorType.Group,CreatorId=tonumber(cfg.group),Name=cfg.name})\n' +
      'assert(result==Enum.CreateAssetResult.Success,"MESH_UPLOAD_FAILED")\nreturn {done=true,mesh=string.format("%.0f",id)}'
    )
  }
  return (
    head +
    assemble +
    '\n' +
    (mode === 'archiving' && job.automatic ? match + '\n' : '') +
    'local out=prepare(workspace,cfg)\nif not out.unchanged then game:GetService("AssetService"):SavePlaceAsync({PlaceId=game.PlaceId, SaveWithoutPublish=true}) end\nreturn out'
  )
}
export async function upload(job: Job, key: string, file: ArrayBuffer) {
  check(job.profile === job.group, 'Le profil ne correspond pas au créateur.')
  const png = await texturePng(file)
  const f = new FormData()
  // A Roblox Image gives the texture ID directly. A Decal would wrap a different ID.
  f.set(
    'request',
    JSON.stringify({
      assetType: 'Image',
      displayName: job.name,
      description: job.description,
      creationContext: { expectedPrice: 0, creator: { groupId: numeric(job.group) } },
    }),
  )
  f.set('fileContent', new Blob([png], { type: 'image/png' }), 'texture.png')
  const result = await remote(
    cloud + 'assets/v1/assets',
    { method: 'POST', headers: { 'x-api-key': key }, body: f },
    'Envoi de la texture',
  )
  const op = result.path || 'operations/' + result.operationId
  check(
    /^operations\/[\w-]+$/.test(op) && !op.endsWith('undefined'),
    'Vérifie la texture dans le Creator Hub avant de réessayer.',
  )
  return op as string
}
export async function textureStatus(job: Job, key: string) {
  check(job.op && /^operations\/[\w-]+$/.test(job.op))
  const op = await remote(
    cloud + 'assets/v1/' + job.op,
    { headers: { 'x-api-key': key } },
    'Lecture de la texture',
  )
  check(!op.error, 'Roblox a refusé la texture. Vérifie le format et les droits du groupe.')
  if (!op.done) return
  const result = op.response
  check(
    result?.assetType === 'Image' && isId(String(result.assetId)),
    'L’opération Roblox ne renvoie pas une image utilisable.',
  )
  return String(result.assetId)
}
export async function startTask(
  job: Job,
  key: string,
  stage: NonNullable<Job['stage']>,
  model?: ArrayBuffer,
  diagnostic = false,
  beforeDispatch?: () => Promise<void>,
) {
  const version = await latest(job, key)
  const root = 'universes/' + job.universe + '/places/' + job.place + '/versions/' + version
  const script = luau(job, stage, version, model, diagnostic)
  await beforeDispatch?.()
  const data = await remote(
    cloud + 'cloud/v2/' + root + '/luau-execution-session-tasks',
    {
      method: 'POST',
      headers: { 'x-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ script, timeout: '180s' }),
    },
    'Exécution dans UGC',
  )
  check(
    typeof data.path === 'string' &&
      data.path.startsWith('universes/' + job.universe + '/places/' + job.place + '/') &&
      /^[\w\/-]+$/.test(data.path),
    'Identifiant de tâche inattendu.',
  )
  return { version, task: data.path as string, stage }
}
const failures: Record<string, string> = {
  DUPLICATE: 'Plusieurs copies portent le même identifiant. Inspecte la place.',
  COPY_CONFLICT: 'Les propriétés de la copie ont changé. Vérifie la place avant de continuer.',
  ALREADY_ARCHIVED: 'Cette copie est déjà dans old.',
  NO_SPACE: 'Aucun emplacement libre dans la rangée de préparation.',
  VERSION_MISMATCH: 'La version de la place a changé. Recharge la dernière version.',
  COPY_MISSING: 'La copie est absente ou sa texture a changé.',
  TEMPLATE_CHANGED: 'Le maillage de template a changé.',
  MESH_UPLOAD_FAILED: 'Roblox a refusé le nouveau maillage. Vérifie les droits sur les assets.',
  CAMERA_MISSING: 'Les paramètres de miniature manquent dans template.',
  OLD_MISSING: 'Le dossier Workspace.old est introuvable.',
  TEMPLATE_MISSING: 'Workspace.template est introuvable.',
  HANDLE_MISSING: 'Handle ou FaceCenterAttachment manque dans le modèle.',
  MESH_MISSING: 'Handle.Mesh est introuvable.',
  SavePlaceAsync:
    'Sauvegarde refusée. Vérifie les permissions de la place et ferme toute session Team Create active.',
}
export async function taskStatus(job: Pick<Job, 'task'>, key: string) {
  check(job.task && /^[\w\/-]+$/.test(job.task))
  const t = await remote(
    cloud + 'cloud/v2/' + job.task,
    { headers: { 'x-api-key': key } },
    'Suivi de la place',
  )
  if (['QUEUED', 'PROCESSING'].includes(t.state)) return
  const out = t.output?.results?.[0]
  if (t.state !== 'COMPLETE' || !out?.done) {
    const reason = Object.keys(failures).find((x) => String(t.error?.message).includes(x))
    throw new Fault(
      reason
        ? failures[reason]
        : 'La tâche Roblox a échoué. Vérifie les accès Luau, le modèle et la sauvegarde.',
    )
  }
  return out
}
