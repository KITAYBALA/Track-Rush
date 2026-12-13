import { Sim, Rules, courses, badgeIds } from './sim.mjs';
import { handleStudio } from './studio.mjs';

const API = '/api/ranked/v1';
const DAY = 86400000, QUEUE_TTL = 30000, DISCONNECT = 20000, REMATCH = 20000;
const COUNTDOWN = 4000, ROUND = 180000, FINISH_GRACE = 15000;
const HZ = 120, BATCH_MAX = 360, CLOCK_LEAD = 12, CLOCK_BACKLOG = HZ * 8;
const RATE_WINDOW = 10000, RATE_LIMIT = 220;
const matchRoute = /^\/matches\/([a-f0-9-]{36})\/(inputs|ack|leave)$/;
const trackBases = new Map();

function fail(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}
const query = (db, sql, ...values) => db.prepare(sql).bind(...values);
const one = (db, sql, ...values) => query(db, sql, ...values).first();
const many = async (db, sql, ...values) => (await query(db, sql, ...values).all()).results;
const exec = (db, sql, ...values) => query(db, sql, ...values).run();
const check = (db, predicate, ...values) =>
  query(db, 'INSERT INTO ranked_guard(ok) SELECT 0 WHERE NOT (' + predicate + ')', ...values);
function conflicted(error) {
  for (let e = error; e; e = e.cause) if (/ranked_conflict/.test(e.message || '')) return true;
  return false;
}
function fields(body, allowed) {
  if (Object.keys(body).some(key => !allowed.includes(key))) throw fail(400, 'fields', 'Unexpected request field.');
}
function displayName(value) {
  if (typeof value !== 'string') return '';
  const clean = value.normalize('NFC').replace(/\s+/gu, ' ')
    .replace(/[<>\p{Cc}\p{Cs}\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]/gu, '').replace(/ +/g,' ').trim();
  const name = Array.from(clean).slice(0,16).join('').replace(/[\u200c\u200d]+$/u,'').trimEnd();
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(name) ? name : '';
}
async function requestBody(request, maxBytes=20000) {
  if (!request.body) return {};
  if (Number(request.headers.get('content-length')) > maxBytes) throw fail(413, 'too_large', 'Request body is too large.');
  const reader = request.body.getReader(), decoder = new TextDecoder();
  let size = 0, text = '';
  for (;;) {
    const {value, done} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); throw fail(413, 'too_large', 'Request body is too large.'); }
    text += decoder.decode(value, {stream:true});
  }
  if (!size) return {};
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) throw fail(415, 'media', 'Send JSON.');
  let object;
  try { object = JSON.parse(text + decoder.decode()); } catch { throw fail(400, 'json', 'Invalid JSON.'); }
  if (!object || typeof object !== 'object' || Array.isArray(object)) throw fail(400, 'json', 'Expected a JSON object.');
  return object;
}
function token() {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
async function hash(value) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  return Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
}
function pickCourse(previous) {
  const pool = courses.filter(c => !previous.includes(c.trackId));
  const limit = 0x100000000 - (0x100000000 % pool.length);
  const sample = new Uint32Array(1);
  do { crypto.getRandomValues(sample); } while (sample[0] >= limit);
  return pool[sample[0] % pool.length];
}
async function rate(db, subject, t, duration, max) {
  const bucket = Math.floor(t / duration);
  const result = await exec(db, `INSERT INTO ranked_rates(subject,bucket,count) VALUES(?,?,1)
    ON CONFLICT(subject) DO UPDATE SET bucket=excluded.bucket,
    count=CASE WHEN ranked_rates.bucket=excluded.bucket THEN ranked_rates.count+1 ELSE 1 END
    WHERE ranked_rates.bucket<>excluded.bucket OR ranked_rates.count<?`, subject, bucket, max);
  if (!result.meta.changes) throw fail(429, 'rate', 'Give the server a moment before retrying.');
}
// Look up identity, active match, both public positions and queue membership at one point
// in time. Only input requests need the driver's private simulation checkpoint.
function contextQuery(db, key, value, t, withSimulation = false) {
  const field = key === 'credential' ? 'p.credential' : 'p.id';
  const checkpoint = withSimulation ? ', CASE WHEN e.pid=p.id THEN e.simulation END AS simulation' : '';
  return query(db, `SELECT p.id AS owner,p.name,p.rank,p.wins,p.losses,p.draws,p.current_match,p.last_track,
    q.joined AS queued_at,q.seen AS queue_seen,
    m.id AS match_id,m.a,m.b,m.course,m.start,m.deadline,m.settled,
    e.pid,e.attempt,e.label,e.status,e.steps,e.finish,e.seen,e.checkpoints,e.pose,e.result,
    COALESCE(json_extract(e.simulation,'$.respawns'),0) AS respawns${checkpoint}
    FROM ranked_players p LEFT JOIN ranked_matches m ON m.id=p.current_match
    LEFT JOIN ranked_entries e ON e.mid=m.id
    LEFT JOIN ranked_queue q ON q.pid=p.id AND q.seen>=?
    WHERE ${field}=? ORDER BY e.pid`, t-QUEUE_TTL, value);
}
function decodeContext(rows) {
  if (!rows.length) return null;
  const r = rows[0];
  const p = {id:r.owner,name:r.name,rank:r.rank,wins:r.wins,losses:r.losses,draws:r.draws,
    current_match:r.current_match,last_track:r.last_track};
  const m = r.match_id ? {id:r.match_id,a:r.a,b:r.b,course:r.course,start:r.start,deadline:r.deadline,settled:r.settled} : null;
  return {p,m,members:m ? rows : [],q:r.queued_at==null ? null : {joined:r.queued_at,seen:r.queue_seen}};
}
async function readContext(db,pid,t,withSimulation=false) {
  return decodeContext((await contextQuery(db,'id',pid,t,withSimulation).all()).results);
}
async function authenticate(db, digest, t, withSimulation) {
  const bucket = Math.floor(t/RATE_WINDOW);
  // Apply the same durable limit to the authenticated player. Unknown credentials
  // create no rate rows. Batch this write with the state read on the same primary.
  const limited = query(db,`INSERT INTO ranked_rates(subject,bucket,count)
    SELECT id,?,1 FROM ranked_players WHERE credential=?
    ON CONFLICT(subject) DO UPDATE SET bucket=excluded.bucket,
    count=CASE WHEN ranked_rates.bucket=excluded.bucket THEN ranked_rates.count+1 ELSE 1 END
    WHERE ranked_rates.bucket<>excluded.bucket OR ranked_rates.count<?`,bucket,digest,RATE_LIMIT);
  const [rateResult,state] = await db.batch([limited,contextQuery(db,'credential',digest,t,withSimulation)]);
  const ctx = decodeContext(state.results);
  if (ctx && !rateResult.meta.changes) throw fail(429,'rate','Give the server a moment before retrying.');
  return ctx;
}
async function candidates(db, p, t) {
  // One indexed pair-history lookup per queued opponent. The limit bounds the search at high traffic.
  const list = await many(db, `WITH pool AS (
      SELECT pid,joined,rowid AS arrival FROM ranked_queue WHERE pid<>? AND seen>=? ORDER BY joined,rowid LIMIT 128
    ) SELECT q.pid,q.joined,p.rank,p.last_track,
    COUNT(CASE WHEN m.decisive=1 THEN 1 END) recent,
    MAX(m.settled) latest
    FROM pool q JOIN ranked_players p ON p.id=q.pid
    LEFT JOIN ranked_matches m ON m.a=MIN(q.pid,?) AND m.b=MAX(q.pid,?) AND m.settled>?
    WHERE p.current_match IS NULL
    GROUP BY q.pid ORDER BY q.joined,q.arrival`, p.id,t-QUEUE_TTL,p.id,p.id,t-DAY);
  const mine = JSON.parse(p.rank).rankIndex ?? 0;
  return list.map(row => {
    const next = row.latest != null ? row.latest + REMATCH : 0;
    return { ...row, next, reason: next > t ? 'rematch_cooldown' : null,
      distance: Math.abs(mine - (JSON.parse(row.rank).rankIndex ?? 0)) };
  });
}
async function tryPair(db, p, waiting, t) {
  const others = await candidates(db, p, t);
  const eligible = others.filter(o => o.next <= t && (o.distance <= 3 || t - Math.min(waiting.joined,o.joined) >= 12000));
  eligible.sort((a,b) => a.recent-b.recent || a.distance-b.distance || a.joined-b.joined);
  const other = eligible[0];
  if (!other) {
    const next = others.length && others.every(o => o.next > t) ? others.reduce((a,b) => a.next < b.next ? a : b) : null;
    return { joinedAt: waiting.joined, eligibleAt: next?.next ?? null, reason: next?.reason ?? null };
  }
  const [a,b] = [p.id,other.pid].sort(), id = crypto.randomUUID();
  const course = pickCourse([p.last_track,other.last_track]), start = t + COUNTDOWN;
  // Claim both queue entries and check the rematch cooldown in the same transaction.
  const guard = `2=(SELECT COUNT(*) FROM ranked_queue q JOIN ranked_players p ON p.id=q.pid WHERE
    ((q.pid=? AND q.joined=?) OR (q.pid=? AND q.joined=?)) AND q.seen>=? AND p.current_match IS NULL)
    AND NOT EXISTS(SELECT 1 FROM ranked_matches WHERE a=? AND b=? AND settled>?)`;
  await db.batch([
    check(db,guard,p.id,waiting.joined,other.pid,other.joined,t-QUEUE_TTL,a,b,t-REMATCH),
    // Snapshot the queued appearances with the course. All three are fixed for
    // this match; optional cosmetics never enter the inputs or simulation.
    query(db,`INSERT INTO ranked_matches(id,a,b,course,start,deadline) SELECT ?,?,?,
      json_set(?, '$.driverLooks', json_group_object(pid,json(COALESCE(json_extract(look,'$.look'),look))),
        '$.driverBadges', json_group_object(pid,json_extract(look,'$.badge')) FILTER (WHERE json_type(look,'$.badge')='object')),
      ?,? FROM ranked_queue WHERE pid IN (?,?) AND look IS NOT NULL`,id,a,b,JSON.stringify(course),start,start+ROUND,a,b),
    ...[a,b].map(pid => query(db,`INSERT INTO ranked_entries(mid,pid,attempt,label,status,seen)
      SELECT ?,id,?,name,'racing',? FROM ranked_players WHERE id=?`,id,crypto.randomUUID(),t,pid)),
    query(db,'UPDATE ranked_players SET current_match=?,last_track=? WHERE id IN (?,?)',id,course.trackId,a,b),
    query(db,'DELETE FROM ranked_queue WHERE pid IN (?,?)',a,b),
  ]);
  return null;
}
const entries = (db,id) => many(db,`SELECT mid,pid,attempt,label,status,steps,finish,seen,checkpoints,pose,result
  FROM ranked_entries WHERE mid=? ORDER BY pid`,id);
async function resolve(db, match, members, t) {
  if (match.settled != null) return;
  const expired = members.filter(e => e.status === 'racing' && (t >= match.deadline || (t >= match.start && e.seen < t-DISCONNECT)));
  if (expired.length) {
    // A heartbeat or accepted packet may have arrived since the read. Only expire rows
    // still past the applicable cutoff; re-read before deciding the outcome.
    await exec(db, `UPDATE ranked_entries SET status='dnf' WHERE mid=? AND status='racing'
      AND (EXISTS(SELECT 1 FROM ranked_matches WHERE id=? AND deadline<=?) OR (seen<? AND ? >= ?))`,
      match.id,match.id,t,t-DISCONNECT,t,match.start);
    members = await entries(db,match.id);
  }
  if (members.some(e => e.status === 'racing')) return;
  const finishes = members.filter(e => e.finish != null).sort((a,b) => a.finish-b.finish);
  const draw = finishes.length === 2 && finishes[0].finish === finishes[1].finish;
  const winner = draw ? null : finishes[0];
  const reason = draw ? 'equal_time' : ['no_finishes','only_finisher','finish_time'][finishes.length];
  const profiles = await many(db,'SELECT id,rank FROM ranked_players WHERE id IN (?,?)',match.a,match.b);
  const operations = [
    check(db,'EXISTS(SELECT 1 FROM ranked_matches WHERE id=? AND settled IS NULL)',match.id),
    // A sleeping Worker may observe the finish deadline much later. Keep the rematch
    // eligibility clock anchored to the match rather than the next visit.
    query(db,'UPDATE ranked_matches SET settled=?,decisive=? WHERE id=?',Math.min(t,match.deadline),Number(!!winner),match.id),
  ];
  for (const p of profiles) {
    const before = JSON.parse(p.rank);
    const outcome = winner ? winner.pid === p.id ? 'win' : 'loss' : draw ? 'draw' : 'void';
    const after = winner ? Rules.applyResult(before,outcome) : before;
    operations.push(query(db,'UPDATE ranked_entries SET result=? WHERE mid=? AND pid=?',
      JSON.stringify({outcome,reason,before,after}),match.id,p.id));
    operations.push(query(db,'UPDATE ranked_players SET rank=?,wins=wins+?,losses=losses+?,draws=draws+? WHERE id=?',
      JSON.stringify(after),Number(outcome==='win'),Number(outcome==='loss'),Number(outcome==='draw'),p.id));
  }
  await db.batch(operations);
}
function validateInputs(body) {
  fields(body,['from','runs']);
  if (!Number.isInteger(body.from) || body.from < 0 || body.from > ROUND*HZ/1000) throw fail(400,'sequence','Invalid input tick.');
  if (!Array.isArray(body.runs) || !body.runs.length || body.runs.length>BATCH_MAX) throw fail(400,'inputs','Send one to 360 ticks of controls.');
  let total = 0;
  for (const row of body.runs) {
    if (!Array.isArray(row) || row.length!==5) throw fail(400,'inputs','Invalid input tuple.');
    const [count,throttle,brake,steer,hand] = row;
    if (!Number.isInteger(count) || count<1 || count>BATCH_MAX-total || !Sim.validControls(throttle,brake,steer,hand)) throw fail(400,'inputs','Invalid control value or batch length.');
    total += count;
  }
  return total;
}
function buildSim(code, snapshot) {
  let base = trackBases.get(code);
  if (!base) { base = Sim.create(code,Sim.version,0); trackBases.set(code,base); }
  const car = snapshot ? snapshot.car : structuredClone(base.car);
  if (car.loop) car.loop.t = base.track.tiles.find(tile => tile.idx === car.loop.t);
  return { ...base, car, steps: snapshot?.steps ?? 0, splits: snapshot?.splits ?? [],
    checkpoints: new Set(snapshot?.checkpoints), respawns: snapshot?.respawns ?? 0,
    finishedSteps: snapshot?.finishedSteps ?? null, finishGate: snapshot?.finishGate ?? null,
    lastCp: snapshot?.lastCp != null ? base.order.find(gate => gate.idx === snapshot.lastCp) : null };
}
function saveSim(sim) {
  return JSON.stringify({ car:{...sim.car,loop:sim.car.loop && {...sim.car.loop,t:sim.car.loop.t.idx}},
    steps:sim.steps,splits:sim.splits,checkpoints:[...sim.checkpoints],respawns:sim.respawns,
    finishedSteps:sim.finishedSteps,finishGate:sim.finishGate,lastCp:sim.lastCp?.idx ?? null });
}
async function inputs(db, m, e, body, t) {
  const n = validateInputs(body), payload = JSON.stringify(body.runs);
  if (body.from < e.steps) {
    const previous = await one(db,'SELECT inputs FROM ranked_inputs WHERE mid=? AND pid=? AND first=?',m.id,e.pid,body.from);
    if (previous?.inputs === payload) return;
    throw fail(409,'sequence','This tick range has already been committed.');
  }
  if (e.status!=='racing' || m.settled!=null) return;
  if (body.from!==e.steps) throw fail(409,'sequence','Resume from the last acknowledged tick.');
  const elapsed = Math.floor((t-m.start)*HZ/1000);
  if (elapsed<0 || body.from+n>elapsed+CLOCK_LEAD) throw fail(409,'ahead','Wait for the server race clock.');
  if (body.from < elapsed-CLOCK_BACKLOG) {
    await exec(db,"UPDATE ranked_entries SET status='dnf' WHERE mid=? AND pid=? AND status='racing' AND steps=?",m.id,e.pid,e.steps);
    return;
  }
  const sim = buildSim(JSON.parse(m.course).code,e.simulation && JSON.parse(e.simulation));
  if (sim.steps!==e.steps) throw Error('Ranked checkpoint clock mismatch');
  for (const [count,throttle,brake,steer,hand] of body.runs) {
    const input = {throttle,brake,steer,hand};
    for (let i=0; i<count && sim.finishedSteps==null; i++) Sim.step(sim,input);
  }
  const pose = [...sim.car.pos,...sim.car.visF,...sim.car.visN].map(v => Math.round(v*1000)/1000);
  const ops = [
    check(db,`EXISTS(SELECT 1 FROM ranked_entries e JOIN ranked_matches m ON m.id=e.mid
      WHERE e.mid=? AND e.pid=? AND e.steps=? AND e.status='racing' AND m.settled IS NULL AND m.deadline>?)`,m.id,e.pid,e.steps,t),
    query(db,'INSERT INTO ranked_inputs(mid,pid,first,inputs) VALUES(?,?,?,?)',m.id,e.pid,body.from,payload),
    query(db,`UPDATE ranked_entries SET steps=?,simulation=?,pose=?,checkpoints=?,status=?,finish=?,seen=MAX(seen,?) WHERE mid=? AND pid=?`,
      sim.steps,saveSim(sim),JSON.stringify(pose),sim.splits.length,sim.finishedSteps==null?'racing':'finished',sim.finishedSteps,t,m.id,e.pid),
  ];
  if (sim.finishedSteps!=null) ops.push(query(db,'UPDATE ranked_matches SET deadline=MIN(deadline,?) WHERE id=?',t+FINISH_GRACE,m.id));
  // Return the full public snapshot as part of the guarded commit, including any
  // opponent progress that arrived while this Worker simulated the packet.
  ops.push(contextQuery(db,'id',e.pid,t));
  const committed = await db.batch(ops);
  return decodeContext(committed.at(-1).results);
}
function needsResolution(m, members, t) {
  return m.settled == null && (members.every(e => e.status !== 'racing') ||
    members.some(e => e.status === 'racing' && (t >= m.deadline || (t >= m.start && e.seen < t-DISCONNECT))));
}
const entryColumns = 'mid,pid,attempt,label,status,steps,finish,seen,checkpoints,pose,result';
async function matchState(db, id, t) {
  async function read() {
    const [match, members] = await db.batch([
      query(db,'SELECT * FROM ranked_matches WHERE id=?',id),
      query(db,'SELECT '+entryColumns+' FROM ranked_entries WHERE mid=? ORDER BY pid',id),
    ]);
    return { m:match.results[0], members:members.results };
  }
  const data = await read();
  if (data.m && needsResolution(data.m,data.members,t)) {
    await resolve(db,data.m,data.members,t);
    return read();
  }
  return data;
}
function responseState(p, m, members, queue, t) {
  const profile = { id:p.id, name:p.name, rank:JSON.parse(p.rank), wins:p.wins, losses:p.losses,
    draws:p.draws, matches:p.wins+p.losses+p.draws };
  let match = null;
  if (m) {
    const {driverLooks, driverBadges, ...course} = JSON.parse(m.course), mine = members.find(e => e.pid===p.id);
    match = {...course,id:m.id,matchId:m.id,attemptId:mine.attempt,handlingVersion:Sim.version,carClass:0,
      status:m.settled!=null?'complete':t<m.start?'countdown':'racing',startAt:m.start,deadline:m.deadline,
      checkpointCount:course.code.split(' ').filter(k=>k==='C').length,
      players:members.map(e=>({id:e.pid,name:e.label,status:e.status,steps:e.steps,finishedSteps:e.finish,
        ...(driverLooks?.[e.pid] ? {look:driverLooks[e.pid]} : {}),
        ...driverBadges?.[e.pid],
        checkpoints:e.checkpoints,respawns:e.respawns ?? 0,pose:e.pose?JSON.parse(e.pose):null})),
      result:mine.result?JSON.parse(mine.result):null};
  }
  return {now:t,profile,queue,match,...(!match ? {queueLook:true,queueBadge:true} : {})};
}
function publicState(ctx, t, waiting) {
  const queue = ctx.q ? waiting || {joinedAt:ctx.q.joined,eligibleAt:null,reason:null} : null;
  return responseState(ctx.p,ctx.m,ctx.members,queue,t);
}
async function resolveContext(db,ctx,t,withSimulation=false) {
  if (ctx.m && needsResolution(ctx.m,ctx.members,t)) {
    await resolve(db,ctx.m,ctx.members,t);
    return readContext(db,ctx.p.id,t,withSimulation);
  }
  return ctx;
}
async function operate(db, ctx, path, method, body, t) {
  const {p} = ctx, pid = p.id;
  let waiting = null;
  if ((path==='/session' && method==='POST') || (path==='/state' && method==='GET')) {
    ctx = await resolveContext(db,ctx,t);
    if (ctx.m) {
      const self = ctx.members.find(e => e.pid===pid);
      // Accepted driving packets already renew liveness. Most running polls only need
      // their initial read; an idle car still receives a conditional heartbeat.
      if (self.status==='racing' && self.seen<t-1000) {
        await exec(db,`UPDATE ranked_entries SET seen=MAX(seen,?) WHERE mid=? AND pid=? AND status='racing'
          AND seen>=? AND seen<? AND EXISTS(SELECT 1 FROM ranked_matches WHERE id=? AND settled IS NULL AND deadline>?)`,
          t,ctx.m.id,pid,t-DISCONNECT,t-1000,ctx.m.id,t);
      }
      return publicState(ctx,t);
    }
    if (!ctx.q) return publicState(ctx,t);
    if (ctx.q.seen<t-1000) await exec(db,'UPDATE ranked_queue SET seen=MAX(seen,?) WHERE pid=? AND seen>=? AND seen<?',t,pid,t-QUEUE_TTL,t-1000);
    waiting = await tryPair(db,p,ctx.q,t);
    if (waiting) return publicState(ctx,t,waiting);
  } else if (path==='/queue' && (method==='POST' || method==='DELETE')) {
    fields(body,method==='POST'?['look','nametag','nametagColor']:[]);
    if (method==='DELETE') await exec(db,'DELETE FROM ranked_queue WHERE pid=?',pid);
    else {
      if (body.look!==undefined && !Sim.validCarLook(body.look)) throw fail(400,'appearance','Choose a valid car appearance.');
      const badge={};
      for (const key of ['nametag','nametagColor']) {
        if (body[key]==null) continue;
        if (!badgeIds[key].has(body[key])) throw fail(400,'badge','Choose a known driver tag or color.');
        badge[key]=body[key];
      }
      const appearance=Object.keys(badge).length ? {look:body.look??[0,0,0],badge} : body.look;
      const look=appearance===undefined ? null : JSON.stringify(appearance);
      await exec(db,`INSERT INTO ranked_queue(pid,joined,seen,look) SELECT id,?,?,? FROM ranked_players WHERE id=? AND current_match IS NULL
        ON CONFLICT(pid) DO UPDATE SET joined=CASE WHEN ranked_queue.seen<? THEN excluded.joined ELSE ranked_queue.joined END,
        look=CASE WHEN ranked_queue.seen<? THEN excluded.look ELSE COALESCE(ranked_queue.look,excluded.look) END,
        seen=MAX(ranked_queue.seen,excluded.seen)`,t,t,look,pid,t-QUEUE_TTL,t-QUEUE_TTL);
    }
  } else {
    const route = matchRoute.exec(path);
    if (!route || method!=='POST') throw fail(404,'route','Unknown ranked operation.');
    const [,mid,action] = route;
    const current = ctx.m?.id===mid ? await resolveContext(db,ctx,t,action==='inputs') : null;
    // Historical acknowledgements remain idempotent without touching a newer match.
    const {m,members} = current?.m?.id===mid ? current : await matchState(db,mid,t);
    const self = members.find(e=>e.pid===pid);
    if (!m || m.id!==mid || !self) throw fail(404,'match','This is not your match.');
    if (action==='ack') {
      fields(body,[]);
      if (m.settled==null) throw fail(409,'active','The match is still in progress.');
      await exec(db,'UPDATE ranked_players SET current_match=NULL WHERE id=? AND current_match=?',pid,mid);
    } else if (p.current_match!==mid) {
      if (m.settled==null) throw fail(409,'match','This is not your active match.');
    } else if (action==='inputs') {
      const committed = await inputs(db,m,self,body,t);
      if (committed) return publicState(await resolveContext(db,committed,t),t);
    } else {
      fields(body,[]);
      if (self.status==='racing') {
        const statements = [query(db,"UPDATE ranked_entries SET status='forfeit' WHERE mid=? AND pid=? AND status='racing'",mid,pid)];
        if (t<m.start) statements.push(query(db,"UPDATE ranked_entries SET status='dnf' WHERE mid=? AND status='racing'",mid));
        await db.batch(statements);
      }
    }
  }
  ctx = await readContext(db,pid,t);
  if (path==='/queue' && method==='POST' && ctx.q) {
    waiting = await tryPair(db,ctx.p,ctx.q,t);
    if (!waiting) ctx = await readContext(db,pid,t);
  }
  return publicState(await resolveContext(db,ctx,t),t,waiting);
}
function reply(code, body, cookie) {
  const headers = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  if (cookie) headers['Set-Cookie']=cookie;
  return new Response(JSON.stringify(body),{status:code,headers});
}
function studioContext(path,method,t,db,secret) {
  return {path,method,t,db,secret,Sim,query,one,many,exec,check,conflicted,fail,fields,token,hash,reply,requestBody,rate};
}

// Static distributions have no Ranked cookie. A Studio installation is independent
// of both the public racer ID and the cookie identity. Roles still live in Studio.
export async function handleInstallStudio(request,env,operation,lookupDriver) {
  fields(operation,['credential','path','method','body']);
  const {credential,path,method,body={}}=operation;
  if (typeof credential!=='string' || !/^[a-f0-9]{64}$/.test(credential))
    throw fail(401,'credential','This driver session is unavailable. Reload and try again.');
  if (typeof path!=='string' || typeof method!=='string' || !body || typeof body!=='object' || Array.isArray(body))
    throw fail(400,'operation','Invalid Studio operation.');
  const actions={
    'studio/me':['GET'], 'studio/access':['GET'], 'studio/redeem':['POST'], 'studio/claim':['POST'],
    'studio/invites':['POST'], 'studio/tracks':['POST'], session:['POST']
  };
  let methods=Object.hasOwn(actions,path) ? actions[path] : null;
  if (/^studio\/invites\/[a-z0-9-]{36}$/.test(path)) methods=['DELETE'];
  if (/^studio\/members\/[a-z0-9-]{36}$/.test(path)) methods=['POST','DELETE'];
  if (/^studio\/tracks\/[A-Za-z0-9_-]{1,64}$/.test(path)) methods=['PATCH','DELETE'];
  if (!methods?.includes(method)) throw fail(404,'route','Unknown Studio operation.');
  if (method==='GET') fields(body,[]);
  const db=env.DB.withSession ? env.DB.withSession('first-primary') : env.DB;
  const t=typeof env.now==='function' ? env.now() : Date.now();
  const secret=await hash('trackrush/studio/install/v1:'+credential);
  if (path==='session') {
    // A name alone never authenticates a builder. Only use the current reservation
    // under this credential; the same operation from two tabs creates one account.
    fields(body,['name']);
    const digest=await hash(secret);
    const current=await one(db,'SELECT id,name FROM ranked_players WHERE credential=?',digest);
    const driver=await lookupDriver({DB:db},{credential});
    const id=current?.id || crypto.randomUUID();
    const name=driver.name || 'Racer '+id.slice(0,4).toUpperCase();
    if (!current) {
      await rate(db,'studio-install-registrations',t,60000,400);
      await exec(db,'INSERT INTO ranked_players(id,credential,name,rank) VALUES(?,?,?,?) ON CONFLICT(credential) DO NOTHING',
        id,digest,name,JSON.stringify(Rules.initial()));
    } else if (current.name!==name) {
      await exec(db,'UPDATE ranked_players SET name=? WHERE id=?',name,id);
    }
    return handleStudio(request,env,studioContext('/me','GET',t,db,secret));
  }
  const inner=new Request(request.url,{method, headers:{'Content-Type':'application/json'},
    ...(method==='GET' ? {} : {body:JSON.stringify(body)})});
  return handleStudio(inner,env,studioContext(path.slice('studio'.length),method,t,db,secret));
}

export async function handleRanked(request, env) {
  try {
    const url = new URL(request.url), at = url.pathname.lastIndexOf(API+'/');
    if (at<0) throw fail(404,'route','Unknown ranked operation.');
    const path = url.pathname.slice(at+API.length), method = request.method;
    const studio = /^\/studio(?:\/|$)/.test(path);
    if (!['GET','POST','DELETE'].includes(method) && !(studio && method==='PATCH')) throw fail(405,'method','Method not supported.');
    const origin = request.headers.get('Origin');
    if ((origin && origin!==url.origin) || request.headers.get('Sec-Fetch-Site')==='cross-site') throw fail(403,'origin','Open ranked from the game server.');
    const clock = typeof env.now==='function' ? env.now : Date.now;
    const t = clock();
    const db = env.DB?.withSession ? env.DB.withSession('first-primary') : env.DB;
    if (!db) throw fail(503,'service','The ranked service is unavailable.');
    const secret = (request.headers.get('Cookie')||'').match(/(?:^|;\s*)trackrush_ranked=([a-zA-Z0-9_-]{43})(?:;|$)/)?.[1];
    if (studio) return await handleStudio(request,env,studioContext(path.slice('/studio'.length),method,t,db,secret));
    const body = method==='GET'?{}:await requestBody(request);
    const withSimulation = method==='POST' && matchRoute.exec(path)?.[2]==='inputs';
    let ctx = secret ? await authenticate(db,await hash(secret),t,withSimulation) : null;
    let cookie;
    if (path==='/session' && method==='POST') {
      fields(body,['name']);
      if (body.name!=null && typeof body.name!=='string') throw fail(400,'name','Enter a racing name.');
      const name = displayName(body.name);
      if (!ctx) {
        await rate(db,'registrations',t,60000,400);
        const value=token(), id=crypto.randomUUID();
        await exec(db,'INSERT INTO ranked_players(id,credential,name,rank) VALUES(?,?,?,?)',id,await hash(value),name||'Racer '+id.slice(0,4).toUpperCase(),JSON.stringify(Rules.initial()));
        await rate(db,id,t,RATE_WINDOW,RATE_LIMIT);
        ctx=await readContext(db,id,t);
        const scope = url.pathname.slice(0,at)+API;
        cookie='trackrush_ranked='+value+'; Path='+scope+'; HttpOnly; SameSite=Strict; Max-Age=31536000'+(url.protocol==='https:'?'; Secure':'');
      } else if (name && name!==ctx.p.name) {
        await exec(db,'UPDATE ranked_players SET name=? WHERE id=?',name,ctx.p.id);
        ctx=await readContext(db,ctx.p.id,t);
      }
    }
    if (!ctx) throw fail(401,'session','Open a ranked session first.');
    for (let attempt=0;attempt<4;attempt++) {
      if (attempt) ctx = await readContext(db,ctx.p.id,t,withSimulation);
      try {
        const state = await operate(db,ctx,path,method,body,t);
        state.serverSentAt = Math.max(t,clock());
        return reply(200,state,cookie);
      }
      catch (error) {
        if (!conflicted(error) && error.code!=='retry') throw error;
      }
    }
    throw fail(409,'retry','The match changed. Retry the request.');
  } catch (error) {
    if (!error.status) console.error('Ranked service error:',error.message);
    return reply(error.status||500,{error:error.code||'server',message:error.status?error.message:'The match service could not complete the request.'});
  }
}
