// Voyager — the Universal Cognitive Contract.
//
// One object type carries EVERY step a single agent takes across every sense:
// an observation, an inference, a simulation, a gated action, a verification, a
// learned lesson. It is versioned and mergeable so a mission can stream, refine,
// contradict and correct itself over time — and it is MODEL-INDEPENDENT: the LLM
// is the reasoning brain that produces and consumes these objects, but the brain
// can be swapped without changing the nervous system.

import { createHash } from 'node:crypto'

export const CONTRACT_VERSION = '1'

/** The built-in senses. Extensible — a sense is just a string a capability declares. */
export type Sense = 'repo' | 'web' | 'host' | 'net' | 'data' | 'user' | 'memory' | (string & {})

/** What KIND of step a claim represents. `act` is the only mutating one — it is
 *  always consent-gated (see ActionResult). */
export type Operation = 'observe' | 'infer' | 'simulate' | 'act' | 'verify' | 'learn'

/** 0..1. MUST be treated as a to-be-calibrated estimate, not a measured truth —
 *  the evaluation loop corrects it over time. `strength` is the honest qualitative view. */
export type Strength = 'strong' | 'moderate' | 'weak'

export interface Provenance {
  source: string // e.g. "voyager-net", "voyager-repo", "chrome-devtools"
  capabilityId?: string
  fetchedAt: number
  /** A content hash of what was observed — makes the claim reproducible/auditable. */
  digest?: string
}

export interface Evidence {
  what: string
  /** Where it came from (URL, file:line, host:port, DOM path, query). */
  at?: string
  /** Owner/target-controlled text MUST arrive already framed (untrusted). */
  framed?: boolean
  provenance?: Provenance
}

/** A thing the agent reasons about, shared across senses so they can be linked. */
export interface Entity {
  id: string // stable, e.g. "web:page:/orders", "repo:file:src/api/orders.ts", "net:host:api.example.com"
  sense: Sense
  kind: string // page, component, file, commit, api, host, port, process, query, table…
  label?: string
}

export type RelationKind =
  | 'depends-on' | 'implemented-by' | 'changed-by' | 'calls' | 'reachable-from'
  | 'blocks' | 'covers' | 'derived-from' | 'runs-on' | 'reads' | 'writes' | (string & {})

export interface Relationship {
  from: string // Entity id
  to: string // Entity id
  kind: RelationKind
  /** The claim(s) that evidence this edge. */
  evidence?: string[]
  confidence?: number
}

export interface CausalLink {
  cause: string // Entity id or a short description
  effect: string
  via?: string // the mechanism / control responsible
  confidence: number
}

export interface Hypothesis {
  id: string
  statement: string
  prior: number // 0..1 belief before this claim's evidence
  posterior?: number // updated belief
  status: 'open' | 'supported' | 'refuted'
}

export interface Contradiction {
  /** Two claims (by id) whose verdicts are incompatible on the same subject. */
  claimA: string
  claimB: string
  subject: string
  note: string
}

export interface NextProbe {
  sense: Sense
  capability?: string
  description: string
  /** Why this probe: how much it would sharpen the current belief (0..1). Drives
   *  the planner to pick the MOST informative next step, not just any. */
  expectedInformationGain: number
  /** Rough cost (ms / $ / risk) so utility = gain / cost can be compared. */
  cost?: number
}

export interface PredictedImpact {
  target: string // Entity id
  change: string
  metric?: string
  before?: string
  after?: string
  confidence: number
}

export type BlastClass = 'B0' | 'B1' | 'B2' | 'B3'
export type ActionStatus = 'proposed' | 'withheld' | 'approved' | 'applied' | 'rolled-back' | 'failed'

/** The result of (or the plan for) a mutating step. NEVER applied without a
 *  validated rollback and a consent decision — the hands discipline, encoded. */
export interface ActionResult {
  status: ActionStatus
  summary: string
  /** Declarative, from a known-safe catalog — never free-form shell. */
  plan?: string
  /** The exact inverse; absence means the action cannot auto-apply. */
  rollback?: string
  reversible: boolean
  blastClass: BlastClass
  requiresConsent: boolean
  consentedBy?: string // human id or policy id
  /** Present when withheld: what the agent wanted but did not do. */
  withheldReason?: string
}

export interface Verification {
  passed: boolean | null
  method: string
  before?: string
  after?: string
  /** A regression test the mission generated so the fix stays fixed. */
  generatedTest?: string
}

/** A fact/procedure/lesson worth persisting past this mission (World Model input). */
export interface MemoryCandidate {
  kind: 'episodic' | 'semantic' | 'procedural' | 'temporal' | 'causal'
  statement: string
  scope?: string // e.g. a project/system id it applies to
}

/** THE object. Every step of every mission, on every sense, is one of these. */
export interface CognitiveClaim {
  schemaVersion: string
  id: string
  missionId: string
  goalId?: string
  parentClaimId?: string
  /** Version + supersedes let a claim be corrected/refined without losing history. */
  version: number
  supersedes?: string
  createdAt: number

  sense: Sense
  capability?: string
  operation: Operation

  verdict: string
  confidence: number
  strength: Strength

  evidence: Evidence[]
  provenance: Provenance[]
  entities: Entity[]
  relationships: Relationship[]
  causalChain: CausalLink[]
  hypotheses: Hypothesis[]
  contradictions: Contradiction[]
  unknowns: string[]
  suggestedNextProbes: NextProbe[]
  predictedImpact: PredictedImpact[]

  actionResult?: ActionResult
  verification?: Verification
  artifacts: string[]
  /** Enough state to resume this line of inquiry later / hand to another model. */
  continuationState?: Record<string, unknown>
  memoryCandidates: MemoryCandidate[]
}

/** Mint a claim. `now` is injected (never a hidden Date.now) AND the id is derived
 *  deterministically from the claim's own content — so the SAME inputs always
 *  produce the SAME claim, byte for byte. No hidden mutable global; running a
 *  mission twice with the same `now` yields identical ids and identical state. */
export function newClaim(
  init: Pick<CognitiveClaim, 'missionId' | 'sense' | 'operation' | 'verdict' | 'confidence'> & Partial<CognitiveClaim>,
  now: number,
): CognitiveClaim {
  const confidence = clamp01(init.confidence)
  const version = init.version ?? 1
  const id = init.id ?? contentId(init, confidence, now, version)
  return {
    // Fresh arrays first; `...init` may override them; the authoritative computed
    // fields come LAST so a caller can't spoof schemaVersion/createdAt/id/etc.
    evidence: [], provenance: [], entities: [], relationships: [], causalChain: [],
    hypotheses: [], contradictions: [], unknowns: [], suggestedNextProbes: [],
    predictedImpact: [], artifacts: [], memoryCandidates: [],
    ...init,
    schemaVersion: CONTRACT_VERSION,
    id,
    version,
    createdAt: now,
    strength: init.strength ?? strengthOf(confidence),
    confidence,
  }
}

/**
 * A CONTENT-ADDRESSED id: a cryptographic (SHA-256) digest of the claim's whole
 * meaning — subject, verdict, confidence AND its evidence/entities/unknowns/action.
 * Two claims that differ in ANY of these (e.g. same verdict, different evidence)
 * get different ids; two byte-identical claims get the same id. This replaces the
 * old FNV-1a-over-{mission|sense|op|verdict|now} which collided whenever two
 * distinct findings shared those four fields in the same millisecond.
 */
function contentId(init: Partial<CognitiveClaim>, confidence: number, now: number, version: number): string {
  const canon = JSON.stringify([
    init.missionId ?? '', init.sense ?? '', init.operation ?? '', init.verdict ?? '',
    Math.round(confidence * 1e4), init.goalId ?? null, init.parentClaimId ?? null, now, version,
    (init.evidence ?? []).map((e) => [e.what, e.at ?? '', e.framed === true]),
    (init.entities ?? []).map((e) => [e.id, e.sense, e.kind, e.label ?? '']),
    (init.relationships ?? []).map((r) => [r.from, r.to, r.kind]),
    (init.unknowns ?? []),
    init.actionResult ? [init.actionResult.status, init.actionResult.summary, init.actionResult.blastClass, init.actionResult.reversible] : null,
    init.verification ? [init.verification.passed, init.verification.method] : null,
  ])
  return `c-${createHash('sha256').update(canon).digest('hex').slice(0, 16)}`
}

const OPERATIONS = new Set<Operation>(['observe', 'infer', 'simulate', 'act', 'verify', 'learn'])

/** Validate + coerce an UNTRUSTED claim object (e.g. a model's JSON) into a valid
 *  CognitiveClaim, or null if it can't be made safe. Without this a malformed
 *  `{confidence:"high"}` or a missing array flows into the mission graph and
 *  `state()` throws a TypeError deep in a flatMap. Every field is validated PER
 *  ELEMENT (a bad evidence/entity object is dropped, not passed through); unknown/
 *  extra keys are dropped; confidence is clamped; and — the fix for the earlier
 *  data loss — provenance, causalChain, contradictions, actionResult, verification
 *  and continuationState are PRESERVED, not silently discarded. Never throws. */
export function parseClaim(input: unknown, now: number): CognitiveClaim | null {
  if (!input || typeof input !== 'object') return null
  const o = input as Record<string, unknown>
  const missionId = typeof o.missionId === 'string' && o.missionId ? o.missionId : null
  const sense = typeof o.sense === 'string' && o.sense ? (o.sense as CognitiveClaim['sense']) : null
  const operation = typeof o.operation === 'string' && OPERATIONS.has(o.operation as Operation) ? (o.operation as Operation) : null
  const verdict = typeof o.verdict === 'string' ? o.verdict : null
  const confidence = typeof o.confidence === 'number' ? o.confidence : NaN
  if (!missionId || !sense || !operation || verdict == null || !Number.isFinite(confidence)) return null
  const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined)
  return newClaim(
    {
      missionId, sense, operation, verdict, confidence,
      goalId: str(o.goalId), parentClaimId: str(o.parentClaimId), supersedes: str(o.supersedes),
      version: typeof o.version === 'number' && Number.isFinite(o.version) ? o.version : undefined,
      evidence: mapValid(o.evidence, vEvidence),
      provenance: mapValid(o.provenance, vProvenance),
      entities: mapValid(o.entities, vEntity),
      relationships: mapValid(o.relationships, vRelationship),
      causalChain: mapValid(o.causalChain, vCausalLink),
      hypotheses: mapValid(o.hypotheses, vHypothesis),
      contradictions: mapValid(o.contradictions, vContradiction),
      unknowns: strs(o.unknowns),
      suggestedNextProbes: mapValid(o.suggestedNextProbes, vNextProbe),
      predictedImpact: mapValid(o.predictedImpact, vPredictedImpact),
      actionResult: vActionResult(o.actionResult),
      verification: vVerification(o.verification),
      continuationState: o.continuationState && typeof o.continuationState === 'object' && !Array.isArray(o.continuationState) ? (o.continuationState as Record<string, unknown>) : undefined,
      artifacts: strs(o.artifacts),
      memoryCandidates: mapValid(o.memoryCandidates, vMemoryCandidate),
    },
    now,
  )
}

// ── Per-element validators: each turns an untrusted value into a well-typed one
// or null (dropped). No exceptions, no partial/garbage objects reaching the graph.
type Obj = Record<string, unknown>
const asObj = (x: unknown): Obj | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : null)
const s = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
const n = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const b = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined)
function mapValid<T>(v: unknown, f: (x: unknown) => T | null | undefined): T[] {
  if (!Array.isArray(v)) return []
  const out: T[] = []
  for (const x of v) { const r = f(x); if (r != null) out.push(r) }
  return out
}
function vProvenance(x: unknown): Provenance | undefined {
  const o = asObj(x); if (!o || typeof o.source !== 'string' || !Number.isFinite(o.fetchedAt as number)) return undefined
  return { source: o.source, fetchedAt: o.fetchedAt as number, capabilityId: s(o.capabilityId), digest: s(o.digest) }
}
function vEvidence(x: unknown): Evidence | undefined {
  const o = asObj(x); if (!o || typeof o.what !== 'string') return undefined
  return { what: o.what, at: s(o.at), framed: b(o.framed), provenance: vProvenance(o.provenance) }
}
function vEntity(x: unknown): Entity | undefined {
  const o = asObj(x); if (!o || typeof o.id !== 'string' || typeof o.sense !== 'string' || typeof o.kind !== 'string') return undefined
  return { id: o.id, sense: o.sense as Sense, kind: o.kind, label: s(o.label) }
}
function vRelationship(x: unknown): Relationship | undefined {
  const o = asObj(x); if (!o || typeof o.from !== 'string' || typeof o.to !== 'string' || typeof o.kind !== 'string') return undefined
  return { from: o.from, to: o.to, kind: o.kind as RelationKind, evidence: Array.isArray(o.evidence) ? o.evidence.filter((e): e is string => typeof e === 'string') : undefined, confidence: n(o.confidence) }
}
function vCausalLink(x: unknown): CausalLink | undefined {
  const o = asObj(x); if (!o || typeof o.cause !== 'string' || typeof o.effect !== 'string') return undefined
  return { cause: o.cause, effect: o.effect, via: s(o.via), confidence: clamp01(n(o.confidence) ?? 0) }
}
function vHypothesis(x: unknown): Hypothesis | undefined {
  const o = asObj(x); if (!o || typeof o.id !== 'string' || typeof o.statement !== 'string') return undefined
  const status = o.status === 'supported' || o.status === 'refuted' ? o.status : 'open'
  return { id: o.id, statement: o.statement, prior: clamp01(n(o.prior) ?? 0.5), posterior: n(o.posterior), status }
}
function vContradiction(x: unknown): Contradiction | undefined {
  const o = asObj(x); if (!o || typeof o.claimA !== 'string' || typeof o.claimB !== 'string') return undefined
  return { claimA: o.claimA, claimB: o.claimB, subject: s(o.subject) ?? '', note: s(o.note) ?? '' }
}
function vNextProbe(x: unknown): NextProbe | undefined {
  const o = asObj(x); if (!o || typeof o.sense !== 'string' || typeof o.description !== 'string') return undefined
  return { sense: o.sense as Sense, capability: s(o.capability), description: o.description, expectedInformationGain: clamp01(n(o.expectedInformationGain) ?? 0), cost: n(o.cost) }
}
function vPredictedImpact(x: unknown): PredictedImpact | undefined {
  const o = asObj(x); if (!o || typeof o.target !== 'string' || typeof o.change !== 'string') return undefined
  return { target: o.target, change: o.change, metric: s(o.metric), before: s(o.before), after: s(o.after), confidence: clamp01(n(o.confidence) ?? 0) }
}
function vMemoryCandidate(x: unknown): MemoryCandidate | undefined {
  const o = asObj(x); if (!o || typeof o.statement !== 'string') return undefined
  const kinds = ['episodic', 'semantic', 'procedural', 'temporal', 'causal']
  const kind = (typeof o.kind === 'string' && kinds.includes(o.kind) ? o.kind : 'semantic') as MemoryCandidate['kind']
  return { kind, statement: o.statement, scope: s(o.scope) }
}
const BLASTS = new Set(['B0', 'B1', 'B2', 'B3'])
const ACTION_STATUSES = new Set(['proposed', 'withheld', 'approved', 'applied', 'rolled-back', 'failed'])
function vActionResult(x: unknown): ActionResult | undefined {
  const o = asObj(x); if (!o || typeof o.summary !== 'string') return undefined
  const status = (typeof o.status === 'string' && ACTION_STATUSES.has(o.status) ? o.status : 'proposed') as ActionStatus
  const blastClass = (typeof o.blastClass === 'string' && BLASTS.has(o.blastClass) ? o.blastClass : 'B3') as BlastClass
  return { status, summary: o.summary, plan: s(o.plan), rollback: s(o.rollback), reversible: b(o.reversible) ?? false, blastClass, requiresConsent: b(o.requiresConsent) ?? true, consentedBy: s(o.consentedBy), withheldReason: s(o.withheldReason) }
}
function vVerification(x: unknown): Verification | undefined {
  const o = asObj(x); if (!o || typeof o.method !== 'string') return undefined
  const passed = o.passed === true || o.passed === false ? o.passed : null
  return { passed, method: o.method, before: s(o.before), after: s(o.after), generatedTest: s(o.generatedTest) }
}

/** Merge a refinement into a prior claim (streaming / progressive update). The
 *  successor supersedes the prior, bumps the version, re-derives strength from the
 *  new confidence, and returns FRESH copies of every array/collection — the prior
 *  and the successor never share mutable state (a later push into one must not
 *  bleed into the other). */
export function refineClaim(prior: CognitiveClaim, patch: Partial<CognitiveClaim>, now: number): CognitiveClaim {
  const confidence = patch.confidence != null ? clamp01(patch.confidence) : prior.confidence
  return {
    ...prior,
    ...patch,
    id: prior.id,
    version: prior.version + 1,
    supersedes: `${prior.id}@${prior.version}`,
    createdAt: now,
    confidence,
    strength: patch.strength ?? strengthOf(confidence),
    evidence: dedupeEvidence([...prior.evidence, ...(patch.evidence ?? [])]),
    provenance: [...prior.provenance, ...(patch.provenance ?? [])],
    entities: dedupeById([...prior.entities, ...(patch.entities ?? [])]),
    relationships: [...prior.relationships, ...(patch.relationships ?? [])],
    causalChain: [...prior.causalChain, ...(patch.causalChain ?? [])],
    hypotheses: [...prior.hypotheses, ...(patch.hypotheses ?? [])],
    contradictions: [...prior.contradictions, ...(patch.contradictions ?? [])],
    unknowns: [...new Set([...prior.unknowns, ...(patch.unknowns ?? [])])],
    suggestedNextProbes: [...prior.suggestedNextProbes, ...(patch.suggestedNextProbes ?? [])],
    predictedImpact: [...prior.predictedImpact, ...(patch.predictedImpact ?? [])],
    artifacts: [...new Set([...prior.artifacts, ...(patch.artifacts ?? [])])],
    memoryCandidates: [...prior.memoryCandidates, ...(patch.memoryCandidates ?? [])],
  }
}

function dedupeEvidence(xs: Evidence[]): Evidence[] {
  const seen = new Set<string>()
  return xs.filter((e) => {
    const k = `${e.what}|${e.at ?? ''}`
    return seen.has(k) ? false : (seen.add(k), true)
  })
}

export function strengthOf(c: number): Strength {
  return c >= 0.75 ? 'strong' : c >= 0.45 ? 'moderate' : 'weak'
}
export function clamp01(n: number): number {
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0
}
function dedupeById<T extends { id: string }>(xs: T[]): T[] {
  const seen = new Set<string>()
  return xs.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true)))
}
