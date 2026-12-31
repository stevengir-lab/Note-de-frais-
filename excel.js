// Remplit le modèle du siège (3 colonnes) avec les dépenses d'un mois.
// Utilisable dans la page (window.buildNoteDeFrais) et sous Node pour les tests.
(function (root) {
  const MOIS = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
  const esc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const serial = iso => { const [y,m,d] = iso.split('-').map(Number); return Math.round((Date.UTC(y,m-1,d) - Date.UTC(1899,11,30)) / 864e5); };
  const num = v => (v === null || v === undefined || v === '' || isNaN(+v)) ? null : Math.round(+v * 100) / 100;

  // invités : [{nom, client:true|false, societe}] ; ancien format : invites + societe (clients)
  function invites(e) {
    if (Array.isArray(e.guests)) return e.guests.filter(g => (g.nom || '').trim());
    return (e.invites || '').trim() ? [{nom: e.invites.trim(), client: true, societe: (e.societe || '').trim()}] : [];
  }
  // un repas avec au moins un client va en Invitations (4), sinon en Réunions internes (5)
  const avecClient = e => invites(e).some(g => g.client) || !invites(e).length;
  function libelle(e) {
    const lieu = (e.lieu || '').trim();
    if (e.type === 'parking') return 'parking ' + lieu;
    if (e.type === 'carburant') return 'carburant ' + lieu;
    if (e.type === 'restaurant') {
      const groupes = [];
      for (const g of invites(e)) {
        const soc = g.client ? (g.societe || '').trim() : (api.societeInterne || 'interne');
        let grp = groupes.find(x => x.soc.toLowerCase() === soc.toLowerCase());
        if (!grp) groupes.push(grp = {soc, noms: []});
        grp.noms.push(g.nom.trim());
      }
      const qui = groupes.map(x => x.noms.join(', ') + (x.soc ? ' (' + x.soc + ')' : '')).join(' ; ');
      return [lieu, avecClient(e) ? 'invitation' : 'repas interne', qui].filter(Boolean).join('\n');
    }
    return lieu; // panier repas
  }
  // panier repas : le forfait, ou le montant du ticket s'il est plus bas (anciens tickets : 8,65)
  function montantPanier(e) {
    const f = num(e.forfait) ?? 8.65, t = num(e.ttc);
    return t != null && t > 0 && t < f ? t : f;
  }
  // colonne TTC / TVA selon le type : H/I voyages & déplacements, J/K invitations, L/M réunions internes
  function montants(e) {
    if (e.type === 'panier') return { H: montantPanier(e) };
    if (e.type === 'restaurant') return avecClient(e) ? { J: num(e.ttc), K: num(e.tva) } : { L: num(e.ttc), M: num(e.tva) };
    return { H: num(e.ttc), I: num(e.tva) };
  }

  function rowXml(r, e) {
    const lib = e ? libelle(e) : '';
    const m = e ? montants(e) : {};
    const lines = lib.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 42)), 0);
    const ht = Math.max(30, lines * 14 + 10);
    let x = `<row r="${r}" spans="2:13" ht="${ht}" customHeight="1">`;
    x += e ? `<c r="B${r}" s="52"><v>${serial(e.date)}</v></c>` : `<c r="B${r}" s="52"/>`;
    x += e && lib ? `<c r="C${r}" s="55" t="inlineStr"><is><t xml:space="preserve">${esc(lib)}</t></is></c>` : `<c r="C${r}" s="55"/>`;
    for (const c of 'DEFG') x += `<c r="${c}${r}" s="55"/>`;
    for (const c of 'HIJKLM') x += m[c] != null ? `<c r="${c}${r}" s="47"><v>${m[c]}</v></c>` : `<c r="${c}${r}" s="47"/>`;
    return x + '</row>';
  }

  // template: JSZip instance du modèle ; depenses: [{date:'YYYY-MM-DD', type, lieu, ttc, tva, invites, societe}]
  // entete (facultatif) : {societe, agence, nom, matricule} pour un modèle dont l'en-tête est à remplir
  async function build(JSZip, templateData, depenses, annee, mois, today, entete) {
    const zip = await JSZip.loadAsync(templateData);
    const list = depenses.slice().sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    const n = Math.max(20, list.length), shift = n - 20;
    let rows = '', merges = '';
    for (let i = 0; i < n; i++) { const r = 17 + i; rows += rowXml(r, list[i]); merges += `<mergeCell ref="C${r}:G${r}"/>`; }
    const fix = s => s.replace(/\{\{(\d+)\}\}/g, (_, k) => String(+k + shift));
    let sh = await zip.file('xl/worksheets/sheet1.xml').async('string');
    const mcount = (sh.match(/<mergeCell /g) || []).length + n;
    sh = fix(sh.replace('__ROWS__', rows).replace('__MERGES__', merges).replace('__MCOUNT__', mcount)
      .replace('__TODAY__', serial(today)).replace('__MONTH__', MOIS[mois - 1])
      .split('__SOCIETE__').join(esc(entete?.societe || '')).replace('__AGENCE__', esc(entete?.agence || ''))
      .replace('__NOM__', esc(entete?.nom || '')).replace('__MATRICULE__', esc(entete?.matricule ? 'Matricule : ' + entete.matricule : '')));
    zip.file('xl/worksheets/sheet1.xml', sh);
    zip.file('xl/workbook.xml', fix(await zip.file('xl/workbook.xml').async('string')));
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const api = { build, libelle, montants, montantPanier, invites, avecClient, MOIS };
  if (typeof module !== 'undefined') module.exports = api; else root.NoteDeFrais = api;
})(typeof window !== 'undefined' ? window : globalThis);
