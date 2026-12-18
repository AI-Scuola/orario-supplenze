/* Orario Supplenze – interfaccia. I dati restano nel browser (localStorage). */
(function () {
  'use strict';
  const S = window.Supplenze;
  const CHIAVE = 'orario-supplenze';
  const AZIONI = {
    comunicazione: 'Basta comunicarlo',
    conferma: 'Serve la conferma del docente',
    famiglie: 'Cambia l\'orario della classe',
    nessuna: 'Ora scoperta',
  };
  const ORDINE_TIPI = Object.keys(S.TIPI);

  const oggiISO = () => {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  };

  // ---------- Stato ----------
  const iniziale = () => ({
    orario: null,
    email: {},
    orari: [],
    firma: '',
    data: oggiISO(),
    assenze: { docenti: [], classi: [] },
    scelte: {}, // data -> { bloccate: {}, rifiutate: {} }
    storico: [],
    passo: 1,
  });
  let stato = carica();
  let risultato = null;

  function carica() {
    try {
      const s = JSON.parse(localStorage.getItem(CHIAVE));
      return s ? Object.assign(iniziale(), s) : iniziale();
    } catch { return iniziale(); }
  }
  function salva() {
    try { localStorage.setItem(CHIAVE, JSON.stringify(stato)); }
    catch { avviso('errore', 'Non riesco a salvare i dati in questo browser. Salva una copia dei dati dal passo 1 per non perderli.'); }
  }

  // ---------- Utilità DOM ----------
  const $ = (s) => document.querySelector(s);
  function el(tag, attr, ...figli) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attr || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'class') e.className = v;
      else if (k in e && typeof v !== 'string') e[k] = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const f of figli.flat()) if (f != null && f !== false) e.append(f instanceof Node ? f : document.createTextNode(String(f)));
    return e;
  }
  function svuota(n, ...figli) { n.replaceChildren(...figli.flat().filter((f) => f != null && f !== false)); }
  function avviso(tipo, testo) {
    const a = $('#avviso');
    a.className = 'nr-messaggio ' + (tipo || '');
    a.textContent = testo;
    a.hidden = !testo;
    if (testo) a.scrollIntoView({ block: 'nearest' });
  }
  function scarica(nome, contenuto, tipo) {
    const url = URL.createObjectURL(new Blob([contenuto], { type: tipo }));
    const a = el('a', { href: url, download: nome });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const dataBreve = (iso) => iso ? new Date(iso + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'numeric', year: 'numeric' }) : '';
  const maxOre = () => (stato.orario ? Math.max(...stato.orario.ore) : 6);
  function fascia(h) {
    const o = stato.orari[h - 1];
    return o && o.inizio && o.fine ? `${o.inizio}–${o.fine}` : '';
  }

  // ---------- Navigazione ----------
  function vai(n) {
    if (n > 1 && !stato.orario) { avviso('attenzione', 'Prima carica l\'orario delle lezioni.'); n = 1; }
    else avviso('', '');
    stato.passo = n;
    salva();
    document.querySelectorAll('.passo').forEach((s) => { s.hidden = s.id !== 'passo-' + n; });
    document.querySelectorAll('#passi li').forEach((li, i) => {
      li.classList.toggle('fatto', i + 1 < n);
      if (i + 1 === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
    ({ 1: disegnaPasso1, 2: disegnaPasso2, 3: disegnaPasso3, 4: disegnaPasso4 })[n]();
    window.scrollTo({ top: 0 });
  }
  document.querySelectorAll('[data-passo]').forEach((b) => b.addEventListener('click', () => vai(+b.dataset.passo)));
  document.querySelectorAll('[data-vai]').forEach((b) => b.addEventListener('click', () => vai(+b.dataset.vai)));

  // ---------- Passo 1: orario e impostazioni ----------
  function disegnaPasso1() {
    const r = $('#riepilogo-orario');
    if (!stato.orario) svuota(r, el('p', { class: 'nr-tenue' }, 'Nessun orario caricato.'));
    else {
      const o = stato.orario;
      const sost = o.docenti.filter((d) => d.sostegno).length;
      svuota(r, el('div', { class: 'nr-messaggio riuscito' },
        el('strong', {}, `Orario caricato: ${o.docenti.length - sost} docenti, ${sost} di sostegno, ${o.classi.length} classi.`),
        o.giorni.map((g, i) => `${g} ${o.ore[i]} ore`).join(' · ')),
        (o.fogli || []).filter((f) => !f.fuori).map((f) => el('div', { class: 'nr-messaggio attenzione' },
          el('strong', {}, `Nel foglio "${f.nome}" non ci sono celle rosse.`),
          'Ogni ora vuota viene considerata disponibile, anche nei giorni in cui il docente non è in servizio. Se l\'orario ha ore non in servizio, colora di rosso quelle celle e carica di nuovo il file.')));
    }
    const e = $('#riepilogo-email');
    const n = Object.keys(stato.email).length;
    if (!n) svuota(e, el('p', { class: 'nr-tenue' }, 'Nessun indirizzo caricato: i messaggi si potranno copiare, ma andrà scelto il destinatario a mano.'));
    else {
      const mancanti = stato.orario ? stato.orario.docenti.filter((d) => !stato.email[d.nome]).map((d) => d.nome) : [];
      svuota(e,
        el('div', { class: 'nr-messaggio ' + (mancanti.length ? 'attenzione' : 'riuscito') },
          el('strong', {}, `${n} indirizzi caricati.`),
          mancanti.length ? `Mancano: ${mancanti.join(', ')}.` : 'C\'è un indirizzo per ogni docente dell\'orario.'));
    }
    // Orari delle ore
    const t = $('#tabella-orari');
    while (stato.orari.length < maxOre()) stato.orari.push({ inizio: '', fine: '' });
    svuota(t,
      el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Ora'), el('th', { scope: 'col' }, 'Inizio'), el('th', { scope: 'col' }, 'Fine'))),
      el('tbody', {}, stato.orari.slice(0, maxOre()).map((o, i) => el('tr', {},
        el('th', { scope: 'row', class: 'ora' }, S.oraRomana(i + 1)),
        el('td', {}, el('input', { type: 'time', value: o.inizio, 'aria-label': `Inizio ${S.oraRomana(i + 1)} ora`, onchange: (ev) => { o.inizio = ev.target.value; salva(); } })),
        el('td', {}, el('input', { type: 'time', value: o.fine, 'aria-label': `Fine ${S.oraRomana(i + 1)} ora`, onchange: (ev) => { o.fine = ev.target.value; salva(); } }))))));
    $('#firma').value = stato.firma;
  }

  $('#file-orario').addEventListener('change', async (ev) => {
    const f = ev.target.files[0];
    ev.target.value = '';
    if (!f) return;
    try {
      const o = await window.OrarioXlsx.leggiOrario(await f.arrayBuffer());
      stato.orario = o;
      stato.scelte = {};
      salva();
      avviso('riuscito', `Ho letto l'orario da "${f.name}".`);
      disegnaPasso1();
    } catch (e) {
      avviso('errore', 'Non riesco a leggere l\'orario. ' + (e.message || ''));
    }
  });

  $('#file-email').addEventListener('change', async (ev) => {
    const f = ev.target.files[0];
    ev.target.value = '';
    if (!f) return;
    const email = S.leggiAnagrafica(await f.text());
    if (!Object.keys(email).length) { avviso('errore', 'Nel file non ho trovato righe "nome;email". Controlla che ogni riga abbia il nome e l\'indirizzo separati da punto e virgola.'); return; }
    stato.email = email;
    salva();
    avviso('riuscito', `Ho letto ${Object.keys(email).length} indirizzi da "${f.name}".`);
    disegnaPasso1();
  });

  $('#firma').addEventListener('input', (ev) => { stato.firma = ev.target.value; salva(); });

  // Nuovo giorno: restano orario, indirizzi, orari delle ore, firma e storico
  $('#ricomincia').addEventListener('click', () => {
    const oggi = oggiISO();
    const inCorso = (a) => (a.al || a.dal) > oggi;
    const restano = stato.assenze.docenti.filter(inCorso).length + stato.assenze.classi.filter(inCorso).length;
    const domanda = 'Ricominci da capo per un nuovo giorno?\n\n' +
      'Restano: orario, indirizzi email, orari delle ore, firma e storico.\n' +
      'Si cancellano: le assenze già concluse e le proposte modificate a mano.' +
      (restano ? `\n\n${restano === 1 ? 'Un\'assenza continua' : restano + ' assenze continuano'} anche dopo oggi e resta${restano === 1 ? '' : 'no'} in elenco.` : '');
    if (!confirm(domanda)) return;
    stato.assenze.docenti = stato.assenze.docenti.filter(inCorso);
    stato.assenze.classi = stato.assenze.classi.filter(inCorso);
    stato.scelte = {};
    stato.data = oggi;
    risultato = null;
    for (const id of ['#ass-docente-dal', '#ass-docente-al', '#ass-classe-dal', '#ass-classe-al']) $(id).value = '';
    vai(1);
    avviso('riuscito', 'Si ricomincia. Le impostazioni generali sono rimaste: controllale e vai alle assenze.');
  });

  $('#cancella-tutto').addEventListener('click', () => {
    if (!confirm('Cancello tutti i dati di Orario Supplenze in questo browser? Orario, indirizzi, orari delle ore, firma, assenze e storico. Non si può annullare: se ti servono, prima salva una copia dei dati.')) return;
    localStorage.removeItem(CHIAVE);
    stato = iniziale();
    risultato = null;
    vai(1);
    avviso('riuscito', 'Tutti i dati sono stati cancellati.');
  });

  $('#salva-copia').addEventListener('click', () => {
    scarica(`orario-supplenze-${oggiISO()}.json`, JSON.stringify(stato, null, 1), 'application/json');
  });
  $('#file-copia').addEventListener('change', async (ev) => {
    const f = ev.target.files[0];
    ev.target.value = '';
    if (!f) return;
    try {
      const s = JSON.parse(await f.text());
      if (!s || typeof s !== 'object' || !('assenze' in s)) throw new Error();
      stato = Object.assign(iniziale(), s);
      salva();
      avviso('riuscito', 'Dati ripristinati.');
      vai(1);
    } catch {
      avviso('errore', 'Il file non è una copia di Orario Supplenze. Scegli il file .json salvato con "Salva una copia dei dati".');
    }
  });

  // ---------- Passo 2: assenze ----------
  function opzioniOre(sel, conTutte) {
    svuota(sel, conTutte ? el('option', { value: '' }, 'Tutto il giorno') : null,
      Array.from({ length: maxOre() }, (_, i) => el('option', { value: i + 1 }, `${S.oraRomana(i + 1)} ora${fascia(i + 1) ? ' · ' + fascia(i + 1) : ''}`)));
  }

  function disegnaPasso2() {
    const o = stato.orario;
    $('#data').value = stato.data;
    aggiornaGiorno();
    const selD = $('#ass-docente');
    const scelto = selD.value;
    svuota(selD, el('option', { value: '' }, 'Scegli…'),
      el('optgroup', { label: 'Docenti' }, o.docenti.filter((d) => !d.sostegno).map((d) => el('option', { value: d.nome }, d.nome))),
      el('optgroup', { label: 'Docenti di sostegno' }, o.docenti.filter((d) => d.sostegno).map((d) => el('option', { value: d.nome }, d.nome))));
    selD.value = scelto;
    const selC = $('#ass-classe');
    svuota(selC, el('option', { value: '' }, 'Scegli…'), o.classi.map((c) => el('option', { value: c }, c)));
    for (const id of ['#ass-docente-da', '#ass-classe-da']) opzioniOre($(id), true);
    for (const id of ['#ass-docente-a', '#ass-classe-a']) opzioniOre($(id), true);
    for (const id of ['#ass-docente-dal', '#ass-classe-dal']) if (!$(id).value) $(id).value = stato.data;
    disegnaElenchi();
  }

  function aggiornaGiorno() {
    const g = S.giornoSettimana(stato.data);
    const nome = stato.orario && stato.orario.giorni[g];
    const testo = nome && stato.orario.ore[g]
      ? `${S.dataLunga(stato.data)}${stato.data > oggiISO() ? ' · giorno futuro: si possono proporre anche ingressi posticipati' : ''}`
      : 'In questo giorno non ci sono lezioni.';
    $('#giorno-settimana').textContent = testo;
  }

  $('#data').addEventListener('change', (ev) => {
    if (!ev.target.value) return;
    stato.data = ev.target.value;
    $('#ass-docente-dal').value = stato.data;
    $('#ass-classe-dal').value = stato.data;
    salva();
    aggiornaGiorno();
    disegnaElenchi();
  });

  function descriviPeriodo(a) {
    const giorni = !a.al || a.al === a.dal ? dataBreve(a.dal) : `dal ${dataBreve(a.dal)} al ${dataBreve(a.al)}`;
    const ore = a.oraDa == null ? 'tutto il giorno' : a.oraDa === a.oraA ? `${S.oraRomana(a.oraDa)} ora` : `dalla ${S.oraRomana(a.oraDa)} alla ${S.oraRomana(a.oraA)} ora`;
    return `${giorni}, ${ore}`;
  }
  const valePerData = (a) => stato.data >= a.dal && stato.data <= (a.al || a.dal);

  function disegnaElenchi() {
    const riga = (a, testo, lista) => el('li', { class: valePerData(a) ? '' : 'fuori' },
      el('span', {}, el('strong', {}, testo), ' · ', descriviPeriodo(a), valePerData(a) ? '' : ' (non riguarda il giorno scelto)'),
      el('button', { type: 'button', class: 'nr-bottone', onclick: () => { lista.splice(lista.indexOf(a), 1); salva(); disegnaElenchi(); } }, 'Togli'));
    const ord = (l) => l.slice().sort((x, y) => (valePerData(y) - valePerData(x)) || x.dal.localeCompare(y.dal));
    const ad = stato.assenze.docenti, ac = stato.assenze.classi;
    svuota($('#elenco-docenti'), ad.length
      ? el('ul', { class: 'elenco' }, ord(ad).map((a) => riga(a, a.nome, ad)))
      : el('p', { class: 'nr-tenue' }, 'Nessun docente assente.'));
    svuota($('#elenco-classi'), ac.length
      ? el('ul', { class: 'elenco' }, ord(ac).map((a) => riga(a, a.classe + (a.motivo ? ` (${a.motivo})` : ''), ac)))
      : el('p', { class: 'nr-tenue' }, 'Nessuna classe assente.'));
  }

  function leggiPeriodo(pref) {
    const dal = $(pref + '-dal').value;
    let al = $(pref + '-al').value || dal;
    const da = $(pref + '-da').value, a = $(pref + '-a').value;
    if (al < dal) return { errore: 'La data di fine è prima di quella di inizio.' };
    let oraDa = da ? +da : null, oraA = a ? +a : null;
    if (oraDa == null && oraA != null) oraDa = 1;
    if (oraDa != null && oraA == null) oraA = maxOre();
    if (oraDa != null && oraA < oraDa) return { errore: 'L\'ora finale è prima di quella iniziale.' };
    return { dal, al, oraDa, oraA };
  }

  $('#form-docente').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const nome = $('#ass-docente').value;
    const p = leggiPeriodo('#ass-docente');
    if (!nome) return avviso('attenzione', 'Scegli il docente assente.');
    if (p.errore) return avviso('errore', p.errore);
    stato.assenze.docenti.push({ nome, ...p });
    salva();
    avviso('', '');
    $('#ass-docente').value = '';
    $('#ass-docente-da').value = $('#ass-docente-a').value = '';
    $('#ass-docente').focus();
    disegnaElenchi();
  });
  $('#form-classe').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const classe = $('#ass-classe').value;
    const p = leggiPeriodo('#ass-classe');
    if (!classe) return avviso('attenzione', 'Scegli la classe assente.');
    if (p.errore) return avviso('errore', p.errore);
    stato.assenze.classi.push({ classe, motivo: $('#ass-classe-motivo').value.trim(), ...p });
    salva();
    avviso('', '');
    $('#ass-classe').value = '';
    $('#ass-classe-motivo').value = '';
    $('#ass-classe-da').value = $('#ass-classe-a').value = '';
    $('#ass-classe').focus();
    disegnaElenchi();
  });

  // ---------- Passo 3: proposte ----------
  const scelteDelGiorno = () => (stato.scelte[stato.data] ||= { bloccate: {}, rifiutate: {} });

  function calcola() {
    const sc = scelteDelGiorno();
    risultato = S.analizza(stato.orario, stato.assenze, stato.data, {
      oggi: oggiISO(), storico: stato.storico, bloccate: sc.bloccate, rifiutate: sc.rifiutate,
    });
    return risultato;
  }

  function etichetta(tipo) {
    const az = S.TIPI[tipo].azione;
    return el('span', { class: 'etichetta ' + az }, AZIONI[az]);
  }

  function testoOpzione(o, b) {
    let t = S.descriviOpzione(o, b, stato.orari);
    if (o.sostegno) t += ' (sostegno)';
    if (o.tipo === 'straordinario' && risultato.conti.straordinari[o.docente]) t += ` · già ${risultato.conti.straordinari[o.docente]} nel mese`;
    return t;
  }

  function disegnaPasso3() {
    const r = calcola();
    const esito = $('#esito-calcolo');
    if (r.errore) {
      svuota(esito, el('div', { class: 'nr-messaggio errore' }, r.errore));
      svuota($('#proposte')); svuota($('#note-giorno'));
      $('#sottotitolo-proposte').textContent = '';
      return;
    }
    $('#sottotitolo-proposte').textContent = S.dataLunga(r.data).replace(/^./, (c) => c.toUpperCase()) + ` · ${r.buchi.length} ${r.buchi.length === 1 ? 'ora da coprire' : 'ore da coprire'}`;
    const messaggi = [];
    if (r.conflitto) messaggi.push(el('div', { class: 'nr-messaggio attenzione' }, el('strong', {}, 'Le scelte che hai fissato non stanno insieme.'), 'Per esempio lo stesso docente in due classi nella stessa ora, o una classe che esce prima di un\'ora che resta. Ti mostro la proposta migliore senza le tue scelte: sblocca quelle che non servono più.'));
    const scoperte = r.buchi.filter((b) => b.scelta.tipo === 'scoperta').length;
    if (scoperte) messaggi.push(el('div', { class: 'nr-messaggio errore' }, `${scoperte === 1 ? 'Un\'ora resta scoperta' : scoperte + ' ore restano scoperte'}: nessun docente è libero. Valuta un ingresso posticipato o un'uscita anticipata, o rifiuta altre proposte per liberare docenti.`));
    if (!r.buchi.length) messaggi.push(el('div', { class: 'nr-messaggio riuscito' }, 'Non ci sono ore da coprire per il giorno scelto.'));
    svuota(esito, messaggi);

    // Tabelle per docente assente
    const perAssente = new Map();
    for (const b of r.buchi) for (const n of b.assenti) {
      if (!perAssente.has(n)) perAssente.set(n, []);
      perAssente.get(n).push(b);
    }
    const sc = scelteDelGiorno();
    svuota($('#proposte'), [...perAssente].map(([nome, buchi]) => el('div', { class: 'assente' },
      el('h2', {}, 'prof. ' + nome),
      el('div', { class: 'scorre' }, el('table', { class: 'nr-tabella' },
        el('thead', {}, el('tr', {},
          el('th', { scope: 'col', class: 'ora' }, 'Ora'), el('th', { scope: 'col' }, 'Classe'),
          el('th', { scope: 'col' }, 'Proposta'), el('th', { scope: 'col' }, 'Che cosa serve'), el('th', { scope: 'col' }, el('span', { class: 'nr-tenue' }, 'Azioni')))),
        el('tbody', {}, buchi.map((b) => rigaProposta(b, sc))))))));

    // Note
    const note = r.note.map((n) => {
      const ora = `${S.oraRomana(n.h)} ora`;
      if (n.motivo === 'compresenza') return `prof. ${n.docente}, ${ora} in ${n.classe}: la classe resta con prof. ${n.con.join(', ')} (compresenza).`;
      if (n.motivo === 'sostegno') return `prof. ${n.docente} (sostegno), ${ora} in ${n.classe}: la classe ha il suo docente, nessuna sostituzione.`;
      return `prof. ${n.docente}, ${ora}: la classe ${n.classe} è assente.`;
    });
    const avvisi = S.comunicazioni(r, { orari: stato.orari }).avvisi;
    svuota($('#note-giorno'),
      avvisi.length ? el('div', { class: 'blocco' }, el('h2', {}, 'Cambi di orario delle classi'), el('ul', {}, avvisi.map((a) => el('li', {}, a.testo)))) : null,
      note.length ? el('div', { class: 'blocco' }, el('h2', {}, 'Ore che non servono sostituire'), el('ul', { class: 'nr-tenue' }, note.map((t) => el('li', {}, t)))) : null);
  }

  function rigaProposta(b, sc) {
    const scelta = b.scelta;
    const gruppi = ORDINE_TIPI.map((tipo) => [tipo, b.opzioni.filter((o) => o.tipo === tipo)]).filter(([, l]) => l.length);
    const select = el('select', {
      'aria-label': `Proposta per la ${S.oraRomana(b.h)} ora in ${b.classe}`,
      onchange: (ev) => {
        sc.bloccate[b.id] = ev.target.value;
        salva();
        disegnaPasso3();
      },
    }, gruppi.map(([tipo, lista]) => el('optgroup', { label: S.TIPI[tipo].nome },
      lista.map((o) => el('option', { value: o.chiave, selected: o.chiave === scelta.chiave },
        testoOpzione(o, b) + (b.rifiutate.includes(o.chiave) ? ' · rifiutata' : ''))))));
    const azioni = [];
    if (b.bloccata) azioni.push(el('button', { type: 'button', class: 'nr-bottone', onclick: () => { delete sc.bloccate[b.id]; salva(); disegnaPasso3(); } }, 'Sblocca'));
    if (S.TIPI[scelta.tipo].azione === 'conferma') azioni.push(el('button', {
      type: 'button', class: 'nr-bottone',
      title: 'Il docente non è disponibile: cerca un\'alternativa',
      onclick: () => {
        (sc.rifiutate[b.id] ||= []).push(scelta.chiave);
        if (sc.bloccate[b.id] === scelta.chiave) delete sc.bloccate[b.id];
        salva();
        disegnaPasso3();
      },
    }, 'Ha rifiutato'));
    if (b.rifiutate.length) azioni.push(el('button', { type: 'button', class: 'nr-bottone', onclick: () => { delete sc.rifiutate[b.id]; salva(); disegnaPasso3(); } }, 'Annulla i rifiuti'));
    return el('tr', { class: b.bloccata ? 'bloccata' : '' },
      el('td', { class: 'ora' }, `${S.oraRomana(b.h)}`, fascia(b.h) ? el('div', { class: 'nr-tenue piccolo' }, fascia(b.h)) : null),
      el('td', {}, el('strong', {}, b.classe), b.assenti.length > 1 ? el('div', { class: 'nr-tenue piccolo' }, 'anche ' + b.assenti.join(', ')) : null),
      el('td', {}, select, b.bloccata ? el('div', { class: 'nr-tenue piccolo' }, 'Scelta fissata da te') : null),
      el('td', {}, etichetta(scelta.tipo)),
      el('td', {}, el('div', { class: 'azioni-riga' }, azioni)));
  }

  $('#ricalcola').addEventListener('click', () => {
    stato.scelte[stato.data] = { bloccate: {}, rifiutate: {} };
    salva();
    disegnaPasso3();
    avviso('riuscito', 'Proposte ricalcolate senza scelte fissate e senza rifiuti.');
  });

  // ---------- Passo 4: comunicazioni ----------
  function disegnaPasso4() {
    const r = calcola();
    if (r.errore) { vai(3); return; }
    const com = S.comunicazioni(r, { orari: stato.orari, firma: stato.firma, email: stato.email });
    $('#sottotitolo-comunicazioni').textContent = S.dataLunga(r.data).replace(/^./, (c) => c.toUpperCase());

    svuota($('#tabella-cambiamenti'), r.buchi.length ? el('table', { class: 'nr-tabella' },
      el('caption', { class: 'nr-tenue' }, 'Sostituzioni di ' + S.dataLunga(r.data)),
      el('thead', {}, el('tr', {}, ['Ora', 'Classe', 'Assente', 'Copertura', 'Che cosa serve'].map((t) => el('th', { scope: 'col' }, t)))),
      el('tbody', {}, r.buchi.map((b) => el('tr', {},
        el('td', { class: 'ora' }, S.oraRomana(b.h), fascia(b.h) ? ' · ' + fascia(b.h) : ''),
        el('td', {}, b.classe),
        el('td', {}, b.assenti.join(', ')),
        el('td', {}, testoOpzione(b.scelta, b)),
        el('td', {}, etichetta(b.scelta.tipo))))))
      : el('p', { class: 'nr-tenue' }, 'Nessuna sostituzione per il giorno scelto.'));

    svuota($('#avvisi-classi'), com.avvisi.length
      ? el('div', { class: 'nr-messaggio' }, el('strong', {}, 'Da comunicare alle classi e alle famiglie'), el('ul', {}, com.avvisi.map((a) => el('li', {}, a.testo))))
      : null);

    svuota($('#messaggi'), com.elenco.length ? com.elenco.map((c) => {
      const area = el('textarea', { 'aria-label': 'Testo per prof. ' + c.docente }, c.testo);
      area.value = c.testo;
      const link = el('a', { class: 'nr-bottone', href: S.mailto(c) }, 'Apri nella posta');
      area.addEventListener('input', () => { link.href = S.mailto({ ...c, testo: area.value }); });
      return el('article', { class: 'messaggio' },
        el('header', {}, el('h3', {}, 'prof. ' + c.docente),
          el('span', { class: 'etichetta ' + (c.richiesta ? 'conferma' : 'comunicazione') }, c.richiesta ? 'Richiesta' : 'Comunicazione'),
          el('span', { class: c.email ? '' : 'nr-tenue' }, c.email || 'indirizzo mancante')),
        el('p', { class: 'oggetto' }, el('strong', {}, 'Oggetto: '), c.oggetto),
        area,
        el('div', { class: 'riga' }, link,
          el('button', {
            type: 'button', class: 'nr-bottone',
            onclick: async (ev) => {
              try { await navigator.clipboard.writeText(area.value); ev.target.textContent = 'Testo copiato'; }
              catch { area.select(); document.execCommand('copy'); ev.target.textContent = 'Testo copiato'; }
              setTimeout(() => { ev.target.textContent = 'Copia il testo'; }, 2000);
            },
          }, 'Copia il testo')));
    }) : el('p', { class: 'nr-tenue' }, 'Nessun docente da avvisare.'));
    disegnaStorico();
  }

  function disegnaStorico() {
    const mese = stato.data.slice(0, 7);
    const delMese = stato.storico.filter((s) => s.data.slice(0, 7) === mese);
    const conti = {};
    for (const s of delMese) {
      const c = (conti[s.docente] ||= { totale: 0, straordinari: 0, spostamenti: 0 });
      c.totale++;
      if (s.tipo === 'straordinario') c.straordinari++;
      if (s.tipo === 'anticipo' || s.tipo === 'posticipo') c.spostamenti++;
    }
    const nomeMese = new Date(stato.data + 'T12:00:00').toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
    const righe = Object.entries(conti).sort((a, b) => b[1].straordinari - a[1].straordinari || b[1].totale - a[1].totale);
    svuota($('#storico'), righe.length ? el('div', { class: 'scorre' }, el('table', { class: 'nr-tabella' },
      el('caption', { class: 'nr-tenue' }, 'Mese di ' + nomeMese),
      el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Docente'), el('th', { scope: 'col', class: 'numero' }, 'Sostituzioni'), el('th', { scope: 'col', class: 'numero' }, 'Di cui straordinari'), el('th', { scope: 'col', class: 'numero' }, 'Spostamenti'))),
      el('tbody', {}, righe.map(([n, c]) => el('tr', {}, el('td', {}, n), el('td', { class: 'numero' }, c.totale), el('td', { class: 'numero' }, c.straordinari), el('td', { class: 'numero' }, c.spostamenti))))))
      : el('p', { class: 'nr-tenue' }, `Nessuna sostituzione registrata nel mese di ${nomeMese}.`));
  }

  $('#registra').addEventListener('click', () => {
    if (!risultato || risultato.errore) return;
    const voci = risultato.buchi.filter((b) => b.scelta.docente).map((b) => ({
      data: risultato.data, ora: b.h, classe: b.classe, docente: b.scelta.docente, tipo: b.scelta.tipo, da: b.scelta.da || null, assenti: b.assenti,
    }));
    const prima = stato.storico.length;
    stato.storico = stato.storico.filter((s) => s.data !== risultato.data).concat(voci);
    salva();
    disegnaStorico();
    const sostituite = prima - (stato.storico.length - voci.length);
    avviso('riuscito', `Registrate ${voci.length} sostituzioni di ${S.dataLunga(risultato.data)}.` + (sostituite > 0 ? ' Quelle registrate prima per lo stesso giorno sono state sostituite.' : ''));
  });

  $('#esporta-storico').addEventListener('click', () => {
    const csv = ['data;ora;classe;docente;tipo;ora di partenza;assenti']
      .concat(stato.storico.map((s) => [s.data, S.oraRomana(s.ora), s.classe, s.docente, S.TIPI[s.tipo].nome, s.da ? S.oraRomana(s.da) : '', s.assenti.join(', ')].join(';')))
      .join('\r\n');
    scarica(`storico-supplenze-${oggiISO()}.csv`, '\ufeff' + csv, 'text/csv');
  });
  $('#svuota-storico').addEventListener('click', () => {
    if (!stato.storico.length) return;
    if (!confirm(`Cancello tutte le ${stato.storico.length} sostituzioni registrate? Non si può annullare: se ti servono, prima esporta lo storico.`)) return;
    stato.storico = [];
    salva();
    disegnaStorico();
    avviso('riuscito', 'Storico svuotato.');
  });

  $('#stampa').addEventListener('click', () => window.print());

  vai(stato.orario ? (stato.passo || 1) : 1);
})();
