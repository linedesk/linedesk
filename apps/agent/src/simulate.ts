// Plays a scripted call through the real API, so the inbox shows a live call without any
// telephony or speech provider. Usage: pnpm --filter @linedesk/agent simulate [script | --file <path>] [--fast] [--to <number>]
// The number dialled: --to, else SIM_TO_NUMBER, else the install's only Linedesk number.
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { callAppendTranscript, callFinish, callListNumbers, callStart } from '@linedesk/actions'
import { z } from 'zod'
import { ActionError, type ApiClient, apiClientFromEnv } from './api-client.ts'
import { startCall } from './call-session.ts'
import { runScript } from './env.ts'
import { FALLBACK_GREETING } from './prompt.ts'
import { type SimLine, type SimScript, simScripts } from './sim-scripts.ts'

const simScriptInput = z.object({
  from: callStart.input.shape.from,
  lines: z.array(
    z.object({
      speaker: callAppendTranscript.input.shape.speaker,
      text: callAppendTranscript.input.shape.text,
      tool: z.string().optional(),
    }),
  ),
  result: callFinish.input.omit({ callId: true }),
})

export function parseSimScript(json: string): SimScript {
  let input: unknown
  try {
    input = JSON.parse(json)
  } catch {
    throw new Error('Invalid JSON in the call script.')
  }

  const parsed = simScriptInput.safeParse(input)
  if (!parsed.success) throw new Error(z.prettifyError(parsed.error))
  return parsed.data
}

export async function loadSimScript(path: string): Promise<SimScript> {
  return parseSimScript(await readFile(path, 'utf8'))
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** Roughly how long it takes to say a line: 2 to 6 seconds. */
export const speakingDelayMs = (line: SimLine) =>
  line.speaker === 'system' ? 600 : Math.min(6000, 2000 + line.text.length * 35)

export interface PlayOptions {
  to: string
  wait?: (ms: number) => Promise<unknown>
  log?: (line: string) => void
}

export async function playScript(api: ApiClient, script: SimScript, { to, wait = sleep, log = () => {} }: PlayOptions) {
  const call = await startCall(api, { kind: 'phone', from: script.from, to, simulated: true })
  log(`call ${call.callId} started (${script.from} -> ${to})`)
  for (const line of script.lines) {
    await wait(speakingDelayMs(line))
    const text = line.text.replace('{greeting}', call.assistant?.greeting || FALLBACK_GREETING)
    await call.append(line.speaker, text, line.tool ? { tool: line.tool, label: text } : undefined)
    log(`${line.speaker.padEnd(6)} ${text}`)
  }
  await wait(1500)
  await call.finish(script.result)
  log(`call ${call.callId} finished: ${script.result.outcome}`)
  return call.callId
}

export const usage = `Usage: pnpm --filter @linedesk/agent simulate [script | --file <path>] [--fast] [--to <number>]

Options:
  --file <path>   play a script from a JSON file
  --to <number>   the number to dial (else SIM_TO_NUMBER or the install's only number)
  --fast          do not wait between lines
  --list          print the scripts and exit
  --help, -h      print this help and exit

Scripts:
${Object.entries(simScripts)
  .map(([name, script]) => `  ${name.padEnd(8)} from ${script.from}, outcome ${script.result.outcome}`)
  .join('\n')}`

const knownFlags = new Set(['--fast', '--help', '-h', '--list', '--to', '--file'])

/** `--to <number>` or `--to=<number>`; the script is a name or `--file <path>`. */
export function parseArgs(args: string[]) {
  const unknown = args.find(a => a.startsWith('-') && !knownFlags.has(a) && !a.startsWith('--to='))
  if (unknown) throw new Error(`unknown flag "${unknown}". See --help.`)
  const fileAt = args.indexOf('--file')
  const file = fileAt < 0 ? undefined : args[fileAt + 1]
  if (fileAt >= 0 && (!file || file.startsWith('-'))) throw new Error('--file needs a path: --file <path>')
  if (fileAt !== args.lastIndexOf('--file')) throw new Error('Use --file only once.')
  const at = args.findIndex(a => a === '--to' || a.startsWith('--to='))
  const to = at < 0 ? undefined : args[at]!.startsWith('--to=') ? args[at]!.slice(5) : args[at + 1]
  if (at >= 0 && (!to || (args[at] === '--to' && fileAt === at + 1))) {
    throw new Error('--to needs a number: --to <your Linedesk number>')
  }
  const rest = args.filter((_, i) => {
    const toArgument = i === at || (args[at] === '--to' && i === at + 1)
    const fileArgument = fileAt >= 0 && (i === fileAt || i === fileAt + 1)
    return !toArgument && !fileArgument
  })
  const name = rest.find(a => !a.startsWith('-'))
  if (file !== undefined && name !== undefined) throw new Error('Use either a script name or --file.')
  const options = {
    to,
    fast: rest.includes('--fast'),
    help: rest.includes('--help') || rest.includes('-h'),
    list: rest.includes('--list'),
  }
  return file === undefined ? { ...options, name: name ?? 'leak' } : { ...options, file }
}

/** The number to dial when none is given: the install's only Linedesk number; otherwise says what to pass. */
export async function defaultNumber(api: ApiClient): Promise<string> {
  const { data } = await api.run(callListNumbers, {})
  const numbers = (data as { numbers: string[] }).numbers
  if (numbers.length === 1) return numbers[0]!
  if (!numbers.length)
    throw new Error(
      'This install has no Linedesk number yet. Add one in onboarding or Settings › Phone numbers, or pass --to <number>.',
    )
  throw new Error(
    `This install has ${numbers.length} Linedesk numbers (${numbers.join(', ')}). Pass --to <your Linedesk number>.`,
  )
}

/** What went wrong in words that say what to do; anything else as it came. */
export function explain(e: unknown): unknown {
  if (!(e instanceof ActionError)) return e
  if (e.status === 401)
    return new Error("AGENT_API_TOKEN does not match the API's. Use the same value as the API's .env.")
  if (e.action === 'call.start' && e.status === 409 && /no workspace for number/.test(e.message)) {
    return new Error('No workspace has this number. Pass --to <your Linedesk number>.')
  }
  return e
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const { to: given, fast, help, list } = args
  if (help) {
    console.log(usage)
    return
  }
  if (list) {
    for (const [script, { from, result }] of Object.entries(simScripts))
      console.log(`${script.padEnd(10)} from ${from}, outcome ${result.outcome}`)
    return
  }
  let script: SimScript
  if ('file' in args) {
    script = await loadSimScript(args.file)
  } else {
    if (!Object.hasOwn(simScripts, args.name)) {
      throw new Error(`unknown script "${args.name}". Available: ${Object.keys(simScripts).join(', ')}`)
    }
    script = simScripts[args.name as keyof typeof simScripts]
  }
  const api = apiClientFromEnv()
  try {
    await playScript(api, script, {
      to: given ?? process.env.SIM_TO_NUMBER ?? (await defaultNumber(api)),
      wait: fast ? async () => {} : sleep,
      log: console.log,
    })
  } catch (e) {
    throw explain(e)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) runScript(main)
