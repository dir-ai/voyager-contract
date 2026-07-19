// @dir-ai/voyager-contract — Voyager's cognitive nervous system.
//
// One universal Voyager for the user; inside, a model-independent substrate that
// lets the reasoning brain (any LLM) decompose intent, discover and orchestrate
// modular senses, link evidence into causal chains across browser→code→host→net→
// cloud→data, act only through consent, verify, and get better each mission.
//
// Three foundational layers ship here:
//   1. the Universal Cognitive Contract (contract.ts) — the claim object
//   2. the Capability Graph (capability-graph.ts) — what can be done, and how well
//   3. the Mission Graph (mission-graph.ts) — the live plan that re-plans itself
// plus a runnable end-to-end example. Senses stay modular; the model is swappable.
export * from './contract.js'
export { CapabilityGraph, type Capability, type CapabilityInit } from './capability-graph.js'
export { MissionGraph, type Goal, type MissionState } from './mission-graph.js'
export { seedFamilyCapabilities } from './senses.js'
export { runSlowOrdersMission, type DemoResult } from './example.js'
export { VERSION } from './version.js'
