'use strict';

// The phrases that the step packs of web analytics systems share ("I sign out of the web analytics", "the web
// analytics should list the website …"). Each pack carries this same file. A phrase is registered with Cucumber once,
// by the first pack that loads, and each pack adds its own implementation under its system's name; the step then
// runs the implementation of the system the site under test is. Without this, two packs loaded in one project make
// each shared phrase ambiguous.
//
// The system is, in this order:
//   1. worldParameters.webAnalyticsSystem in cucumber.js ("matomo", "umami"), when it is set;
//   2. the only pack loaded that implements the phrase;
//   3. the pack whose probe recognises the site at launchUrl (asked once per address and run).
//
// Not a step file of its own: it registers nothing until a pack calls sharedStep().

const { friendly } = require('webship-js/tests/step-definitions/webship');

const REGISTRY = Symbol.for('webship-js/web-analytics/shared-steps');
if (!global[REGISTRY]) {
  global[REGISTRY] = { version: 1, phrases: new Map(), probes: new Map(), recognised: new Map() };
}
const registry = global[REGISTRY];

/**
 * Note how a pack recognises its system at an address.
 *
 * @param {string} system - The system's name, as worldParameters.webAnalyticsSystem names it.
 * @param {(world: object, base: string) => Promise<boolean>} probe - Whether the site at `base` is this system.
 */
function sharedSystem(system, probe) {
  registry.probes.set(system, probe);
}

/** The launch URL without a trailing slash. */
function launchBase(world) {
  return String((world.parameters && world.parameters.launchUrl) || world.launchUrl || '').replace(/\/+$/, '');
}

async function systemOf(world, systems) {
  const named = world.parameters && world.parameters.webAnalyticsSystem;
  if (named) {
    if (systems.includes(named)) return named;
    throw friendly({
      message: `worldParameters.webAnalyticsSystem is "${named}", and no step pack loaded for that system has this step.`,
      hint: `The packs loaded for this step: ${systems.map((s) => `"${s}"`).join(', ')}.`,
    });
  }
  if (systems.length === 1) return systems[0];
  const base = launchBase(world);
  if (!registry.recognised.has(base)) {
    const found = [];
    for (const [system, probe] of registry.probes) {
      if (await probe(world, base).catch(() => false)) found.push(system);
    }
    registry.recognised.set(base, found);
  }
  const found = registry.recognised.get(base).filter((s) => systems.includes(s));
  if (found.length === 1) return found[0];
  throw friendly({
    message: found.length
      ? `The site at ${base} looks like more than one web analytics system (${found.join(', ')}), so the step cannot choose a pack.`
      : `The site at ${base} is none of the web analytics systems whose packs are loaded (${systems.join(', ')}), so the step cannot choose a pack.`,
    hint: `Name the system in cucumber.js: worldParameters.webAnalyticsSystem, one of ${systems.map((s) => `"${s}"`).join(', ')}.`,
  });
}

/**
 * Register a shared phrase for a pack's system.
 *
 * @param {Function} keyword - Given, When or Then of the pack's @cucumber/cucumber.
 * @param {RegExp} pattern - The phrase; the same regular expression in every pack.
 * @param {string} system - The system this implementation is for.
 * @param {Function} fn - The step's implementation, run with the World as `this`.
 */
function sharedStep(keyword, pattern, system, fn) {
  const key = String(pattern);
  let entry = registry.phrases.get(key);
  if (!entry) {
    entry = { impls: new Map() };
    registry.phrases.set(key, entry);
    const step = async function (...args) {
      const chosen = await systemOf(this, [...entry.impls.keys()]);
      return entry.impls.get(chosen).apply(this, args);
    };
    // Cucumber reads the number of a step function's parameters.
    Object.defineProperty(step, 'length', { value: fn.length });
    keyword(pattern, step);
  }
  entry.impls.set(system, fn);
}

/**
 * Given, When and Then for a pack's shared phrases: each registers through sharedStep() for the pack's system.
 *
 * @param {string} system
 * @param {{Given: Function, When: Function, Then: Function}} cucumber - The pack's @cucumber/cucumber.
 */
function sharedKeywords(system, cucumber) {
  return {
    Given: (pattern, fn) => sharedStep(cucumber.Given, pattern, system, fn),
    When: (pattern, fn) => sharedStep(cucumber.When, pattern, system, fn),
    Then: (pattern, fn) => sharedStep(cucumber.Then, pattern, system, fn),
  };
}

module.exports = { sharedStep, sharedSystem, sharedKeywords };
