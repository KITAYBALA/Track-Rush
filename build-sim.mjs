import { readFile, writeFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// Build from the same classic scripts that ship in the browser. Only their
// platform adapters are removed. The solver and progression functions are copied verbatim.
const js = new URL('./client/js/', import.meta.url);
const destination = new URL('./sim.mjs', import.meta.url);
const source = name => readFile(new URL(name, js), 'utf8');
const [core, worlds, simulation, rules, collection, economy] = await Promise.all(
  ['core.js', 'worlds.js', 'ranked-sim.js', 'ranked-rules.js', 'collection.js', 'economy.js'].map(source)
);

function section(source, pattern, label) {
  const match = source.match(pattern);
  if (!match) throw new Error('Unexpected RC11 source layout in ' + label);
  return match[1];
}

const physics = section(core,
  /^([\s\S]+)\nif \(typeof module !== 'undefined'\) \{\n  module\.exports = [\s\S]+?\n\}\s*$/, 'core.js');
const roster = section(worlds,
  /^(const ORIGINAL_SUNNY_START = \{[\s\S]+?^const TRACKS = \[[\s\S]+?^\];)$/m, 'worlds.js');
const sim = section(simulation,
  /^(const RankedSim = [\s\S]+?^\}\)\(\);)\nif \(typeof module /m, 'ranked-sim.js');
const adapter = "typeof module !== 'undefined' && module.exports ? require('./core.js') :\n    ";
if (!sim.includes(adapter)) throw new Error('Unexpected RC11 ranked simulation adapter');
const ruleBody = section(rules,
  /\}\)\(globalThis, function \(\) \{\n([\s\S]+)\n\}\);\s*$/, 'ranked-rules.js');
// Read the published catalogs at build time. The Worker needs only the allowed
// badge IDs; appearance values and names remain in the browser's own catalog.
const shopItems = section(economy, /^  const catalog = (\[[\s\S]*?^  \]);$/m, 'economy.js shop');
const rewardItems = runInNewContext(collection + '\nRushCollection.items', {window:{}});
const items = [...runInNewContext(shopItems), ...rewardItems];
const ids = kind => JSON.stringify(items.filter(item => item.kind === kind).map(item => item.id));

const bundle = [
  '// Generated from Track Rush RC11. Regenerate with node build-sim.mjs.',
  physics.trimEnd(),
  roster,
  'const courses = TRACKS.map(({id, name, world, code}) => ({trackId: id, name, world, code}));',
  sim.replace(adapter, ''),
  'const Rules = (() => {\n' + ruleBody + '\n})();',
  'const badgeIds = { nametag:new Set(' + ids('tag') + '), nametagColor:new Set(' + ids('tagColor') + ') };',
  'export { RankedSim as Sim, Rules, courses, badgeIds };\n',
].join('\n\n');
if (/\b(?:require|eval|Function)\s*\(|\bmodule\.exports\b|\bnode:|\bprocess\.|\bglobalThis\./.test(bundle))
  throw new Error('Unexpected platform dependency in the generated Worker module');

if (process.argv.slice(2).includes('--check')) {
  if ((await readFile(destination, 'utf8')) !== bundle) throw new Error('sim.mjs must be regenerated');
} else {
  await writeFile(destination, bundle);
}
