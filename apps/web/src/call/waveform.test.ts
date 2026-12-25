import { describe, expect, it } from 'vitest'
import { fitLevels, measureLevels } from './waveform.ts'

describe('recording waveform', () => {
  it('measures loudness per part, silence as 0 and the loudest parts as 1', () => {
    const samples = new Float32Array(400)
    samples.fill(0.5, 100, 200) // speech in the second quarter
    samples.fill(0.25, 300, 400) // quieter speech at the end
    const levels = measureLevels([samples], 4)
    expect(levels[0]).toBe(0)
    expect(levels[1]).toBe(1)
    expect(levels[2]).toBe(0)
    expect(levels[3]).toBeCloseTo(0.5)
  })
  it('keeps brief speech visible when most of the recording is silent', () => {
    const samples = new Float32Array(6000)
    samples.fill(0.5, 1000, 1050)
    const levels = measureLevels([samples])
    expect(levels.slice(100, 105)).toEqual([1, 1, 1, 1, 1])
    expect(levels.filter(level => level > 0)).toHaveLength(5)
    expect(measureLevels([new Float32Array(6000)])).toEqual(Array(600).fill(0))
  })
  it('mixes the channels and gives nothing for no audio', () => {
    expect(measureLevels([new Float32Array([0.5, 0.5]), new Float32Array([0.5, 0.5])], 1)).toEqual([1])
    expect(measureLevels([], 10)).toEqual([])
    expect(measureLevels([new Float32Array(10)], 2)).toEqual([0, 0])
  })
  it('fits the levels to the bars, each bar the loudest of its part', () => {
    expect(fitLevels([0, 0.2, 1, 0.1, 0, 0], 3)).toEqual([0.2, 1, 0])
    expect(fitLevels([0.3], 3)).toEqual([0.3, 0.3, 0.3])
    expect(fitLevels([], 3)).toEqual([])
  })
})
