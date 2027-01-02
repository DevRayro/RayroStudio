import * as T from 'three'
import type { MeshSpec } from './film'

// See https://create.roblox.com/docs/reference/engine/enums/AlphaMode
// The RGB behind zero alpha can be the *actual* colour of an opaque mesh.
// Upload the source image directly, without premultiplication or a canvas pass.
export function surfaceAlpha(mat: T.MeshStandardMaterial, spec: MeshSpec, skin = false) {
  mat.opacity = spec.opacity ?? 1
  mat.transparent = mat.opacity < 1
  if (!mat.map || skin) return mat // The body already has skin and classic layers composited.
  const mode = spec.alphaMode ?? (spec.maps || mat.transparent ? 1 : 3)
  if (mode === 1) {
    // SurfaceAppearance.Transparency is a cutout on an opaque part.
    mat.alphaTest = mat.transparent ? 0.001 : spec.alphaMode === 1 ? 0.5 : 0.16
    return mat
  }
  if (mode === 3 && !mat.transparent) return mat
  // Only the base colour sample changes. Keep lighting, all the other
  // authored maps and the skinning shader shared with the standard material.
  const blend =
    mode === 0
      ? 'mix(rayroBaseColor, diffuseColor.rgb * texel.rgb, texel.a)'
      : mode === 2
        ? 'mix(texel.rgb, diffuseColor.rgb * texel.rgb, texel.a)'
        : 'diffuseColor.rgb * texel.rgb'
  mat.customProgramCacheKey = () => 'rayro-surface-' + mode
  mat.onBeforeCompile = (shader) => {
    if (mode === 0) {
      const color = new T.Color().fromArray(spec.partColor || [1, 1, 1]).convertSRGBToLinear()
      shader.uniforms.rayroBaseColor = { value: color }
      shader.fragmentShader = 'uniform vec3 rayroBaseColor;\n' + shader.fragmentShader
    }
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      '{ vec4 texel = texture2D(map, vMapUv); diffuseColor.rgb = ' + blend + '; }',
    )
  }
  return mat
}
