import type { CausalLink, CognitiveClaim, Entity, NextProbe, Relationship } from './contract.js'

export interface Goal {
  id: string
  missionId: string
  parentGoalId?: string
  statement: string
  /** `partial` = advanced but not on the full required evidence; `failed` = the
   *  evidence the goal needed never arrived. Both count as NOT satisfied — only a
   *  goal that is truly `satisfied` lets the mission be satisfied. */
  status: 'open' | 'satisfied' | 'partial' | 'failed' | 'blocked'
  /** Goals that must be satisfied first. */
  dependsOn: string[]
}

export interface MissionState {
  openGoals: Goal[]
  /** Every goal with its status — so a caller can SEE partial/failed coverage
   *  instead of inferring completeness from an empty openGoals list. */
  goals: Goal[]
  unknowns: string[]
  contradictions: CognitiveClaim['contradictions']
  /** The single most informative thing to do next (planner output). */
  bestNextProbe: NextProbe | null
  /** The assembled cause→effect path, deepest confidence first. */
  causalChain: CausalLink[]
  /** The most likely root cause across the chain, if one emerged. */
  rootCause: CausalLink | null
  /** A pending gated action awaiting consent, if the mission proposed one. */
  pendingAction: CognitiveClaim | null
  satisfied: boolean
}

/**
 * A mission is a LIVE graph, not a fixed plan: goals, the claims that inform them,
 * and the relationships/causes those claims surface. It re-plans after every
 * claim — picking the next probe by information gain, flagging contradictions
 * across senses, and assembling the causal chain from screen to code to cloud.
 */
export class MissionGraph {
  readonly id: string
  readonly intent: string
  readonly objective: string
  private goals = new Map<string, Goal>()
  private claims: CognitiveClaim[] = []
  private executedProbes = new Set<string>()

  constructor(id: string, intent: string, objective: string) {
    this.id = id
    this.intent = intent
    this.objective = objective
  }

  addGoal(g: Omit<Goal, 'missionId' | 'status' | 'dependsOn'> & Partial<Goal>): Goal {
    const goal: Goal = { missionId: this.id, status: 'open', dependsOn: [], ...g }
    this.goals.set(goal.id, goal)
    return goal
  }
  setGoalStatus(id: string, status: Goal['status']): void {
    const g = this.goals.get(id)
    if (g) g.status = status
  }

  /** Attach a claim; auto-detects cross-sense contradictions against prior claims. */
  addClaim(claim: CognitiveClaim): CognitiveClaim {
    for (const prior of this.claims) {
      if (prior.id === claim.id) continue // a refined version must not contradict itself
      const conflict = contradicts(prior, claim)
      if (conflict) claim.contradictions.push({ claimA: prior.id, claimB: claim.id, subject: conflict, note: `${prior.sense} vs ${claim.sense} disagree on ${conflict}` })
    }
    this.claims.push(claim)
    return claim
  }

  allClaims(): readonly CognitiveClaim[] {
    return this.claims
  }

  /** Every entity surfaced by any sense, deduped — the shared subject space. */
  entities(): Entity[] {
    const map = new Map<string, Entity>()
    for (const c of this.claims) for (const e of c.entities) map.set(e.id, e)
    return [...map.values()]
  }

  relationships(): Relationship[] {
    return this.claims.flatMap((c) => c.relationships)
  }

  /** Planner: the highest-utility probe NOT already executed. Excluding executed
   *  probes is what stops the loop from re-proposing the same probe forever. */
  private bestNextProbe(): NextProbe | null {
    const probes = this.claims.flatMap((c) => c.suggestedNextProbes).filter((p) => !this.executedProbes.has(probeKey(p)))
    if (!probes.length) return null
    // utility = information gain per unit cost; guard cost 0 (Infinity/NaN) and a
    // non-finite/negative gain so the comparator is always well-ordered.
    const utility = (p: NextProbe): number => {
      const gain = Number.isFinite(p.expectedInformationGain) ? Math.max(0, p.expectedInformationGain) : 0
      return gain / Math.max(1e-6, p.cost ?? 1)
    }
    return probes.slice().sort((a, b) => utility(b) - utility(a))[0]
  }

  /** Mark a probe as executed so the planner never proposes it again. */
  markProbeExecuted(probe: NextProbe): void {
    this.executedProbes.add(probeKey(probe))
  }

  private causalChain(): CausalLink[] {
    return this.claims.flatMap((c) => c.causalChain).sort((a, b) => b.confidence - a.confidence)
  }

  /** The root cause is a node that is a CAUSE but never an EFFECT in the chain
   *  (in-degree 0) — a true source, not merely the highest-confidence edge (which
   *  could be a mid-chain symptom). Cycle-safe: uses set membership, not a walk. */
  private rootCause(chain: CausalLink[]): CausalLink | null {
    if (!chain.length) return null
    const effects = new Set(chain.map((l) => l.effect))
    const roots = chain.filter((l) => !effects.has(l.cause)) // chain is already confidence-sorted
    return (roots.length ? roots : chain)[0] ?? null
  }

  state(): MissionState {
    const goals = [...this.goals.values()]
    const openGoals = goals.filter((g) => g.status === 'open')
    const chain = this.causalChain()
    // Surface an action that needs consent but hasn't cleanly received it: proposed
    // or withheld, OR an 'applied' that still requires consent it never recorded.
    const pendingAction =
      this.claims.find(
        (c) =>
          c.operation === 'act' &&
          (c.actionResult?.status === 'withheld' ||
            c.actionResult?.status === 'proposed' ||
            (c.actionResult?.requiresConsent === true && !c.actionResult?.consentedBy && c.actionResult?.status !== 'rolled-back' && c.actionResult?.status !== 'failed')),
      ) ?? null
    const verified = this.claims.some((c) => c.operation === 'verify' && c.verification?.passed === true)
    // A mission is satisfied only when EVERY goal is satisfied (a blocked goal is
    // NOT done) and a verification passed — never "no open goals" alone.
    const allGoalsSatisfied = goals.length > 0 && goals.every((g) => g.status === 'satisfied')
    return {
      openGoals,
      goals,
      unknowns: [...new Set(this.claims.flatMap((c) => c.unknowns))],
      contradictions: this.claims.flatMap((c) => c.contradictions),
      bestNextProbe: this.bestNextProbe(),
      causalChain: chain,
      rootCause: this.rootCause(chain),
      pendingAction,
      satisfied: allGoalsSatisfied && verified,
    }
  }

  /** Memory the mission earned — fed to the World Model / Repotector. */
  memoryHarvest(): CognitiveClaim['memoryCandidates'] {
    return this.claims.flatMap((c) => c.memoryCandidates)
  }
}

/** Stable identity for a probe, used to remember which probes were executed. */
function probeKey(p: NextProbe): string {
  return `${p.sense}|${p.capability ?? ''}|${p.description}`
}

/** Two claims contradict when they disagree on a shared HYPOTHESIS (one supports
 *  what the other refutes — the reliable signal) or assert incompatible polarity
 *  about a shared ENTITY (net says "network fine", web says "network is the
 *  bottleneck"). Hypothesis conflict is checked first because it is unambiguous. */
function contradicts(a: CognitiveClaim, b: CognitiveClaim): string | null {
  for (const ha of a.hypotheses) {
    const hb = b.hypotheses.find((h) => h.id === ha.id)
    if (hb && ((ha.status === 'supported' && hb.status === 'refuted') || (ha.status === 'refuted' && hb.status === 'supported'))) return `hypothesis:${ha.id}`
  }
  const shared = a.entities.map((e) => e.id).filter((id) => b.entities.some((e) => e.id === id))
  for (const id of shared) {
    const pa = polarityAbout(a, id)
    const pb = polarityAbout(b, id)
    if (pa !== null && pb !== null && pa !== pb) return id
  }
  return null
}

const PROBLEM_KW = ['bottleneck', 'slow', 'fail', 'broken', 'blocked', 'vulnerable', 'exposed', 'unreachable', 'down', 'error']
const FINE_KW = ['fine', 'ok', 'healthy', 'fast', 'clean', 'reachable', 'normal', 'secure', 'passing']
const NEG = "(?:not|never|no|isn't|aren't|wasn't|weren't|n't|without)"

/**
 * Read whether a claim calls an entity a PROBLEM (+) or FINE (−), or null if
 * unclear. Conservative on purpose: it reads only the CLAUSE that names the
 * entity (so a multi-entity verdict can't attribute one entity's word to another),
 * and it is NEGATION-AWARE ("not slow"/"isn't failing" → fine, not problem). If
 * the entity isn't locatable in the verdict and the claim has several entities, it
 * returns null rather than guessing — this is what stops spurious contradictions.
 */
function polarityAbout(c: CognitiveClaim, entityId: string): boolean | null {
  const ent = c.entities.find((e) => e.id === entityId)
  if (!ent) return null
  const v = c.verdict.toLowerCase()
  const label = (ent.label ?? '').toLowerCase()
  let scope = v
  if (label && v.includes(label)) scope = clauseAround(v, label)
  else if (c.entities.length > 1) return null // ambiguous: can't attribute polarity
  return readPolarity(scope)
}

function readPolarity(s: string): boolean | null {
  const negated = (kw: string): boolean => new RegExp(`\\b${NEG}\\s+(?:\\w+\\s+){0,3}${kw}`).test(s)
  for (const kw of PROBLEM_KW) if (new RegExp(`\\b${kw}`).test(s) && !negated(kw)) return true
  for (const kw of FINE_KW) if (new RegExp(`\\b${kw}`).test(s) && !negated(kw)) return false
  for (const kw of PROBLEM_KW) if (negated(kw)) return false // "not the bottleneck" → fine
  return null
}

/** The clause of a verdict that mentions `label` — split on punctuation + common
 *  conjunctions so "the cache is healthy but the disk is the bottleneck" is read
 *  per-entity, not as one blob. */
function clauseAround(v: string, label: string): string {
  const clauses = v.split(/[,;.]|\band\b|\bbut\b|\bwhile\b|\bwhereas\b|\bhowever\b/)
  return clauses.find((cl) => cl.includes(label)) ?? v
}
