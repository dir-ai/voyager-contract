// Voyager — the Universal Cognitive Contract.
//
// One object type carries EVERY step a single agent takes across every sense:
// an observation, an inference, a simulation, a gated action, a verification, a
// learned lesson. It is versioned and mergeable so a mission can stream, refine,
// contradict and correct itself over time — and it is MODEL-INDEPENDENT: the LLM
// is the reasoning brain that produces and consumes these objects, but the brain
// can be swapped without changing the nervous system.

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
  const id = init.id ?? `c-${hash32(`${init.missionId}|${init.sense}|${init.operation}|${init.verdict}|${now}|${version}`)}`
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

const OPERATIONS = new Set<Operation>(['observe', 'infer', 'simulate', 'act', 'verify', 'learn'])

/** Validate + coerce an UNTRUSTED claim object (e.g. a model's JSON) into a valid
 *  CognitiveClaim, or null if it can't be made safe. Without this a malformed
 *  `{confidence:"high"}` or a missing array flows into the mission graph and
 *  `state()` throws a TypeError deep in a flatMap. Every array field is coerced to
 *  an array; unknown/extra keys are dropped; confidence is clamped. Never throws. */
export function parseClaim(input: unknown, now: number): CognitiveClaim | null {
  if (!input || typeof input !== 'object') return null
  const o = input as Record<string, unknown>
  const missionId = typeof o.missionId === 'string' && o.missionId ? o.missionId : null
  const sense = typeof o.sense === 'string' && o.sense ? (o.sense as CognitiveClaim['sense']) : null
  const operation = typeof o.operation === 'string' && OPERATIONS.has(o.operation as Operation) ? (o.operation as Operation) : null
  const verdict = typeof o.verdict === 'string' ? o.verdict : null
  const confidence = typeof o.confidence === 'number' ? o.confidence : NaN
  if (!missionId || !sense || !operation || verdict == null || !Number.isFinite(confidence)) return null
  const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])
  const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  return newClaim(
    {
      missionId, sense, operation, verdict, confidence,
      goalId: typeof o.goalId === 'string' ? o.goalId : undefined,
      evidence: arr(o.evidence), entities: arr(o.entities), relationships: arr(o.relationships),
      hypotheses: arr(o.hypotheses), unknowns: strs(o.unknowns), suggestedNextProbes: arr(o.suggestedNextProbes),
      predictedImpact: arr(o.predictedImpact), memoryCandidates: arr(o.memoryCandidates), artifacts: strs(o.artifacts),
    },
    now,
  )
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

/** Small, stable, non-cryptographic content hash (FNV-1a → base36) for deterministic ids. */
function hash32(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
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
