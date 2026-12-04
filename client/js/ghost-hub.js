'use strict';

const ghostHub = {
  page: 'home', back: null, preview: null, finished: null, generation: 0, invite: '', token: '',
};
function setGhostPage(page, title) {
  ghostHub.page = page;
  ghostHub.generation++;
  for (const [key, id] of [['home','ghostHome'], ['preview','ghostPreview'], ['export','ghostExport']]) {
    $(id).classList.toggle('hidden', key !== page);
  }
  $('ghostTitle').textContent = title;
  $('ghostStatus').textContent = '';
  showOverlay('ghostHub');
}
function openGhostHub() {
  ghostHub.back = null;
  ghostHub.preview = null;
  $('ghostImport').value = '';
  setGhostPage('home', 'Open a challenge');
}
function closeGhostHub() {
  ghostHub.generation++;
  if (ghostHub.page === 'preview') { setGhostPage('home', 'Open a challenge'); return; }
  if (ghostHub.back) showOverlay(ghostHub.back);
  else hideOverlay();
}
function captureShareableRun(def, result) {
  const canShare = !def.practice && validCarLook(result.car);
  const button = $('ghostShareBtn');
  button.classList.toggle('hidden', !canShare);
  button.firstElementChild.textContent = G.mode === 'challenge' ? 'SEND MY RUN BACK' : 'BEAT MY TIME';
  if (!canShare) { ghostHub.finished = null; return; }
  const cond = G.challenge?.cond || G.world.cond || raceCond(def, G.mode);
  const track = { id: def.recordId || def.id, name: def.name, world: def.world, code: def.code, medals: def.medals || null };
  const { drive, ...run } = result;   // a shared ghost needs the recorded positions, not the controls
  ghostHub.finished = { v: 1, track, name: '', run: { ...run, every: GHOST_EVERY }, cond: { ...cond } };
  ghostHub.invite = ''; ghostHub.token = '';
}
// A local file, loopback server, or embedded platform cannot supply a public game URL.
function shareBaseURL() {
  const url = new URL(window.location.href);
  if (!['http:', 'https:'].includes(url.protocol) || window.self !== window.top ||
      /^(localhost|127(?:\.\d+){3}|\[::1\]|0\.0\.0\.0|10(?:\.\d+){3}|192\.168(?:\.\d+){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d+){2})$/i.test(url.hostname)) return '';
  url.search = ''; url.hash = '';
  return url.href;
}
function shareFinishedRun() {
  const spec = ghostHub.finished;
  if (!spec || G.race.state !== 'finished') return;
  ghostHub.back = G.mode === 'party' ? 'board' : 'finish';
  const knownName = getRacingName();
  if (spec.name !== knownName) {
    ghostHub.invite = '';
    ghostHub.token = '';
  }
  $('ghostDriver').value = knownName || 'Racer';
  $('ghostRunInfo').textContent = spec.track.name + ' · ' + fmt(spec.run.steps * DT) + ' · ' + recordedClass(spec.run).name;
  $('ghostMake').disabled = false;
  setGhostPage('export', G.mode === 'challenge' ? 'Send my run back' : 'Beat my time');
  showGhostInvite();
  if (knownName) return makeGhostInvite();
  $('ghostDriver').focus();
}
function showGhostInvite() {
  const output = $('ghostOutput');
  const value = ghostHub.invite;
  output.value = value;
  $('ghostOutputWrap').classList.toggle('hidden', !value);
  $('ghostMake').classList.toggle('hidden', !!value);
  if (!value) return;
  const isLink = /^https?:/.test(value);
  $('ghostPortable').classList.toggle('hidden', !isLink);
  $('ghostOutputLabel').textContent = isLink ? 'Challenge link' : 'Challenge code';
  $('ghostCopy').firstElementChild.textContent = isLink ? 'COPY LINK' : 'COPY CODE';
  $('ghostStatus').textContent = isLink ? 'Anyone with this link can race this run.' :
    'Your friend can paste this in All Races → Open a friend’s ghost on their copy of Track Rush 0.9.';
}
function clearOutgoingInvite() {
  ghostHub.generation++; ghostHub.invite = ''; ghostHub.token = '';
  if (ghostHub.finished) ghostHub.finished.name = '';
  $('ghostMake').disabled = false; $('ghostStatus').textContent = ''; showGhostInvite();
}
$('ghostDriver').addEventListener('input', clearOutgoingInvite);
window.addEventListener('storage', event => {
  if (event.key !== 'trackrush3.racingName' || G.overlay !== 'ghostHub' || ghostHub.page !== 'export') return;
  const field = $('ghostDriver'), currentName = getRacingName();
  // Keep text the driver is editing. Only refresh a previously generated invite or its untouched prompt.
  if (!currentName || field.value === currentName || field.value !== (ghostHub.finished?.name || 'Racer')) return;
  field.value = currentName;
  clearOutgoingInvite();
});
// Safari needs the clipboard write to start inside the button gesture. A promised
// item lets us compress the replay and confirm its short URL after that gesture.
async function writeGhostClipboard(ready, preparing) {
  const clipboard = navigator.clipboard;
  if (!clipboard) throw new Error('Clipboard unavailable');
  if (ready) return clipboard.writeText(ready);
  if (typeof clipboard.write === 'function' && typeof ClipboardItem === 'function') {
    const blob = preparing.then(text => new Blob([text], { type: 'text/plain' }));
    // Some browsers reject the write before asking for the promised MIME data.
    blob.catch(() => {});
    return clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
  }
  return clipboard.writeText(await preparing);
}
async function prepareGhostInvite(spec, current) {
  const token = await GhostLink.encode(spec);
  if (!current()) throw new Error('Sharing canceled');
  const base = shareBaseURL();
  ghostHub.token = token;
  ghostHub.invite = base ? base + '#ghost=' + token : token;
  showGhostInvite();
  if (base && ghostHub.invite.length > 2000 && navigator.onLine !== false) {
    $('ghostStatus').textContent = 'Preparing a short link… You can also use the portable code.';
    // The embedded replay remains usable if storage is unavailable.
    let ref;
    try { ref = await online.snapshotChallenge(token); } catch { /* retain the embedded replay */ }
    if (!current()) throw new Error('Sharing canceled');
    if (ref) ghostHub.invite = base + '#ghost=' + encodeURIComponent(ref.uid) + '/' + encodeURIComponent(ref.id);
    showGhostInvite();
  }
  return ghostHub.invite;
}
function ghostCopyResult(copied) {
  if (copied) {
    $('ghostStatus').textContent = (/^https?:/.test(ghostHub.invite) ? 'Link copied.' : 'Code copied.') + ' Send it to your friend.';
  } else {
    const field = $('ghostOutput');
    field.focus(); field.select();
    $('ghostStatus').textContent = 'Use the Copy button or your device’s Copy command on the selected challenge.';
  }
}
async function makeGhostInvite() {
  const spec = ghostHub.finished;
  if (G.overlay !== 'ghostHub' || ghostHub.page !== 'export' || !spec || $('ghostMake').disabled) return;
  const field = $('ghostDriver'), name = normalizeRacingName(field.value);
  if (!name) {
    $('ghostStatus').textContent = blockedRacingName(field.value) ? 'That name is not allowed. Please choose another one.' : 'Enter at least one visible character.';
    field.focus();
    return;
  }
  if (name !== getRacingName()) setRacingName(name);
  field.value = name;
  const ready = name === spec.name ? ghostHub.invite : '';
  spec.name = name;
  const version = ++ghostHub.generation;
  const current = () => version === ghostHub.generation && G.overlay === 'ghostHub' && ghostHub.finished === spec;
  $('ghostMake').disabled = true;
  $('ghostStatus').textContent = ready ? 'Copying…' : 'Preparing your ghost…';
  try {
    const preparing = ready ? Promise.resolve(ready) : prepareGhostInvite(spec, current);
    const writing = writeGhostClipboard(ready, preparing).then(() => true, () => false);
    const [, copied] = await Promise.all([preparing, writing]);
    if (current()) ghostCopyResult(copied);
  } catch (err) {
    if (current()) $('ghostStatus').textContent = err.message || 'This ghost could not be prepared.';
  } finally {
    if (current()) $('ghostMake').disabled = false;
  }
}
function usePortableGhostCode() {
  if (!ghostHub.token) return;
  ghostHub.generation++;
  ghostHub.invite = ghostHub.token;
  showGhostInvite();
  $('ghostCopy').focus();
}
async function copyGhostInvite() {
  if (!ghostHub.invite) return;
  const version = ++ghostHub.generation;
  const copied = await writeGhostClipboard(ghostHub.invite).then(() => true, () => false);
  if (version === ghostHub.generation && G.overlay === 'ghostHub') ghostCopyResult(copied);
}
function challengeReference(input) {
  if (typeof input !== 'string' || input.length > 250000) throw new Error('This challenge is too large.');
  let ref = input.trim();
  if (/^https?:\/\//i.test(ref)) ref = new URL(ref).hash;
  if (ref.startsWith('#ghost=')) ref = ref.slice(7);
  if (!ref) throw new Error('Paste a challenge link or a TRG1 code.');
  return ref;
}
async function openGhostInput(input) {
  if (G.overlay !== 'ghostHub') {
    if (G.screen === 'race' && G.mode === 'party') { toast('Open the challenge after your party race.', true); return; }
    if (G.screen === 'race' && G.race.state !== 'finished') pause();
    const back = G.overlay || (G.screen === 'race' && G.race.state === 'finished' ? 'finish' : null);
    openGhostHub();
    ghostHub.back = back;
  }
  setGhostPage('home', 'Open a challenge');
  $('ghostImport').value = input;
  const version = ghostHub.generation;
  $('ghostStatus').textContent = 'Opening the challenge…';
  try {
    let token = challengeReference(input);
    if (!token.startsWith('TRG1')) {
      const ref = /^([A-Za-z0-9_-]{1,128})\/(link-[a-f0-9]{32})$/.exec(token);
      if (!ref) throw new Error('Use a Track Rush 0.9 challenge link or a TRG1 code.');
      token = await online.fetchChallenge(ref[1], ref[2]);
    }
    const spec = await GhostLink.decode(token);
    if (version !== ghostHub.generation || G.overlay !== 'ghostHub') return;
    spec.name = safeRacingName(spec.name, 'A racer');   // the sender's name comes from someone else
    ghostHub.preview = spec;
    setGhostPage('preview', spec.track.name);
    $('ghostChallenger').textContent = 'Beat ' + spec.name + '’s time';
    $('ghostTargetTime').textContent = fmt(spec.run.steps * DT);
    $('ghostDetails').textContent = [THEMES[spec.track.world].name, CAR_STYLES[spec.run.car[0]] + ' · ' + recordedClass(spec.run).name, spec.cond.time + ' · ' + spec.cond.weather].join('  /  ');
    const versionUsed = spec.run.handlingVersion ?? 1;
    if (!sameHandling(versionUsed, HANDLING_VERSION, spec.run.car[0])) $('ghostStatus').textContent = versionUsed < HANDLING_VERSION
      ? 'Recorded with earlier car handling.' : 'Recorded with newer car handling.';
    $('ghostGo').focus();
  } catch (err) {
    if (version === ghostHub.generation) $('ghostStatus').textContent = err.message || 'This challenge could not be opened.';
  }
}
function acceptGhost() {
  const spec = ghostHub.preview;
  if (!spec || ghostHub.page !== 'preview') return;
  ghostHub.generation++;
  beginGhostChallenge(spec);
}
function checkGhostAddress() {
  const ref = window.location.hash;
  if (ref && ref.startsWith('#ghost=')) openGhostInput(ref);
}
window.addEventListener('hashchange', checkGhostAddress);
checkGhostAddress();
