// Import groupé : plusieurs factures (PDF Uber Eats, photos) lues d'un coup, puis enregistrées en une fois.
// Partagé par l'appli Claude et la PWA ; chacune fournit ses fonctions de lecture et d'enregistrement.
(function (root) {
  const pad = n => String(n).padStart(2, '0');
  const TYPES = [['panier', 'Panier repas'], ['restaurant', 'Restaurant (invités)'], ['parking', 'Parking'], ['carburant', 'Carburant']];

  // opts : { lire(file, signal) -> {date, lieu, ttc, tva, ht, type}, enregistrer(file, e) -> Promise,
  //          forfait(), eur(n), pnum(s), fmt(n), apres(dernierMois) }
  function ImportFactures(opts) {
    const $ = id => document.getElementById(id);
    let rows = [], ctl = null;

    function montant(r) {
      const ttc = opts.pnum(r.ttc.value);
      if (r.type.value !== 'panier') return ttc;
      const f = opts.forfait();
      return ttc != null && ttc > 0 && ttc < f ? ttc : f;
    }
    function resume() {
      const ok = rows.filter(r => r.etat === 'ok' || r.etat === 'err');
      const lus = rows.filter(r => r.etat !== 'lecture').length;
      $('istatus').textContent = lus < rows.length ? 'Lecture des factures… ' + lus + '/' + rows.length
        : rows.length + ' facture' + (rows.length > 1 ? 's' : '') + ' lue' + (rows.length > 1 ? 's' : '') + '. Choisis le type de chacune, puis enregistre.';
      const total = ok.reduce((n, r) => n + (montant(r) || 0), 0);
      $('isave').disabled = !ok.length || lus < rows.length;
      $('isave').textContent = 'Tout enregistrer (' + opts.eur(total) + ')';
    }
    function ligne(file) {
      const d = document.createElement('div'); d.className = 'irow';
      const nom = document.createElement('div'); nom.className = 'ifile'; nom.textContent = file.name;
      const etat = document.createElement('div'); etat.className = 'sub'; etat.textContent = 'Lecture…';
      const type = document.createElement('select'); type.setAttribute('aria-label', 'Type de dépense');
      for (const [v, l] of TYPES) { const o = document.createElement('option'); o.value = v; o.textContent = l; type.append(o); }
      const date = document.createElement('input'); date.type = 'date'; date.setAttribute('aria-label', 'Date');
      const lieu = document.createElement('input'); lieu.placeholder = 'Lieu'; lieu.setAttribute('aria-label', 'Lieu');
      const ttc = document.createElement('input'); ttc.inputMode = 'decimal'; ttc.placeholder = 'TTC'; ttc.setAttribute('aria-label', 'Montant TTC');
      const tva = document.createElement('input'); tva.inputMode = 'decimal'; tva.placeholder = 'TVA'; tva.setAttribute('aria-label', 'TVA');
      const x = document.createElement('button'); x.type = 'button'; x.className = 'x'; x.textContent = '✕'; x.setAttribute('aria-label', 'Retirer cette facture');
      const grid = document.createElement('div'); grid.className = 'igrid';
      grid.append(type, date, lieu, ttc, tva);
      const head = document.createElement('div'); head.className = 'ihead'; head.append(nom, x);
      d.append(head, grid, etat);
      const r = {file, d, etat: 'lecture', type, date, lieu, ttc, tva, ht: null, info: etat};
      const maj = () => {
        tva.hidden = type.value === 'panier';
        const m = montant(r);
        etat.textContent = r.etat === 'lecture' ? 'Lecture…' : r.etat === 'err' ? 'Non lue : complète à la main.'
          : type.value === 'panier' ? 'Montant retenu : ' + opts.eur(m) : type.value === 'restaurant' ? 'Tu ajouteras les invités ensuite.' : '';
        etat.className = 'sub' + (r.etat === 'err' ? ' errtxt' : '');
        resume();
      };
      r.maj = maj;
      for (const el of [type, ttc, tva]) el.addEventListener('input', maj);
      x.onclick = () => { rows = rows.filter(y => y !== r); d.remove(); resume(); };
      $('ilist').append(d); maj();
      return r;
    }
    async function lire(r) {
      try {
        const v = await opts.lire(r.file, ctl.signal);
        if (v && typeof v === 'object') {
          if (/^\d{4}-\d{2}-\d{2}$/.test(v.date || '')) r.date.value = v.date;
          if (v.lieu) r.lieu.value = String(v.lieu).slice(0, 120);
          const ttc = opts.pnum(v.ttc), tva = opts.pnum(v.tva), ht = opts.pnum(v.ht);
          if (ttc != null) r.ttc.value = opts.fmt(ttc);
          if (tva != null) r.tva.value = opts.fmt(tva);
          else if (ttc != null && ht != null) r.tva.value = opts.fmt(Math.round((ttc - ht) * 100) / 100);
          r.ht = ht;
          if (v.type === 'parking' || v.type === 'carburant') r.type.value = v.type;
          r.etat = 'ok';
        } else r.etat = 'err';
      } catch (e) { if (ctl.signal.aborted) return; r.etat = 'err'; }
      r.maj();
    }
    async function ouvrir(files) {
      ctl?.abort(); ctl = new AbortController();
      rows = []; $('ilist').innerHTML = '';
      for (const f of files) rows.push(ligne(f));
      const t = new Date(); for (const r of rows) r.date.value = t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate());
      $('dimp').showModal(); resume();
      const file = rows.slice();
      const worker = async () => { while (file.length && !ctl.signal.aborted) await lire(file.shift()); };
      await Promise.all([worker(), worker()]); // deux lectures à la fois
      resume();
    }
    $('iclose').onclick = () => { ctl?.abort(); $('dimp').close(); };
    $('isave').onclick = async () => {
      const b = $('isave'); b.disabled = true;
      let n = 0, rate = 0, dernier = null;
      for (const r of rows.slice()) {
        const ttc = opts.pnum(r.ttc.value);
        if (!r.date.value || !r.lieu.value.trim() || (r.type.value !== 'panier' && ttc == null)) { r.info.textContent = 'Il manque la date, le lieu ou le montant.'; r.info.className = 'sub errtxt'; rate++; continue; }
        const t = r.type.value;
        const e = {type: t, date: r.date.value, lieu: r.lieu.value.trim(), ttc,
          tva: t === 'panier' ? null : opts.pnum(r.tva.value),
          ht: t === 'panier' ? null : (ttc != null && opts.pnum(r.tva.value) != null ? Math.round((ttc - opts.pnum(r.tva.value)) * 100) / 100 : r.ht),
          guests: [], forfait: t === 'panier' ? opts.forfait() : null, createdAt: new Date().toISOString()};
        b.textContent = 'Enregistrement ' + (n + rate + 1) + '/' + rows.length;
        try { await opts.enregistrer(r.file, e); n++; dernier = e.date; rows = rows.filter(y => y !== r); r.d.remove(); }
        catch { r.info.textContent = 'Enregistrement échoué.'; r.info.className = 'sub errtxt'; rate++; }
      }
      resume();
      if (!rows.length) $('dimp').close();
      opts.apres(dernier, n);
    };
    return {ouvrir};
  }
  root.ImportFactures = ImportFactures;
})(window);
