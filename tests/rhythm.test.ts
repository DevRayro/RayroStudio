import { expect, it } from 'vitest'
import { peaks, pulse, rhythmPlan, tapped } from '../app/rhythm'

const rate = 16000
function signal(bpm: number, phase = 0.16, duration = 18) {
  const pcm = new Float32Array(Math.round(rate * duration))
  for (let i = 0; i < pcm.length; i++) pcm[i] = 0.024 * Math.sin((2 * Math.PI * 180 * i) / rate)
  for (let n = 0; ; n++) {
    const index = Math.round((phase + (n * 60) / bpm) * rate)
    if (index >= pcm.length) break
    const amplitude = n % 4 === 0 ? 0.85 : n % 2 ? 0.42 : 0.62
    for (let i = 0; i < 0.115 * rate && index + i < pcm.length; i++) {
      const t = i / rate
      pcm[i + index] += amplitude * Math.exp(-32 * t) * Math.sin(2 * Math.PI * (116 - 300 * t) * t)
    }
  }
  return pcm
}
it('detects a pulse and phase across tempo, stereo cancellation and an audio offset', () => {
  for (const tempo of [63, 76, 96, 107.5, 120, 128, 144, 177]) {
    const pcm = signal(tempo)
    const { hits } = peaks([pcm, pcm.map((n) => -n)], rate, 0.11)
    const r = pulse(hits)
    expect(r, tempo + ' bpm').toBeDefined()
    expect(Math.abs(r!.bpm - tempo), JSON.stringify(r)).toBeLessThan(0.25)
    expect(Math.abs(r!.phase - 0.05), JSON.stringify(r)).toBeLessThan(0.02)
  }
})
it('avoids inventing a pulse for silence or sustained notes', () => {
  for (const pcm of [
    new Float32Array(rate * 15),
    Float32Array.from({ length: rate * 8 }, (_, n) => 0.9 * Math.sin((2 * Math.PI * 176 * n) / rate)),
  ])
    expect(pulse(peaks([pcm], rate, 0).hits)).toBeUndefined()
  expect(tapped([50, 550, 1050, 1560, 2050, 2600, 3960])).toBeCloseTo(117.6, 0)
  expect(tapped([100, 630])).toBeUndefined()
})
it('aligns cuts absolutely without cumulative rounding error and preserves titles', () => {
  const clips = Array.from({ length: 60 }, (_, i) => ({
    duration: 2.33,
    card: i === 0 ? ('intro' as const) : i === 59 ? ('outro' as const) : undefined,
  }))
  const plan = rhythmPlan(clips, 137, 2, 0.07, true)!
  expect(plan.count).toBe(58)
  expect(plan.cuts[0].duration).toBe(2.33)
  expect(plan.cuts.at(-1)?.duration).toBe(2.33)
  for (const x of plan.cuts.filter((c) => !c.fixed)) {
    const beat = ((x.end - 0.07) * 137) / 60
    expect((Math.abs(beat - Math.round(beat)) * 60) / 137).toBeLessThan(0.0051)
  }
  expect(plan.cuts.reduce((s, c) => s + c.duration, 0)).toBeCloseTo(plan.total, 5)
  expect(rhythmPlan(clips, 181, 1, 0, false)).toBeUndefined()
  expect(
    rhythmPlan(clips, 40, 8, 0.27, false)?.cuts.every((c) => c.duration >= 0.5 && c.duration <= 12),
  ).toBe(true)
})
