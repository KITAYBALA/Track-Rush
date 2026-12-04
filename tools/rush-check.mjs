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
const unquote = path => path.match(/`(?:[^`\\]|\\.)*`|[^.]+/g).map(p => p.startsWith('`') ? p.slice(1, -1).replace(/\\(.)/g, '$1') : p);
class MemoryDB {
  docs = new Map(); clock = 0;
  get(path) {
    const d = this.docs.get(path);
    return d ? { exists: true, data: structuredClone(d.data), updateTime: d.updateTime } : { exists: false, data: null, updateTime: null };
  }
  commit(writes) {
    for (const w of writes) {
      const d = this.docs.get(w.path);
      if ((w.exists === false && d) || (w.exists === true && !d) || (w.updateTime && (!d || d.updateTime !== w.updateTime)))
        throw Object.assign(new Error('conflict'), { status: 409, code: 'conflict' });
    }
    for (const w of writes) {
      if (w.delete) { this.docs.delete(w.path); continue; }
      const time = 't' + (++this.clock), old = this.docs.get(w.path);
      if (!w.mask) { this.docs.set(w.path, { data: structuredClone(w.data), updateTime: time }); continue; }
      const data = old ? structuredClone(old.data) : {};
      for (const m of w.mask) {
        const parts = unquote(m);
        let src = w.data, dst = data;
        for (const p of parts.slice(0, -1)) { src = src?.[p]; dst = dst[p] = (dst[p] && typeof dst[p] === 'object') ? dst[p] : {}; }
        const last = parts[parts.length - 1], value = src?.[last];
        if (value === undefined) delete dst[last]; else dst[last] = structuredClone(value);
      }
      this.docs.set(w.path, { data, updateTime: time });
    }
    return {};
  }
  list(collection) { return [...this.docs.keys()].filter(p => p.startsWith(collection + '/') && !p.slice(collection.length + 1).includes('/')).map(p => p.split('/').pop()); }
  find(collection, field, value) { return this.list(collection).filter(id => this.docs.get(collection + '/' + id).data[field] === value); }
}
const memory = new MemoryDB();
db.useTestBackend(memory);
const { handle } = await import('../api/rush.js');
const call = async body => {
  const r = await handle(new Request('https://test/api/rush', { method: 'POST', body: JSON.stringify(body), headers: { 'x-real-ip': '1.2.3.4' } }));
  return { status: r.status, ...(await r.json()) };
};
const key = 'k'.repeat(43), other = 'x'.repeat(43), id = 'ptestplayer01';
const campaign = fixtures.runs.find(f => f.label === 'campaign-countdown'), slower = fixtures.runs.find(f => f.label === 'campaign-ready');
assert.equal(campaign.key, slower.key);

let r = await call({ op: 'time', id, key, track: { key: campaign.key }, run: campaign.run, name: 'Tester' });
assert.ok(r.ok && r.saved && r.steps === campaign.expect.steps, 'checked time saved ' + JSON.stringify(r));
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

r = await call({ op: 'profile', id, key, name: 'b1tch' });
assert.equal(r.status, 400, 'rude names are refused');
r = await call({ op: 'profile', id, key, name: 'Nihad', tag: 'tag-rookie', color: 'ink-lava' });
assert.ok(r.ok); assert.equal(memory.get('scores/' + id).data.nametag, 'tag-rookie'); assert.equal(memory.get('players/' + id).data.name, 'Nihad');
r = await call({ op: 'profile', id, key, tag: null, color: null });
assert.ok(r.ok && !('nametag' in memory.get('scores/' + id).data), 'tag removed');

const author = fixtures.runs.find(f => f.label === 'barn-storm');
r = await call({ op: 'track', id, key, name: 'My Test Track', world: 'valley', code: author.code, authorName: 'Nihad', run: author.run });
assert.ok(r.ok && /^t[a-f0-9]{32}$/.test(r.id) && r.steps === author.expect.steps, 'track published ' + JSON.stringify(r));
const published = memory.get('tracks/' + r.id).data;
assert.equal(published.by, id); assert.equal(published.author.steps, author.expect.steps);
const authorGhost = memory.get('ghosts/' + id + '/g/' + published.author.replay).data;
assert.equal(authorGhost.code, author.code); assert.deepEqual(authorGhost.splits, author.expect.splits);
r = await call({ op: 'track', id, key, name: 'Bad', world: 'valley', code: author.code, run: fake });
assert.equal(r.status, 429, 'tracks are checked at most once every 2 seconds per player');
await new Promise(done => setTimeout(done, 2050));
r = await call({ op: 'track', id, key, name: 'Bad', world: 'valley', code: author.code, run: fake });
assert.equal(r.status, 422, 'a track needs a real author run');
r = await call({ op: 'like', id, key, track: 't' + 'a'.repeat(32), on: true });
assert.ok(r.ok && memory.get('scores/' + id).data.likes['t' + 'a'.repeat(32)] === 1, 'like saved');
await new Promise(done => setTimeout(done, 350));
r = await call({ op: 'like', id, key, track: 't' + 'a'.repeat(32), on: false });
assert.ok(r.ok && !memory.get('scores/' + id).data.likes['t' + 'a'.repeat(32)], 'like removed');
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

r = await call({ op: 'forget', id, key });
assert.ok(r.ok && r.removed >= 5, 'forget ' + JSON.stringify(r));
for (const path of memory.docs.keys()) assert.ok(!path.includes(id), 'left behind: ' + path);
console.log('Online checker: ' + fixtures.runs.length + ' browser runs and ' + fixtures.endless.length +
  ' Endless runs replay exactly; the server saves checked times and refuses faked ones.');
