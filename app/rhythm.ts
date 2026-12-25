import type { Clip } from './film'

type Hit = { at: number; power: number }
export type Rhythm = { bpm: number; phase: number; confidence: number }
type Shape = Pick<Clip, 'duration' | 'card'>
const scaled = (n: number, digits = 2) => Number(n.toFixed(digits))
const bounded = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const wrap = (v: number, period: number) => ((v % period) + period) % period
// Estimate a pulse in the portion heard at the beginning of the edit.
// Summing energies avoids cancellation in out-of-phase stereo recordings.
export function peaks(samples: Float32Array[], rate: number, offset: number) {
  const len = Math.min(...samples.map((x) => x.length))
  if (!samples.length || !Number.isFinite(rate) || rate < 1000 || !len || !Number.isFinite(offset))
    throw Error('Unreadable track.')
  const origin = Math.floor(wrap(offset, len / rate) * rate)
  const hop = Math.max(1, Math.round(rate * 0.01))
  const size = Math.floor(Math.min(len, rate * 60) / hop)
  const energy = new Float64Array(size),
    flux = new Float64Array(size)
  let peak = 0
  for (const wave of samples.slice(0, 2)) {
    let last = wave[origin]
    for (let i = 0; i < size; i++) {
      let rms = 0,
        edge = 0
      const base = origin + i * hop
      for (let n = 0; n < hop; n++) {
        const v = wave[(base + n) % len]
        rms += v * v
        edge += (v - last) * (v - last)
        last = v
      }
      energy[i] += Math.sqrt(rms / hop) + 0.45 * Math.sqrt(edge / hop)
      peak = Math.max(peak, energy[i])
    }
  }
  if (!Number.isFinite(peak) || peak < 0.0005) return { hits: [], duration: len / rate, wave: [] }
  let slow = 0,
    maxFlux = 0
  for (let i = 0; i < size; i++) {
    const amp = energy[i] / peak
    flux[i] = Math.max(0, amp - slow)
    slow = amp * 0.42 + slow * 0.58
    maxFlux = Math.max(maxFlux, flux[i])
  }
  const hits: Hit[] = []
  for (let i = 0; i < size; i++) {
    const height = flux[i]
    if (
      height < 0.075 * maxFlux ||
      height < 0.022 ||
      height < (flux[i - 1] || 0) ||
      height <= (flux[i + 1] || 0)
    )
      continue
    const at = (i * hop) / rate,
      power = Math.sqrt(height / maxFlux)
    const prev = hits.at(-1)
    if (prev && at - prev.at < 0.085) {
      if (power > prev.power) hits[hits.length - 1] = { at, power }
    } else hits.push({ at, power })
  }
  const wave = Array.from(energy, (v) => v / peak)
  return { hits, duration: len / rate, wave }
}
export function pulse(hits: Hit[]): Rhythm | undefined {
  if (hits.length < 5) return
  const span = hits.at(-1)!.at - hits[0].at
  if (span < 1.6) return
  const sum = hits.reduce((s, h) => s + h.power, 0)
  let best: Rhythm | undefined,
    high = 0
  function candidate(bpm: number) {
    const step = 60 / bpm
    const bins = Math.round(step / 0.0125)
    const scores = new Float64Array(bins)
    for (const hit of hits) {
      const slot = Math.round(((hit.at % step) * bins) / step)
      for (let n = -3; n <= 3; n++) scores[(slot + n + bins) % bins] += hit.power * (4 - Math.abs(n))
    }
    let main = 0
    for (let n = 1; n < bins; n++) if (scores[n] > scores[main]) main = n
    const offset = (main * step) / bins
    const radius = Math.min(0.052, step * 0.12)
    let weighted = 0,
      mass = 0,
      matches = 0
    for (const h of hits) {
      const delta = h.at - offset - Math.round((h.at - offset) / step) * step
      if (Math.abs(delta) > radius) continue
      const w = h.power * (1 - (delta / radius) ** 2)
      weighted += delta * w
      mass += w
      matches++
    }
    if (matches < 5 || !mass) return
    const fit = mass / sum
    const coverage = Math.min(1, matches / (1 + span / step))
    const score = fit * Math.sqrt(coverage)
    if (score <= high) return
    high = score
    const beat = wrap(offset + weighted / mass, step)
    best = {
      bpm: scaled(bpm),
      phase: scaled(beat > step - 0.009 ? 0 : beat, 3),
      confidence: scaled(score, 3),
    }
  }
  for (let n = 55; n <= 200; n++) candidate(n)
  if (!best) return
  const center = (best as Rhythm).bpm
  for (let n = -18; n <= 18; n++) candidate(center + n * 0.05)
  return high >= 0.35 ? best : undefined
}

export function tapped(hits: number[]): number | undefined {
  if (hits.length < 3) return
  const periods = hits
    .slice(1)
    .map((mark, i) => mark - hits[i])
    .filter((ms) => ms > 0)
    .sort((a, b) => a - b)
  const mid = periods[Math.floor(periods.length / 2)]
  if (!mid) return
  const stable = periods.filter((ms) => Math.abs(mid - ms) < mid * 0.2)
  if (stable.length < 2) return
  const bpm = (60000 * stable.length) / stable.reduce((a, b) => a + b, 0)
  if (bpm >= 40 && bpm <= 240) return scaled(bpm, 1)
}

// Snap absolute cut times instead of rounding every interval separately.
// This prevents drift in a 60-shot edit, also after title cards.
export function rhythmPlan(clips: Shape[], bpm: number, every: number, phase: number, keepTitles: boolean) {
  if (
    !Number.isFinite(bpm) ||
    bpm < 40 ||
    bpm > 240 ||
    ![1, 2, 4, 8].includes(every) ||
    !Number.isFinite(phase)
  )
    return
  const step = 60 / bpm,
    beat = wrap(phase, step)
  const span = step * every
  if (span < 0.5 || span > 12) return
  let time = 0
  const cuts = clips.map((c) => {
    const begin = time
    const fixed = !!c.card && keepTitles
    if (fixed) time += c.duration
    else {
      const offset = beat - Math.round((beat - time) / step) * step
      let end = offset + span
      if (end - time < 0.495) end += step
      if (end - time > 12) end -= step
      time = scaled(end)
    }
    const duration = fixed ? c.duration : bounded(scaled(time - begin), 0.5, 12)
    time = scaled(begin + duration, 3)
    return { fixed, begin, end: time, duration }
  })
  return { cuts, total: time, span, count: cuts.filter((t) => !t.fixed).length }
}
export async function inspectSound(url: string, offset: number) {
  const r = await fetch(url, { redirect: 'error' })
  if (!r.ok) throw Error('Track not available.')
  const data = await r.arrayBuffer()
  const ctx = new OfflineAudioContext(1, 1, 16000)
  const buffer = await ctx.decodeAudioData(data)
  const sampled = peaks(
    Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, i) => buffer.getChannelData(i)),
    buffer.sampleRate,
    offset,
  )
  return { estimate: pulse(sampled.hits), duration: sampled.duration, wave: sampled.wave }
}
