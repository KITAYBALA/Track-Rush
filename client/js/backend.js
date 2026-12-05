'use strict';
/* Track Rush: online for the Netlify version.
   On claude.ai the leaderboards and the track gallery use the claude.ai platform. On Netlify there is no
   platform, so the same data is kept in a Firebase database. This file gives online.js the same calls it
   makes on claude.ai. Party races need the live room, so they are not available on Netlify. */

// A racing name is a public label. The saved player ID continues to own times and tracks.
let temporaryRacingName = '';

// Racing names are shown to other players, so names with common swear words (English, Azerbaijani,
// Turkish and Russian) are refused. Each word of a name is checked on its own, so "Rush It" or "Gleb Andreev"
// pass. A digit or symbol counts as a letter only between two letters (sh1t, b1tch), so "Josh17" passes.
// Letters spelled out one by one ("f.u.c.k") are joined back together. Long stems are found inside a word;
// short words must match the whole word, so real names such as Harshit, Yamashita, Dickens or Nazim pass.
const NAME_BLOCK_ANYWHERE = ['fuck', 'cunt', 'nigger', 'nigga', 'faggot', 'asshole', 'motherf', 'orospu', 'siktir',
  'sikerim', 'sikeyim', 'yarrak', 'amcik', 'qehbe', 'gehbe', 'kahpe', 'pezevenk', 'dalbayob', 'qancig', 'blyat', 'blyad',
  'pizda', 'mudak', 'pidor', 'pidar', 'yebat', 'zalupa', 'gandon', 'блят', 'бляд', 'хуй', 'пизд', 'ебат', 'ебан', 'пидор',
  'мудак', 'гандон'];
const NAME_BLOCK_WORDS = new Set(['shit', 'shitty', 'bullshit', 'bitch', 'bitches', 'whore', 'slut', 'sluts', 'wank',
  'wanker', 'twat', 'retard', 'retarded', 'rape', 'rapist', 'hitler', 'nazi', 'porn', 'porno', 'pussy', 'penis', 'vagina',
  'dildo', 'bastard', 'fag', 'fags', 'cock', 'dick', 'dicks', 'sex', 'sexy', 'amk', 'aq', 'sik', 'sikis', 'pic', 'suka',
  'xuy', 'ebat', 'jopa', 'gavat', 'сука', 'жопа']);
const NAME_LOOKALIKE = { '0': 'o', '1': 'i', '!': 'i', '|': 'i', '3': 'e', '4': 'a', '@': 'a', '5': 's', '$': 's', '7': 't' };
function blockedRacingName(value) {
  if (typeof value !== 'string') return false;
  const plain = value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ə/g, 'e').replace(/ı/g, 'i')
    .replace(/(\p{L})([0-9!|@$]+)(?=\p{L})/gu, (m, letter, run) => letter + Array.from(run, c => NAME_LOOKALIKE[c]).join(''));
  const tokens = plain.split(/[^\p{L}]+/u).filter(Boolean), words = tokens.slice();
  let spelled = '';
  for (const t of tokens.concat([''])) {
    if (t.length === 1) spelled += t;
    else { if (spelled.length > 2) words.push(spelled); spelled = ''; }
  }
  return words.some(w => NAME_BLOCK_WORDS.has(w) || NAME_BLOCK_ANYWHERE.some(stem => w.includes(stem)));
}
// A name from another player or an older game copy: shown only if it passes the filter.
function safeRacingName(value, fallback = 'Racer') {
  return typeof value === 'string' && value && !blockedRacingName(value) ? value : fallback;
}
function normalizeRacingName(value) {
  if (typeof value !== 'string') return '';
  const cleaned = value.normalize('NFC').replace(/\s+/gu, ' ')
    .replace(/[<>\p{Cc}\p{Cs}\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]/gu, '').replace(/ +/g, ' ').trim();
  const name = Array.from(cleaned).slice(0, 16).join('').replace(/[\u200c\u200d]+$/u, '').trimEnd();
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(name) && !blockedRacingName(name) ? name : '';
}
function getRacingName() {
  const chosen = temporaryRacingName || normalizeRacingName(store.get('racingName', ''));
  if (chosen) return chosen;
  try {
    const previous = normalizeRacingName(JSON.parse(localStorage.getItem('trackrush.player'))?.name);
    if (previous) return previous;
  } catch { /* guests and private sessions may have no saved player */ }
  return normalizeRacingName(store.get('ghostName', ''));
}
function rememberRacingName(name) {
  store.set('racingName', name);
  temporaryRacingName = store.get('racingName', '') === name ? '' : name;
  store.set('ghostName', name); // Older game copies can still open the local sharing form.
}
function setRacingName(value) {
  const name = normalizeRacingName(value);
  if (!name) return '';
  const previous = getRacingName();
  rememberRacingName(name);
  if (previous !== name) {
    store.set('pendingRacingName', true);
    if (typeof online !== 'undefined') online.racingNameChanged();
  }
  return name;
}

// Classic SDK scripts can be loaded again after a failed fetch in the same tab.
const sdkBase = 'https://www.gstatic.com/firebasejs/10.12.2/';
function loadFirebaseScript(file) {
  return new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = sdkBase + file;
    function finish(ok) {
      clearTimeout(timeout); tag.onload = tag.onerror = null; tag.remove();
      if (ok) resolve(); else reject(new Error('Firebase is unavailable'));
    }
    const timeout = setTimeout(() => finish(false), 6500);
    tag.onload = () => finish(true);
    tag.onerror = () => finish(false);
    document.head.appendChild(tag);
  });
}
let standaloneAttempt;
window.trackRushBackend = function () {
  if (navigator.onLine === false) return Promise.resolve(null);
  if (!standaloneAttempt) standaloneAttempt = (async () => {
    if (!window.firebase?.initializeApp) await loadFirebaseScript('firebase-app-compat.js');
    if (!window.firebase.firestore) await loadFirebaseScript('firebase-firestore-compat.js');
    const firebase = window.firebase, name = 'track-rush';
    const app = firebase.apps.find(a => a.name === name) || firebase.initializeApp({
      apiKey: "AIzaSyCSlP8vfPIRFkhH2_wkswmBWc68ACkjEig",
      authDomain: "track-rush-64835.firebaseapp.com",
      projectId: "track-rush-64835",
      storageBucket: "track-rush-64835.firebasestorage.app",
      messagingSenderId: "191482570395",
      appId: "1:191482570395:web:e6016398368761184a883e",
    }, name);
    return makeBackend(app.firestore());
  })().catch(() => { standaloneAttempt = null; return null; });
  return standaloneAttempt;
};

function makeBackend(fs) {
  // each browser keeps its own player id and name
  const KEY = 'trackrush.player';
  let me;
  try { me = JSON.parse(localStorage.getItem(KEY)); } catch { /* unavailable storage */ }
  if (!me || typeof me !== 'object' || Array.isArray(me)) me = {};
  const saveMe = () => { try { localStorage.setItem(KEY, JSON.stringify(me)); } catch (e) { /* no saving in private mode */ } };
  if (typeof me.id !== 'string' || !me.id) { me.id = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); saveMe(); }
  // A secret only this browser knows. The Track Rush server (api/rush.js) accepts changes to this
  // player's times, name, likes and tracks only together with it.
  const newKey = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  if (typeof me.key !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(me.key)) { me.key = newKey(); saveMe(); }

  let profileSave, savedName;
  function ensureName() {
    const displayName = () => getRacingName() || 'Racer ' + me.id.slice(-6).toUpperCase();
    const name = displayName();
    if (!profileSave || name !== savedName) {
      savedName = name;
      const previous = profileSave || Promise.resolve();
      const save = previous.catch(() => {}).then(() => fs.doc('players/' + me.id).set({ name: displayName() }, { merge: true }));
      profileSave = save;
      save.catch(() => { if (profileSave === save) profileSave = null; });
    }
    return profileSave;
  }

  const db = {
    collection(name) {
      return {
        onSnapshot(cb, onErr) {
          return fs.collection(name).onSnapshot({ includeMetadataChanges: true }, cb, onErr || (() => {}));
        },
      };
    },
    // Newest documents first (player tracks).
    async recent(name, count) {
      const snap = await fs.collection(name).orderBy('at', 'desc').limit(count).get();
      return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    },
    doc(path) {
      const ref = fs.doc(path);
      return {
        path,
        set: data => (path === 'scores/' + me.id ? ensureName() : Promise.resolve())
          .then(() => ref.set(data)),
        get: () => ref.get(),
        // One document only (your own record, or one leaderboard's top list): one read, then one per change.
        onSnapshot: (cb, onErr) => ref.onSnapshot({ includeMetadataChanges: true }, cb, onErr || (() => {})),
      };
    },
  };
  db.runTransaction = async fn => {
    await ensureName();
    return fs.runTransaction(tx => fn({
      get: ref => tx.get(fs.doc(ref.path)),
      set: (ref, data) => { tx.set(fs.doc(ref.path), data); },
    }));
  };

  const user = {
    id: async () => me.id,
    key: async () => me.key,
    // After "Delete my online data": start again as a new player.
    renew: async () => { me = { id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), key: newKey() }; saveMe(); return me.id; },
    can: async () => true,          // anyone on the Netlify site can post times
    isOwner: async () => false,
    profiles: async ids => {        // names of other players, from the players collection
      const out = {};
      await Promise.all(ids.map(async id => {
        try {
          const s = await fs.doc('players/' + id).get();
          out[id] = s.exists ? { name: normalizeRacingName(s.data().name) } : {};
        } catch (e) { out[id] = {}; }
      }));
      return out;
    },
  };

  return { db, user, room: null };
}
