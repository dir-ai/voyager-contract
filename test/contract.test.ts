import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newClaim, refineClaim, parseClaim, CapabilityGraph, MissionGraph, seedFamilyCapabilities, runSlowOrdersMission } from '../dist/index.js'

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

// ── Regression tests for the closed adversarial findings ───────────────────

test('H1: a seeded capability does not lose its seed after one success', () => {
  const cg = new CapabilityGraph()
  cg.register({ id: 'net.scan', sense: 'net', operations: ['observe'], description: 'x', produces: ['net:posture'], reliability: 0.85 })
  const before = cg.get('net.scan')!.reliability
  cg.recordOutcome('net.scan', true) // a SUCCESS
  const after = cg.get('net.scan')!.reliability
  assert.equal(before, 0.85)
  assert.ok(after >= before, `a success must not lower reliability (was ${before}, now ${after})`)
  assert.ok(after > 0.85 && after < 0.9)
})

test('M1: same inputs + same now → identical claim ids (deterministic, no hidden global)', () => {
  const a = runSlowOrdersMission(1700000000000).mission.allClaims().map((c) => c.id)
  const b = runSlowOrdersMission(1700000000000).mission.allClaims().map((c) => c.id)
  assert.deepEqual(a, b)
})

test('M2: refineClaim recomputes strength from the new confidence', () => {
  const weak = newClaim({ missionId: 'm', sense: 'net', operation: 'observe', verdict: 'x', confidence: 0.2 }, NOW)
  assert.equal(weak.strength, 'weak')
  const strong = refineClaim(weak, { confidence: 0.9 }, NOW + 1)
  assert.equal(strong.confidence, 0.9)
  assert.equal(strong.strength, 'strong') // not stuck at 'weak'
})

test('M3: refineClaim does not alias arrays — mutating the successor never touches the prior', () => {
  const prior = newClaim({ missionId: 'm', sense: 'net', operation: 'observe', verdict: 'x', confidence: 0.6 }, NOW)
  const next = refineClaim(prior, {}, NOW + 1)
  next.contradictions.push({ claimA: 'a', claimB: 'b', subject: 's', note: 'n' })
  next.unknowns.push('u')
  assert.equal(prior.contradictions.length, 0)
  assert.equal(prior.unknowns.length, 0)
})

test('M4: bestNextProbe survives a probe with cost 0 (no Infinity/NaN)', () => {
  const mg = new MissionGraph('m', 'i', 'o')
  mg.addClaim(newClaim({ missionId: 'm', sense: 'net', operation: 'observe', verdict: 'x', confidence: 0.6, suggestedNextProbes: [
    { sense: 'net', description: 'zero-cost', expectedInformationGain: 0.5, cost: 0 },
    { sense: 'repo', description: 'normal', expectedInformationGain: 0.9, cost: 2 },
  ] }, NOW))
  const p = mg.state().bestNextProbe
  assert.ok(p) // does not throw, returns a well-defined probe
})

test('H2: a mission with a blocked goal is NOT satisfied', () => {
  const mg = new MissionGraph('m', 'i', 'o')
  mg.addGoal({ id: 'g1', statement: 'a' })
  mg.addGoal({ id: 'g2', statement: 'b' })
  mg.setGoalStatus('g1', 'satisfied')
  mg.setGoalStatus('g2', 'blocked')
  mg.addClaim(newClaim({ missionId: 'm', sense: 'net', operation: 'verify', verdict: 'ok', confidence: 0.9, verification: { passed: true, method: 't' } }, NOW))
  assert.equal(mg.state().satisfied, false) // a blocked goal means not done
})

test('H3: no spurious contradiction from a multi-entity verdict; a real hypothesis conflict IS caught', () => {
  const mg = new MissionGraph('m', 'i', 'o')
  const web = newClaim({ missionId: 'm', sense: 'web', operation: 'observe', verdict: 'the page is slow and waits on the orders API', confidence: 0.7, entities: [{ id: 'web:page', sense: 'web', kind: 'page', label: 'page' }, { id: 'net:api', sense: 'net', kind: 'api', label: 'orders API' }] }, NOW)
  const net = newClaim({ missionId: 'm', sense: 'net', operation: 'observe', verdict: 'the orders API host is reachable and fast', confidence: 0.8, entities: [{ id: 'net:api', sense: 'net', kind: 'api', label: 'orders API' }] }, NOW)
  mg.addClaim(web)
  mg.addClaim(net)
  assert.equal(mg.state().contradictions.length, 0) // "waits on" is not a problem verdict about the API

  const mg2 = new MissionGraph('m', 'i', 'o')
  mg2.addClaim(newClaim({ missionId: 'm', sense: 'net', operation: 'infer', verdict: 'a', confidence: 0.7, hypotheses: [{ id: 'h.net', statement: 'net is the cause', prior: 0.5, status: 'refuted' }] }, NOW))
  mg2.addClaim(newClaim({ missionId: 'm', sense: 'host', operation: 'infer', verdict: 'b', confidence: 0.7, hypotheses: [{ id: 'h.net', statement: 'net is the cause', prior: 0.5, status: 'supported' }] }, NOW))
  assert.equal(mg2.state().contradictions.length, 1)
  assert.equal(mg2.state().contradictions[0].subject, 'hypothesis:h.net')
})

test('H3 negation-aware: "not slow" reads as fine, not a problem', () => {
  const mg = new MissionGraph('m', 'i', 'o')
  mg.addClaim(newClaim({ missionId: 'm', sense: 'net', operation: 'observe', verdict: 'the api is not slow', confidence: 0.7, entities: [{ id: 'net:api', sense: 'net', kind: 'api', label: 'api' }] }, NOW))
  mg.addClaim(newClaim({ missionId: 'm', sense: 'web', operation: 'observe', verdict: 'the api is healthy', confidence: 0.7, entities: [{ id: 'net:api', sense: 'net', kind: 'api', label: 'api' }] }, NOW))
  assert.equal(mg.state().contradictions.length, 0) // both say "fine" → agree
})

test('M6: an act claim requiring consent but applied without consentedBy is surfaced as pending', () => {
  const mg = new MissionGraph('m', 'i', 'o')
  mg.addClaim(newClaim({ missionId: 'm', sense: 'net', operation: 'act', verdict: 'applied a fix', confidence: 0.9, actionResult: { status: 'applied', summary: 's', reversible: true, blastClass: 'B1', requiresConsent: true } }, NOW))
  assert.ok(mg.state().pendingAction, 'a consent-less applied action must not pass silently')
})

// ── Kimi: parseClaim validator + planner probe-tracking ────────────────────
test('parseClaim: malformed model JSON → null (state() never explodes on it)', () => {
  assert.equal(parseClaim({ confidence: 'high' }, NOW), null) // bad confidence type
  assert.equal(parseClaim({ missionId: 'm', sense: 'net', operation: 'nope', verdict: 'x', confidence: 0.5 }, NOW), null) // bad op
  assert.equal(parseClaim('not an object', NOW), null)
  assert.equal(parseClaim(null, NOW), null)
  // A valid one with a non-array evidence is coerced, not crashed.
  const c = parseClaim({ missionId: 'm', sense: 'net', operation: 'observe', verdict: 'ok', confidence: 0.7, evidence: 'oops', unknowns: [1, 'real'] }, NOW)
  assert.ok(c)
  assert.deepEqual(c.evidence, [])
  assert.deepEqual(c.unknowns, ['real'])
  // It drops cleanly into a mission graph without throwing.
  const mg = new MissionGraph('m', 'i', 'o')
  assert.doesNotThrow(() => { mg.addClaim(c); mg.state() })
})

test('planner: an EXECUTED probe is not re-proposed (no infinite loop)', () => {
  const mg = new MissionGraph('m', 'i', 'o')
  mg.addClaim(newClaim({ missionId: 'm', sense: 'net', operation: 'observe', verdict: 'x', confidence: 0.6, suggestedNextProbes: [{ sense: 'net', description: 'probe-A', expectedInformationGain: 0.9, cost: 1 }] }, NOW))
  const first = mg.state().bestNextProbe
  assert.equal(first?.description, 'probe-A')
  mg.markProbeExecuted(first!)
  assert.equal(mg.state().bestNextProbe, null, 'the same probe must not be proposed again')
})

// ── P0-B: content-addressed ids + lossless parseClaim ───────────────────────
test('newClaim: two claims that differ ONLY in evidence get DIFFERENT ids (no collision)', () => {
  const base = { missionId: 'm', sense: 'net' as const, operation: 'observe' as const, verdict: 'scanned', confidence: 0.8 }
  const a = newClaim({ ...base, evidence: [{ what: '[high] exposed-service: redis on :6379' }] }, NOW)
  const b = newClaim({ ...base, evidence: [{ what: '[high] weak-tls: TLS1.0 accepted' }] }, NOW)
  assert.notEqual(a.id, b.id) // same mission/sense/op/verdict/ms — but different findings
  // and identical content is still deterministic
  const a2 = newClaim({ ...base, evidence: [{ what: '[high] exposed-service: redis on :6379' }] }, NOW)
  assert.equal(a.id, a2.id)
})

test('parseClaim: PRESERVES provenance, causalChain, contradictions, actionResult, verification, continuationState', () => {
  const raw = {
    missionId: 'm', sense: 'net', operation: 'act', verdict: 'proposed a fix', confidence: 0.6,
    provenance: [{ source: 'voyager-net', fetchedAt: 5 }],
    causalChain: [{ cause: 'a', effect: 'b', confidence: 0.7 }],
    contradictions: [{ claimA: 'c-1', claimB: 'c-2', subject: 'x', note: 'disagree' }],
    actionResult: { status: 'withheld', summary: 'add DMARC', blastClass: 'B1', reversible: true, requiresConsent: true },
    verification: { passed: null, method: 're-sense' },
    continuationState: { cursor: 42 },
    evidence: [{ what: 'ok' }, { bogus: true }], // second element is malformed → dropped
  }
  const c = parseClaim(raw, NOW)
  assert.ok(c)
  assert.equal(c!.provenance.length, 1)
  assert.equal(c!.causalChain.length, 1)
  assert.equal(c!.contradictions.length, 1)
  assert.equal(c!.actionResult?.status, 'withheld')
  assert.equal(c!.verification?.method, 're-sense')
  assert.equal((c!.continuationState as { cursor: number }).cursor, 42)
  assert.equal(c!.evidence.length, 1) // the malformed evidence element was dropped, the good one kept
})

test('parseClaim: still rejects a structurally-invalid claim, never throws', () => {
  assert.equal(parseClaim({ missionId: 'm', sense: 'net', operation: 'observe', confidence: 'high' }, NOW), null)
  assert.equal(parseClaim(null, NOW), null)
})
