'use strict';

globalThis.StudioUI = (() => {
  let identity = null, checkedAt = 0, checking = null, generation = 0, adminView = false;
  let checkingOwner = null, ownerTuned = false;
  let destination = { slot: 'editor' }, requestingAccess = false, origin = { screen:'menu' }, identityRevision = 0;
  let tracks = [], galleryState = 'idle', nextCursor = null, listRequest = null;
  const status = message => { $('studioStatus').textContent = message; };
  const base = 'api/ranked/v1/';
  const builderRole = role => role === 'tester' || role === 'admin';
  const allowed = () => navigator.onLine !== false && builderRole(identity?.role) && Date.now() - checkedAt < 60000;
  const isOwner = () => ownerTuned && allowed() && identity.role === 'admin';
  const canManage = track => allowed() && (identity.role === 'admin' || identity.id === track.uid);
  // The Track Editor is free for everyone now; only the owner's admin view is private.
  const privateView = () => G.screen === 'studio' && adminView;
  async function request(path, method = 'GET', body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9500);
    try {
      const response = await fetch(base + path, { method, credentials:'same-origin', cache:'no-store', signal:controller.signal,
        ...(body !== undefined ? { headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) } : {}) });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) {
        const error = new Error(data?.message || 'The track service is unavailable. Check your connection and try again.');
        error.status = response.status; throw error;
      }
      return data;
    } catch (error) {
      if (error.status) throw error;
      throw new Error('Could not reach the track service. Check your connection and try again.');
    } finally { clearTimeout(timer); }
  }
  function clearSecrets() {
    $('studioCredential').value = ''; $('studioToken').value = ''; $('studioTokenBox').hidden = true;
  }
  function setIdentity(me) {
    const hadOwner = ownerTuned, wasFreshOwner = isOwner();
    identityRevision++;
    identity = me; checkedAt = Date.now();
    ownerTuned = setOwnerCarTuning(me?.role === 'admin' ? me.ownerCarTuning : null);
    if (hadOwner !== ownerTuned || wasFreshOwner !== isOwner()) ownerCarAccessChanged();
  }
  function lock(message) {
    setIdentity(null);
    if (!privateView()) return;
    clearSecrets(); G.mode = 'campaign'; G.challenge = null;
    destination = {slot:'editor'}; adminView = false; showScreen('studio'); accessPanel(false); status(message);
    $('studioTitle').focus();
  }
  function verify() {
    if (checking) return checking;
    const revision = identityRevision;
    checking = (async () => {
      try {
        let me;
        try { me = await request('studio/me'); }
        catch (e) {
          if (e.status !== 401) throw e;
          const name = getRacingName();
          await request('session','POST',name ? {name} : {});
          me = await request('studio/me');
        }
        if (revision !== identityRevision || navigator.onLine === false) {
          if (identity && navigator.onLine !== false) return identity;
          throw Error('Reconnect to verify access.');
        }
        if (!me.id || !['player','tester','admin'].includes(me.role)) throw Error('The track service returned an invalid profile.');
        if (privateView() && (!builderRole(me.role) || (identity && identity.id !== me.id))) {
          lock('Builder access has ended.'); setIdentity(me); accessPanel(false);
        } else {
          setIdentity(me);
          if (G.screen === 'studio' && adminView && me.role !== 'admin') { adminView = false; clearSecrets(); enterEditor(); }
        }
        return me;
      } catch (e) { if (revision === identityRevision) lock(e.message); throw e; }
    })().finally(() => { checking = null; });
    return checking;
  }
  // The Garage can discover an existing owner without creating a Ranked account for a visitor.
  function refreshOwnerAccess() {
    if (ownerTuned && !isOwner()) setIdentity(null);
    if (checking) return checking.catch(() => {});
    if (checkingOwner) return checkingOwner;
    if (navigator.onLine === false) return Promise.resolve();
    const revision = identityRevision;
    checkingOwner = request('studio/me').then(me => {
      if (checking || revision !== identityRevision || navigator.onLine === false) return;
      if (!me.id || !['player','tester','admin'].includes(me.role)) throw Error('Invalid driver profile.');
      setIdentity(me);
    }).catch(() => { if (!checking && revision === identityRevision) lock('Reconnect to verify access.'); })
      .finally(() => { checkingOwner = null; });
    return checkingOwner;
  }
  function observeSession(id) {
    if (id && identity && id !== identity.id) lock('The active driver has changed.');
  }
  function accessPanel(isAdmin) {
    $('studioTitle').textContent = isAdmin ? 'BUILDER ACCESS' : 'TRACK STUDIO';
    $('studioIntro').textContent = isAdmin ? 'Invite builders and manage who can publish tracks.' : 'Owner sign-in. Everyone can build tracks in the Track Editor without signing in.';
    $('studioAccessForm').hidden = isAdmin || !identity;
    $('studioAdmin').hidden = !isAdmin;
    $('studioRetry').hidden = !!identity;
    $('studioBrowse').hidden = isAdmin;
  }
  async function enter(slot = 'editor', template = null) {
    const seq = ++generation;
    if (G.screen !== 'studio') origin = {screen:G.screen,overlay:G.overlay};
    destination = {slot,template}; adminView = false;
    clearSecrets(); showScreen('studio'); accessPanel(false); $('studioAccessForm').hidden = true; $('studioRetry').hidden = true;
    status('Checking builder access…'); $('studioTitle').focus({preventScroll:true});
    try {
      const me = await verify();
      if (seq !== generation || G.screen !== 'studio') return;
      if (builderRole(me.role)) { openDraft(slot,template); return; }
      accessPanel(false); status(''); $('studioCredential').focus({preventScroll:true});
    } catch (e) {
      if (seq === generation && G.screen === 'studio') { accessPanel(false); status(e.message); }
    }
  }
  function back() {
    ++generation; clearSecrets();
    if (adminView && allowed() && G.editor) { adminView = false; enterEditor(); $('studioManage').focus(); return; }
    adminView = false;
    if (origin.screen === 'tracks') { showScreen('tracks'); $('tracks').querySelector('.back')?.focus(); }
    else if (origin.screen === 'modes' || origin.overlay === 'ghostHub') {
      showScreen('modes');
      if (origin.overlay === 'ghostHub') openGhostHub(); else $('modesTitle').focus();
    } else { showScreen('menu'); $('menu').querySelector('[data-act="editor"]')?.focus(); }
  }
  function managementList(id, items, kind) {
    const list = $(id); list.replaceChildren();
    if (!items.length) { const item = document.createElement('li'); item.textContent = kind === 'invite' ? 'No pending invites.' : 'No builders.'; list.append(item); }
    for (const item of items) {
      const row = document.createElement('li'), text = document.createElement('span');
      text.textContent = kind === 'invite' ? 'Expires ' + new Date(item.expiresAt).toLocaleString() : (item.name || 'Builder') + ' · ' + item.role;
      row.append(text);
      if (kind === 'invite' || item.role === 'tester') {
        const button = document.createElement('button'); button.className = 'tlb'; button.type = 'button';
        button.textContent = kind === 'invite' ? 'Cancel invite' : 'Revoke access';
        button.onclick = async () => {
          if (!adminView || !allowed() || identity?.role !== 'admin') return;
          if (!confirm(kind === 'invite' ? 'Cancel this unused invite?' : 'Revoke builder access for ' + (item.name || 'this tester') + '?')) return;
          button.disabled = true;
          try {
            await protectedRequest('studio/' + (kind === 'invite' ? 'invites/' : 'members/') + encodeURIComponent(item.id),'DELETE');
            if (adminView && G.screen === 'studio') { clearSecrets(); await refreshAdmin(); status(kind === 'invite' ? 'Invite canceled.' : 'Builder access revoked.'); }
          } catch (e) { status(e.message); button.disabled = false; }
        };
        row.append(button);
      }
      list.append(row);
    }
  }
  async function protectedRequest(path,method,body) {
    if (!allowed()) throw Error('Verify builder access again.');
    try { return await request(path,method,body); }
    catch (e) { if (e.status === 401 || e.status === 403) await verify().catch(() => {}); throw e; }
  }
  async function refreshAdmin() {
    const data = await protectedRequest('studio/access');
    if (G.screen !== 'studio' || !adminView || identity?.role !== 'admin') return;
    managementList('studioMembers',data.members,'member'); managementList('studioInvites',data.invites,'invite');
  }
  async function manage() {
    if (!editingDraft() || identity?.role !== 'admin') return;
    ++generation; adminView = true; clearSecrets(); showScreen('studio'); accessPanel(true); $('studioTitle').focus();
    $('studioInvites').replaceChildren(); $('studioMembers').replaceChildren(); status('Loading access list…');
    try { await refreshAdmin(); if (adminView) status(''); } catch (e) { status(e.message); }
  }
  $('studioMethod').addEventListener('change', () => {
    const claim = $('studioMethod').value === 'claim';
    $('studioCredentialLabel').textContent = claim ? 'Private owner setup key' : 'Private invite code';
    $('studioAccessAction').textContent = claim ? 'CLAIM OWNER ACCESS' : 'REDEEM INVITE';
    $('studioCredential').value = ''; status('');
  });
  $('studioAccessForm').addEventListener('submit', async e => {
    e.preventDefault(); if (G.screen !== 'studio' || adminView || requestingAccess || !identity) return;
    const secret = $('studioCredential').value.trim(), claim = $('studioMethod').value === 'claim', seq = generation;
    if (!secret) return;
    $('studioCredential').value = ''; requestingAccess = true; status('Verifying access…');
    try {
      const me = await request('studio/' + (claim ? 'claim' : 'redeem'),'POST',claim ? {key:secret} : {token:secret});
      if (!me.id || !builderRole(me.role)) throw Error('Builder access was not granted.');
      setIdentity(me);
      if (G.screen === 'studio' && generation === seq) openDraft(destination.slot,destination.template);
    } catch (error) { if (G.screen === 'studio' && generation === seq) { status(error.message); $('studioCredential').focus(); } }
    finally { requestingAccess = false; }
  });
  $('studioRetry').onclick = () => enter(destination.slot,destination.template);
  $('studioInvite').onclick = async () => {
    if (!adminView || !allowed() || identity?.role !== 'admin') return;
    const button = $('studioInvite'), seq = generation;
    button.disabled = true; status('Creating a single-use invite…');
    try {
      const data = await protectedRequest('studio/invites','POST',{});
      if (G.screen !== 'studio' || !adminView || generation !== seq) return;
      $('studioToken').value = data.token; $('studioTokenBox').hidden = false; $('studioToken').focus(); $('studioToken').select();
      await refreshAdmin(); status('Share this code privately with one tester.');
    } catch (e) { status(e.message); }
    finally { button.disabled = false; }
  };
  $('studioCopy').onclick = async () => {
    const input = $('studioToken');
    if (!adminView || !allowed() || !input.value) return;
    try { await navigator.clipboard.writeText(input.value); status('Invite copied.'); }
    catch { input.focus(); input.select(); status('Copy the selected invite code.'); }
  };
  function redrawGallery() {
    if (G.screen === 'tracks' && tabWorld === 'community') online.renderGallery($('trackCards'));
    if (G.screen === 'modes') refreshModes();
  }
  function browse(more = false) {
    if (listRequest || (more && !nextCursor)) return listRequest;
    galleryState = 'loading'; redrawGallery();
    listRequest = request('studio/tracks' + (more ? '?cursor=' + encodeURIComponent(nextCursor) : ''))
      .then(data => { tracks = [...new Map((more ? tracks : []).concat(data.tracks).map(t => [t.id,t])).values()]; nextCursor = data.nextCursor || null; galleryState = 'live'; })
      .catch(() => { galleryState = tracks.length ? 'cached' : 'error'; })
      .finally(() => { listRequest = null; redrawGallery(); });
    // Gallery reads are public. An existing builder session enables management controls.
    if (!more) refreshOwnerAccess().then(redrawGallery);
    return listRequest;
  }
  async function savePublication(proof,name,publication) {
    const {draft,...ghost} = proof;
    const body = {name,code:ghost.code,world:ghost.world,ghost};
    const data = publication ? await protectedRequest('studio/tracks/' + encodeURIComponent(publication.id),'PATCH',{revision:publication.revision,...body})
      : await protectedRequest('studio/tracks','POST',body);
    tracks = [data.track,...tracks.filter(t => t.id !== data.track.id)]; redrawGallery(); return data.track;
  }
  async function removeTrack(track) {
    if (!canManage(track) || !confirm('Remove “' + track.name + '” from Community Tracks?')) return;
    try {
      await protectedRequest('studio/tracks/' + encodeURIComponent(track.id),'DELETE',{revision:track.revision});
      tracks = tracks.filter(t => t.id !== track.id); redrawGallery(); toast('Track removed.');
    } catch (e) { toast(e.message,true); browse(); }
  }
  $('communityRaceForm').addEventListener('submit', e => {
    e.preventDefault();
    if (G.screen !== 'tracks' || tabWorld !== 'community' || G.overlay) return;
    const code = $('communityCode').value.trim().replace(/\s+/g,' '), tokens = code.split(' ');
    const error = $('communityCodeStatus'), world = $('communityWorld').value;
    if (!THEMES[world] || !code || tokens.length > 1024 || tokens[0] !== 'S' || tokens.some(t => !TOKENS.has(t))) { error.textContent = 'Use a track code starting with S, up to 1,024 pieces.'; return; }
    const track = buildTrack(tokens);
    if (track.errors.length || !track.hasFinish) { error.textContent = track.errors[0] || 'A race code needs a Finish piece.'; return; }
    error.textContent = ''; $('communityImport').open = false;
    startRace({id:'code-' + hashStr(code),name:'Shared course',code,world,custom:true},'import');
  });
  function recheck() {
    if (document.hidden || navigator.onLine === false) return;
    if (privateView()) verify().catch(() => {});
    else if (G.screen === 'garage' || ownerCarSelected || identity?.role === 'admin') refreshOwnerAccess();
  }
  window.addEventListener('focus',recheck); document.addEventListener('visibilitychange',recheck);
  window.addEventListener('online',recheck);
  window.addEventListener('offline',() => { if (privateView()) lock('Reconnect to verify builder access.'); else setIdentity(null); });
  setInterval(() => { if (privateView() || identity?.role === 'admin' || ownerCarSelected) recheck(); },20000);
  if (ownerCarSelected) refreshOwnerAccess();
  // There is no owner button in the menus. The owner opens the game once at …/#owner to sign in;
  // after that the owner role stays with this browser's driver and the Garage finds it by itself.
  function checkOwnerAddress() {
    if (window.location.hash !== '#owner') return;
    history.replaceState(null, '', location.pathname + location.search);
    enter();
  }
  window.addEventListener('hashchange', checkOwnerAddress);
  checkOwnerAddress();
  return {allowed,isOwner,refreshOwnerAccess,observeSession,role:() => allowed() ? identity.role : 'player',enter,manage,back,clearSecrets,browse,canManage,savePublication,removeTrack,
    tracks:() => tracks, state:() => galleryState, hasMore:() => !!nextCursor,
    ghost:id => request('studio/tracks/' + encodeURIComponent(id) + '/ghost'),
    edit:track => { if (canManage(track)) enter('editor.published.' + track.id + '.' + track.revision,track); }};
})();
