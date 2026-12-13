// Load test: turns the samples of the business agent's container and the calls' results into one row per level.
import type { CallResult } from './calls.ts'

/** One look at the container: CPU in cores (1 = one core busy), memory as docker counts it, and each process's RSS. */
export type Sample = { at: number; cpuCores: number; memMb: number; processMb: number[] }

export type LevelSummary = {
  calls: number
  answered: number
  /** Answered calls in which the test caller heard at least one reply: a conversation, not only a greeting. */
  talked: number
  /** Processes the kernel killed for memory in the container during the level (cgroup memory.events oom_kill). */
  oomKills: number
  baselineMb: number
  peakMb: number
  /** (peak − before) / answered calls. */
  perCallMb: number | null
  afterMb: number
  peakCpu: number
  meanCpu: number
  /** Agent processes (50 MB or more) at the busiest moment, warm ones included. */
  peakProcesses: number
  largestProcessMb: number
  greetingP50: number | null
  greetingMax: number | null
  replyP50: number | null
  replyP95: number | null
}

/** Processes this big are the worker and its job processes; the shell and the dev watcher stay below. */
const AGENT_PROCESS_MB = 50

const UNITS: Record<string, number> = {
  B: 1 / 2 ** 20,
  KiB: 1 / 1024,
  kB: 1 / 1024,
  MiB: 1,
  MB: 1,
  GiB: 1024,
  GB: 1024,
}

const toMb = (text: string) => {
  const match = /^([\d.]+)\s*([A-Za-z]+)$/.exec(text.trim())
  if (!match || UNITS[match[2]!] === undefined) throw new Error(`unexpected memory value from docker stats: ${text}`)
  return Number(match[1]) * UNITS[match[2]!]!
}

/** `docker stats` with the format `{{.CPUPerc}}|{{.MemUsage}}`, e.g. "123.4%|1.2GiB / 4GiB". */
export function parseDockerStats(line: string): { cpuCores: number; memMb: number } {
  const [cpu, mem] = line.trim().split('|')
  if (!cpu || !mem) throw new Error(`unexpected docker stats line: ${line}`)
  return { cpuCores: Number(cpu.replace('%', '')) / 100, memMb: toMb(mem.split('/')[0]!) }
}

/** `VmRSS:   193164 kB` lines from /proc/<pid>/status, in MB. */
export const parseRss = (text: string) => [...text.matchAll(/VmRSS:\s+(\d+)\s*kB/g)].map(m => Number(m[1]) / 1024)

export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!
}

export function summarizeLevel(
  calls: number,
  results: CallResult[],
  baseline: Sample,
  during: Sample[],
  after: Sample,
  oomKills = 0,
): LevelSummary {
  const all = [baseline, ...during]
  const answered = results.filter(r => r.answered)
  const peakMb = Math.max(...all.map(s => s.memMb))
  const greetings = answered.flatMap(r => (r.greetingMs === null ? [] : [r.greetingMs]))
  const replies = answered.flatMap(r => r.replyMs)
  const agentProcesses = (s: Sample) => s.processMb.filter(mb => mb >= AGENT_PROCESS_MB)
  return {
    calls,
    answered: answered.length,
    talked: answered.filter(r => r.replyMs.length > 0).length,
    oomKills,
    baselineMb: baseline.memMb,
    peakMb,
    perCallMb: answered.length ? (peakMb - baseline.memMb) / answered.length : null,
    afterMb: after.memMb,
    peakCpu: Math.max(...all.map(s => s.cpuCores)),
    meanCpu: during.length ? during.reduce((sum, s) => sum + s.cpuCores, 0) / during.length : 0,
    peakProcesses: Math.max(...all.map(s => agentProcesses(s).length)),
    largestProcessMb: Math.max(0, ...all.flatMap(s => s.processMb)),
    greetingP50: percentile(greetings, 50),
    greetingMax: greetings.length ? Math.max(...greetings) : null,
    replyP50: percentile(replies, 50),
    replyP95: percentile(replies, 95),
  }
}

const mb = (v: number | null) => (v === null ? '–' : `${Math.round(v)} MB`)
const sec = (v: number | null) => (v === null ? '–' : `${(v / 1000).toFixed(2)} s`)

export function formatSummaries(rows: LevelSummary[]): string {
  const head =
    '| Calls | Answered | Talked | OOM kills | Before | Peak | Per call | After | CPU peak / mean (cores) | Processes | Largest | Greeting p50 / max | Reply p50 / p95 |'
  const lines = rows.map(
    r =>
      `| ${r.calls} | ${r.answered} | ${r.talked} | ${r.oomKills} | ${mb(r.baselineMb)} | ${mb(r.peakMb)} | ${mb(r.perCallMb)} | ${mb(r.afterMb)} | ${r.peakCpu.toFixed(2)} / ${r.meanCpu.toFixed(2)} | ${r.peakProcesses} | ${mb(r.largestProcessMb)} | ${sec(r.greetingP50)} / ${sec(r.greetingMax)} | ${sec(r.replyP50)} / ${sec(r.replyP95)} |`,
  )
  return [head, `|${'---|'.repeat(13)}`, ...lines].join('\n')
}

/** What the callers saw in one level, from their results alone (all a run against another install has). */
export type CallsSummary = {
  level: number
  calls: number
  answered: number
  answeredPct: number
  /** Dial to the first business audio the caller heard, over the answered calls that heard one. */
  heardGreetingP50: number | null
  heardGreetingP95: number | null
  replyP50: number | null
  replyP95: number | null
  dialFailed: number
  /** `index: reason` for every call that failed or heard nothing. */
  failures: string[]
}

export function summarizeCalls(level: number, results: CallResult[]): CallsSummary {
  const answered = results.filter(r => r.answered)
  const greetings = answered.flatMap(r => (r.heardGreetingMs === null ? [] : [r.heardGreetingMs]))
  const replies = answered.flatMap(r => r.replyMs)
  return {
    level,
    calls: level,
    answered: answered.length,
    // Calls that printed no result (the caller process died) count as not answered.
    answeredPct: level ? (100 * answered.length) / level : 0,
    heardGreetingP50: percentile(greetings, 50),
    heardGreetingP95: percentile(greetings, 95),
    replyP50: percentile(replies, 50),
    replyP95: percentile(replies, 95),
    dialFailed: results.filter(r => r.dialFailed).length,
    failures: [...results]
      .sort((a, b) => a.index - b.index)
      .flatMap(r => (r.error ? [`call ${r.index}: ${r.error}`] : [])),
  }
}

/** The run stops after a level below this share of answered calls… */
export const MIN_ANSWERED_PCT = 90
/** …or with the greeting heard later than this in the middle (dial to first business audio)… */
export const MAX_GREETING_P50_MS = 3500

/** …or when any call could not be dialled. Empty: go on to the next level. */
export function abortReasons(s: CallsSummary): string[] {
  const reasons: string[] = []
  if (s.answeredPct < MIN_ANSWERED_PCT)
    reasons.push(`answered ${s.answeredPct.toFixed(0)} % (${s.answered} of ${s.calls}), below ${MIN_ANSWERED_PCT} %`)
  if (s.heardGreetingP50 !== null && s.heardGreetingP50 > MAX_GREETING_P50_MS)
    reasons.push(`greeting p50 ${sec(s.heardGreetingP50)}, above ${sec(MAX_GREETING_P50_MS)}`)
  if (s.dialFailed) reasons.push(`${s.dialFailed} call(s) could not be dialled`)
  return reasons
}

/** A docker memory value (`672m`, `4g`, `1.5g`, bytes) in MB; 0 when it cannot be read. */
export function memoryLimitMb(value: string) {
  const match = /^([\d.]+)\s*([bkmg]?)b?$/i.exec(value.trim())
  if (!match) return 0
  const unit = { '': 1 / 2 ** 20, b: 1 / 2 ** 20, k: 1 / 1024, m: 1, g: 1024 }[match[2]!.toLowerCase()]!
  return Number(match[1]) * unit
}

/** Above this share of its memory limit the business agent has no room left for one more call (or a warm process). */
export const AGENT_MAX_MEM_PCT = 90

/**
 * Why the business agent's memory limit is too small for a level; empty: it fits. A process killed for memory is a
 * dropped or never-answered call, even where the answered figures still look fine (the SDK starts a new process).
 */
export function agentMemoryReasons(l: LevelSummary, limitMb: number): string[] {
  const reasons: string[] = []
  if (l.oomKills) reasons.push(`${l.oomKills} agent process(es) killed for memory: raise LINEDESK_AGENT_MEM`)
  else if (limitMb > 0 && l.peakMb > (AGENT_MAX_MEM_PCT / 100) * limitMb)
    reasons.push(`the agent used ${mb(l.peakMb)} of its ${mb(limitMb)}: no room for another call`)
  return reasons
}

export function formatCallsSummaries(rows: CallsSummary[]): string {
  const head = '| Calls | Answered | Greeting heard p50 / p95 | Reply p50 / p95 | Dial failed | Problems |'
  const lines = rows.map(
    r =>
      `| ${r.calls} | ${r.answered} (${r.answeredPct.toFixed(0)} %) | ${sec(r.heardGreetingP50)} / ${sec(r.heardGreetingP95)} | ${sec(r.replyP50)} / ${sec(r.replyP95)} | ${r.dialFailed} | ${r.failures.length} |`,
  )
  return [head, `|${'---|'.repeat(6)}`, ...lines].join('\n')
}

/** The `some … total=<µs>` figure of a cgroup v2 pressure file (cpu.pressure, memory.pressure); null without one. */
export function parsePressureTotal(text: string): number | null {
  const total = /^some .*\btotal=(\d+)/m.exec(text)?.[1]
  return total === undefined ? null : Number(total)
}

/** How hard the test callers' own container worked in one level: if it was short of CPU or memory, the callers were. */
export type CallerLoad = {
  peakCpu: number
  /** The cores it may use. */
  cores: number
  peakMb: number
  limitMb: number
  /** Share of the level's time some caller process waited for a CPU (cgroup cpu.pressure); null without PSI. */
  cpuStallPct: number | null
  /** The same for memory (reclaim, swap-in). */
  memStallPct: number | null
  oomKills: number
}

/** Above these the callers were short of CPU or memory: they speak late or not at all, and the business looks slow. */
export const CALLER_MAX_CPU_STALL_PCT = 20
export const CALLER_MAX_MEM_STALL_PCT = 5
export const CALLER_MAX_MEM_PCT = 90

/** Why the callers' numbers of a level cannot be trusted; empty: the callers had what they needed. */
export function callerOverload(l: CallerLoad): string[] {
  const reasons: string[] = []
  if (l.cpuStallPct !== null && l.cpuStallPct > CALLER_MAX_CPU_STALL_PCT)
    reasons.push(`the callers waited for a CPU ${l.cpuStallPct.toFixed(0)} % of the time`)
  if (l.memStallPct !== null && l.memStallPct > CALLER_MAX_MEM_STALL_PCT)
    reasons.push(`the callers waited for memory ${l.memStallPct.toFixed(0)} % of the time`)
  if (l.limitMb > 0 && l.peakMb > (CALLER_MAX_MEM_PCT / 100) * l.limitMb)
    reasons.push(`the callers used ${mb(l.peakMb)} of their ${mb(l.limitMb)}`)
  if (l.oomKills) reasons.push(`${l.oomKills} caller process(es) killed for memory`)
  return reasons
}

const pct = (v: number | null) => (v === null ? '–' : `${v.toFixed(0)} %`)

export function formatCallerLoad(l: CallerLoad): string {
  return `Callers' container: CPU peak ${l.peakCpu.toFixed(2)} of ${l.cores} cores, waited for CPU ${pct(l.cpuStallPct)}, memory peak ${mb(l.peakMb)} of ${mb(l.limitMb)}, waited for memory ${pct(l.memStallPct)}, OOM kills ${l.oomKills}`
}
