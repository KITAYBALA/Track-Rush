'use strict';
// A challenge contains its own course and sampled ghost. No mutable server record is needed.
const GhostLink = (() => {
  const PREFIX = 'TRG1';
  const MAX_TICKS = 20 * 60 * 120;
  const MAX_SAMPLES = 4200, MAX_BYTES = 240000, MAX_TOKEN = 120000;
  const POSITION_SCALE = 20, AXIS_SCALE = 100;
  const fail = message => { throw new Error(message); };
  const check = (ok, msg = 'Invalid ghost challenge.') => { if (!ok) fail(msg); };
  const integer = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;

  function label(text, max) {
    check(typeof text === 'string' && text.length <= max && !/[<>\u0000-\u001f\u007f]/.test(text));
    return text;
  }
  function validate(spec) {
    check(spec && spec.v === 1 && spec.track && spec.run && spec.cond);
    const { track, run, cond } = spec;
    const name = label(spec.name, 80), title = label(track.name, 100);
    check(typeof track.id === 'string' && /^[A-Za-z0-9_.:-]{1,96}$/.test(track.id));
    check(['valley','desert','snow','city'].includes(track.world));
    check(['day','night'].includes(cond.time) && ['clear','rain','fog'].includes(cond.weather));
    check(typeof track.code === 'string' && track.code.length <= 6000, 'This course is too large for a ghost challenge.');
    const tokens = track.code.trim().split(/\s+/);
    check(tokens.length <= 1024, 'This course is too large for a ghost challenge.');
    check(tokens[0] === 'S' && tokens.includes('E') && tokens.every(t => TOKENS.has(t)), 'Invalid challenge course.');
    const course = buildTrack(tokens);
    check(course.errors.length === 0 && course.hasFinish, 'Invalid challenge course.');
    const medals = track.medals == null ? null : track.medals;
    check(medals === null || (Array.isArray(medals) && medals.length === 4 &&
      medals.every((n,i) => Number.isFinite(n) && n > 0 && n <= 7200 && (!i || n >= medals[i-1]))));
    check(integer(run.steps, 1, MAX_TICKS), 'Ghost challenges support runs up to 20 minutes.');
    const every = run.every ?? 4;
    check(integer(every, 1, 1200));
    if (run.handlingVersion !== undefined) check(integer(run.handlingVersion, 1, 65535));
    check(validCarLook(run.car));
    const car = [0,0,0,0,0].map((_,i) => run.car[i] ?? 0);
    const gates = course.triggers.filter(t => t.type === 'cp').map(t => t.idx);
    check(Array.isArray(run.splits) && run.splits.length === gates.length && run.splits.every((n,i) =>
      integer(n, 1, run.steps) && (i === 0 || n > run.splits[i-1])), 'Invalid checkpoint times.');
    check(Array.isArray(run.splitOrder) && run.splitOrder.length === gates.length &&
      new Set(run.splitOrder).size === gates.length && run.splitOrder.every(id => gates.includes(id)), 'Missing checkpoint order.');
    check(course.triggers.some(t => t.type === 'finish' && t.idx === run.finishGate), 'Missing finish gate.');
    return { v:1, track:{ id:track.id, name:title, world:track.world, code:tokens.join(' '), medals },
      name, cond:{ time:cond.time, weather:cond.weather },
      run:{ ...(run.handlingVersion !== undefined ? { handlingVersion:run.handlingVersion } : {}),
        steps:run.steps, every, car, splits:run.splits, splitOrder:run.splitOrder, finishGate:run.finishGate } };
  }
  function poseOK(frame) {
    return Array.isArray(frame) && frame.length === 9 && frame.every((n,k) =>
      Number.isFinite(n) && Math.abs(n) <= (k < 3 ? 100000 : 1.02)) &&
      Math.hypot(...frame.slice(3,6)) > 0.5 && Math.hypot(...frame.slice(6,9)) > 0.5;
  }
  function putNumber(out, n) {
    while (n >= 128) { out.push((n % 128) + 128); n = Math.floor(n / 128); }
    out.push(n);
  }
  function getNumber(bytes, state) {
    let value = 0, scale = 1;
    for (let k = 0; k < 5; k++) {
      check(state.at < bytes.length);
      const b = bytes[state.at++]; value += (b & 127) * scale;
      if (b < 128) return value;
      scale *= 128;
    }
    fail('Invalid ghost coordinates.');
  }
  function pack(spec, frames, stride) {
    const count = Math.ceil((frames.length - 1) / stride) + 1;
    const head = { ...spec, run:{ ...spec.run, every: spec.run.every * stride } };
    const header = new TextEncoder().encode(JSON.stringify(head));
    const out = []; putNumber(out, header.length); putNumber(out, count);
    out.push(...header);
    // Encode each pose channel separately. On straights, the second position difference
    // and the first orientation difference are frequently zero for many samples in a row.
    for (let channel = 0; channel < 9; channel++) {
      let last = 0, lastDelta = 0, zeros = 0;
      const scale = channel < 3 ? POSITION_SCALE : AXIS_SCALE;
      for (let i = 0; i < count; i++) {
        const frame = frames[Math.min(i * stride, frames.length - 1)];
        const value = Math.round(frame[channel] * scale);
        const delta = value - last, change = channel < 3 ? delta - lastDelta : delta;
        last = value; lastDelta = delta;
        if (change === 0) { zeros++; continue; }
        if (zeros) { out.push(0); putNumber(out, zeros); zeros = 0; }
        putNumber(out, change > 0 ? change * 2 : -change * 2 - 1);
      }
      if (zeros) { out.push(0); putNumber(out, zeros); }
    }
    return Uint8Array.from(out);
  }
  function unpack(bytes) {
    const state = { at:0 };
    const headerSize = getNumber(bytes,state), count = getNumber(bytes,state);
    check(headerSize <= 20000 && headerSize + state.at <= bytes.length && integer(count,2,MAX_SAMPLES));
    const spec = validate(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(state.at, state.at + headerSize))));
    state.at += headerSize;
    check(count === Math.ceil(spec.run.steps / spec.run.every) + 1);
    const frames = Array.from({length:count}, () => Array(9));
    for (let channel = 0; channel < 9; channel++) {
      let last = 0, delta = 0, zeros = 0;
      const scale = channel < 3 ? POSITION_SCALE : AXIS_SCALE;
      for (let i = 0; i < count; i++) {
        let change = 0;
        if (zeros) zeros--;
        else {
          const n = getNumber(bytes,state);
          if (n === 0) { const length = getNumber(bytes,state); check(integer(length,1,count-i)); zeros = length-1; }
          else change = n % 2 ? -(n+1)/2 : n/2;
        }
        delta = channel < 3 ? delta + change : change; last += delta;
        check(Math.abs(last) <= scale * (channel < 3 ? 100000 : 1.02));
        frames[i][channel] = last / scale;
      }
    }
    check(state.at === bytes.length && frames.every(poseOK));
    return { ...spec, run:{ ...spec.run, frames } };
  }
  async function transform(bytes, stream, limit) {
    const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader(), chunks = [];
    let length = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > limit) { await reader.cancel(); fail('Ghost challenge is too large.'); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const joined = new Uint8Array(length); let offset = 0;
    for (const chunk of chunks) { joined.set(chunk,offset); offset += chunk.length; }
    return joined;
  }
  function toBase64(bytes) {
    let text = '';
    for (let i=0;i<bytes.length;i+=8192) text += String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(text).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  }
  async function encode(input) {
    const spec = validate(input), frames = input.run.frames;
    check(Array.isArray(frames) && frames.length === Math.ceil(spec.run.steps / spec.run.every) + 1 && frames.every(poseOK),
      'A complete recorded ghost is required.');
    // About 15 samples per second on ordinary runs. Longer runs gradually reduce the cadence.
    let stride = Math.max(1,Math.ceil(8/spec.run.every),Math.ceil((frames.length-1)/(MAX_SAMPLES-1)));
    let lastToken = '';
    while (true) {
      const raw = pack(spec,frames,stride);
      check(raw.length <= MAX_BYTES, 'Ghost challenge is too large.');
      let data = raw, kind = 'r';
      if (typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined') {
        const deflated = await transform(raw,new CompressionStream('deflate'),MAX_BYTES);
        if (deflated.length < raw.length) { data=deflated; kind='z'; }
      }
      lastToken = PREFIX + kind + '.' + toBase64(data);
      // Preserve smooth driving on long runs even when the resulting link needs more space.
      if (lastToken.length <= 3500 || stride * spec.run.every >= 20 || frames.length < 4) break;
      stride *= 2;
    }
    check(lastToken.length <= MAX_TOKEN,'This ghost is too long to share.');
    return lastToken;
  }
  async function decode(token) {
    check(typeof token === 'string' && token.length <= MAX_TOKEN && /^TRG1[rz]\.[A-Za-z0-9_-]+$/.test(token),
      'Invalid or incomplete ghost challenge code.');
    const encoded = token.slice(6);
    check(encoded.length % 4 !== 1);
    let bytes = Uint8Array.from(atob(encoded.replace(/-/g,'+').replace(/_/g,'/')), c=>c.charCodeAt(0));
    if (token[4] === 'z') {
      check(typeof DecompressionStream !== 'undefined','Open this compressed challenge in a browser with decompression support.');
      bytes = await transform(bytes,new DecompressionStream('deflate'),MAX_BYTES);
    }
    return unpack(bytes);
  }
  return { encode, decode };
})();
if (typeof window !== 'undefined') window.GhostLink = GhostLink;
