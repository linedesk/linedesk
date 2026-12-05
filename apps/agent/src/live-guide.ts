// Live call steering (call.guide, LIN-873): the API sends the business's instruction for a running call as a LiveKit
// data packet from the server (topic CALL_GUIDE_TOPIC, apps/api/src/call-guide.ts). Only packets with no participant
// (the server API) and a valid signature with the install's LiveKit secret count: a caller, or anyone else in the room,
// can never add an instruction. Each one is kept in a block of the instructions (newest last, the last
// LIVE_GUIDE_MAX), written into the transcript as a system line, and acted on at once when nobody is speaking.

import { createHmac, timingSafeEqual } from 'node:crypto'
import {
  BLOCK_TEXTS,
  CALL_GUIDE_MAX,
  CALL_GUIDE_TOPIC,
  type CallGuidePacket,
  callGuideSigned,
  english,
  type Words,
} from '@linedesk/actions'
import { type DataPacketKind, type RemoteParticipant, type Room, RoomEvent } from '@livekit/rtc-node'
import { quotedData } from './prompt.ts'

/** How many instructions a call keeps (the oldest goes first). */
export const LIVE_GUIDE_MAX = 10

/** One instruction as the assistant reads it: the approved lead-in line (LIN-964), then the business's text, quoted. */
export const liveInstructionText = (instruction: string) =>
  `${BLOCK_TEXTS.live.text}\n${quotedData(instruction, CALL_GUIDE_MAX)}`

/** The instruction in a packet, or null when it is not one the server sent for this room. */
export function guideFromPacket(
  payload: Uint8Array,
  participant: unknown,
  topic: string | undefined,
  room: string,
  secret: string,
): Pick<CallGuidePacket, 'instruction' | 'by'> | null {
  // A participant's packet always names them; only the server API sends without one.
  if (topic !== CALL_GUIDE_TOPIC || participant !== undefined) return null
  let packet: Partial<CallGuidePacket>
  try {
    packet = JSON.parse(new TextDecoder().decode(payload)) as Partial<CallGuidePacket>
  } catch {
    return null
  }
  const { instruction, at, by = null, sig } = packet
  if (typeof instruction !== 'string' || typeof at !== 'string' || typeof sig !== 'string') return null
  if (by !== null && typeof by !== 'string') return null
  const want = createHmac('sha256', secret).update(callGuideSigned(room, { instruction, at, by })).digest()
  const got = Buffer.from(sig, 'base64url')
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null
  const text = instruction.trim()
  return text ? { instruction: text, by } : null
}

/** The call's live instructions: `add` one, `block()` the part of the instructions that holds them (null: none). */
export function liveGuide() {
  const instructions: string[] = []
  return {
    add(instruction: string) {
      instructions.push(instruction)
      if (instructions.length > LIVE_GUIDE_MAX) instructions.shift()
    },
    block: (): string | null => (instructions.length ? instructions.map(liveInstructionText).join('\n\n') : null),
  }
}

/** The transcript's system line for an instruction, e.g. `Instruction from Mike Brennan: "Offer Thursday."`. */
export const guideLogLine = (instruction: string, by: string | null, words: Pick<Words, 't'> = english) =>
  by
    ? words.t('call.event.guide', {
        by: quotedData(by, 80).slice(1, -1),
        instruction: quotedData(instruction, CALL_GUIDE_MAX),
      })
    : words.t('call.event.guideByBusiness', { instruction: quotedData(instruction, CALL_GUIDE_MAX) })

/** Calls `onGuide` for each instruction the server sends to `room`; returns how to stop listening. */
export function watchLiveGuide(
  room: Pick<Room, 'name' | 'on' | 'off'>,
  secret: string,
  onGuide: (guide: Pick<CallGuidePacket, 'instruction' | 'by'>) => void,
): () => void {
  const listener = (payload: Uint8Array, participant?: RemoteParticipant, _kind?: DataPacketKind, topic?: string) => {
    const guide = guideFromPacket(payload, participant, topic, room.name ?? '', secret)
    if (guide) onGuide(guide)
    else if (topic === CALL_GUIDE_TOPIC) console.warn('live instruction ignored: not from the server, or not signed')
  }
  room.on(RoomEvent.DataReceived, listener)
  return () => {
    room.off(RoomEvent.DataReceived, listener)
  }
}
