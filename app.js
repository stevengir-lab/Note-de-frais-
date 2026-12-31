
{
const $ = id => document.getElementById(id);
const MOIS = NoteDeFrais.MOIS;
const LABEL = {parking:'Parking', carburant:'Carburant', restaurant:'Restaurant', panier:'Panier repas'};
const PANIER = 8.65;
const eur = n => (Math.round((+n || 0) * 100) / 100).toLocaleString('fr-FR', {minimumFractionDigits:2, maximumFractionDigits:2}) + ' €';
const pnum = s => { if (s === '' || s == null) return null; const v = parseFloat(String(s).replace(/\s/g,'').replace(',', '.')); return isNaN(v) ? null : Math.round(v * 100) / 100; };
const fmt = v => v == null ? '' : String(v).replace('.', ',');
const pad = n => String(n).padStart(2, '0');
const localIso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => localIso(new Date());

// ---------- stockage local (IndexedDB) ----------
const idb = new Promise((ok, ko) => {
  const r = indexedDB.open('notes-de-frais', 1);
  r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('depenses', {keyPath: 'id'}); d.createObjectStore('photos'); d.createObjectStore('reglages'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
});
async function tx(store, mode, fn) {
  const d = await idb;
  return new Promise((ok, ko) => {
    const t = d.transaction(store, mode), st = t.objectStore(store); let res;
    const q = fn(st); if (q) q.onsuccess = () => { res = q.result; };
    t.oncomplete = () => ok(res); t.onerror = () => ko(t.error); t.onabort = () => ko(t.error);
  });
}
const store = {
  all: () => tx('depenses', 'readonly', s => s.getAll()),
  put: e => tx('depenses', 'readwrite', s => s.put(e)),
  del: id => tx('depenses', 'readwrite', s => s.delete(id)),
  photo: id => tx('photos', 'readonly', s => s.get(id)),
  putPhoto: (id, blob) => tx('photos', 'readwrite', s => s.put(blob, id)),
  delPhoto: id => tx('photos', 'readwrite', s => s.delete(id)),
  getSet: () => tx('reglages', 'readonly', s => s.get('main')),
  putSet: v => tx('reglages', 'readwrite', s => s.put(v, 'main')),
};
const urls = new Map();
async function photoUrl(id) {
  if (!urls.has(id)) { const b = await store.photo(id).catch(() => null); urls.set(id, b ? URL.createObjectURL(b) : ''); }
  return urls.get(id);
}
const isPdf = e => e?.mime === 'application/pdf';
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
let all = [], loaded = false;
let cur = (() => { const d = new Date(); return {y: d.getFullYear(), m: d.getMonth() + 1}; })();
let settings = {prenom: '', societe: '', agence: '', nom: '', matricule: '', mail1: '', mail2: '', apiKey: ''};
let edit = null;        // dépense en cours d'édition (copie)
let pendingPhoto = null; // photo (Blob) du ticket en cours
let ocrCtl = null;

const msg = (t, keep) => { $('msg').innerHTML = ''; if (t) { const d = document.createElement('div'); d.className = 'warn'; d.textContent = t; $('msg').append(d); if (!keep) setTimeout(() => d.remove(), 6000); } };
const monthKey = () => cur.y + '-' + pad(cur.m);
const inMonth = () => all.filter(e => (e.date || '').startsWith(monthKey())).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
const ttcOf = e => e.type === 'panier' ? NoteDeFrais.montantPanier(e) : (+e.ttc || 0);
const forfait = () => { const f = pnum(settings.forfait); return f != null && f > 0 ? f : PANIER; };
function forfNote() {
  if ($('ftype').value !== 'panier') return;
  const f = forfait(), t = pnum($('fttc').value);
  const ret = NoteDeFrais.montantPanier({ttc: t, forfait: f});
  $('fforfait').textContent = 'Forfait panier repas : ' + eur(f) + ', sans TVA. Si le ticket coûte moins, c\'est son montant qui compte. Montant retenu dans l\'Excel : ' + eur(ret) + '.';
}

function render() {
  NoteDeFrais.societeInterne = settings.societe;
  $('forfVal').textContent = eur(forfait());
  $('mname').textContent = MOIS[cur.m - 1] + ' ' + cur.y;
  const list = inMonth();
  let v = 0, inv = 0;
  for (const e of list) e.type === 'restaurant' ? inv += ttcOf(e) : v += ttcOf(e);
  $('fV').textContent = eur(v); $('fI').textContent = eur(inv); $('fT').textContent = eur(v + inv);
  $('count').textContent = loaded ? (list.length ? list.length + (list.length > 1 ? ' tickets' : ' ticket') : 'Aucun ticket ce mois-ci') : 'Chargement…';
  renderApercu(list);
  const ul = $('list'); ul.innerHTML = '';
  if (loaded && !list.length) { const li = document.createElement('li'); li.className = 'empty'; li.textContent = 'Prenez votre premier ticket en photo : le montant et la TVA sont lus pour vous.'; ul.append(li); }
  for (const e of list) {
    const li = document.createElement('li'); li.className = 'item'; li.tabIndex = 0;
    let th;
    if (e.photoId && isPdf(e)) { th = document.createElement('div'); th.textContent = 'PDF'; th.classList.add('pdf'); }
    else if (e.photoId) { th = document.createElement('img'); th.alt = ''; photoUrl(e.photoId).then(u => { if (u) th.src = u; }); }
    else { th = document.createElement('div'); th.textContent = 'sans photo'; }
    th.className = 'thumb';
    const mid = document.createElement('div');
    const lib = document.createElement('div'); lib.className = 'lib'; lib.textContent = e.lieu || '(sans lieu)';
    if (e.type === 'restaurant' && !NoteDeFrais.invites(e).length) { const t = document.createElement('span'); t.className = 'todo'; t.textContent = ' · invités à ajouter'; lib.append(t); }
    const sub = document.createElement('div'); sub.className = 'sub';
    const tag = document.createElement('span');
    const interne = e.type === 'restaurant' && !NoteDeFrais.avecClient(e);
    tag.className = 'tag ' + (interne ? 'interne' : e.type);
    tag.textContent = e.type === 'restaurant' ? (interne ? 'Repas interne' : 'Invitation client') : (LABEL[e.type] || e.type);
    const [y, m, d] = e.date.split('-');
    sub.append(tag, d + '/' + m + (e.type === 'restaurant' ? ' · ' + NoteDeFrais.invites(e).map(g => g.nom).join(', ') : ''));
    mid.append(lib, sub);
    const amt = document.createElement('div'); amt.className = 'amt';
    amt.textContent = eur(ttcOf(e));
    if (e.type !== 'panier' && e.tva != null) { const s = document.createElement('div'); s.className = 'sub'; s.textContent = 'TVA ' + eur(e.tva); amt.append(s); }
    li.append(th, mid, amt);
    li.onclick = () => openForm(e);
    li.onkeydown = ev => { if (ev.key === 'Enter') openForm(e); };
    ul.append(li);
  }
}

// ---------- aperçu ----------
const esc = x => String(x).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const n2 = v => v == null ? '' : (+v).toLocaleString('fr-FR', {minimumFractionDigits: 2, maximumFractionDigits: 2});
function renderApercu(list) {
  $('apercu').hidden = !list.length;
  if (!list.length) return;
  const tot = {H: 0, I: 0, J: 0, K: 0, L: 0, M: 0};
  const rows = list.map(e => {
    const m = NoteDeFrais.montants(e);
    for (const k in tot) tot[k] += +m[k] || 0;
    const [y, mo, d] = e.date.split('-');
    return '<tr><td>' + d + '/' + mo + '</td><td class="l">' + esc(NoteDeFrais.libelle(e)) + '</td>' +
      'HIJKLM'.split('').map(k => '<td class="n">' + n2(m[k]) + '</td>').join('') + '</tr>';
  }).join('');
  const r = v => Math.round(v * 100) / 100;
  const total = r(tot.H + tot.J + tot.L);
  $('aptab').innerHTML =
    '<thead><tr><th rowspan="2">Date</th><th rowspan="2">Libellé</th><th colspan="2">Voyages & déplacements (2)</th><th colspan="2">Invitations clients (4)</th><th colspan="2">Réunions internes (5)</th></tr>' +
    '<tr><th>TTC</th><th>TVA</th><th>TTC</th><th>TVA</th><th>TTC</th><th>TVA</th></tr></thead><tbody>' + rows +
    '<tr class="tot"><td></td><td>Totaux</td>' + 'HIJKLM'.split('').map(k => '<td class="n">' + n2(r(tot[k])) + '</td>').join('') + '</tr>' +
    '<tr class="rep"><td></td><td colspan="5" style="text-align:end">Reports : (5) + (2) + (4)</td><td colspan="2" class="n">' + n2(r(tot.L)) + ' + ' + n2(r(tot.H)) + ' + ' + n2(r(tot.J)) + '</td></tr>' +
    '<tr class="rep"><td></td><td colspan="5" style="text-align:end"><b>Total à rembourser</b></td><td colspan="2" class="n"><b>' + eur(total) + '</b></td></tr></tbody>';
  $('apsum').textContent = '· ' + list.length + ' lignes · ' + eur(total);
}

// ---------- formulaire ----------
function syncType() {
  const t = $('ftype').value;
  $('famounts').hidden = false;
  for (const id of ['ftva', 'fht']) $(id).closest('label').hidden = t === 'panier';
  $('fforfait').hidden = t !== 'panier';
  forfNote();
  $('finv').hidden = t !== 'restaurant';
  if (t === 'restaurant' && !$('glist').children.length) addGuest({client: true});
  colNote();
}
// ---------- invités ----------
let lastSoc = '';
function addGuest(g) {
  const d = document.createElement('div'); d.className = 'guest';
  const nom = document.createElement('input'); nom.className = 'nom'; nom.placeholder = 'Prénom, nom'; nom.value = g.nom || ''; nom.setAttribute('aria-label', 'Invité');
  const qui = document.createElement('select'); qui.className = 'qui'; qui.setAttribute('aria-label', 'Client ou collègue');
  qui.innerHTML = '<option value="client">Client</option><option value="interne"></option>';
  qui.options[1].textContent = settings.societe ? 'Collègue ' + settings.societe : 'Collègue';
  qui.value = g.client === false ? 'interne' : 'client';
  const x = document.createElement('button'); x.type = 'button'; x.className = 'x'; x.textContent = '✕'; x.setAttribute('aria-label', 'Retirer cet invité');
  const soc = document.createElement('input'); soc.className = 'soc'; soc.placeholder = 'Société du client'; soc.value = g.societe || (g.client === false ? '' : lastSoc); soc.setAttribute('aria-label', 'Société');
  const sync = () => { soc.hidden = qui.value !== 'client'; colNote(); };
  qui.onchange = sync; soc.oninput = () => { lastSoc = soc.value; };
  x.onclick = () => { d.remove(); colNote(); };
  d.append(nom, qui, x, soc); $('glist').append(d); sync();
  return nom;
}
function setGuests(list) { $('glist').innerHTML = ''; lastSoc = ''; for (const g of list) addGuest(g); }
function getGuests() {
  return [...$('glist').children].map(d => ({nom: d.querySelector('.nom').value.trim(), client: d.querySelector('.qui').value === 'client',
    societe: d.querySelector('.qui').value === 'client' ? d.querySelector('.soc').value.trim() : ''})).filter(g => g.nom);
}
function colNote() {
  const g = getGuests();
  $('fcol').textContent = !g.length || g.some(x => x.client) ? 'Colonne : Invitations clients' : 'Colonne : Réunions internes';
}
$('gadd').onclick = () => addGuest({client: true}).focus();
$('glist').addEventListener('input', colNote);
function recalc(from) {
  const ttc = pnum($('fttc').value), tva = pnum($('ftva').value), ht = pnum($('fht').value);
  if (from !== 'ht' && ttc != null && tva != null) $('fht').value = fmt(Math.round((ttc - tva) * 100) / 100);
  else if (from === 'ht' && ttc != null && ht != null) $('ftva').value = fmt(Math.round((ttc - ht) * 100) / 100);
}
function fillForm(e) {
  $('ftype').value = e.type || 'parking';
  $('fdate').value = e.date || today();
  $('flieu').value = e.lieu || '';
  $('fttc').value = fmt(e.ttc); $('ftva').value = fmt(e.tva); $('fht').value = fmt(e.ht);
  setGuests(NoteDeFrais.invites(e));
  syncType();
}
function openForm(e, file) {
  edit = e ? {...e} : {id: null, date: today(), type: 'parking'};
  pendingPhoto = null;
  $('ftitle').textContent = e ? 'Modifier le ticket' : 'Nouveau ticket';
  $('fdel').hidden = !e; $('fview').hidden = !(e && e.photoId);
  $('fstatus').textContent = ''; $('fstatus').className = 'status';
  const img = $('fphoto');
  if (file) { img.src = URL.createObjectURL(file); img.hidden = false; }
  else if (e && e.photoId && !isPdf(e)) { img.hidden = false; photoUrl(e.photoId).then(u => { img.src = u; }); }
  else { img.hidden = true; img.removeAttribute('src'); }
  fillForm(edit);
  $('dlg').showModal();
  if (file) handlePhoto(file);
}
$('ftype').onchange = syncType;
$('fttc').addEventListener('input', forfNote);
$('setForf').onclick = ev => { ev.preventDefault(); $('openSet').click(); setTimeout(() => $('sforfait').focus(), 50); };
$('fttc').oninput = () => recalc('ttc'); $('ftva').oninput = () => recalc('tva'); $('fht').oninput = () => recalc('ht');
$('fclose').onclick = () => { ocrCtl?.abort(); $('dlg').close(); };
$('fview').onclick = async () => {
  const u = await photoUrl(edit.photoId);
  if (isPdf(edit)) { const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.rel = 'noopener'; document.body.append(a); a.click(); a.remove(); return; }
  $('vimg').src = u; $('dview').showModal();
};
$('vclose').onclick = () => $('dview').close();

async function shrink(file, max) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', 0.85));
  } catch { return file; }
}

const blobToB64 = b => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => ko(r.error); r.readAsDataURL(b); });

const PROMPT = 'Voici un ticket de caisse ou une facture en France (photo ou PDF, par exemple une facture Uber Eats). Lis-le et réponds uniquement avec un objet JSON, sans autre texte :\n' +
  '{"date":"AAAA-MM-JJ ou null","lieu":"nom court du commerce suivi de la ville si visible ; pour une livraison : Uber Eats - nom du restaurant","ttc":nombre,"tva":nombre ou null,"ht":nombre ou null,"type":"parking"|"carburant"|"restaurant"|null}\n' +
  'ttc = total payé TTC. tva = total de la TVA (somme si plusieurs taux). ht = total hors taxes. Utilise le point décimal. ' +
  'type : parking pour un parking ou un péage, carburant pour une station-service, restaurant pour tout repas ou boisson. Mets null si tu ne lis pas une valeur.';

// Lit le ticket avec la clé API de l'utilisateur, gardée sur son téléphone
async function lireTicket(blob, signal) {
  const client = new Anthropic({apiKey: settings.apiKey, dangerouslyAllowBrowser: true});
  const pdf = blob.type === 'application/pdf';
  const doc = pdf ? {type: 'document', source: {type: 'base64', media_type: 'application/pdf', data: await blobToB64(blob)}}
    : {type: 'image', source: {type: 'base64', media_type: 'image/jpeg', data: await blobToB64(await shrink(blob, 1568))}};
  const msg = await client.beta.messages.create({
    model: 'claude-opus-5-5',
    max_tokens: 4000,
    output_config: {effort: 'low'},
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    messages: [{role: 'user', content: [
      doc,
      {type: 'text', text: PROMPT},
    ]}],
  }, {signal});
  if (msg.stop_reason === 'refusal') throw new Error('refus');
  const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
  const a = text.indexOf('{'), z = text.lastIndexOf('}');
  if (a < 0 || z < a) throw new Error('réponse illisible');
  return JSON.parse(text.slice(a, z + 1));
}

async function handlePhoto(file) {
  const st = $('fstatus');
  const blob = await shrink(file, 2200);
  pendingPhoto = blob;
  if (!settings.apiKey) { st.textContent = 'Pour lire les tickets automatiquement, ajoute ta clé API dans Réglages. En attendant, saisis les montants.'; return; }
  if (!navigator.onLine) { st.textContent = 'Hors ligne : la photo est gardée, saisis les montants à la main.'; return; }
  st.textContent = 'Lecture du ticket…'; st.className = 'status';
  ocrCtl = new AbortController();
  try {
    const r = await lireTicket(blob, ocrCtl.signal);
    if (!$('dlg').open) return;
    if (r && typeof r === 'object') {
      if (/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) $('fdate').value = r.date;
      if (r.lieu && !$('flieu').value) $('flieu').value = String(r.lieu).slice(0, 120);
      const ttc = pnum(r.ttc), tva = pnum(r.tva), ht = pnum(r.ht);
      if (ttc != null) $('fttc').value = fmt(ttc);
      if (tva != null) $('ftva').value = fmt(tva);
      if (ht != null) $('fht').value = fmt(ht); else recalc('tva');
      if (ttc != null && tva == null && ht != null) $('ftva').value = fmt(Math.round((ttc - ht) * 100) / 100);
      if (r.type === 'restaurant') $('ftype').value = (ttc != null && ttc <= 15) ? 'panier' : 'restaurant';
      else if (r.type === 'parking' || r.type === 'carburant') $('ftype').value = r.type;
      syncType();
      st.textContent = 'Ticket lu. Vérifie et corrige si besoin.'; st.className = 'status ok';
    }
  } catch (e) {
    if (e instanceof Anthropic.APIUserAbortError) return;
    st.className = 'status err';
    st.textContent = e instanceof Anthropic.AuthenticationError ? 'Clé API refusée : vérifie-la dans Réglages.'
      : e instanceof Anthropic.RateLimitError ? 'Trop de lectures d\'affilée : réessaie dans un moment ou saisis à la main.'
      : e instanceof Anthropic.APIConnectionError ? 'Pas de connexion : saisis les montants à la main.'
      : e instanceof Anthropic.APIError && e.status === 402 ? 'Crédit API épuisé : recharge-le sur console.anthropic.com.'
      : 'Le ticket n\'a pas pu être lu : saisis les montants.';
  }
}

$('form').onsubmit = async ev => {
  ev.preventDefault();
  const t = $('ftype').value;
  const e = {
    id: edit.id || newId(),
    type: t, date: $('fdate').value, lieu: $('flieu').value.trim(),
    ttc: pnum($('fttc').value),
    forfait: t === 'panier' ? forfait() : null,
    tva: t === 'panier' ? null : pnum($('ftva').value),
    ht: t === 'panier' ? null : pnum($('fht').value),
    guests: t === 'restaurant' ? getGuests() : [],
    photoId: edit.photoId || null,
    mime: edit.mime || (edit.photoId ? 'image/jpeg' : null),
    createdAt: edit.createdAt || new Date().toISOString(),
  };
  if (!e.date || !e.lieu) { $('fstatus').textContent = 'Indique au moins la date et le lieu.'; $('fstatus').className = 'status err'; return; }
  if (t !== 'panier' && e.ttc == null) { $('fstatus').textContent = 'Indique le montant TTC.'; $('fstatus').className = 'status err'; return; }
  $('fsave').disabled = true;
  try {
    if (pendingPhoto) { e.photoId = newId(); e.mime = 'image/jpeg'; await store.putPhoto(e.photoId, pendingPhoto); }
    await store.put(e);
    const i = all.findIndex(x => x.id === e.id); if (i >= 0) all[i] = e; else all.push(e);
    const [y, m] = e.date.split('-').map(Number); cur = {y, m};
    $('dlg').close(); render();
  } catch (err) {
    $('fstatus').textContent = err?.name === 'QuotaExceededError' ? 'Stockage du téléphone plein : fais une sauvegarde puis libère de la place.' : 'Enregistrement échoué, réessaie.';
    $('fstatus').className = 'status err';
  } finally { $('fsave').disabled = false; }
};

$('fdel').onclick = () => $('dconf').showModal();
$('cno').onclick = () => $('dconf').close();
$('cyes').onclick = async () => {
  $('dconf').close();
  try {
    await store.del(edit.id);
    if (edit.photoId) await store.delPhoto(edit.photoId);
    all = all.filter(x => x.id !== edit.id);
    $('dlg').close(); render();
  } catch { $('fstatus').textContent = 'Suppression échouée.'; }
};

// ---------- photos ----------
$('shoot').onclick = () => $('cam').click();
$('fromGal').onclick = ev => { ev.preventDefault(); $('gal').click(); };
$('fromImp').onclick = ev => { ev.preventDefault(); $('imp').click(); };
const importeur = ImportFactures({
  lire: async (file, signal) => {
    if (!settings.apiKey) throw new Error('pas de clé');
    return lireTicket(file, signal);
  },
  enregistrer: async (file, e) => {
    const blob = file.type === 'application/pdf' ? file : await shrink(file, 2200);
    e.id = newId(); e.photoId = newId(); e.mime = blob.type || 'image/jpeg';
    await store.putPhoto(e.photoId, blob); await store.put(e); all.push(e);
  },
  forfait, eur, pnum, fmt,
  apres: (d, n) => { if (d) { const [y, m] = d.split('-').map(Number); cur = {y, m}; } render(); if (n) msg(n + ' facture' + (n > 1 ? 's' : '') + ' enregistrée' + (n > 1 ? 's' : '') + '.'); },
});
$('imp').onchange = ev => {
  const f = [...ev.target.files]; ev.target.value = ''; if (!f.length) return;
  if (!settings.apiKey) msg('Sans clé API dans Réglages, les factures ne sont pas lues : tu les compléteras à la main.');
  importeur.ouvrir(f);
};
$('manual').onclick = () => openForm(null);
for (const id of ['cam', 'gal']) $(id).onchange = ev => { const f = ev.target.files[0]; ev.target.value = ''; if (f) openForm(null, f); };

// ---------- mois ----------
$('prev').onclick = () => { cur = cur.m === 1 ? {y: cur.y - 1, m: 12} : {y: cur.y, m: cur.m - 1}; render(); };
$('next').onclick = () => { cur = cur.m === 12 ? {y: cur.y + 1, m: 1} : {y: cur.y, m: cur.m + 1}; render(); };

// ---------- fichiers à envoyer ----------
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const fileName = () => 'Note de frais ' + (settings.prenom ? settings.prenom + ' ' : '') + cap(MOIS[cur.m - 1]) + (cur.y !== new Date().getFullYear() ? ' ' + cur.y : '') + '.xlsx';
let modele = null, ready = [];
async function excelFile(list) {
  modele ||= Uint8Array.from(atob(window.MODELE_XLSX_B64), ch => ch.charCodeAt(0)).buffer;
  const data = await NoteDeFrais.build(JSZip, modele.slice(0), list, cur.y, cur.m, today(),
    {societe: settings.societe, agence: settings.agence, nom: settings.nom, matricule: settings.matricule});
  return new File([data], fileName(), {type: XLSX});
}
async function photosZip(list, btn) {
  const z = new JSZip(), used = {}, photos = list.filter(e => e.photoId);
  let i = 0, n = 0;
  for (const e of photos) {
    if (btn) btn.textContent = 'Photo ' + (++i) + '/' + photos.length;
    const b = await store.photo(e.photoId).catch(() => null); if (!b) continue;
    let nm = (e.date + ' ' + (LABEL[e.type] || '') + ' ' + (e.lieu || '')).replace(/[\\/:*?"<>|\n]+/g, ' ').trim().slice(0, 80);
    if (used[nm]) nm += ' (' + (++used[nm]) + ')'; else used[nm] = 1;
    z.file(nm + (isPdf(e) ? '.pdf' : '.jpg'), b); n++;
  }
  if (!n) return null;
  const blob = await z.generateAsync({type: 'blob'});
  return new File([blob], 'Justificatifs ' + MOIS[cur.m - 1] + ' ' + cur.y + '.zip', {type: 'application/zip'});
}
async function prepare(withPhotos, btn) {
  const list = inMonth();
  if (!list.length) { msg('Aucune dépense ce mois-ci.'); return; }
  if (!settings.nom) msg('Pense à remplir ton nom, ton agence et ton matricule dans Réglages : ils vont dans l\'en-tête de l\'Excel.');
  const label = btn.textContent; btn.disabled = true; btn.textContent = 'Préparation…';
  try {
    ready = [await excelFile(list)];
    if (withPhotos) { const z = await photosZip(list, btn); if (z) ready.push(z); }
    showSend();
  } catch { msg('Les fichiers n\'ont pas pu être préparés.'); }
  finally { btn.disabled = false; btn.textContent = label; }
}
$('gen').onclick = () => prepare(false, $('gen'));
$('send').onclick = () => prepare(true, $('send'));

// Message du mail : « Salut <prénom du destinataire> », mois de l'Excel, signé du prénom des Réglages
function leMail() {
  const mois = MOIS[cur.m - 1].toLowerCase(), local = (settings.mail1 || '').split('@')[0].split(/[._-]/)[0];
  const pr = local ? local[0].toUpperCase() + local.slice(1) : '';
  return {subj: 'Notes de frais – ' + mois, body: (pr ? 'Salut ' + pr + ',' : 'Bonjour,') + '\n\nVoici mes notes de frais pour le mois de ' + mois + '.\n\n' + (settings.prenom || '')};
}
function showSend() {
  const to = [settings.mail1, settings.mail2].map(s => (s || '').trim()).filter(Boolean);
  const {subj, body} = leMail();
  const mo = ready.reduce((n, f) => n + f.size, 0) / 1048576;
  $('xfile').textContent = 'Prêt : ' + ready.map(f => '« ' + f.name + ' »').join(' et ') + ', ' + mo.toLocaleString('fr-FR', {maximumFractionDigits: 1}) + ' Mo.' +
    (mo > 20 ? ' Attention : au-delà de 20 Mo, certaines messageries refusent les pièces jointes.' : '');
  $('xto').textContent = to.length ? to.join(', ') + '. Elles sont copiées quand tu appuies sur « Envoyer par Mail » : dans Mail, appuie sur le champ À puis sur Coller.' : 'Aucun destinataire : ajoute-les dans Réglages.';
  $('xsubj').textContent = 'Objet : ' + subj + '\n' + body;
  $('xcopy').hidden = !to.length;
  $('xshare').hidden = !(navigator.canShare && navigator.canShare({files: ready}));
  $('dsend').showModal();
}
const dests = () => [settings.mail1, settings.mail2].map(s => (s || '').trim()).filter(Boolean);
// Copie les destinataires pendant l'appui : dans Mail, il suffit de faire « Coller » dans le champ À
function copierDests() { const to = dests(); if (to.length) navigator.clipboard?.writeText(to.join(', ')).catch(() => {}); return to.length; }
$('xshare').onclick = async () => {
  copierDests();
  try { await navigator.share({files: ready, title: leMail().subj, text: leMail().body}); }
  catch (e) { if (e?.name !== 'AbortError') msg('Le partage a échoué : utilise Télécharger.'); }
};
function download(f) { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }
$('xdl').onclick = () => ready.forEach((f, i) => setTimeout(() => download(f), i * 600));
$('xclose').onclick = () => $('dsend').close();
$('xcopy').onclick = async () => { try { await navigator.clipboard.writeText($('xto').textContent); $('xcopy').textContent = 'Copié'; } catch { $('xcopy').textContent = 'Copie refusée'; } };

// ---------- réglages ----------
const FIELDS = {sforfait: 'forfait', sprenom: 'prenom', ssociete: 'societe', sagence: 'agence', snom: 'nom', smatricule: 'matricule', smail1: 'mail1', smail2: 'mail2', skey: 'apiKey'};
function bkText() {
  $('bkinfo').textContent = 'Tes tickets et photos sont gardés sur ce téléphone uniquement. Fais une sauvegarde chaque mois et range-la dans Fichiers ou iCloud Drive.' +
    (settings.lastBackup ? ' Dernière sauvegarde : ' + new Date(settings.lastBackup).toLocaleDateString('fr-FR') + '.' : ' Aucune sauvegarde pour l\'instant.');
}
$('openSet').onclick = () => { for (const [id, k] of Object.entries(FIELDS)) $(id).value = settings[k] || ''; $('sforfait').value = fmt(forfait()); bkText(); $('dset').showModal(); };
$('sclose').onclick = () => $('dset').close();
$('sform').onsubmit = async ev => {
  ev.preventDefault();
  const s = {...settings};
  for (const [id, k] of Object.entries(FIELDS)) s[k] = $(id).value.trim();
  s.forfait = pnum(s.forfait) || PANIER;
  try { await store.putSet(s); settings = s; $('dset').close(); render(); } catch { msg('Réglages non enregistrés.'); }
};

// ---------- sauvegarde ----------
let bkReady = null;
$('bkout').onclick = async () => {
  const b = $('bkout');
  if (bkReady) { // 2e appui : le partage doit partir d'un geste
    try { await navigator.share({files: [bkReady]}); markBackup(); } catch (e) { if (e?.name !== 'AbortError') download(bkReady); }
    bkReady = null; b.textContent = 'Créer une sauvegarde'; return;
  }
  b.disabled = true; b.textContent = 'Préparation…';
  try {
    const z = new JSZip(), list = await store.all();
    const {apiKey, ...set} = settings;
    z.file('donnees.json', JSON.stringify({version: 1, depenses: list, reglages: set}, null, 1));
    for (const e of list) if (e.photoId) { const p = await store.photo(e.photoId).catch(() => null); if (p) z.file('photos/' + e.photoId + (isPdf(e) ? '.pdf' : '.jpg'), p); }
    const f = new File([await z.generateAsync({type: 'blob'})], 'Sauvegarde notes de frais ' + today() + '.zip', {type: 'application/zip'});
    if (navigator.canShare && navigator.canShare({files: [f]})) { bkReady = f; b.textContent = 'Enregistrer la sauvegarde'; }
    else { download(f); markBackup(); b.textContent = 'Créer une sauvegarde'; }
  } catch { msg('Sauvegarde impossible.'); b.textContent = 'Créer une sauvegarde'; }
  b.disabled = false;
};
async function markBackup() { settings.lastBackup = new Date().toISOString(); await store.putSet(settings).catch(() => {}); bkText(); }
$('bkin').onclick = () => $('bkfile').click();
$('bkfile').onchange = async ev => {
  const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
  try {
    const z = await JSZip.loadAsync(f);
    const d = JSON.parse(await z.file('donnees.json').async('string'));
    let n = 0;
    for (const e of d.depenses || []) {
      if (!e.id || !e.date) continue;
      if (e.photoId) { const p = z.file('photos/' + e.photoId + (isPdf(e) ? '.pdf' : '.jpg')); if (p) await store.putPhoto(e.photoId, new Blob([await p.async('uint8array')], {type: isPdf(e) ? 'application/pdf' : 'image/jpeg'})); }
      await store.put(e); n++;
    }
    if (d.reglages) { settings = {...d.reglages, ...Object.fromEntries(Object.entries(settings).filter(([, v]) => v)), apiKey: settings.apiKey}; await store.putSet(settings); }
    all = await store.all(); render(); $('dset').close();
    msg(n + ' dépense' + (n > 1 ? 's' : '') + ' restaurée' + (n > 1 ? 's' : '') + '.');
  } catch { msg('Ce fichier n\'est pas une sauvegarde valide.'); }
};

// ---------- démarrage ----------
render();
(async () => {
  try {
    const s = await store.getSet(); if (s) settings = {...settings, ...s};
    all = (await store.all()).filter(e => e.date);
  } catch { msg('Le stockage du téléphone est inaccessible (navigation privée ?).', true); }
  loaded = true; render();
  navigator.storage?.persist?.().catch(() => {});
  const last = settings.lastBackup ? Date.parse(settings.lastBackup) : 0;
  if (all.length >= 5 && Date.now() - last > 35 * 864e5) msg('Pense à faire une sauvegarde (Réglages > Sauvegarde) : tes tickets ne sont que sur ce téléphone.', true);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
}
