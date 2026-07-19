import type { CausalLink, CognitiveClaim, Entity, NextProbe, Relationship } from './contract.js'

export interface Goal {
  id: string
  missionId: string
  parentGoalId?: string
  statement: string
  status: 'open' | 'satisfied' | 'blocked'
  /** Goals that must be satisfied first. */
  dependsOn: string[]
}

export interface MissionState {
  openGoals: Goal[]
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

  /** Planner: the highest-utility unobserved probe across all open goals. */
  private bestNextProbe(): NextProbe | null {
    const probes = this.claims.flatMap((c) => c.suggestedNextProbes)
    if (!probes.length) return null
    return probes.slice().sort((a, b) => b.expectedInformationGain / (b.cost ?? 1) - a.expectedInformationGain / (a.cost ?? 1))[0]
  }

  private causalChain(): CausalLink[] {
    return this.claims.flatMap((c) => c.causalChain).sort((a, b) => b.confidence - a.confidence)
  }

  state(): MissionState {
    const openGoals = [...this.goals.values()].filter((g) => g.status === 'open')
    const chain = this.causalChain()
    const pendingAction = this.claims.find((c) => c.operation === 'act' && c.actionResult?.status === 'withheld') ?? null
    const verified = this.claims.some((c) => c.operation === 'verify' && c.verification?.passed === true)
    return {
      openGoals,
      unknowns: [...new Set(this.claims.flatMap((c) => c.unknowns))],
      contradictions: this.claims.flatMap((c) => c.contradictions),
      bestNextProbe: this.bestNextProbe(),
      causalChain: chain,
      rootCause: chain[0] ?? null,
      pendingAction,
      satisfied: openGoals.length === 0 && verified,
    }
  }

  /** Memory the mission earned — fed to the World Model / Repotector. */
  memoryHarvest(): CognitiveClaim['memoryCandidates'] {
    return this.claims.flatMap((c) => c.memoryCandidates)
  }
}

/** Two claims contradict when they assert incompatible verdicts about a shared
 *  entity (e.g. net says "network fine", web says "network is the bottleneck"). */
function contradicts(a: CognitiveClaim, b: CognitiveClaim): string | null {
  const shared = a.entities.map((e) => e.id).filter((id) => b.entities.some((e) => e.id === id))
  for (const id of shared) {
    const pa = polarityAbout(a, id)
    const pb = polarityAbout(b, id)
    if (pa !== null && pb !== null && pa !== pb) return id
  }
  return null
}

// A crude polarity read of a verdict about an entity: does the claim say it's a
// problem (+) or fine (−)? Enough to catch cross-sense disagreement; the brain
// resolves the nuance.
function polarityAbout(c: CognitiveClaim, entityId: string): boolean | null {
  if (!c.entities.some((e) => e.id === entityId)) return null
  const v = c.verdict.toLowerCase()
  // "Healthy" wins first, so a negated problem ("not the bottleneck") reads as
  // fine — otherwise the literal word "bottleneck" inside a negation flips it.
  if (/\b(fine|ok|healthy|fast|clean|reachable|normal)\b/.test(v) || /\bnot\s+(the\s+|a\s+)?(bottleneck|cause|problem|issue)\b/.test(v)) return false
  if (/\b(bottleneck|slow|fail|broken|blocked|vulnerable|exposed|is the cause)\b/.test(v)) return true
  return null
}
