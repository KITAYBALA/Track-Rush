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
  // ---- Daily and weekly shop. The same offers for everyone: chosen from the date.
  // Daily: 4 common or rare items, new every day at midnight. Weekly: 3 epic or legendary items, new every
  // Monday, sold alone or together as a bundle for 20% less.
  const PRICES = { common: 80, rare: 150, epic: 300, legendary: 500 };
  const shopPool = catalog.map(item => ({ ...item, rarity: item.price >= 150 ? 'rare' : 'common' }))
    .concat(RushCollection.items.filter(item => item.kind !== 'car'));
  const priceOf = item => item.price ?? PRICES[item.rarity];
  const pad = n => String(n).padStart(2, '0');
  const dateKey = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  function pickFrom(list, count, seed) {
    const rnd = rng(parseInt(hashStr(seed), 36) % 1000000007), left = list.slice(), out = [];
    while (out.length < count && left.length) out.push(left.splice(Math.floor(rnd() * left.length), 1)[0]);
    return out;
  }
  function offers(now = new Date()) {
    const day = dateKey(now), monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7);
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1), nextMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7);
    const daily = pickFrom(shopPool.filter(i => i.rarity === 'common' || i.rarity === 'rare'), 4, 'shop-day:' + day)
      .map(item => ({ ...item, price: priceOf(item), offer: 'daily' }));
    const weekly = pickFrom(shopPool.filter(i => i.rarity === 'epic' || i.rarity === 'legendary'), 3, 'shop-week:' + dateKey(monday))
      .map(item => ({ ...item, price: priceOf(item), offer: 'weekly' }));
    return { daily, weekly, dailyEndsIn: midnight - now, weeklyEndsIn: nextMonday - now };
  }
  const offerFor = id => { const o = offers(); return o.daily.concat(o.weekly).find(item => item.id === id); };
  const bundlePrice = (wallet, weekly) => Math.round(weekly.filter(i => !has(wallet.paid, i.id)).reduce((s, i) => s + i.price, 0) * 0.8 / 10) * 10;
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
    const eligible = RushCollection.items.filter(item => !has(wallet.paid, item.id) && item.pack !== false && (!pack.kinds || pack.kinds.includes(item.kind)));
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
    offers, item: id => items.get(id) || null,
    bundlePrice: () => bundlePrice(snapshot, offers().weekly),
    async purchaseBundle() {
      const weekly = offers().weekly;
      await ready;
      return transact(wallet => {
        const missing = weekly.filter(i => !has(wallet.paid, i.id)), price = bundlePrice(wallet, weekly);
        if (!missing.length) return { ok: true, reason: 'owned' };
        if (balance(wallet) < price) return { ok: false, reason: 'funds' };
        // Spread the bundle price over its items so each receipt shows what was paid.
        let left = price;
        missing.forEach((item, k) => { const part = k === missing.length - 1 ? left : Math.round(price * item.price / missing.reduce((s, i) => s + i.price, 0)); wallet.paid[item.id] = part; left -= part; });
        return { ok: true, changed: true, reason: 'bought', items: missing };
      });
    },
    async purchase(id) {
      const item = offerFor(id);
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
    // Items a player already had before they moved into a pack (cars they drove before December 2026).
    async grant(ids) {
      await ready;
      return transact(wallet => {
        const added = ids.filter(id => items.has(id) && !has(wallet.paid, id));
        for (const id of added) wallet.paid[id] = 0;
        return { ok: true, changed: added.length > 0, added };
      });
    },
    equipTag: id => equip('tag', id),
    equipTagColor: id => equip('tagColor', id),
    // One-time coins under a key (a medal on a track, a day's bonus). The same key never pays twice.
    async awardOnce(key, coins) {
      if (typeof key !== 'string' || !key || key.length > 120 || !Number.isInteger(coins) || coins <= 0 || coins > 1000) return { ok: false, reason: 'coins' };
      await ready;
      return transact(wallet => {
        if (has(wallet.earned, key)) return { ok: true, changed: false, coins: 0 };
        wallet.earned[key] = coins;
        return { ok: true, changed: true, coins };
      });
    },
    // Coins for playing (Endless Rush stages, Knockout places). Added to the same running total as finish coins.
    awardCoins(coins) {
      if (!Number.isInteger(coins) || coins <= 0 || coins > 1000) return Promise.resolve({ ok: false, reason: 'coins' });
      return ready.then(() => transact(wallet => {
        wallet.finishCoins = (wallet.finishCoins || 0) + coins;
        return { ok: true, changed: true, coins };
      }));
    },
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
