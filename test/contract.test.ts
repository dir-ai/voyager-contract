import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newClaim, refineClaim, CapabilityGraph, MissionGraph, seedFamilyCapabilities, runSlowOrdersMission } from '../dist/index.js'

const NOW = 1_000

test('newClaim: clamps confidence, derives strength, defaults arrays', () => {
  const c = newClaim({ missionId: 'm', sense: 'net', operation: 'observe', verdict: 'x', confidence: 1.5 }, NOW)
  assert.equal(c.confidence, 1)
  assert.equal(c.strength, 'strong')
  assert.deepEqual(c.evidence, [])
  assert.equal(c.schemaVersion, '1')
})

test('refineClaim: supersedes, bumps version, unions evidence', () => {
  const a = newClaim({ missionId: 'm', sense: 'net', operation: 'observe', verdict: 'x', confidence: 0.5, evidence: [{ what: 'e1' }] }, NOW)
  const b = refineClaim(a, { confidence: 0.8, evidence: [{ what: 'e2' }] }, NOW + 1)
  assert.equal(b.id, a.id)
  assert.equal(b.version, 2)
  assert.match(b.supersedes ?? '', /@1$/)
  assert.equal(b.confidence, 0.8)
  assert.equal(b.evidence.length, 2)
})

test('CapabilityGraph: pick chooses highest utility; outcomes update reliability', () => {
  const g = new CapabilityGraph()
  g.register({ id: 'cheap', sense: 'net', operations: ['observe'], description: 'cheap', produces: ['x'], cost: 1, reliability: 0.6 })
  g.register({ id: 'pricey', sense: 'net', operations: ['observe'], description: 'pricey', produces: ['x'], cost: 10, reliability: 0.9 })
  assert.equal(g.pick('x')?.id, 'cheap', 'utility = reliability/cost favors the cheap-and-decent one')
  // A string of wins lifts reliability.
  for (let i = 0; i < 10; i++) g.recordOutcome('pricey', true)
  assert.ok((g.get('pricey')?.reliability ?? 0) > 0.85)
})

test('CapabilityGraph: detectGaps finds signals nothing produces', () => {
  const g = new CapabilityGraph()
  seedFamilyCapabilities(g)
  assert.deepEqual(g.detectGaps(['net:reachability', 'web:lcp']), [], 'seeded senses cover these')
  assert.deepEqual(g.detectGaps(['quantum:entanglement']), ['quantum:entanglement'])
})

test('MissionGraph: detects a cross-sense contradiction on a shared entity', () => {
  const m = new MissionGraph('m', 'intent', 'obj')
  m.addClaim(newClaim({ missionId: 'm', sense: 'web', operation: 'observe', verdict: 'the network is the bottleneck', confidence: 0.6, entities: [{ id: 'net:api:/x', sense: 'web', kind: 'api' }] }, NOW))
  const b = m.addClaim(newClaim({ missionId: 'm', sense: 'net', operation: 'observe', verdict: 'network is fine, not the bottleneck', confidence: 0.9, entities: [{ id: 'net:api:/x', sense: 'net', kind: 'api' }] }, NOW))
  assert.equal(b.contradictions.length, 1)
  assert.equal(b.contradictions[0].subject, 'net:api:/x')
})

test('MissionGraph: bestNextProbe maximizes information gain per cost', () => {
  const m = new MissionGraph('m', 'i', 'o')
  m.addClaim(newClaim({ missionId: 'm', sense: 'web', operation: 'observe', verdict: 'v', confidence: 0.5, suggestedNextProbes: [
    { sense: 'net', description: 'cheap-low-gain', expectedInformationGain: 0.2, cost: 1 },
    { sense: 'host', description: 'the winner', expectedInformationGain: 0.9, cost: 2 },
  ] }, NOW))
  assert.equal(m.state().bestNextProbe?.description, 'the winner')
})

test('end-to-end demo: satisfied mission, gated action withheld, root cause, memory', () => {
  const { mission, capabilities } = runSlowOrdersMission(NOW)
  const s = mission.state()
  assert.equal(s.satisfied, true)
  assert.ok(s.rootCause, 'a root cause emerged')
  assert.match(s.rootCause!.cause, /ab12cd/)
  // The fix is proposed but NEVER auto-applied.
  assert.ok(s.pendingAction, 'an action awaits consent')
  assert.equal(s.pendingAction!.actionResult?.status, 'withheld')
  assert.equal(s.pendingAction!.actionResult?.reversible, true)
  // It ruled the network out (a resolved contradiction/hypothesis).
  assert.ok(mission.allClaims().some((c) => c.hypotheses.some((h) => h.status === 'refuted')))
  // It learned something durable.
  assert.ok(mission.memoryHarvest().length >= 1)
  // And it recorded capability outcomes (evaluation loop).
  assert.ok((capabilities.get('host.trace')?.runs ?? 0) >= 1)
})
