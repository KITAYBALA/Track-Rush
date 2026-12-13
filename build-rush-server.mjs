import { readFile, writeFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// The online checker (api/rush.js) must drive exactly like the browser. This copies the browser's own
// physics, track list and name filter into server/rush-game.mjs. Run it after editing those files:
//   node build-rush-server.mjs          (npm test runs it with --check and fails if the copy is out of date)
const js = new URL('./client/js/', import.meta.url);
const destination = new URL('./server/rush-game.mjs', import.meta.url);
const source = name => readFile(new URL(name, js), 'utf8');
const [core, worlds, game, namePolicy, collection, economy, endless] = await Promise.all(
  ['core.js', 'worlds.js', 'game.js', 'name-policy.js', 'collection.js', 'economy.js', 'endless.js'].map(source));

function section(text, pattern, label) {
  const match = text.match(pattern);
  if (!match) throw new Error('Unexpected source layout in ' + label);
  return match[1];
}
const physics = section(core,
  /^([\s\S]+)\nif \(typeof module !== 'undefined'\) \{\n  module\.exports = [\s\S]+?\n\}\s*$/, 'core.js');
const worldOrder = section(worlds, /^(const WORLD_ORDER = \[[^\]]+\];)$/m, 'worlds.js WORLD_ORDER');
const roster = section(worlds, /^(const ORIGINAL_SUNNY_START = \{[\s\S]+?^const TRACKS = \[[\s\S]+?^\];)$/m, 'worlds.js TRACKS');
const staff = section(worlds, /^(const SHOWCASE = \{[\s\S]+?^const STAFF_TRACKS = \[[\s\S]+?^\];)$/m, 'worlds.js STAFF_TRACKS');
const daily = [section(game, /^(const DAY_ONE = [^;]+;)$/m, 'game.js DAY_ONE'),
  section(game, /^(const FOUR_WORLD_DAILY_START = [^;]+;)$/m, 'game.js FOUR_WORLD_DAILY_START')].join('\n');
const ghostEvery = section(game, /^const GHOST_EVERY = (\d+), CD_STEP = \d+;$/m, 'game.js GHOST_EVERY');
const cdStep = section(game, /^const GHOST_EVERY = \d+, CD_STEP = (\d+);$/m, 'game.js CD_STEP');
const endlessCore = section(endless, /^(const EndlessCore = \(\(\) => \{[\s\S]+?^\}\)\(\);)$/m, 'endless.js EndlessCore');
const names = section(namePolicy, /^(const NAME_BLOCK_ANYWHERE = [\s\S]+?^function normalizeRacingName\(value\) \{[\s\S]+?^\})$/m, 'name-policy.js names');
// Driver tags and tag colours a player may show, from the shop and the reward collection.
const shopItems = section(economy, /^  const catalog = (\[[\s\S]*?^  \]);$/m, 'economy.js shop');
const rewardItems = runInNewContext(collection + '\nRushCollection.items', { window: {} });
const items = [...runInNewContext(shopItems), ...rewardItems];
const ids = kind => JSON.stringify(items.filter(item => item.kind === kind).map(item => item.id));

const bundle = [
  '// Generated from the Track Rush browser scripts by build-rush-server.mjs. Do not edit by hand.',
  physics.trimEnd(),
  worldOrder,
  roster,
  staff,
  daily,
  'const GHOST_EVERY = ' + ghostEvery + ', CD_STEP = ' + cdStep + ';',
  names,
  endlessCore,
  'const TAG_IDS = new Set(' + ids('tag') + '), TAG_COLOR_IDS = new Set(' + ids('tagColor') + ');',
  'export { buildTrack, physics, newCar, placeCar, checkpointRunup, gatesAt, generateDaily, hashStr, validCarLook, classFor, EndlessCore,',
  '  SIM, DT, S, HANDLING_VERSION, OWNER_CAR_STYLE, WORLD_ORDER, ORIGINAL_SUNNY_START, TRACKS, STAFF_TRACKS, DAY_ONE,',
  '  FOUR_WORLD_DAILY_START, GHOST_EVERY, CD_STEP, blockedRacingName, normalizeRacingName, TAG_IDS, TAG_COLOR_IDS };\n',
].join('\n\n');
if (/\b(?:require|eval|Function)\s*\(|\bmodule\.exports\b|\bnode:|\bprocess\.|\bdocument\.|\bwindow\./.test(bundle))
  throw new Error('Unexpected browser or platform dependency in the generated server module');

if (process.argv.slice(2).includes('--check')) {
  if ((await readFile(destination, 'utf8').catch(() => '')) !== bundle)
    throw new Error('server/rush-game.mjs is out of date: run node build-rush-server.mjs');
} else {
  await writeFile(destination, bundle);
}
