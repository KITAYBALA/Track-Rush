import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import worker from '../dist/server/index.js';
import sqlite from './local-d1.cjs';

// Run the production Worker with a SQLite-backed D1 binding confined to this checkout.
const port = Number(process.env.PORT || 4173);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('PORT must be between 1 and 65535.');
const root = new URL('../', import.meta.url);
const state = new URL('.local/', root);
await mkdir(state, { recursive: true, mode: 0o700 });
const keyFile = new URL('owner-key.txt', state);
if (process.argv.includes('--owner')) {
  try { await writeFile(keyFile, randomBytes(32).toString('base64url') + '\n', { flag: 'wx', mode: 0o600 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  console.log('Local owner setup key: .local/owner-key.txt');
}
let ownerKeyHash;
try {
  const key = (await readFile(keyFile, 'utf8')).trim();
  if (!/^[A-Za-z0-9_-]{43}$/.test(key)) throw Error('Invalid local owner key in .local/owner-key.txt.');
  ownerKeyHash = createHash('sha256').update(key).digest('hex');
} catch (error) { if (error.code !== 'ENOENT') throw error; }

const schema = await readFile(new URL('schema.sql', root), 'utf8');
const db = new sqlite.LocalD1(fileURLToPath(new URL('game.sqlite', state)), schema);
const env = { DB: db, STUDIO_OWNER_KEY_HASH: ownerKeyHash };
const localHosts = new Set(['127.0.0.1', 'localhost'].map(host => new URL('http://' + host + ':' + port).host));
const server = createServer(async (req, res) => {
  try {
    if (!localHosts.has(req.headers.host) || !req.url.startsWith('/') || req.url.startsWith('//')) {
      res.writeHead(400); res.end('Use the localhost address printed in the terminal.'); return;
    }
    const url = new URL(req.url, 'http://' + req.headers.host);
    const init = { method: req.method, headers: req.headers };
    if (!['GET', 'HEAD'].includes(req.method)) {
      init.body = Readable.toWeb(req); init.duplex = 'half';
    }
    const result = await worker.fetch(new Request(url, init), env);
    const headers = Object.fromEntries(result.headers);
    const cookies = result.headers.getSetCookie();
    if (cookies.length) headers['set-cookie'] = cookies;
    // The local game uses its own Ranked/Studio API. Do not send scores to live Firebase.
    headers['content-security-policy'] = "connect-src 'self'; script-src 'self' 'unsafe-inline'; object-src 'none'";
    res.writeHead(result.status, headers);
    res.end(req.method === 'HEAD' ? undefined : Buffer.from(await result.arrayBuffer()));
  } catch (error) {
    console.error(error.message);
    if (!res.headersSent) res.writeHead(500);
    res.end('Local development server error. See the terminal.');
  }
});
server.on('error', error => { db.close(); console.error(error.message); process.exitCode = 1; });
server.listen(port, '127.0.0.1', () => console.log('Track Rush is running at http://localhost:' + port + '/'));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close(() => db.close()));
