import { CapabilityGraph } from './capability-graph.js'

/**
 * Seed the Capability Graph with the Voyager family's senses. Each is a MODULAR
 * organ (its own package/process) — the graph is how the one agent discovers and
 * orchestrates them. `available` marks what ships today vs the roadmap, so the
 * agent knows its own blind spots (capability-gap detection).
 */
export function seedFamilyCapabilities(g: CapabilityGraph): void {
  // ── net (shipped: @dir-ai/voyager-net) ──────────────────────────────────────
  g.register({ id: 'net.scan', sense: 'net', operations: ['observe'], description: 'Read-only authorized host audit: DNS, ports (real states), TLS depth, HTTP hygiene, passive service/version fingerprint.', produces: ['net:ports', 'net:tls', 'net:service-version', 'net:reachability'], consumes: ['net:host'], mutating: false, cost: 3, reliability: 0.85 })

  // ── repo (shipped: @dir-ai/voyager-repo) ────────────────────────────────────
  g.register({ id: 'repo.scout', sense: 'repo', operations: ['observe'], description: 'Read-only orientation in an unknown repo: purpose, structure, entrypoints, health, dependency posture.', produces: ['repo:structure', 'repo:entrypoints', 'repo:health', 'repo:file'], consumes: ['repo:path'], mutating: false, cost: 2, reliability: 0.85 })
  g.register({ id: 'repo.blame', sense: 'repo', operations: ['observe', 'infer'], description: 'Trace a symbol/file to the commit that introduced a behavior (git history).', produces: ['repo:commit', 'repo:changed-by'], consumes: ['repo:file'], mutating: false, cost: 2, reliability: 0.8 })

  // ── web / retrieval (shipped: @dir-ai/voyager) ──────────────────────────────
  g.register({ id: 'web.verify-package', sense: 'repo', operations: ['observe'], description: 'OSV-gated verified package verdict (composes into repo dependency posture).', produces: ['repo:dep-verdict'], consumes: ['repo:dep'], mutating: false, cost: 2, reliability: 0.9 })

  // ── browser (ROADMAP: voyager-browser) ──────────────────────────────────────
  g.register({ id: 'browser.inspect', sense: 'web', operations: ['observe'], description: 'DOM + computed CSS + console + network trace + a11y tree + perf, in a real headless browser (CDP/Playwright).', produces: ['web:dom', 'web:console', 'web:network-trace', 'web:lcp', 'web:a11y', 'web:component'], consumes: ['web:url'], mutating: false, cost: 8, reliability: 0.7, environments: ['browser-runtime'] })

  // ── host (ROADMAP: voyager-host) ────────────────────────────────────────────
  g.register({ id: 'host.trace', sense: 'host', operations: ['observe'], description: 'Process/syscall/file/socket lineage + timings (Tetragon/eBPF).', produces: ['host:process', 'host:query-time', 'host:lineage'], consumes: ['host:target'], mutating: false, cost: 6, reliability: 0.7, environments: ['host-agent'] })

  // ── data (ROADMAP: voyager-data) ────────────────────────────────────────────
  g.register({ id: 'data.query-plan', sense: 'data', operations: ['observe', 'infer'], description: 'Schema, query plans, N+1 / hotspot detection over a datastore.', produces: ['data:query-plan', 'data:n-plus-one'], consumes: ['data:query'], mutating: false, cost: 5, reliability: 0.75, environments: ['db-access'] })

  // ── hands / act (ROADMAP: consent-gated remediation) ────────────────────────
  g.register({ id: 'hands.apply', sense: 'repo', operations: ['act'], description: 'Apply a declarative, reversible change from the catalog — consent-gated, dry-run first, rollback armed, attested.', produces: ['act:result'], consumes: ['act:plan'], mutating: true, cost: 10, reliability: 0.8, environments: ['consent'] })
}
