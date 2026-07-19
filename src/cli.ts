#!/usr/bin/env node
/**
 * voyager-contract CLI. `demo` runs the canonical end-to-end mission through the
 * real contract + capability graph + mission graph, and narrates it.
 */
import { runSlowOrdersMission } from './example.js'
import { VERSION } from './version.js'

const OP: Record<string, string> = { observe: '👁 observe', infer: '🧠 infer', simulate: '🔮 simulate', act: '✋ act', verify: '✅ verify', learn: '📚 learn' }

function demo(json: boolean): number {
  // Fixed timestamp → reproducible narrative (the contract never hides Date.now).
  const { capabilities, mission } = runSlowOrdersMission(1_760_000_000_000)
  if (json) {
    console.log(JSON.stringify({ intent: mission.intent, claims: mission.allClaims(), state: mission.state() }, null, 2))
    return 0
  }

  console.log(`\n\x1b[1mVoyager\x1b[0m — one agent, one entry.`)
  console.log(`\x1b[2muser:\x1b[0m "${mission.intent}"\n`)

  const gaps = capabilities.detectGaps(['web:lcp', 'host:query-time', 'data:query-plan', 'net:reachability', 'repo:changed-by'])
  console.log(`\x1b[1mcapabilities discovered\x1b[0m (${capabilities.all().length}): ${capabilities.all().map((c) => c.sense).filter((v, i, a) => a.indexOf(v) === i).join(', ')}`)
  console.log(`  senses NOT yet available for this mission: ${gaps.length ? gaps.join(', ') : '(none)'} — the agent knows its blind spots\n`)

  console.log(`\x1b[1mmission trace\x1b[0m — one agent crossing every sense:`)
  for (const c of mission.allClaims()) {
    console.log(`\n  ${OP[c.operation] ?? c.operation}  \x1b[2m[${c.sense}]\x1b[0m  \x1b[2m(${Math.round(c.confidence * 100)}% · ${c.strength})\x1b[0m`)
    console.log(`     ${c.verdict}`)
    for (const e of c.evidence.slice(0, 1)) console.log(`     \x1b[2m↳ ${e.what}${e.at ? `  (${e.at})` : ''}\x1b[0m`)
    for (const h of c.hypotheses) if (h.status !== 'open') console.log(`     \x1b[2m↳ hypothesis "${h.statement}" → ${h.status}${h.posterior != null ? ` (${Math.round(h.posterior * 100)}%)` : ''}\x1b[0m`)
    if (c.actionResult) console.log(`     \x1b[33m⚠ action ${c.actionResult.status.toUpperCase()} — ${c.actionResult.withheldReason ?? c.actionResult.summary}\x1b[0m`)
    if (c.verification) console.log(`     \x1b[32m✓ ${c.verification.before} → ${c.verification.after}\x1b[0m`)
  }

  const s = mission.state()
  console.log(`\n\x1b[1mcausal chain\x1b[0m (screen → code → data):`)
  for (const l of s.causalChain) console.log(`  ${l.cause}  →  ${l.effect}   \x1b[2m(${l.via}; ${Math.round(l.confidence * 100)}%)\x1b[0m`)
  console.log(`\n\x1b[1mroot cause:\x1b[0m ${s.rootCause?.cause} — via ${s.rootCause?.via}`)
  if (s.pendingAction) console.log(`\x1b[1mawaiting consent:\x1b[0m ${s.pendingAction.actionResult?.summary} (reversible, ${s.pendingAction.actionResult?.blastClass})`)

  const contradictions = mission.allClaims().flatMap((c) => c.contradictions)
  if (contradictions.length) for (const x of contradictions) console.log(`\n\x1b[1mcontradiction resolved:\x1b[0m ${x.note}`)

  console.log(`\n\x1b[1mmission ${s.satisfied ? 'SATISFIED ✅' : 'open'}\x1b[0m`)
  console.log(`\x1b[1mlearned (→ World Model / Repotector):\x1b[0m`)
  for (const mem of mission.memoryHarvest()) console.log(`  · [${mem.kind}] ${mem.statement}`)
  console.log()
  return 0
}

const HELP = `voyager-contract v${VERSION} — Voyager's cognitive nervous system

USAGE
  voyager-contract demo [--json]   Run the canonical end-to-end mission
                                   (browser → net → host → repo → cause → gated
                                   fix → verify) through the real machinery.
  voyager-contract help | --version

A library first: import { CognitiveClaim, CapabilityGraph, MissionGraph } to build
the one universal Voyager on top of modular senses and a swappable model.`

const [cmd, ...rest] = process.argv.slice(2)
const json = rest.includes('--json')
let code = 0
if (cmd === 'demo') code = demo(json)
else if (cmd === '--version' || cmd === 'version') console.log(VERSION)
else console.log(HELP)
process.exit(code)
