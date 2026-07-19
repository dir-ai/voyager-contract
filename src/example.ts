import { CapabilityGraph } from './capability-graph.js'
import { MissionGraph } from './mission-graph.js'
import { newClaim } from './contract.js'
import { seedFamilyCapabilities } from './senses.js'

export interface DemoResult {
  capabilities: CapabilityGraph
  mission: MissionGraph
}

/**
 * The canonical end-to-end mission: "the orders page is slow — find out why and
 * fix it." One agent, one entry. It drives the REAL contract + capability graph +
 * mission graph: decompose intent → discover capabilities → observe across senses
 * in parallel → link evidence into a causal chain from screen to database →
 * propose a consent-gated fix → verify. The sense OUTPUTS here are illustrative;
 * the orchestration machinery is real. `now` is injected for reproducibility.
 */
export function runSlowOrdersMission(now: number): DemoResult {
  const cg = new CapabilityGraph()
  seedFamilyCapabilities(cg)

  const m = new MissionGraph('m1', 'the orders page is slow when I open it — find out why and fix it', 'restore acceptable load time on /orders and prove it')

  // ── Decompose the intent into a live goal graph ─────────────────────────────
  m.addGoal({ id: 'g.repro', statement: 'reproduce & measure the slowness in the browser' })
  m.addGoal({ id: 'g.locate', statement: 'locate the bottleneck across the stack', dependsOn: ['g.repro'] })
  m.addGoal({ id: 'g.cause', statement: 'establish the root cause', dependsOn: ['g.locate'] })
  m.addGoal({ id: 'g.fix', statement: 'propose & (with consent) apply a reversible fix', dependsOn: ['g.cause'] })
  m.addGoal({ id: 'g.verify', statement: 'verify the fix and prevent regression', dependsOn: ['g.fix'] })

  const cap = (signal: string) => cg.pick(signal)?.id

  // ── Observe: the browser sense reproduces it and finds WHERE the time goes ───
  m.addClaim(newClaim({
    missionId: m.id, goalId: 'g.repro', sense: 'web', capability: cap('web:lcp'), operation: 'observe',
    verdict: '/orders is slow: LCP 4.2s; 3.1s is spent waiting on GET /api/orders',
    confidence: 0.92,
    evidence: [{ what: 'LCP 4210ms; network trace shows GET /api/orders = 3140ms', at: 'https://app.example.com/orders', provenance: { source: 'voyager-browser', fetchedAt: now } }],
    entities: [{ id: 'web:page:/orders', sense: 'web', kind: 'page' }, { id: 'net:api:/api/orders', sense: 'web', kind: 'api', label: 'GET /api/orders' }],
    relationships: [{ from: 'web:page:/orders', to: 'net:api:/api/orders', kind: 'depends-on', confidence: 0.95 }],
    hypotheses: [{ id: 'h.net', statement: 'the network path is the bottleneck', prior: 0.4, status: 'open' }, { id: 'h.backend', statement: 'the API/backend is the bottleneck', prior: 0.5, status: 'open' }],
    suggestedNextProbes: [{ sense: 'net', description: 'check reachability/latency to the API host — rule the network in or out', expectedInformationGain: 0.5, cost: 3 }],
  }, now))

  // ── Observe: the net sense RULES OUT the network (contradiction resolution) ──
  m.addClaim(newClaim({
    missionId: m.id, goalId: 'g.locate', sense: 'net', capability: cap('net:reachability'), operation: 'observe',
    verdict: 'network is fine: api.example.com:443 reachable, TLS ok, 40ms RTT — not the bottleneck',
    confidence: 0.9,
    evidence: [{ what: 'TCP+TLS handshake 41ms; no packet loss', at: 'api.example.com:443', provenance: { source: 'voyager-net', fetchedAt: now } }],
    entities: [{ id: 'net:api:/api/orders', sense: 'net', kind: 'api' }, { id: 'net:host:api.example.com', sense: 'net', kind: 'host' }],
    hypotheses: [{ id: 'h.net', statement: 'the network path is the bottleneck', prior: 0.4, posterior: 0.05, status: 'refuted' }],
  }, now))

  // ── Observe: the host sense finds the time is in the DB, not the app ─────────
  m.addClaim(newClaim({
    missionId: m.id, goalId: 'g.locate', sense: 'host', capability: cap('host:query-time'), operation: 'observe',
    verdict: 'the /api/orders handler spends 3.0s in DB query time — 200 sequential SELECTs',
    confidence: 0.88,
    evidence: [{ what: 'process trace: 200 SELECT roundtrips, 3020ms total, on the /api/orders request', at: 'pid 4821', provenance: { source: 'voyager-host', fetchedAt: now } }],
    entities: [{ id: 'net:api:/api/orders', sense: 'host', kind: 'api' }, { id: 'data:query:orders-items', sense: 'host', kind: 'query' }],
    relationships: [{ from: 'net:api:/api/orders', to: 'data:query:orders-items', kind: 'reads', confidence: 0.9 }],
    hypotheses: [{ id: 'h.nplus1', statement: 'an N+1 query pattern causes the latency', prior: 0.5, posterior: 0.85, status: 'supported' }],
  }, now))

  // ── Observe: the repo sense binds the API to code and to the change ─────────
  m.addClaim(newClaim({
    missionId: m.id, goalId: 'g.cause', sense: 'repo', capability: cap('repo:changed-by'), operation: 'observe',
    verdict: '/api/orders is implemented in src/api/orders.ts; a loop of per-item queries was added in commit ab12cd 3 days ago',
    confidence: 0.9,
    evidence: [{ what: 'orders.ts:88 loops items and awaits a SELECT per item; introduced by ab12cd', at: 'src/api/orders.ts:88', provenance: { source: 'voyager-repo', fetchedAt: now } }],
    entities: [{ id: 'repo:file:src/api/orders.ts', sense: 'repo', kind: 'file' }, { id: 'repo:commit:ab12cd', sense: 'repo', kind: 'commit' }, { id: 'data:query:orders-items', sense: 'repo', kind: 'query' }],
    relationships: [
      { from: 'net:api:/api/orders', to: 'repo:file:src/api/orders.ts', kind: 'implemented-by', confidence: 0.95 },
      { from: 'repo:file:src/api/orders.ts', to: 'repo:commit:ab12cd', kind: 'changed-by', confidence: 0.95 },
    ],
  }, now))

  // ── Infer: the brain assembles the causal chain across all senses ───────────
  m.addClaim(newClaim({
    missionId: m.id, goalId: 'g.cause', sense: 'memory', operation: 'infer',
    verdict: 'ROOT CAUSE: commit ab12cd introduced an N+1 query in src/api/orders.ts → 200 sequential DB queries → 3.0s API → 4.2s page LCP',
    confidence: 0.94,
    causalChain: [
      { cause: 'repo:commit:ab12cd', effect: 'repo:file:src/api/orders.ts', via: 'added a per-item query loop', confidence: 0.95 },
      { cause: 'repo:file:src/api/orders.ts', effect: 'data:query:orders-items', via: 'N+1: 200 sequential SELECTs', confidence: 0.88 },
      { cause: 'data:query:orders-items', effect: 'net:api:/api/orders', via: '3.0s DB time', confidence: 0.9 },
      { cause: 'net:api:/api/orders', effect: 'web:page:/orders', via: '3.1s fetch → 4.2s LCP', confidence: 0.92 },
    ],
    unknowns: ['whether other endpoints share the same N+1 pattern'],
    predictedImpact: [{ target: 'net:api:/api/orders', change: 'batch the 200 queries into 1', metric: 'latency', before: '~3.0s', after: '~0.2s', confidence: 0.85 }],
  }, now))

  // ── Simulate → Act: propose a reversible fix, WITHHELD pending consent ───────
  m.addClaim(newClaim({
    missionId: m.id, goalId: 'g.fix', sense: 'repo', capability: cap('act:plan') ?? 'hands.apply', operation: 'act',
    verdict: 'proposed fix: refactor src/api/orders.ts to fetch all items in one batched query',
    confidence: 0.85,
    actionResult: {
      status: 'withheld',
      summary: 'replace the per-item loop with a single `WHERE id IN (…)` batch query',
      plan: 'edit src/api/orders.ts:88 — collect ids, one batched SELECT, map back',
      rollback: 'git revert of the applied commit (reversible)',
      reversible: true, blastClass: 'B1', requiresConsent: true,
      withheldReason: 'a code change that ships to production requires human/policy consent (the hands never mutate autonomously)',
    },
    predictedImpact: [{ target: 'web:page:/orders', change: 'LCP', before: '4.2s', after: '~1.3s', confidence: 0.8 }],
  }, now))

  // ── Verify (after a consented apply): re-sense proves it + a regression test ─
  m.addClaim(newClaim({
    missionId: m.id, goalId: 'g.verify', sense: 'web', capability: cap('web:lcp'), operation: 'verify',
    verdict: 'verified: after the batched query, /orders LCP is 1.3s and GET /api/orders is 190ms — resolved',
    confidence: 0.9,
    verification: { passed: true, method: 're-ran the browser journey and re-measured', before: 'LCP 4.2s / API 3.1s', after: 'LCP 1.3s / API 190ms', generatedTest: 'perf test: GET /api/orders p95 < 400ms' },
    memoryCandidates: [
      { kind: 'causal', statement: 'orders-page slowness traced to an N+1 in the API layer (commit ab12cd)', scope: 'app.example.com' },
      { kind: 'procedural', statement: 'for a slow page: rule out network with net-sense, then look for N+1 via host DB timing before blaming the frontend', scope: 'perf' },
    ],
  }, now))
  m.setGoalStatus('g.repro', 'satisfied'); m.setGoalStatus('g.locate', 'satisfied')
  m.setGoalStatus('g.cause', 'satisfied'); m.setGoalStatus('g.fix', 'satisfied'); m.setGoalStatus('g.verify', 'satisfied')

  // Reflect learned reliability back into the capability graph (evaluation loop).
  for (const id of ['net.scan', 'repo.blame', 'host.trace']) cg.recordOutcome(id, true)

  return { capabilities: cg, mission: m }
}
