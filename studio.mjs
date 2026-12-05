import legacyTracks from './legacy-tracks.json' with { type: 'json' };

const archiveReady = new WeakSet();
const archiveId = 'public-gallery-20261129';
const secretPattern = /^[A-Za-z0-9_-]{43}$/;
const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const trackRoute = /^\/tracks(?:\/([A-Za-z0-9_-]{1,64})(\/ghost)?)?$/;
const adminSQL = 'EXISTS (SELECT 1 FROM studio_owner WHERE pid=?)';
const ownerCarTuning = Object.freeze({
  ENGINE:45, MAXV:96, BRAKE:60, GRIP:20, DRIFTGRIP:3.8, DRIFTYAW:1.5, CATCH:0.98, ICEGRIP:4.8, YAW:4.12,
});
const editorSQL = '(' + adminSQL + ' OR EXISTS (SELECT 1 FROM studio_testers WHERE pid=?))';
const trackColumns = 'id,owner_id,legacy_uid,author_name,name,world,code,medals,author,updated,revision';
const forbidden = c => c.fail(403,'studio_access','Your account does not have permission for this change.');
const missing = c => c.fail(404,'not_found','This item is no longer available.');
const stale = c => c.fail(409,'revision','This track has changed. Refresh the gallery and try again.');
const invalidInvite = c => c.fail(409,'invite','This invite is already used, expired or unavailable.');
const integer = (n,min,max) => Number.isSafeInteger(n) && n>=min && n<=max;
const json = value => value == null ? null : JSON.stringify(value);

function trackRow(row) {
  return {id:row.id,uid:row.owner_id ?? row.legacy_uid,authorName:row.author_name,
    name:row.name,world:row.world,code:row.code,medals:JSON.parse(row.medals),at:row.updated,
    revision:row.revision,...(row.author ? {author:JSON.parse(row.author)} : {})};
}
function title(c,value) {
  if (typeof value!=='string') throw c.fail(400,'name','Enter a track name of up to 32 characters.');
  const name=value.normalize('NFC').trim().replace(/ +/gu,' ');
  if ([...name].length>32 || !/[\p{L}\p{N}\p{P}\p{S}]/u.test(name) ||
      /[<>\p{Cc}\p{Cs}\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]/u.test(name))
    throw c.fail(400,'name','Enter a track name of up to 32 printable characters.');
  return name;
}
function publication(c,body,authorName) {
  const {code,world,ghost:g}=body;
  if (!['valley','desert','snow','city'].includes(world) || typeof code!=='string' || code.length>6000)
    throw c.fail(400,'layout','Choose a world and a valid track layout.');
  const tokens=code.split(' ');
  if (tokens.length>1024 || tokens[0]!=='S' || !tokens.includes('E') || tokens.some(t=>!t || /\s/u.test(t)))
    throw c.fail(400,'layout','The course must have a start and a finish and at most 1,024 pieces.');
  let course;
  try { course=c.Sim.create(code,c.Sim.version,0).track; }
  catch { throw c.fail(400,'layout','The course contains invalid or overlapping track pieces.'); }
  const reject=()=>{throw c.fail(400,'author_run','Complete a full test run on this exact track and theme before publishing.');};
  if (!g || typeof g!=='object' || Array.isArray(g)) reject();
  c.fields(g,['v','replay','world','code','steps','every','car','f','splits','splitOrder','finishGate','cond','handlingVersion','racingName']);
  if (g.v!==1 || g.world!==world || g.code!==code || typeof g.replay!=='string' || !/^author-[0-9a-f]{32}$/.test(g.replay) ||
      !integer(g.steps,1,144000) || !integer(g.every,1,1200) || (g.handlingVersion!==undefined && !integer(g.handlingVersion,1,65535)) ||
      !['day','night'].includes(g.cond?.time) || !['clear','rain','fog'].includes(g.cond?.weather) ||
      !c.Sim.validCarLook(g.car) ||
      !Array.isArray(g.f) || g.f.length>14400 || g.f.length!==9*(Math.ceil(g.steps/g.every)+1)) reject();
  for (let i=0;i<g.f.length;i+=9) {
    const pose=g.f.slice(i,i+9);
    if (!pose.every((n,k)=>Number.isFinite(n) && Math.abs(n)<=(k<3?100000:1.02)) ||
        Math.hypot(...pose.slice(3,6))<=0.5 || Math.hypot(...pose.slice(6))<=0.5) reject();
  }
  const cps=new Set(course.triggers.filter(t=>t.type==='cp').map(t=>t.idx));
  if (!Array.isArray(g.splits) || !Array.isArray(g.splitOrder) || g.splits.length!==cps.size ||
      g.splitOrder.length!==cps.size || !g.splitOrder.every(id=>cps.delete(id)) ||
      !g.splits.every((n,i)=>integer(n,1,g.steps) && (!i || n>g.splits[i-1]))) reject();
  const gate=course.triggers.find(t=>t.type==='finish' && t.idx===g.finishGate);
  if (!gate) reject();
  const [x,y,z]=g.f.slice(-9), dx=x-gate.c[0], dz=z-gate.c[2];
  // Recorded positions are rounded to hundredths. Match the game's gatesAt finish volume.
  if (Math.abs(dx*gate.d[0]+dz*gate.d[2])>2.51 || Math.abs(dx*gate.r[0]+dz*gate.r[2])>8.01 ||
      y<gate.y0-2.01 || y>gate.y0+9.01) reject();
  const {v,replay,steps,every,car,f,splits,splitOrder,finishGate}=g;
  const version=g.handlingVersion!==undefined ? {handlingVersion:g.handlingVersion} : {};
  const author={replay,steps,...version};
  const ghost={v,replay,world,code,steps,every,car,f,splits,splitOrder,finishGate,
    cond:{time:g.cond.time,weather:g.cond.weather},...version,racingName:authorName};
  const seconds=steps/120;
  return {world,code,ghost:json(ghost),author:json(author),medals:json([seconds,...[1.06,1.15,1.3].map(m=>Math.ceil(seconds*m*100)/100)])};
}

async function ensureArchive(c,binding) {
  if (archiveReady.has(binding)) return;
  if (!await c.one(c.db,'SELECT 1 AS seeded FROM studio_seed WHERE id=?',archiveId)) {
    const nonce=crypto.randomUUID();
    const insert=c.query(c.db,'INSERT INTO studio_seed(id,nonce) VALUES(?,?) ON CONFLICT(id) DO NOTHING',archiveId,nonce);
    if (!Array.isArray(legacyTracks) || legacyTracks.length>100) throw Error('Invalid built-in track archive.');
    const rows=legacyTracks.map(entry=>{
      let replay=null;
      if (entry.ghost) {
        try { replay=publication(c,entry,entry.authorName); }
        catch (e) { if (e.status!==400) throw e; }
      }
      return c.query(c.db,`INSERT INTO studio_tracks
        (id,legacy_uid,author_name,name,world,code,medals,author,ghost,created,updated)
        SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM studio_seed WHERE id=? AND nonce=?)
        ON CONFLICT(id) DO NOTHING`,entry.id,entry.uid,entry.authorName,entry.name,entry.world,entry.code,
        json(entry.medals),replay?.author??null,replay?.ghost??null,entry.at,entry.at,archiveId,nonce);
    });
    // A competing importer cannot overwrite rows, and an archive cannot reappear after moderation.
    await c.db.batch([insert,...rows]);
  }
  archiveReady.add(binding);
}

async function publicRead(c,request,route) {
  const [_,id,ghost]=route;
  if (id) {
    const row=await c.one(c.db, 'SELECT '+(ghost?'ghost':trackColumns)+' FROM studio_tracks WHERE id=?',id);
    if (!row || (ghost && !row.ghost)) throw missing(c);
    return ghost ? JSON.parse(row.ghost) : {track:trackRow(row)};
  }
  const cursor=new URL(request.url).searchParams.get('cursor');
  const parts=cursor && /^(\d{1,16})\.([A-Za-z0-9_-]{1,64})$/.exec(cursor);
  if (cursor!==null && (!parts || !Number.isSafeInteger(+parts[1]))) throw c.fail(400,'cursor','Invalid gallery page.');
  const rows=await c.many(c.db,'SELECT '+trackColumns+' FROM studio_tracks '+
    (parts?'WHERE (updated,id)<(?,?) ':'')+'ORDER BY updated DESC,id DESC LIMIT 31',...(parts?[+parts[1],parts[2]]:[]));
  const tracks=rows.slice(0,30).map(trackRow), last=tracks.at(-1);
  return {tracks,nextCursor:rows.length>30 ? last.at+'.'+last.id : null};
}
async function me(c) {
  if (c.secret) {
    const row=await c.one(c.db,`SELECT p.id,p.name,CASE WHEN o.pid IS NOT NULL THEN 'admin'
      WHEN s.pid IS NOT NULL THEN 'tester' ELSE 'player' END AS role
      FROM ranked_players p LEFT JOIN studio_owner o ON o.pid=p.id LEFT JOIN studio_testers s ON s.pid=p.id
      WHERE p.credential=?`,await c.hash(c.secret));
    if (row) return row;
  }
  throw c.fail(401,'session','Open a racing session first.');
}
async function roleActions(c,p,env,body) {
  const {db,t,method,path}=c;
  if (path==='/me' && method==='GET') return p.role==='admin' ? {...p,ownerCarTuning} : p;
  if (path==='/claim' && method==='POST') {
    c.fields(body,['key']);
    const fingerprint=env.STUDIO_OWNER_KEY_HASH;
    if (typeof fingerprint!=='string' || !/^[0-9a-f]{64}$/.test(fingerprint))
      throw c.fail(503,'owner_setup','Owner setup is unavailable.');
    if (typeof body.key!=='string' || !secretPattern.test(body.key)) throw forbidden(c);
    const digest=await c.hash(body.key);
    let difference=0;
    for (let i=0;i<64;i++) difference|=digest.charCodeAt(i)^fingerprint.charCodeAt(i);
    if (difference) throw forbidden(c);
    // The key is the owner's proof. Entering it moves the owner role to this driver, so the owner can sign in
    // again after a site move or a cleared browser; the driver that held it before becomes a plain player.
    await c.exec(db,'INSERT INTO studio_owner(slot,pid,claimed) VALUES(1,?,?) ON CONFLICT(slot) DO UPDATE SET pid=excluded.pid,claimed=excluded.claimed',p.id,t);
    return {...p,role:'admin',ownerCarTuning};
  }
  if (path==='/redeem' && method==='POST') {
    c.fields(body,['token']);
    if (typeof body.token!=='string' || !secretPattern.test(body.token)) throw invalidInvite(c);
    const digest=await c.hash(body.token);
    // Require an unused, live invite and a new tester in the same transaction as consumption.
    try {
      await db.batch([c.check(db,'EXISTS(SELECT 1 FROM studio_invites WHERE digest=? AND revoked IS NULL AND used IS NULL AND expires>?) AND NOT '+editorSQL,digest,t,p.id,p.id),
        c.query(db,'INSERT INTO studio_testers(pid,granted_by,granted) SELECT ?,issuer,? FROM studio_invites WHERE digest=?',p.id,t,digest),
        c.query(db,'UPDATE studio_invites SET used=?,used_by=? WHERE digest=?',t,p.id,digest)]);
    } catch (e) { if (c.conflicted(e)) throw invalidInvite(c); throw e; }
    return {...p,role:'tester'};
  }
  if (p.role!=='admin') throw forbidden(c);
  if (path==='/access' && method==='GET') {
    const [members,invites]=await db.batch([
      c.query(db,`SELECT p.id AS id,p.name AS name,'admin' AS role FROM studio_owner o JOIN ranked_players p ON p.id=o.pid
        UNION ALL SELECT p.id,p.name,'tester' FROM studio_testers s JOIN ranked_players p ON p.id=s.pid
        WHERE NOT EXISTS(SELECT 1 FROM studio_owner o WHERE o.pid=s.pid) ORDER BY role,name,id`),
      c.query(db,'SELECT id,expires AS expiresAt FROM studio_invites WHERE revoked IS NULL AND used IS NULL AND expires>? ORDER BY expires,id',t)]);
    return {members:members.results,invites:invites.results};
  }
  if (path==='/invites' && method==='POST') {
    c.fields(body,[]);
    const id=crypto.randomUUID(), token=c.token(), expiresAt=t+86400000;
    const r=await c.exec(db,'INSERT INTO studio_invites(id,digest,issuer,expires) SELECT ?,?,?,? WHERE '+adminSQL,id,await c.hash(token),p.id,expiresAt,p.id);
    if (!r.meta.changes) throw forbidden(c);
    return {id,token,expiresAt};
  }
  const target=/^\/(members|invites)\/([^/]+)$/.exec(path);
  if (!target || !uuidPattern.test(target[2])) throw missing(c);
  const id=target[2];
  if (target[1]==='invites' && method==='DELETE') {
    c.fields(body,[]);
    const r=await c.exec(db,'UPDATE studio_invites SET revoked=? WHERE id=? AND used IS NULL AND revoked IS NULL AND '+adminSQL,t,id,p.id);
    if (!r.meta.changes) throw missing(c);
    return {ok:true};
  }
  if (target[1]==='members' && ['POST','DELETE'].includes(method)) {
    c.fields(body,method==='POST'?['role']:[]);
    if (id===p.id) throw c.fail(409,'owner','The owner keeps administrator access.');
    if (method==='DELETE') {
      const r=await c.exec(db,'DELETE FROM studio_testers WHERE pid=? AND '+adminSQL,id,p.id);
      if (!r.meta.changes) throw missing(c);
    } else {
      if (body.role!=='tester') throw c.fail(400,'role','Only tester access can be granted.');
      const target=await c.one(db,'SELECT id FROM ranked_players WHERE id=?',id);
      if (!target) throw missing(c);
      await c.exec(db,'INSERT INTO studio_testers(pid,granted_by,granted) SELECT ?,?,? WHERE '+adminSQL+
        ' ON CONFLICT(pid) DO NOTHING',id,p.id,t,p.id);
    }
    return {ok:true};
  }
  throw missing(c);
}

async function changeTrack(c,p,body,route) {
  const {db,method,t}=c, [,id,ghost]=route;
  if (p.role==='player') throw forbidden(c);
  if (!id && method==='POST') {
    c.fields(body,['name','world','code','ghost']);
    const name=title(c,body.name), rec=publication(c,body,p.name);
    const result=await c.one(db,`INSERT INTO studio_tracks(id,owner_id,author_name,name,world,code,medals,author,ghost,created,updated)
      SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE `+editorSQL+` ON CONFLICT(owner_id,world,code) DO NOTHING RETURNING `+trackColumns,
      crypto.randomUUID(),p.id,p.name,name,rec.world,rec.code,rec.medals,rec.author,rec.ghost,t,t,p.id,p.id);
    if (result) return {track:trackRow(result)};
    const existing=await c.one(db,'SELECT '+trackColumns+',ghost FROM studio_tracks WHERE owner_id=? AND world=? AND code=? AND '+editorSQL,p.id,rec.world,rec.code,p.id,p.id);
    if (!existing) throw forbidden(c);
    if (existing.name===name && existing.ghost===rec.ghost) return {track:trackRow(existing)};
    throw c.fail(409,'duplicate','You have already published this layout. Update its existing gallery entry.');
  }
  if (!id || ghost || !['DELETE','PATCH'].includes(method)) throw missing(c);
  c.fields(body,method==='DELETE'?['revision']:['revision','name','world','code','ghost']);
  if (!integer(body.revision,1,Number.MAX_SAFE_INTEGER)) throw c.fail(400,'revision','Refresh this track before editing it.');
  const old=await c.one(db,'SELECT id,owner_id,author_name,revision FROM studio_tracks WHERE id=?',id);
  if (!old) throw missing(c);
  if (p.role!=='admin' && p.id!==old.owner_id) throw forbidden(c);
  if (old.revision!==body.revision) throw stale(c);
  // The role and ownership are checked at the write, even if revoked since the initial lookup.
  const where=' WHERE id=? AND revision=? AND ('+adminSQL+' OR (owner_id=? AND EXISTS(SELECT 1 FROM studio_testers WHERE pid=?)))';
  const keys=[id,body.revision,p.id,p.id,p.id];
  let result;
  if (method==='DELETE') {
    const r=await c.exec(db,'DELETE FROM studio_tracks'+where,...keys);
    if (r.meta.changes) return {ok:true};
  } else {
    const name=title(c,body.name);
    const hasLayout=['world','code','ghost'].some(key=>Object.hasOwn(body,key));
    try {
      if (hasLayout) {
        // A replacement replay is credited to the account that drove/submitted it.
        const rec=publication(c,body,p.name);
        result=await c.one(db,'UPDATE studio_tracks SET name=?,world=?,code=?,medals=?,author=?,ghost=?,updated=?,revision=revision+1'+where+' RETURNING '+trackColumns,
          name,rec.world,rec.code,rec.medals,rec.author,rec.ghost,t,...keys);
      } else {
        result=await c.one(db,'UPDATE studio_tracks SET name=?,updated=?,revision=revision+1'+where+' RETURNING '+trackColumns,name,t,...keys);
      }
    } catch (error) {
      if (/UNIQUE constraint failed: studio_tracks.owner_id, studio_tracks.world, studio_tracks.code/.test(error.message))
        throw c.fail(409,'duplicate','This track owner already has a publication with that layout.');
      throw error;
    }
    if (result) return {track:trackRow(result)};
  }
  if ((await me(c)).role==='player') throw forbidden(c);
  throw stale(c);
}

export async function handleStudio(request,env,c) {
  const route=trackRoute.exec(c.path);
  if (route && c.method==='GET') {
    await ensureArchive(c,env.DB);
    return c.reply(200,await publicRead(c,request,route));
  }
  const p=await me(c);
  if (c.method!=='GET') await c.rate(c.db,'studio:'+p.id,c.t,60000,90);
  const upload=route && (c.method==='POST' || c.method==='PATCH');
  const body=c.method==='GET'?{}:await c.requestBody(request,upload?262144:4096);
  if (route) {
    await ensureArchive(c,env.DB);
    return c.reply(200,await changeTrack(c,p,body,route));
  }
  return c.reply(200,await roleActions(c,p,env,body));
}
