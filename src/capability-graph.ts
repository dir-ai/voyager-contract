import type { Operation, Sense } from './contract.js'

/**
 * A capability = one concrete thing a sense/skill/tool/model/agent can do. The
 * agent picks by EXPECTED UTILITY (reliability, cost, fit), not just by reading a
 * tool description — so it improves its choices as history accumulates.
 */
export interface Capability {
  id: string
  sense: Sense
  operations: Operation[]
  description: string
  /** Entity kinds / signals this produces (e.g. ['web:network-trace','web:lcp']). */
  produces: string[]
  /** What it needs to run (entity kinds / prerequisites). */
  consumes: string[]
  /** Where it can run (e.g. ['ci','vpc','laptop']). Empty = anywhere. */
  environments: string[]
  /** Does it MUTATE the target? Mutating capabilities are consent-gated downstream. */
  mutating: boolean
  /** Rough cost per invocation (ms or an abstract unit). */
  cost: number
  /** Other capability ids it depends on. */
  deps: string[]
  /** Learned reliability 0..1 (Bayesian-ish running estimate from outcomes). */
  reliability: number
  /** Outcome history counters, used to update reliability. */
  runs: number
  wins: number
}

export interface CapabilityInit extends Partial<Capability> {
  id: string
  sense: Sense
  operations: Operation[]
  description: string
}

export class CapabilityGraph {
  private caps = new Map<string, Capability>()

  register(init: CapabilityInit): Capability {
    const cap: Capability = {
      produces: [], consumes: [], environments: [], mutating: false, cost: 1, deps: [],
      reliability: 0.7, runs: 0, wins: 0,
      ...init,
    }
    this.caps.set(cap.id, cap)
    return cap
  }

  get(id: string): Capability | undefined {
    return this.caps.get(id)
  }
  all(): Capability[] {
    return [...this.caps.values()]
  }

  /** Capabilities on a sense (optionally for an operation). */
  bySense(sense: Sense, op?: Operation): Capability[] {
    return this.all().filter((c) => c.sense === sense && (!op || c.operations.includes(op)))
  }

  /** Capabilities that PRODUCE a given signal — the "who can get me X?" query. */
  producing(signal: string): Capability[] {
    return this.all().filter((c) => c.produces.includes(signal))
  }

  /** Utility of a capability for a need: reliability per unit cost. Higher wins. */
  utility(cap: Capability): number {
    return cap.reliability / Math.max(0.001, cap.cost)
  }

  /** The single best capability that produces `signal` and can run in `env`. */
  pick(signal: string, env?: string): Capability | undefined {
    const candidates = this.producing(signal)
      .filter((c) => !env || c.environments.length === 0 || c.environments.includes(env))
      .filter((c) => c.deps.every((d) => this.caps.has(d)))
    return candidates.sort((a, b) => this.utility(b) - this.utility(a))[0]
  }

  /** Record a run outcome; reliability is a smoothed win-rate (never brittle). */
  recordOutcome(id: string, success: boolean): void {
    const c = this.caps.get(id)
    if (!c) return
    c.runs++
    if (success) c.wins++
    // Laplace-smoothed win rate, blended toward the prior so one run can't swing it.
    c.reliability = (c.wins + 2) / (c.runs + 3)
  }

  /** Which needed signals NO capability can produce — the agent's blind spots. */
  detectGaps(neededSignals: string[]): string[] {
    return neededSignals.filter((s) => this.producing(s).length === 0)
  }
}
