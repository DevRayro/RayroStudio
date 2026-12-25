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
    'The model must contain 1 to 4,000 triangles with UV coordinates.',
  )
  const values = new Float32Array(data),
    rows: number[][] = []
  for (let i = 0; i < values.length; i += 8) {
    const row = Array.from(values.slice(i, i + 8))
    check(
      row.every((n) => Number.isFinite(n) && Math.abs(n) < 100),
      'Invalid 3D coordinates.',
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
    check(job.verifyAfter, 'Unknown save type.')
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
    check(model, 'Mesh not found.')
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
  check(job.profile === job.group, 'The profile does not match the creator.')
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
    'Sending texture',
  )
  const op = result.path || 'operations/' + result.operationId
  check(
    /^operations\/[\w-]+$/.test(op) && !op.endsWith('undefined'),
    'Check the texture in the Creator Hub before trying again.',
  )
  return op as string
}
export async function textureStatus(job: Job, key: string) {
  check(job.op && /^operations\/[\w-]+$/.test(job.op))
  const op = await remote(cloud + 'assets/v1/' + job.op, { headers: { 'x-api-key': key } }, 'Texture reading')
  check(!op.error, 'Roblox refused the texture. Check the format and rights of the group.')
  if (!op.done) return
  const result = op.response
  check(
    result?.assetType === 'Image' && isId(String(result.assetId)),
    'Operation Roblox does not return a usable image.',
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
    'Execution in UGC',
  )
  check(
    typeof data.path === 'string' &&
      data.path.startsWith('universes/' + job.universe + '/places/' + job.place + '/') &&
      /^[\w\/-]+$/.test(data.path),
    'Unexpected task identifier.',
  )
  return { version, task: data.path as string, stage }
}
const failures: Record<string, string> = {
  DUPLICATE: 'Several copies have the same ID, inspect the place.',
  COPY_CONFLICT: 'The properties of the copy have changed. Check the place before continuing.',
  ALREADY_ARCHIVED: 'This copy is already in old.',
  NO_SPACE: 'No free location in the preparation row.',
  VERSION_MISMATCH: 'The place version changed. Reload the latest version.',
  COPY_MISSING: 'The copy is missing or its texture has changed.',
  TEMPLATE_CHANGED: 'Template mesh has changed.',
  MESH_UPLOAD_FAILED: 'Roblox refused the new mesh, checked for assets rights.',
  CAMERA_MISSING: 'The miniature settings are missing in template.',
  OLD_MISSING: 'The Workspace.old folder cannot be found.',
  TEMPLATE_MISSING: 'Workspace.template cannot be found.',
  HANDLE_MISSING: 'The template is missing Handle or FaceCenterAttachment.',
  MESH_MISSING: 'Handle.Mesh was not found.',
  SavePlaceAsync: 'Save rejected. Check the space permissions and closes any active Team Create session.',
}
export async function taskStatus(job: Pick<Job, 'task'>, key: string) {
  check(job.task && /^[\w\/-]+$/.test(job.task))
  const t = await remote(
    cloud + 'cloud/v2/' + job.task,
    { headers: { 'x-api-key': key } },
    'Follow-up of the place',
  )
  if (['QUEUED', 'PROCESSING'].includes(t.state)) return
  const out = t.output?.results?.[0]
  if (t.state !== 'COMPLETE' || !out?.done) {
    const reason = Object.keys(failures).find((x) => String(t.error?.message).includes(x))
    throw new Fault(
      reason
        ? failures[reason]
        : 'The Roblox task failed. Check Luau permissions, the template and place save settings.',
    )
  }
  return out
}
