// Call notices (legal review 2026-11-17, LIN-419): new assistants say at the start that they are an AI (A1, in the
// greeting; LIN-964 moved the rest into the "say it is an AI" preset); the owner keeps full control in every country (A5:
// the settings only warn). The recording notice in the greeting and its
// audit entries (A4): recording-notice.test.ts.
import { assistants } from '@linedesk/db'
import { eq } from 'drizzle-orm'
import { describe, expect, test } from 'vitest'
import { db } from '../src/db.ts'
import { act, agent, createWorkspace, randomNumber } from './helpers.ts'

describe('AI note (A1)', () => {
  test('a new assistant says at the start that it is an AI, in its greeting', async () => {
    const ws = await createWorkspace('Disclosure Default Plumbing')
    const [row] = await db.select().from(assistants).where(eq(assistants.id, ws.assistant.id))
    expect(row!.greeting).toBe(
      'Thanks for calling Disclosure Default Plumbing. This is Maya, the AI assistant. This call may be recorded and transcribed. How can I help?',
    )
  })
})

describe('recording (A5)', () => {
  test('a German workspace records by default like any other; the owner picks the retention', async () => {
    const ws = await createWorkspace('Recording Hamburg Sanitär')
    await act(ws.owner, 'workspace.updateSettings', { country: 'DE' })
    expect((await act(ws.owner, 'workspace.getSettings', {})).body.data.recordingRetentionDays).toBe(90)
    expect((await act(agent(), 'call.start', { from: randomNumber(), to: ws.number })).body.data.keepRecording).toBe(
      true,
    )
    await act(ws.owner, 'workspace.updateSettings', { recordingRetentionDays: 0 })
    expect((await act(agent(), 'call.start', { from: randomNumber(), to: ws.number })).body.data.keepRecording).toBe(
      false,
    )
  })
})
