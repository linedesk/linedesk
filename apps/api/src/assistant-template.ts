// The assistant prompt's template model (LIN-964): applying a template, one preset, one tool's description, and the
// Full prompt view. The prompt, the variables and the contact memory switch are plain patches (assistant-template.ts in
// @linedesk/actions).
import { assistants, organization, type Tx } from '@linedesk/db'
import type { AssistantPresetSetting } from '@linedesk/db/types'
import {
  type AssistantFullPromptData,
  applyTemplate,
  buildAssistantPrompt,
  type EditableTool,
  type PresetKey,
  presetOn,
  type TemplateKey,
} from '@linedesk/actions'
import { and, eq } from 'drizzle-orm'
import { lockAssistantVersion } from './assistant-versions.ts'
import { assistantIn } from './assistants.ts'
import { timeZoneOf } from './bookings.ts'
import { type Handler, Reject } from './handler-context.ts'
import { workspaceLocale } from './workspace-locale.ts'

async function ownAssistant(tx: Tx, workspaceId: string | null | undefined, assistantId: string) {
  if (!workspaceId) throw Reject.t('server.api.noWorkspace')
  const assistant = await assistantIn(tx, workspaceId, assistantId)
  if (!assistant) throw Reject.t('server.api.assistantNotFound')
  return { workspaceId, assistant }
}

const save = async (tx: Tx, workspaceId: string, assistantId: string, set: Partial<typeof assistants.$inferInsert>) =>
  tx
    .update(assistants)
    .set(set)
    .where(and(eq(assistants.id, assistantId), eq(assistants.workspace_id, workspaceId)))
    .returning()

export const assistantTemplateHandlers: Record<string, Handler> = {
  'assistant.applyTemplate': async ({ tx, actor }, input: { assistantId: string; template: TemplateKey }) => {
    const { workspaceId, assistant } = await ownAssistant(tx, actor.workspaceId, input.assistantId)
    const [org] = await tx
      .select({ name: organization.name })
      .from(organization)
      .where(eq(organization.id, workspaceId))
    const applied = applyTemplate(
      input.template,
      {
        assistantName: assistant.name,
        businessName: org?.name,
        openingHours: assistant.business_profile.hours,
        businessAddress: assistant.business_profile.address,
      },
      assistant.variables,
    )
    return { rows: { assistants: await save(tx, workspaceId, assistant.id, applied) } }
  },

  'assistant.setPreset': async (
    { tx, actor },
    input: { assistantId: string; key: PresetKey; on?: boolean; text?: string | null },
  ) => {
    // Two saves of different presets at once must not undo each other: the assistant's lock, then read and merge.
    await lockAssistantVersion(tx, input.assistantId)
    const { workspaceId, assistant } = await ownAssistant(tx, actor.workspaceId, input.assistantId)
    const before = assistant.presets[input.key]
    const preset: AssistantPresetSetting = {
      on: input.on ?? presetOn(assistant.presets, input.key),
      text: input.text === undefined ? (before?.text ?? null) : input.text,
    }
    const presets = { ...assistant.presets, [input.key]: preset }
    return { rows: { assistants: await save(tx, workspaceId, assistant.id, { presets }) } }
  },

  'assistant.setToolText': async (
    { tx, actor },
    input: { assistantId: string; tool: EditableTool; text: string | null },
  ) => {
    // Like setPreset: the assistant's lock, then read and merge, so two saves of different tools never undo each other.
    await lockAssistantVersion(tx, input.assistantId)
    const { workspaceId, assistant } = await ownAssistant(tx, actor.workspaceId, input.assistantId)
    const text = input.text?.trim() ? input.text : null
    const tool_texts = { ...assistant.tool_texts, [input.tool]: text }
    return { rows: { assistants: await save(tx, workspaceId, assistant.id, { tool_texts }) } }
  },

  'assistant.fullPrompt': async (
    { tx, actor },
    input: {
      assistantId: string
      callerNumber?: string
      callerFirstName?: string
      callerLastName?: string
      callGoal?: string
    },
  ) => {
    const { workspaceId, assistant } = await ownAssistant(tx, actor.workspaceId, input.assistantId)
    const data: AssistantFullPromptData = buildAssistantPrompt({
      assistant,
      context: {
        timeZone: await timeZoneOf(tx, workspaceId),
        workspaceLanguage: (await workspaceLocale(tx, workspaceId)).resolvedLanguage,
        direction: 'inbound',
        callerNumber: input.callerNumber,
        callerFirstName: input.callerFirstName,
        callerLastName: input.callerLastName,
        callGoal: input.callGoal,
      },
    })
    return { rows: {}, data }
  },
}
