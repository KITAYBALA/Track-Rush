// An in-memory stand-in for the Firestore calls in server/firestore.mjs, for tests (tools/rush-check.mjs).
// Same rules for preconditions and field masks as the real database.
const unquote = path => path.match(/`(?:[^`\\]|\\.)*`|[^.]+/g).map(p => p.startsWith('`') ? p.slice(1, -1).replace(/\\(.)/g, '$1') : p);
export class MemoryDB {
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
  field(collection, id, parts) { let v = this.docs.get(collection + '/' + id).data; for (const p of parts) v = v?.[p]; return v; }
  top(collection, parts, { descending, limit, min, max }) {
    return this.list(collection).map(id => ({ id, v: this.field(collection, id, parts) }))
      .filter(r => typeof r.v === 'number' && (min === undefined || r.v >= min) && (max === undefined || r.v <= max))
      .sort((a, b) => descending ? b.v - a.v : a.v - b.v).slice(0, limit)
      .map(r => ({ id: r.id, data: structuredClone(this.docs.get(collection + '/' + r.id).data) }));
  }
  count(collection, parts, value) { return this.list(collection).filter(id => this.field(collection, id, parts) === value).length; }
}
