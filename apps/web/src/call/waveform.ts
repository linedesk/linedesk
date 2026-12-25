// The recording's waveform: how loud it is along the call, drawn as thin bars in the player's track. The browser
// decodes the file once per call (through the API, `?through=1`: same origin) and keeps the levels in memory.

/** Levels measured per recording, before they are fitted to the track's width. */
export const LEVEL_COUNT = 600
/** A larger file is not decoded for its waveform (about 40 minutes of call audio); the plain track stays. */
export const WAVEFORM_MAX_BYTES = 40 * 1024 * 1024
const DECODE_RATE = 8000

/**
 * Loudness in `count` equal parts of the audio (all channels mixed), 0 to 1. The loudest parts (the top 2 %) are 1,
 * so one cough does not flatten the rest; silence stays 0.
 */
export function measureLevels(channels: Float32Array[], count = LEVEL_COUNT): number[] {
  const length = channels[0]?.length ?? 0
  if (!length || count <= 0) return []
  const rms: number[] = []
  for (let i = 0; i < count; i++) {
    const from = Math.floor((i * length) / count)
    const to = Math.max(from + 1, Math.floor(((i + 1) * length) / count))
    let sum = 0
    for (let s = from; s < to && s < length; s++) {
      let v = 0
      for (const channel of channels) v += channel[s] ?? 0
      v /= channels.length
      sum += v * v
    }
    rms.push(Math.sqrt(sum / (to - from)))
  }
  const sorted = [...rms].sort((a, b) => a - b)
  // A mostly silent call can have a zero 98th percentile despite containing speech.
  const top = sorted[Math.floor(sorted.length * 0.98)] || sorted[sorted.length - 1] || 0
  if (top <= 0) return rms.map(() => 0)
  return rms.map(v => Math.min(1, v / top))
}

/** The levels fitted to `bars` bars: each bar shows the loudest level of its part. */
export function fitLevels(levels: number[], bars: number): number[] {
  if (!levels.length || bars <= 0) return []
  const out: number[] = []
  for (let b = 0; b < bars; b++) {
    const from = Math.floor((b * levels.length) / bars)
    const to = Math.max(from + 1, Math.floor(((b + 1) * levels.length) / bars))
    let max = 0
    for (let i = from; i < to && i < levels.length; i++) max = Math.max(max, levels[i] ?? 0)
    out.push(max)
  }
  return out
}

const cache = new Map<string, Promise<number[] | null>>()

/** The levels of the recording at `src`, or null when there are none to show (too large, not decodable, offline). */
export function recordingLevels(src: string): Promise<number[] | null> {
  let levels = cache.get(src)
  if (!levels) {
    levels = decodeLevels(src)
    cache.set(src, levels)
    // A failure is not kept: the next visit of the call tries again.
    void levels.then(result => {
      if (!result) cache.delete(src)
    })
  }
  return levels
}

async function decodeLevels(src: string): Promise<number[] | null> {
  try {
    const response = await fetch(`${src}?through=1`, { credentials: 'same-origin' })
    const size = Number(response.headers.get('content-length'))
    if (!response.ok || size > WAVEFORM_MAX_BYTES) {
      void response.body?.cancel()
      return null
    }
    const bytes = await response.arrayBuffer()
    if (bytes.byteLength > WAVEFORM_MAX_BYTES) return null
    const context = new OfflineAudioContext(1, 1, DECODE_RATE)
    const audio = await context.decodeAudioData(bytes)
    const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i))
    return measureLevels(channels)
  } catch {
    return null
  }
}
