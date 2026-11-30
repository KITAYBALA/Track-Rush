'use strict';

// One local wallet for the same browser profile as the campaign save.
const RushEconomy = (() => {
  const catalog = [
    { id: 'paint-lagoon', kind: 'paint', index: 15, name: 'Lagoon', price: 100 },
    { id: 'wheel-copper', kind: 'wheel', index: 6, name: 'Copper', price: 150 },
    { id: 'tag-late-braker', kind: 'tag', index: 1, name: 'Late Braker', price: 50 },
    { id: 'tag-apex-hunter', kind: 'tag', index: 2, name: 'Apex Hunter', price: 125 },
    { id: 'paint-tidepool', kind: 'paint', index: 26, name: 'Tidepool', price: 100 },
    { id: 'paint-heatwave', kind: 'paint', index: 27, name: 'Heatwave', price: 150 },
  ];
  const rewards = Object.freeze({
    first: 50, valley: 100, desert: 100, city: 100, snow: 100,
    gold: 100, author: 75, loops: 75, jumps: 75, drift: 75, trip: 125,
    speed: 50, cars: 75, daily: 100, builder: 50, photo: 50, party: 50,
  });
  const shop = new Map(catalog.map(item => [item.id, Object.freeze(item)]));
  const items = new Map([...shop, ...RushCollection.items.map(item => [item.id, item])]);
  const packs = new Map(RushCollection.packs.map(pack => [pack.id, pack]));
  const rarities = ['common', 'rare', 'epic', 'legendary'];
  const finishCoins = 10, finishReceipts = new WeakMap();
  const listeners = new Set();
  const fresh = () => ({ revision: 0, earned: {}, paid: {}, tag: null });
  const total = receipts => Object.values(receipts).reduce((sum, coins) => sum + coins, 0);
  const balance = wallet => total(wallet.earned) + (wallet.finishCoins || 0) - total(wallet.paid);
  const has = (map, id) => Object.prototype.hasOwnProperty.call(map, id);
  const unavailable = () => ({ ok: false, reason: 'storage' });
  let db, channel, snapshot = fresh();

  // A draw first picks an available rarity by weight, then an unowned item in it.
  // Both displayed odds and the transaction use this same pool calculation.
  function pools(pack, wallet) {
    const eligible = RushCollection.items.filter(item => !has(wallet.paid, item.id) && (!pack.kinds || pack.kinds.includes(item.kind)));
    return rarities.map(rarity => {
      const entries = eligible.filter(item => item.rarity === rarity);
      return { rarity, entries, weight: entries.length ? pack.weights[rarity] || 0 : 0 };
    });
  }

  function randomBelow(n) {
    if (n === 1) return 0;
    // Discard the incomplete last interval so every index has equal probability.
    const limit = 2 ** 32 - (2 ** 32 % n), word = new Uint32Array(1);
    do { window.crypto.getRandomValues(word); } while (word[0] >= limit);
    return word[0] % n;
  }

  function accept(wallet, changed) {
    if (wallet.revision < snapshot.revision) return;
    const newer = wallet.revision !== snapshot.revision;
    snapshot = wallet;
    if (changed) {
      if (channel) channel.postMessage(wallet.revision);
      else try { localStorage.setItem('trackrush3.wallet-change', String(wallet.revision)); } catch (_) {}
    }
    if (newer) for (const fn of listeners) fn();
  }

  // IndexedDB serializes these read-modify-write transactions across tabs. A receipt and
  // its cost or reward always commit together. Prices on old receipts stay as paid.
  function transact(update) {
    if (!db) return Promise.resolve(unavailable());
    return new Promise(resolve => {
      let tx;
      try { tx = db.transaction('wallet', update ? 'readwrite' : 'readonly'); }
      catch (_) { resolve(unavailable()); return; }
      const store = tx.objectStore('wallet'), read = store.get('driver');
      let wallet, result;
      read.onsuccess = () => {
        wallet = read.result || fresh();
        result = update ? update(wallet) : { ok: true };
        if (result.changed) {
          wallet.revision++;
          store.put(wallet, 'driver');
        }
      };
      tx.oncomplete = () => { resolve(result); accept(wallet, result.changed); };
      tx.onabort = () => resolve(unavailable());
    });
  }

  const ready = new Promise(resolve => {
    let open;
    try { open = window.indexedDB.open('trackrush3.economy', 1); }
    catch (_) { resolve(false); return; }
    open.onupgradeneeded = () => open.result.createObjectStore('wallet');
    open.onerror = () => resolve(false);
    open.onsuccess = async () => {
      db = open.result;
      db.onversionchange = () => { db.close(); db = null; };
      const result = await transact();
      if (!result.ok && db) { db.close(); db = null; }
      resolve(result.ok);
    };
  });
  const refresh = () => ready.then(() => transact());
  try {
    channel = new BroadcastChannel('trackrush3.wallet-change');
    channel.onmessage = refresh;
  } catch (_) {
    window.addEventListener('storage', event => { if (event.key === 'trackrush3.wallet-change') refresh(); });
  }
  window.addEventListener('focus', refresh);

  async function equip(field, id) {
    await ready;
    return transact(wallet => {
      if (id !== null && (items.get(id)?.kind !== field || !has(wallet.paid, id))) return { ok: false, reason: 'locked' };
      const changed = (wallet[field] ?? null) !== id;
      wallet[field] = id;
      return { ok: true, changed, reason: 'equipped' };
    });
  }

  return Object.freeze({
    catalog: Object.freeze(catalog), rewards, ready,
    get available() { return !!db; },
    get balance() { return balance(snapshot); },
    get tagId() { return snapshot.tag; },
    get tagName() { return items.get(snapshot.tag)?.name || ''; },
    get tagColorId() { return snapshot.tagColor || null; },
    owns: id => has(snapshot.paid, id),
    claimed: id => has(snapshot.earned, id),
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async award(ids) {
      await ready;
      return transact(wallet => {
        const credited = [];
        for (const id of ids) {
          if (!has(rewards, id) || has(wallet.earned, id)) continue;
          wallet.earned[id] = rewards[id];
          credited.push(id);
        }
        return { ok: true, changed: credited.length > 0, credited,
          coins: credited.reduce((sum, id) => sum + rewards[id], 0) };
      });
    },
    async purchase(id) {
      const item = shop.get(id);
      if (!item) return { ok: false, reason: 'item' };
      await ready;
      return transact(wallet => {
        if (has(wallet.paid, id)) return { ok: true, reason: 'owned', item };
        if (balance(wallet) < item.price) return { ok: false, reason: 'funds', item };
        wallet.paid[id] = item.price;
        return { ok: true, changed: true, reason: 'bought', item };
      });
    },
    odds(id) {
      const pack = packs.get(id);
      if (!pack) return [];
      const available = pools(pack, snapshot);
      const totalWeight = available.reduce((sum, pool) => sum + pool.weight, 0);
      return available.map(pool => ({ rarity: pool.rarity, remaining: pool.entries.length,
        percent: totalWeight ? 100 * pool.weight / totalWeight : 0 }));
    },
    async openPack(id) {
      const pack = packs.get(id);
      if (!pack) return { ok: false, reason: 'pack' };
      await ready;
      return transact(wallet => {
        const available = pools(pack, wallet);
        const totalWeight = available.reduce((sum, pool) => sum + pool.weight, 0);
        if (!totalWeight) return { ok: false, reason: 'empty' };
        if (balance(wallet) < pack.price) return { ok: false, reason: 'funds' };
        let item;
        try {
          let ticket = randomBelow(totalWeight);
          for (const pool of available) {
            if (ticket < pool.weight) { item = pool.entries[randomBelow(pool.entries.length)]; break; }
            ticket -= pool.weight;
          }
        } catch (_) { return { ok: false, reason: 'random' }; }
        wallet.paid[item.id] = pack.price;
        return { ok: true, changed: true, reason: 'opened', item };
      });
    },
    equipTag: id => equip('tag', id),
    equipTagColor: id => equip('tagColor', id),
    awardFinish(run) {
      // Only live finishes issue this receipt. Replays and reloads cannot re-enter a
      // finished race. Keep one persistent earnings counter regardless of races played.
      if (!run || typeof run !== 'object') return Promise.resolve({ ok: false, reason: 'run' });
      if (finishReceipts.has(run)) return finishReceipts.get(run);
      const receipt = ready.then(() => transact(wallet => {
        wallet.finishCoins = (wallet.finishCoins || 0) + finishCoins;
        return { ok: true, changed: true, coins: finishCoins };
      }));
      finishReceipts.set(run, receipt);
      receipt.then(result => { if (!result.ok) finishReceipts.delete(run); });
      return receipt;
    },
  });
})();
window.RushEconomy = RushEconomy;
