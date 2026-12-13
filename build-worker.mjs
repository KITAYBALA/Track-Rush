import './build-sim.mjs';
import { bundlePlay } from './play/build.mjs';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const project = path.dirname(fileURLToPath(import.meta.url));
const client = path.join(project, 'client');
const output = path.join(project, 'dist');

// Only shipped browser assets belong in the public routing map.
const folders = [
  ['', /^(?:(?:index|move)\.html|[\w-]+\.(?:css|png|webp|svg|ico))$/],
  ['js', /^[\w-]+\.js$/],
  ['picker', /^[\w-]+\.webp$/],
  ['race-art', /^[\w-]+\.(?:png|webp|jpeg|jpg|svg)$/],
  ['licenses', /^[\w-]+\.txt$/],
];
const types = {
  html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8',
  txt: 'text/plain; charset=utf-8', png: 'image/png', webp: 'image/webp',
  jpeg: 'image/jpeg', jpg: 'image/jpeg', svg: 'image/svg+xml', ico: 'image/x-icon',
};

async function collectAssets() {
  const assets = {};
  for (const [folder, allow] of folders) {
    let entries;
    try { entries = await readdir(path.join(client, folder), { withFileTypes: true }); }
    catch (error) {
      if (error.code === 'ENOENT' && folder === 'race-art') continue;
      throw error;
    }
    for (const entry of entries.sort((a,b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      if (!entry.isFile() || !allow.test(entry.name)) continue;
      const key = path.posix.join(folder, entry.name);
      const bytes = await readFile(path.join(client, key));
      const type = types[path.extname(entry.name).slice(1)];
      const binary = !type.startsWith('text/') && type !== 'image/svg+xml';
      const etag = '"' + createHash('sha256').update(bytes).digest('hex').slice(0,24) + '"';
      assets[key] = { type, binary, etag, size: bytes.length, value: bytes.toString(binary ? 'base64' : 'utf8') };
    }
  }
  if (!assets['index.html']) throw new Error('Missing client/index.html');
  for (const match of assets['index.html'].value.matchAll(/<(?:script|link|img)\b[^>]*?\b(?:href|src)="([^"]+)"/gi)) {
    if (!/^(?:[a-z]+:|\/\/|#)/i.test(match[1]) && !assets[match[1]]) throw new Error('Missing client asset: ' + match[1]);
  }
  return assets;
}

// Link the production simulation and both API services into one Worker.
function linkModules(sim, ranked, studio, archive) {
  const physicsExports = /^export\s*\{\s*RankedSim\s+as\s+Sim,\s*Rules,\s*courses,\s*badgeIds\s*\};?\s*$/m;
  const physicsImport = /^import\s*\{\s*Sim,\s*Rules,\s*courses,\s*badgeIds\s*\}\s*from\s*['"]\.\/sim\.mjs['"];?\s*$/m;
  const apiExport = /^export\s+(?=(?:async\s+)?function\s+(?:handleRanked|handleInstallStudio)\b)/gm;
  const studioImport = /^import \{ handleStudio \} from '\.\/studio\.mjs';$/m;
  const archiveImport = /^import legacyTracks from '\.\/legacy-tracks\.json' with \{ type: 'json' \};$/m;
  const studioExport = /^export (?=async function handleStudio\b)/m;
  if (!studioImport.test(ranked) || !archiveImport.test(studio) || !studioExport.test(studio))
    throw new Error('Missing studio service or built-in public gallery archive.');
  if (!physicsExports.test(sim) || !physicsImport.test(ranked) || !apiExport.test(ranked)) {
    throw new Error('Expected named simulation exports and a handleRanked function in ranked.mjs');
  }
  const simBody = sim.replace(physicsExports, 'return { Sim: RankedSim, Rules, courses, badgeIds };');
  const studioBody = studio.replace(archiveImport, () => 'const legacyTracks = '+JSON.stringify(JSON.parse(archive))+';').replace(studioExport,'');
  const apiBody = ranked.replace(physicsImport, 'const { Sim, Rules, courses, badgeIds } = simulation;').replace(studioImport,'').replace(apiExport, '');
  if (/^\s*(?:import|export)\s/m.test([simBody,studioBody,apiBody].join('\n'))) throw new Error('Unexpected unbundled module dependency');
  return 'const simulation = (() => {\n' + simBody + '\n})();\n' +
    'const handleStudio = (() => {\n' + studioBody + '\nreturn handleStudio;\n})();\n' +
    'const {handleRanked, handleInstallStudio} = (() => {\n' + apiBody + '\nreturn {handleRanked, handleInstallStudio};\n})();\n';
}

// Included verbatim in the Worker. A mount prefix is allowed ahead of each
// asset, so relative game URLs also work in a preview hosted in a subdirectory.
async function fetchGame(request, env) {
  const url = new URL(request.url);
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); }
  catch { return new Response('Malformed URL', { status: 400 }); }
  const playPrefix = '/api/play/v1';
  if (pathname.startsWith(playPrefix + '/')) return handlePlay(request, env, pathname.slice(playPrefix.length));
  if (/\/api\/ranked\/v1(?:\/|$)/.test(pathname)) return handleRanked(request, env);
  if (/\/api(?:\/|$)/.test(pathname)) return new Response('Unknown API route', { status: 404 });
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }
  const segments = pathname.split('/');
  const leaf = segments.pop();
  const parent = segments.pop();
  let name = leaf || 'index.html';
  if (['js','picker','race-art','licenses'].includes(parent)) name = parent + '/' + name;
  if (!Object.hasOwn(publicAssets, name)) return new Response('Not found', { status: 404 });
  const asset = publicAssets[name];
  const headers = {
    'Content-Type': asset.type, 'Cache-Control': 'no-cache',
    'ETag': asset.etag, 'X-Content-Type-Options': 'nosniff',
  };
  const condition = request.headers.get('If-None-Match');
  if (condition && condition.split(',').some(tag => tag.trim() === '*' || tag.trim().replace(/^W\//, '') === asset.etag)) {
    return new Response(null, { status: 304, headers });
  }
  headers['Content-Length'] = String(asset.size);
  if (request.method === 'HEAD') return new Response(null, { headers });
  const data = asset.binary ? Uint8Array.from(atob(asset.value), character => character.charCodeAt(0)) : asset.value;
  return new Response(data, { headers });
}

const [assets, sim, ranked, manifestText, journalText, studio, archive] = await Promise.all([
  collectAssets(), readFile(path.join(project, 'sim.mjs'), 'utf8'), readFile(path.join(project, 'ranked.mjs'), 'utf8'),
  readFile(path.join(project, '.openai/hosting.json'), 'utf8'), readFile(path.join(project, 'drizzle/meta/_journal.json'), 'utf8'),
  readFile(path.join(project,'studio.mjs'),'utf8'), readFile(path.join(project,'legacy-tracks.json'),'utf8'),
]);
const manifest = JSON.parse(manifestText);
if (manifest.d1 !== 'DB' || manifest.static != null) throw new Error('Ranked requires a Worker with the DB binding');
const journal = JSON.parse(journalText);
if (journal.dialect !== 'sqlite' || !journal.entries?.length) throw new Error('Missing initial D1 migration');
for (const entry of journal.entries) {
  const migration = await readFile(path.join(project, 'drizzle', entry.tag + '.sql'), 'utf8');
  if (!migration.trim()) throw new Error('Empty D1 migration ' + entry.tag);
}
const worker = linkModules(sim, ranked, studio, archive) + await bundlePlay() + '\nconst publicAssets = ' + JSON.stringify(assets) + ';\n' +
  fetchGame.toString() + '\nexport default { fetch: fetchGame };\n';
await rm(output, { recursive: true, force: true });
await Promise.all([mkdir(path.join(output, 'server'), { recursive: true }), mkdir(path.join(output, '.openai'), { recursive: true })]);
await Promise.all([
  writeFile(path.join(output, 'server/index.js'), worker),
  writeFile(path.join(output, '.openai/hosting.json'), manifestText),
  cp(path.join(project, 'drizzle'), path.join(output, '.openai/drizzle'), { recursive: true }),
]);
console.log('Built Worker with ' + Object.keys(assets).length + ' client assets and ' + journal.entries.length + ' D1 migration(s).');
