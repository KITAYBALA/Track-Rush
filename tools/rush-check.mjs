// Tests for the online checker (server/verify.mjs, server/endless.mjs) and the server (api/rush.js).
// 1. Runs recorded in the real browser game must replay to exactly the same time, splits and ghost.
//    If this fails after a physics or track change, runs from older game copies can no longer be checked.
// 2. The server, on an in-memory database: owning a player ID, posting checked times, refusing faked
//    ones, names, likes, publishing a track, challenge links and deleting a player's data.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { replay, checkRunShape, builtInCourse } from '../server/verify.mjs';
import { replayEndless, checkEndlessShape } from '../server/endless.mjs';
import * as db from '../server/firestore.mjs';
import { MemoryDB } from './memory-db.mjs';

const fixtures = JSON.parse(await readFile(new URL('./fixtures/recorded-runs.json', import.meta.url), 'utf8'));
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

for (const f of fixtures.runs) {
  assert.equal(checkRunShape(f.run), null, f.label + ' shape');
  const out = replay(f.code, f.run);
  assert.ok(out.ok, f.label + ' did not finish: ' + out.reason);
  assert.equal(out.steps, f.expect.steps, f.label + ' time');
  assert.deepEqual(out.splits, f.expect.splits, f.label + ' splits');
  assert.deepEqual(out.splitOrder, f.expect.splitOrder, f.label + ' checkpoint order');
  assert.equal(out.finishGate, f.expect.finishGate, f.label + ' finish gate');
  assert.equal(digest(out.frames), f.expect.frames, f.label + ' ghost');
  const course = builtInCourse(f.key);
  if (course && !course.daily) assert.equal(course.code, f.code, f.label + ' course');
}
for (const f of fixtures.endless) {
  assert.equal(checkEndlessShape(f.run), null, f.label + ' shape');
  const out = replayEndless(f.run);
  assert.ok(out.ok, f.label + ' ' + out.reason);
  assert.equal(out.meters, f.expect.meters, f.label + ' distance');
  assert.equal(out.steps, f.expect.steps, f.label + ' end');
}
// A faked run: the same controls, but claiming fewer steps per control.
const fake = structuredClone(fixtures.runs[0].run);
for (let i = 0; i < fake.drive.inputs.length; i += 5) fake.drive.inputs[i] = Math.max(1, Math.floor(fake.drive.inputs[i] * 0.85));
assert.ok(!replay(fixtures.runs[0].code, fake).ok, 'a shortened run must not finish');

// ---------------------------------------------------------------- the server on an in-memory database
const memory = new MemoryDB();
db.useTestBackend(memory);
const { handle } = await import('../api/rush.js');
const call = async body => {
  const r = await handle(new Request('https://test/api/rush', { method: 'POST', body: JSON.stringify(body), headers: { 'x-real-ip': '1.2.3.4' } }));
  return { status: r.status, ...(await r.json()) };
};
const get = async query => {
  const r = await handle(new Request('https://test/api/rush?' + query, { headers: { 'x-real-ip': '1.2.3.4' } }));
  return { status: r.status, ...(await r.json()) };
};
const wait = ms => new Promise(done => setTimeout(done, ms));
const board = k => memory.get('boards/' + k).data;
const row = (k, who) => board(k).top.find(x => x.id === who);
const key = 'k'.repeat(43), other = 'x'.repeat(43), id = 'ptestplayer01';
const campaign = fixtures.runs.find(f => f.label === 'campaign-countdown'), slower = fixtures.runs.find(f => f.label === 'campaign-ready');
assert.equal(campaign.key, slower.key);

// Times saved before the server existed: one real, one impossibly fast (below the floor).
memory.commit([{ path: 'scores/plegacy00001', data: { t: { [campaign.key]: { s: campaign.expect.steps + 300, car: [1, 0, 0], at: 5 } }, racingName: 'Legacy' } },
  { path: 'scores/pjunk0000001', data: { t: { [campaign.key]: { s: 10, car: [0, 0, 0] } }, racingName: 'Junk' } }]);
let r = await call({ op: 'time', id, key, track: { key: campaign.key }, run: campaign.run, name: 'Tester' });
assert.ok(r.ok && r.saved && r.steps === campaign.expect.steps, 'checked time saved ' + JSON.stringify(r));
// The first checked time builds this board's top list from the saved times, then adds itself.
assert.deepEqual(board(campaign.key).top.map(x => x.id), [id, 'plegacy00001'], 'board built in order, impossible time left out');
assert.ok(row(campaign.key, id).vf === 1 && row(campaign.key, id).name === 'Tester' && row(campaign.key, id).hasReplay === true, 'checked row');
assert.ok(!row(campaign.key, 'plegacy00001').vf && row(campaign.key, 'plegacy00001').name === 'Legacy', 'old row kept, unchecked');
assert.equal(memory.get('owners/' + id).exists, true, 'first key owns the ID');
const rec = memory.get('scores/' + id).data;
assert.equal(rec.t[campaign.key].s, campaign.expect.steps); assert.equal(rec.t[campaign.key].vf, 1); assert.equal(rec.racingName, 'Tester');
const ghost = memory.get('ghosts/' + id + '/g/' + campaign.key).data;
assert.equal(ghost.f.length, 9 * (Math.ceil(campaign.expect.steps / ghost.every) + 1), 'ghost poses');
r = await call({ op: 'time', id, key: other, track: { key: campaign.key }, run: campaign.run });
assert.equal(r.status, 403, 'another key cannot use this player');
await new Promise(done => setTimeout(done, 950));
r = await call({ op: 'time', id, key, track: { key: slower.key }, run: slower.run });
assert.ok(r.ok && !r.saved && r.best === campaign.expect.steps, 'a slower checked time is not saved');
await new Promise(done => setTimeout(done, 950));
r = await call({ op: 'time', id, key, track: { key: campaign.key }, run: fake });
assert.equal(r.status, 422, 'a faked run is refused');
r = await call({ op: 'time', id, key, track: { key: 'nope' }, run: campaign.run });
assert.equal(r.status, 404, 'unknown course');
r = await call({ op: 'time', id, key, track: { key: campaign.key }, run: { ...campaign.run, drive: { ...campaign.run.drive, inputs: [72001, 1000, 0, 0, 0] } } });
assert.equal(r.status, 400, 'a lap longer than 10 minutes is refused before any replay');
// an old, unchecked time gives way to a checked one even if it was faster
memory.commit([{ path: 'scores/pold00000001', data: { t: { [campaign.key]: { s: 2000, car: [0, 0, 0] } }, racingName: 'Old' } }]);
r = await call({ op: 'time', id: 'pold00000001', key, track: { key: campaign.key }, run: campaign.run });
assert.ok(r.ok && r.saved, 'checked replaces unchecked');
assert.ok(row(campaign.key, 'pold00000001').vf === 1 && row(campaign.key, 'pold00000001').s === campaign.expect.steps, 'board row now checked');
// A board nobody has opened yet is made on request; unknown boards are refused.
const other2 = 'v2';
memory.commit([{ path: 'scores/plegacy00002', data: { t: { [other2]: { s: 3000, car: [0, 0, 0] } }, racingName: 'Second' } }]);
r = await get('op=board&key=' + other2);
assert.ok(r.ok && r.top.length === 1 && r.top[0].id === 'plegacy00002' && board(other2).top.length === 1, 'board made on request ' + JSON.stringify(r));
r = await get('op=board&key=nope');
assert.equal(r.status, 404, 'unknown board');
r = await get('op=board&key=c' + 'f'.repeat(8));
assert.equal(r.status, 404, 'a player track board needs its track');

r = await call({ op: 'profile', id, key, name: 'b1tch' });
assert.equal(r.status, 400, 'rude names are refused');
r = await call({ op: 'profile', id, key, name: 'Nihad', tag: 'tag-rookie', color: 'ink-lava' });
assert.ok(r.ok); assert.equal(memory.get('scores/' + id).data.nametag, 'tag-rookie'); assert.equal(memory.get('players/' + id).data.name, 'Nihad');
assert.ok(row(campaign.key, id).name === 'Nihad' && row(campaign.key, id).nametag === 'tag-rookie' && row(campaign.key, id).nametagColor === 'ink-lava', 'board shows the new name and tag');
r = await call({ op: 'profile', id, key, tag: null, color: null });
assert.equal(r.status, 429, 'name and tag changes are limited');
await wait(1600);
r = await call({ op: 'profile', id, key, tag: null, color: null });
assert.ok(r.ok && !('nametag' in memory.get('scores/' + id).data), 'tag removed');
assert.ok(!('nametag' in row(campaign.key, id)) && row(campaign.key, id).name === 'Nihad', 'tag removed from the board');

const author = fixtures.runs.find(f => f.label === 'barn-storm');
const oldTrack = 't' + 'b'.repeat(32), playerKey = 'c' + (await import('../server/verify.mjs')).Game.hashStr(author.code);
memory.commit([{ path: 'tracks/' + oldTrack, data: { v: 1, name: 'Old Track', world: 'valley', code: author.code, by: 'plegacy00001',
  authorName: 'Legacy', at: 1000, author: { replay: 'author-' + 'c'.repeat(32), steps: author.expect.steps } } },
  { path: 'scores/plegacy00002', data: { ...memory.get('scores/plegacy00002').data, likes: { [oldTrack]: 1 } } }]);
r = await get('op=gallery');
assert.ok(r.ok && r.tracks[oldTrack]?.likes === 1 && r.tracks[oldTrack].record === null && r.tracks[oldTrack].key === playerKey, 'player track list made ' + JSON.stringify(r).slice(0, 300));
assert.ok(memory.get('boards/_gallery').exists && board(playerKey).top.length === 0, 'list and empty board saved');
r = await call({ op: 'track', id, key, name: 'My Test Track', world: 'valley', code: author.code, authorName: 'Nihad', run: author.run });
assert.ok(r.ok && /^t[a-f0-9]{32}$/.test(r.id) && r.steps === author.expect.steps, 'track published ' + JSON.stringify(r));
const published = memory.get('tracks/' + r.id).data;
assert.equal(published.by, id); assert.equal(published.author.steps, author.expect.steps);
const authorGhost = memory.get('ghosts/' + id + '/g/' + published.author.replay).data;
assert.equal(authorGhost.code, author.code); assert.deepEqual(authorGhost.splits, author.expect.splits);
const newTrack = r.id;
assert.ok(board('_gallery').tracks[newTrack]?.likes === 0 && board('_gallery').tracks[newTrack].name === 'My Test Track', 'published track added to the list');
// A record on a player track shows on every listed track with that layout.
await wait(950);
r = await call({ op: 'time', id, key, track: { key: playerKey, id: newTrack }, run: author.run });
assert.ok(r.ok && r.saved, 'player track time ' + JSON.stringify(r));
for (const tid of [oldTrack, newTrack]) assert.deepEqual(board('_gallery').tracks[tid].record, { s: author.expect.steps, id, name: 'Nihad' }, 'record shown');
r = await call({ op: 'track', id, key, name: 'Bad', world: 'valley', code: author.code, run: fake });
assert.equal(r.status, 429, 'tracks are checked at most once every 2 seconds per player');
await new Promise(done => setTimeout(done, 2050));
r = await call({ op: 'track', id, key, name: 'Bad', world: 'valley', code: author.code, run: fake });
assert.equal(r.status, 422, 'a track needs a real author run');
r = await call({ op: 'like', id, key, track: 't' + 'a'.repeat(32), on: true });
assert.ok(r.ok && memory.get('scores/' + id).data.likes['t' + 'a'.repeat(32)] === 1 && r.likes === null, 'like saved (track not listed)');
await wait(350);
r = await call({ op: 'like', id, key, track: 't' + 'a'.repeat(32), on: false });
assert.ok(r.ok && !memory.get('scores/' + id).data.likes['t' + 'a'.repeat(32)], 'like removed');
await wait(350);
r = await call({ op: 'like', id, key, track: oldTrack, on: true });
assert.ok(r.ok && r.likes === 2 && board('_gallery').tracks[oldTrack].likes === 2, 'like counted on the list');
await wait(350);
r = await call({ op: 'like', id, key, track: oldTrack, on: true });
assert.ok(r.ok && r.likes === 2, 'liking twice counts once');
r = await call({ op: 'link', id, key, token: 'abc' });
assert.ok(r.ok && memory.get('ghosts/' + id + '/g/' + r.id).data.token === 'abc', 'challenge link saved');

const endless = fixtures.endless[0];
const today = new Date().toISOString().slice(0, 10);
r = await call({ op: 'endless', id, key, run: { ...endless.run, date: '2001-01-01' } });
assert.equal(r.status, 409, 'old days are closed');
// The recorded run was on its own day's road: posting it as today's would replay today's road instead.
await new Promise(done => setTimeout(done, 950));
r = await call({ op: 'endless', id, key, run: { ...endless.run, date: today } });
assert.ok(r.status === 200 || r.status === 422, 'endless answer ' + JSON.stringify(r));
if (endless.run.date === today) assert.ok(r.ok && r.meters === endless.expect.meters, 'endless distance saved');

// A board keeps the top 100. When one of them leaves, the next player moves up.
memory.commit(Array.from({ length: 101 }, (_, i) => ({ path: 'scores/pfull' + String(i).padStart(8, '0'),
  data: { t: { v3: { s: 4000 + i, car: [0, 0, 0], at: i } }, racingName: 'F' + i } })));
r = await get('op=board&key=v3');
assert.ok(r.top.length === 100 && r.top[99].id === 'pfull00000099', 'top 100 only');
const leaver = 'pfull00000000', leaverKey = 'f'.repeat(43);
r = await call({ op: 'profile', id: leaver, key: leaverKey, name: 'Leaver' });
assert.ok(r.ok && row('v3', leaver).name === 'Leaver', 'name change on a full board');
r = await call({ op: 'forget', id: leaver, key: leaverKey });
assert.ok(r.ok && board('v3').top.length === 100 && board('v3').top[99].id === 'pfull00000100' && !row('v3', leaver), 'next player moved up');

r = await call({ op: 'forget', id, key });
assert.ok(r.ok && r.removed >= 5, 'forget ' + JSON.stringify(r));
for (const path of memory.docs.keys()) assert.ok(!path.includes(id), 'left behind: ' + path);
for (const path of memory.docs.keys()) if (path.startsWith('boards/')) assert.ok(!JSON.stringify(memory.get(path).data).includes(id), 'left on ' + path);
assert.ok(!board('_gallery').tracks[newTrack] && board('_gallery').tracks[oldTrack].likes === 1 && board('_gallery').tracks[oldTrack].record === null,
  'list: own track gone, like taken back, record cleared');
assert.deepEqual(board(campaign.key).top.map(x => x.id), ['pold00000001', 'plegacy00001'], 'others stay on the board');
console.log('Online checker: ' + fixtures.runs.length + ' browser runs and ' + fixtures.endless.length +
  ' Endless runs replay exactly; the server saves checked times and refuses faked ones.');
