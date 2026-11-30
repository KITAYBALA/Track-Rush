import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import local from './local-d1.cjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const worker = (await import(pathToFileURL(resolve(root, 'dist/server/index.js')).href)).default;
const site = 'https://release-check.example';
const DB = new local.LocalD1(':memory:',await readFile(resolve(root,'schema.sql'),'utf8'));
async function files(sub='') {
  const paths=[];
  for(const e of await readdir(resolve(root,'client',sub),{withFileTypes:true})){
    const name=sub?sub+'/'+e.name:e.name;
    if(e.isDirectory()) paths.push(...await files(name));
    else paths.push(name);
  }
  return paths;
}
const req=(path,options={})=>worker.fetch(new Request(site+path,options),{DB},{waitUntil(){}});
try {
  const home=await req('/');
  assert.equal(home.status,200);
  assert.match(home.headers.get('content-type'),/text\/html/);
  assert.match(await home.text(),/id="mRankedCard"/);
  const paths=await files();
  for(const asset of paths) {
    const r=await req('/'+asset); assert.equal(r.status,200,asset);
    assert.deepEqual(Buffer.from(await r.arrayBuffer()),await readFile(resolve(root,'client',asset)),asset);
  }
  const headers={origin:site,'content-type':'application/json'};
  const session=await req('/api/ranked/v1/session',{method:'POST',headers,body:'{}'});
  assert.equal(session.status,200,await session.clone().text());
  const info=await session.json();
  assert.equal(info.profile.rank.rankIndex,null);
  assert.equal(info.profile.rank.placementGames,0);
  headers.cookie=session.headers.get('set-cookie').split(';')[0];
  const enlist=await req('/api/ranked/v1/queue',{method:'POST',headers,body:'{}'});
  assert.ok((await enlist.json()).queue);
  const cancel=await req('/api/ranked/v1/queue',{method:'DELETE',headers});
  assert.equal((await cancel.json()).queue,null);
  console.log('Final Worker serves the homepage and '+paths.length+' byte-identical assets; a new player opened Ranked, entered the queue and cancelled on the same origin.');
} finally {DB.close();}
