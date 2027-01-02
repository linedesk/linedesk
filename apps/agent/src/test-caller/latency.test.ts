import { EventEmitter } from 'node:events'
import { expect, test, vi } from 'vitest'
import { RoomEvent, TrackKind } from '@livekit/rtc-node'
import { LATENCY_ATTRIBUTE, measureLatency } from './latency.ts'

const audio = vi.hoisted(() => ({
  frames: null as AsyncIterable<{ data: Int16Array }> | null,
}))

vi.mock('@livekit/rtc-node', async importOriginal => {
  const actual = await importOriginal<typeof import('@livekit/rtc-node')>()
  return {
    ...actual,
    AudioStream: class {
      async *[Symbol.asyncIterator]() {
        yield* audio.frames!
      }
    },
  }
})

test.each([
  { label: 'ringback immediately before pickup', status: 'ringing' },
  { label: 'an already answered phone call', status: 'active' },
  { label: 'a room call', status: undefined },
])('$label: measure the first greeting from pickup', async ({ status }) => {
  let now = 0
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
  const counterpart = {
    identity: 'callee',
    attributes: status === undefined ? {} : { 'sip.callStatus': status },
    trackPublications: new Map([['audio', { track: { kind: TrackKind.KIND_AUDIO } }]]),
  }
  const setAttributes = vi.fn(async () => {})
  const room = Object.assign(new EventEmitter(), { localParticipant: { setAttributes } })
  let done!: () => void
  const finished = new Promise<void>(resolve => {
    done = resolve
  })
  audio.frames = (async function* () {
    if (status === 'ringing') {
      // Ringback lasts until pickup; the greeting follows after only 100 ms of silence.
      for (; now < 200; now += 10) yield { data: Int16Array.of(2000) }
      counterpart.attributes['sip.callStatus'] = 'active'
      room.emit(RoomEvent.ParticipantAttributesChanged, counterpart.attributes, counterpart)
    }
    const pickup = now
    for (; now < pickup + 100; now += 10) yield { data: Int16Array.of(0) }
    for (; now < pickup + 300; now += 10) yield { data: Int16Array.of(2000) }
    done()
  })()
  try {
    const sample = measureLatency({ room } as never, counterpart as never, null)
    await finished
    expect(sample).toEqual({ greetingMs: 100, replyMs: [] })
    expect(setAttributes).toHaveBeenCalledTimes(1)
    expect(setAttributes).toHaveBeenCalledWith({
      [LATENCY_ATTRIBUTE]: JSON.stringify({ greetingMs: 100, replyMs: [] }),
    })
  } finally {
    clock.mockRestore()
    audio.frames = null
  }
})
