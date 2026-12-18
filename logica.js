/* Orario Supplenze – calcolo delle proposte di sostituzione e testi delle comunicazioni.
   Nessuna dipendenza: si usa nel browser e in Node per i test. */
(function (root) {
  'use strict';

  const ROMANI = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

  // Ordine di preferenza: più basso il costo, prima la proposta.
  // azione: 'conferma' = serve l'approvazione del docente; 'comunicazione' = basta comunicarlo;
  //         'famiglie' = cambia l'orario della classe; 'nessuna' = ora scoperta.
  const TIPI = {
    uscita:        { costo: 1,   azione: 'famiglie',      nome: 'Uscita anticipata' },
    ingresso:      { costo: 1,   azione: 'famiglie',      nome: 'Ingresso posticipato' },
    anticipo:      { costo: 2,   azione: 'conferma',      nome: "Spostamento dell'ultima ora" },
    posticipo:     { costo: 3,   azione: 'conferma',      nome: 'Spostamento della prima ora' },
    disponibile:   { costo: 4,   azione: 'comunicazione', nome: 'Docente disponibile' },
    potenziamento: { costo: 5,   azione: 'comunicazione', nome: 'Ora di potenziamento' },
    straordinario: { costo: 20,  azione: 'conferma',      nome: 'Ora libera, in straordinario' },
    scoperta:      { costo: 100, azione: 'nessuna',       nome: 'Nessuna copertura' },
  };
  const TEMPO_MASSIMO = 1500; // millisecondi

  const oraRomana = (h) => ROMANI[h - 1] || String(h);

  function giornoSettimana(iso) {
    const d = new Date(iso + 'T12:00:00');
    return (d.getDay() + 6) % 7; // lunedì = 0
  }

  function nelPeriodo(a, data, h) {
    if (data < a.dal || data > (a.al || a.dal)) return false;
    if (a.oraDa == null) return true;
    return h >= a.oraDa && h <= (a.oraA ?? a.oraDa);
  }

  function chiaveOpzione(o) {
    return [o.tipo, o.docente || '', o.da || ''].join('|');
  }

  // Conteggi dallo storico (mese della data): straordinari e sostituzioni per docente
  function conteggiStorico(storico, data) {
    const mese = data.slice(0, 7);
    const straordinari = {}, sostituzioni = {};
    for (const s of storico || []) {
      if (!s.data || s.data.slice(0, 7) !== mese || !s.docente) continue;
      sostituzioni[s.docente] = (sostituzioni[s.docente] || 0) + 1;
      if (s.tipo === 'straordinario') straordinari[s.docente] = (straordinari[s.docente] || 0) + 1;
    }
    return { straordinari, sostituzioni };
  }

  /**
   * orario: come prodotto da OrarioXlsx.leggiOrario
   * assenze: { docenti: [{nome, dal, al, oraDa, oraA}], classi: [{classe, dal, al, oraDa, oraA}] }
   * data: 'AAAA-MM-GG'
   * opz: { oggi: 'AAAA-MM-GG', storico: [], bloccate: {idBuco: chiave}, rifiutate: {idBuco: [chiavi]} }
   */
  function analizza(orario, assenze, data, opz = {}) {
    const g = giornoSettimana(data);
    if (g >= orario.giorni.length || !orario.ore[g]) {
      return { errore: 'Nel giorno scelto non ci sono lezioni. Scegli un giorno da ' + orario.giorni[0] + ' a ' + orario.giorni[orario.giorni.length - 1] + '.' };
    }
    const nOre = orario.ore[g];
    const futura = !!opz.oggi && data > opz.oggi;
    const bloccate = opz.bloccate || {};
    const rifiutate = opz.rifiutate || {};
    const conti = conteggiStorico(opz.storico, data);
    const assDoc = assenze.docenti || [], assCl = assenze.classi || [];

    const docAss = (nome, h) => assDoc.some((a) => a.nome === nome && nelPeriodo(a, data, h));
    const clAss = (c, h) => assCl.some((a) => a.classe === c && nelPeriodo(a, data, h));
    const cella = (d, h) => (d.celle[g] || [])[h - 1] || null;
    const curricolari = orario.docenti.filter((d) => !d.sostegno);

    // Lezioni di ogni classe nel giorno (solo docenti curricolari)
    const lezioni = {};
    for (const d of curricolari) for (let h = 1; h <= nOre; h++) {
      const c = cella(d, h);
      if (c && c.t === 'C') ((lezioni[c.c] ||= {})[h] ||= []).push({ d, co: !!c.co });
    }

    // Ore scoperte e situazioni che non richiedono sostituzione
    const buchi = [], note = [], perChiave = {};
    for (const d of orario.docenti) for (let h = 1; h <= nOre; h++) {
      const c = cella(d, h);
      if (!docAss(d.nome, h) || !c || c.t !== 'C') continue;
      if (clAss(c.c, h)) { note.push({ docente: d.nome, h, classe: c.c, motivo: 'classe-assente' }); continue; }
      if (d.sostegno) { note.push({ docente: d.nome, h, classe: c.c, motivo: 'sostegno' }); continue; }
      const altri = lezioni[c.c][h].filter((x) => x.d !== d && !docAss(x.d.nome, h)).map((x) => x.d.nome);
      if (altri.length) { note.push({ docente: d.nome, h, classe: c.c, motivo: 'compresenza', con: altri }); continue; }
      const k = c.c + '|' + h;
      if (perChiave[k]) { perChiave[k].assenti.push(d.nome); continue; }
      buchi.push(perChiave[k] = { id: data + '|' + k, h, classe: c.c, assenti: [d.nome] });
    }
    buchi.sort((a, b) => a.h - b.h || a.classe.localeCompare(b.classe, 'it', { numeric: true }));

    // Ore in cui la classe è a scuola con un docente (prima di ogni decisione)
    const tenuteBase = {};
    for (const [classe, ore] of Object.entries(lezioni)) {
      tenuteBase[classe] = new Set(Object.keys(ore).map(Number).filter((h) => !clAss(classe, h)));
    }
    // Docente che può spostare la sua ora: unico docente presente, senza compresenza
    function unicoDocente(classe, h) {
      const l = (lezioni[classe] || {})[h];
      if (!l || l.length !== 1 || l[0].co || clAss(classe, h) || docAss(l[0].d.nome, h)) return null;
      return l[0].d;
    }
    const lezionePresenteDopo = (classe, h) => [...(tenuteBase[classe] || [])].some((x) => x > h && unicoDocenteOCopertura(classe, x));
    function unicoDocenteOCopertura(classe, x) {
      return (lezioni[classe][x] || []).some((l) => !docAss(l.d.nome, x));
    }

    function disponibilita(d, h, st) {
      if (st.usati.has(d.nome + '|' + h)) return null;
      if (docAss(d.nome, h)) return null;
      if (st.liberati.has(d.nome + '|' + h)) return { tipo: 'disponibile', nota: 'ora liberata dallo spostamento' };
      const c = cella(d, h);
      if (!c) {
        const giorno = d.celle[g] || [];
        const prima = giorno.slice(0, h - 1).some((x) => x && x.t !== 'X');
        const dopo = giorno.slice(h).some((x) => x && x.t !== 'X');
        return { tipo: 'straordinario', nota: prima && dopo ? 'ora buca' : 'fuori dal suo orario' };
      }
      if (c.t === 'P') return { tipo: 'potenziamento' };
      if (c.t === 'C' && clAss(c.c, h)) return { tipo: 'disponibile', nota: 'la sua classe ' + c.c + ' è assente' };
      return null;
    }

    function costoDi(o) {
      let c = TIPI[o.tipo].costo;
      if (o.docente) {
        c += 0.01 * (conti.sostituzioni[o.docente] || 0);
        if (o.tipo === 'straordinario') c += 0.5 * (conti.straordinari[o.docente] || 0);
        if (o.nota === 'fuori dal suo orario') c += 0.2;
      }
      return Math.round(c * 1000) / 1000;
    }

    function candidati(b, st) {
      const out = [];
      const { classe, h } = b;
      if (!lezionePresenteDopo(classe, h)) out.push({ tipo: 'uscita' });
      if (futura) out.push({ tipo: 'ingresso' });
      for (const L of [...(tenuteBase[classe] || [])].sort((a, z) => a - z)) {
        if (L === h) continue;
        const x = unicoDocente(classe, L);
        if (!x) continue;
        const tipo = L > h ? 'anticipo' : (futura ? 'posticipo' : null);
        if (!tipo || !disponibilita(x, h, st)) continue;
        // Solo l'ultima (o la prima) lezione che la classe fa davvero: altrimenti resterebbe un buco
        const altre = [...tenuteBase[classe]].filter((y) => (tipo === 'anticipo' ? y > L : y < L) && !perChiave[classe + '|' + y]);
        if (altre.length) continue;
        out.push({ tipo, docente: x.nome, da: L, sostegno: x.sostegno });
      }
      for (const d of orario.docenti) {
        const disp = disponibilita(d, h, st);
        if (disp) out.push({ tipo: disp.tipo, docente: d.nome, nota: disp.nota, sostegno: d.sostegno });
      }
      out.push({ tipo: 'scoperta' });
      for (const o of out) { o.costo = costoDi(o); o.chiave = chiaveOpzione(o); }
      return out.sort((a, z) => a.costo - z.costo || (a.docente || '').localeCompare(z.docente || '', 'it'));
    }

    // ---------- Piani per classe ----------
    // Un piano dice da che ora a che ora la classe resta a scuola (s..e), quali ore scoperte
    // diventano uscita o ingresso, quali lezioni si spostano dentro le ore scoperte e quali
    // ore scoperte restano da coprire con un sostituto.
    const SPOSTA = ['uscita', 'ingresso', 'anticipo', 'posticipo'];
    const perClasse = {};
    buchi.forEach((b) => (perClasse[b.classe] ||= []).push(b));
    const rifiutata = (b, chiave) => (rifiutate[b.id] || []).includes(chiave);
    const stBase = { usati: new Set(), liberati: new Set() };

    function pianiDi(classe, conBlocchi) {
      const gb = perClasse[classe];
      const oreBuco = new Set(gb.map((b) => b.h));
      const tenute = [...tenuteBase[classe]].sort((a, z) => a - z);
      const presenti = tenute.filter((h) => !oreBuco.has(h));
      const piani = [];
      const blocco = (b) => conBlocchi && bloccate[b.id];
      for (const s of futura ? tenute : [tenute[0]]) for (const e of tenute) {
        if (e < s) continue;
        const fuori = presenti.filter((h) => h < s || h > e);
        if (fuori.some((h) => !unicoDocente(classe, h))) continue;
        const dentro = gb.filter((b) => b.h >= s && b.h <= e);
        if (fuori.length > dentro.length) continue;
        if (!dentro.length && !presenti.some((h) => h >= s && h <= e)) continue; // la classe resterebbe a casa
        const esclusi = [];
        let ok = true;
        for (const b of gb.filter((x) => x.h < s || x.h > e)) {
          const tipo = b.h > e ? 'uscita' : 'ingresso';
          const chiave = tipo + '||';
          if (rifiutata(b, chiave) || (blocco(b) && blocco(b) !== chiave)) { ok = false; break; }
          esclusi.push({ b, o: { tipo, costo: TIPI[tipo].costo, chiave } });
        }
        if (!ok) continue;
        // Lezioni da spostare dentro le ore scoperte: tutte le combinazioni possibili
        const mosse = [];
        (function assegna(k, liberi) {
          if (piani.length > 400) return;
          if (k === fuori.length) {
            const sostituti = dentro.filter((b) => !mosse.some((m) => m.b === b));
            for (const b of sostituti) {
              const bl = blocco(b);
              if (bl && SPOSTA.some((t) => bl.startsWith(t + '|'))) return; // fissato uno spostamento non presente
            }
            const costo = esclusi.reduce((a, x) => a + x.o.costo, 0) + mosse.reduce((a, m) => a + m.o.costo, 0);
            piani.push({ classe, s, e, esclusi: esclusi.slice(), mosse: mosse.slice(), sostituti, costo });
            return;
          }
          const L = fuori[k];
          const x = unicoDocente(classe, L);
          for (const b of liberi) {
            if (!disponibilita(x, b.h, stBase)) continue;
            const o = { tipo: L > b.h ? 'anticipo' : 'posticipo', docente: x.nome, da: L, sostegno: x.sostegno };
            o.costo = costoDi(o); o.chiave = chiaveOpzione(o);
            if (rifiutata(b, o.chiave) || (blocco(b) && blocco(b) !== o.chiave)) continue;
            mosse.push({ b, o });
            assegna(k + 1, liberi.filter((y) => y !== b));
            mosse.pop();
          }
        })(0, dentro);
      }
      // Prima il piano senza cambi d'orario, poi i più economici
      return piani.sort((a, z) => (a.esclusi.length + a.mosse.length) - (z.esclusi.length + z.mosse.length) || a.costo - z.costo);
    }

    // Costo di una combinazione di piani: spostamenti + sostituti assegnati ora per ora
    function valuta(scelti, conBlocchi) {
      const st = { usati: new Set(), liberati: new Set() };
      const scelte = new Map();
      let costo = 0;
      for (const p of scelti) {
        costo += p.costo;
        for (const { b, o } of p.esclusi) scelte.set(b, o);
        for (const { b, o } of p.mosse) {
          const k = o.docente + '|' + b.h;
          if (st.usati.has(k)) return null;
          st.usati.add(k);
          st.liberati.add(o.docente + '|' + o.da);
          scelte.set(b, o);
        }
      }
      const daCoprire = scelti.flatMap((p) => p.sostituti);
      const ore = [...new Set(daCoprire.map((b) => b.h))];
      for (const h of ore) {
        const qui = daCoprire.filter((b) => b.h === h);
        // Sostituzioni fissate da chi organizza
        for (const b of qui) {
          const bl = conBlocchi && bloccate[b.id];
          if (!bl) continue;
          if (bl === 'scoperta||') { scelte.set(b, { tipo: 'scoperta', costo: TIPI.scoperta.costo, chiave: bl }); costo += TIPI.scoperta.costo; continue; }
          const nome = bl.split('|')[1];
          const d = orario.docenti.find((x) => x.nome === nome);
          const disp = d && disponibilita(d, h, st);
          if (!disp || chiaveOpzione({ tipo: disp.tipo, docente: nome }) !== bl) return null;
          const o = { tipo: disp.tipo, docente: nome, nota: disp.nota, sostegno: d.sostegno };
          o.costo = costoDi(o); o.chiave = bl;
          st.usati.add(nome + '|' + h);
          scelte.set(b, o);
          costo += o.costo;
        }
        // Gli altri: i docenti più convenienti, prima le ore con meno alternative
        const liberi = [];
        for (const d of orario.docenti) {
          const disp = disponibilita(d, h, st);
          if (!disp) continue;
          const o = { tipo: disp.tipo, docente: d.nome, nota: disp.nota, sostegno: d.sostegno };
          o.costo = costoDi(o); o.chiave = chiaveOpzione(o);
          liberi.push(o);
        }
        liberi.sort((a, z) => a.costo - z.costo || a.docente.localeCompare(z.docente, 'it'));
        const restanti = qui.filter((b) => !scelte.has(b))
          .map((b) => ({ b, ammessi: liberi.filter((o) => !rifiutata(b, o.chiave)) }))
          .sort((x, y) => x.ammessi.length - y.ammessi.length);
        const presi = new Set();
        for (const { b, ammessi } of restanti) {
          const o = ammessi.find((x) => !presi.has(x.docente));
          if (o) { presi.add(o.docente); scelte.set(b, o); costo += o.costo; }
          else { scelte.set(b, { tipo: 'scoperta', costo: TIPI.scoperta.costo, chiave: 'scoperta||' }); costo += TIPI.scoperta.costo; }
        }
      }
      return { costo, scelte };
    }

    function cerca(conBlocchi) {
      const classi = Object.keys(perClasse);
      const elenchi = classi.map((c) => pianiDi(c, conBlocchi));
      if (elenchi.some((l) => !l.length)) return null;
      let combinazioni = 1;
      for (const l of elenchi) combinazioni = Math.min(combinazioni * l.length, 1e9);
      let migliore = null;
      if (combinazioni <= 20000) {
        // Tutte le combinazioni
        const scelti = [];
        (function prova(i) {
          if (i === elenchi.length) {
            const v = valuta(scelti, conBlocchi);
            if (v && (!migliore || v.costo < migliore.costo - 1e-9)) migliore = { ...v, piani: scelti.slice() };
            return;
          }
          for (const p of elenchi[i]) { scelti[i] = p; prova(i + 1); }
        })(0);
        return migliore && { ...migliore, esatta: true };
      }
      // Troppe: si migliora una classe alla volta finché si può
      let scelti = elenchi.map((l) => l[0]);
      migliore = valuta(scelti, conBlocchi);
      if (!migliore) {
        for (let i = 0; i < elenchi.length && !migliore; i++) for (const p of elenchi[i]) {
          const prova = scelti.slice(); prova[i] = p;
          const v = valuta(prova, conBlocchi);
          if (v) { scelti = prova; migliore = v; break; }
        }
        if (!migliore) return null;
      }
      const inizio = Date.now();
      for (let giro = 0, meglio = true; meglio && giro < 40 && Date.now() - inizio < TEMPO_MASSIMO; giro++) {
        meglio = false;
        for (let i = 0; i < elenchi.length; i++) for (const p of elenchi[i]) {
          if (p === scelti[i]) continue;
          const prova = scelti.slice(); prova[i] = p;
          const v = valuta(prova, conBlocchi);
          if (v && v.costo < migliore.costo - 1e-9) { migliore = v; scelti = prova; meglio = true; }
        }
      }
      return { ...migliore, piani: scelti, esatta: false };
    }

    let esito = cerca(true);
    let conflitto = false;
    if (!esito) { conflitto = true; esito = cerca(false); }
    const scelte = buchi.map((b) => (esito && esito.scelte.get(b)) || { tipo: 'scoperta', costo: TIPI.scoperta.costo, chiave: 'scoperta||' });

    // Ore effettive delle classi che cambiano orario
    const classiModificate = [];
    for (const p of esito ? esito.piani : []) {
      if (!p.esclusi.length && !p.mosse.length) continue;
      const tolte = new Set([...p.esclusi.map((x) => x.b.h), ...p.mosse.map((m) => m.o.da)]);
      const tenute = [...tenuteBase[p.classe]].filter((h) => !tolte.has(h));
      const base = [...tenuteBase[p.classe]];
      classiModificate.push({
        classe: p.classe,
        prima: tenute.length ? Math.min(...tenute) : null, ultima: tenute.length ? Math.max(...tenute) : null,
        primaBase: Math.min(...base), ultimaBase: Math.max(...base),
      });
    }

    const stVuoto = { usati: new Set(), liberati: new Set() };
    return {
      data, g, giorno: orario.giorni[g], nOre, futura,
      buchi: buchi.map((b, i) => {
        const opzioni = candidati(b, stVuoto);
        const scelta = scelte[i];
        if (!opzioni.some((o) => o.chiave === scelta.chiave)) opzioni.unshift(scelta);
        return {
          ...b, scelta, opzioni,
          bloccata: bloccate[b.id] || null,
          rifiutate: rifiutate[b.id] || [],
        };
      }),
      note,
      classiModificate,
      costo: esito ? Math.round(esito.costo * 100) / 100 : null,
      esatta: !!(esito && esito.esatta),
      conflitto,
      conti,
    };
  }

  // ---------- Testi ----------
  function dataLunga(iso) {
    const d = new Date(iso + 'T12:00:00');
    return d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
  }
  function fascia(orari, h) {
    const o = orari && orari[h - 1];
    return o && o.inizio && o.fine ? ` (${o.inizio}–${o.fine})` : '';
  }
  const ora = (h) => `${oraRomana(h)} ora`;

  function descriviOpzione(o, b, orari) {
    switch (o.tipo) {
      case 'uscita': return 'Uscita anticipata della classe';
      case 'ingresso': return 'Ingresso posticipato della classe';
      case 'anticipo': return `${o.docente}: sposta qui la sua ${ora(o.da)}${fascia(orari, o.da)}, la classe esce prima`;
      case 'posticipo': return `${o.docente}: sposta qui la sua ${ora(o.da)}${fascia(orari, o.da)}, la classe entra dopo`;
      case 'disponibile': return `${o.docente}: disponibile${o.nota ? ', ' + o.nota : ''}`;
      case 'potenziamento': return `${o.docente}: ora di potenziamento`;
      case 'straordinario': return `${o.docente}: ${o.nota || 'ora libera'}, straordinario`;
      default: return 'Nessuna copertura';
    }
  }

  /**
   * Comunicazioni per i docenti coinvolti.
   * risultato: da analizza; impostazioni: { orari: [{inizio, fine}], firma, email: {nome: indirizzo} }
   */
  function comunicazioni(risultato, impostazioni = {}) {
    const orari = impostazioni.orari || [];
    const quando = dataLunga(risultato.data);
    const perDocente = new Map();
    for (const b of risultato.buchi) {
      const o = b.scelta;
      if (!o.docente) continue;
      if (!perDocente.has(o.docente)) perDocente.set(o.docente, []);
      perDocente.get(o.docente).push({ b, o });
    }
    const uscite = new Map(risultato.classiModificate.map((c) => [c.classe, c]));
    const elenco = [];
    for (const [docente, voci] of perDocente) {
      voci.sort((x, y) => x.b.h - y.b.h);
      const paragrafi = [];
      let richiesta = false;
      for (const { b, o } of voci) {
        const al = `${b.assenti.length > 1 ? 'dei docenti' : 'di'} ${b.assenti.map((n) => 'prof. ' + n).join(', ')}`;
        if (o.tipo === 'potenziamento' || o.tipo === 'disponibile') {
          const motivo = o.tipo === 'potenziamento' ? "avendo tu un'ora di potenziamento" : 'essendo tu disponibile in quell\'ora';
          paragrafi.push(`vista la necessità di fare una sostituzione, ${motivo}, ti è stata assegnata la classe ${b.classe} ${quando}, alla ${ora(b.h)}${fascia(orari, b.h)}, al posto ${al}.`);
        } else if (o.tipo === 'straordinario') {
          richiesta = true;
          paragrafi.push(`vista la necessità di fare una sostituzione, saresti disponibile a svolgere attività di sostituzione a pagamento, in straordinario, nella classe ${b.classe} ${quando}, alla ${ora(b.h)}${fascia(orari, b.h)}?`);
        } else if (o.tipo === 'anticipo' || o.tipo === 'posticipo') {
          richiesta = true;
          const c = uscite.get(b.classe);
          let effetto = '';
          if (c && o.tipo === 'anticipo' && c.ultima) effetto = ` In questo modo la classe uscirà al termine della ${ora(c.ultima)}${orari[c.ultima - 1] && orari[c.ultima - 1].fine ? ', alle ' + orari[c.ultima - 1].fine : ''}.`;
          if (c && o.tipo === 'posticipo' && c.prima) effetto = ` In questo modo la classe entrerà alla ${ora(c.prima)}${orari[c.prima - 1] && orari[c.prima - 1].inizio ? ', alle ' + orari[c.prima - 1].inizio : ''}.`;
          paragrafi.push(`saresti disponibile a spostare la tua ${ora(o.da)}${fascia(orari, o.da)} con la classe ${b.classe} di ${quando} nella ${ora(b.h)}${fascia(orari, b.h)}, per coprire l'assenza ${al}?${effetto}`);
        }
      }
      const corpo = paragrafi.length === 1
        ? paragrafi[0]
        : paragrafi.map((p, i) => (i === 0 ? p : p.charAt(0).toUpperCase() + p.slice(1))).join('\n\n');
      const testo = `Gentile prof. ${docente},\n\n${corpo}\n\n${richiesta ? 'Ti chiedo di rispondere a questo messaggio per confermare.\n\n' : ''}Grazie,\n${impostazioni.firma || 'Il responsabile dell\'orario'}`;
      elenco.push({
        docente,
        email: (impostazioni.email || {})[docente] || '',
        richiesta,
        oggetto: richiesta ? `Richiesta di disponibilità per ${quando}` : `Sostituzione di ${quando}`,
        testo,
        voci: voci.map(({ b, o }) => ({ h: b.h, classe: b.classe, tipo: o.tipo, da: o.da || null, assenti: b.assenti })),
      });
    }
    elenco.sort((a, z) => (z.richiesta - a.richiesta) || a.docente.localeCompare(z.docente, 'it'));

    // Avvisi per le classi che entrano dopo o escono prima
    const avvisi = risultato.classiModificate.map((c) => {
      const parti = [];
      if (c.ultima == null) return { classe: c.classe, testo: `La classe ${c.classe} non ha lezioni ${quando}.` };
      if (c.ultima < c.ultimaBase) parti.push(`esce al termine della ${ora(c.ultima)}${orari[c.ultima - 1] && orari[c.ultima - 1].fine ? ' (' + orari[c.ultima - 1].fine + ')' : ''}`);
      if (c.prima > c.primaBase) parti.push(`entra alla ${ora(c.prima)}${orari[c.prima - 1] && orari[c.prima - 1].inizio ? ' (' + orari[c.prima - 1].inizio + ')' : ''}`);
      return parti.length ? { classe: c.classe, testo: `La classe ${c.classe} ${parti.join(' ed ')} ${quando}.` } : null;
    }).filter(Boolean);

    return { elenco, avvisi };
  }

  function mailto(c) {
    return `mailto:${encodeURIComponent(c.email || '')}?subject=${encodeURIComponent(c.oggetto)}&body=${encodeURIComponent(c.testo)}`;
  }

  // Anagrafica: righe "nome;email" (accetta anche virgola o tabulazione, con o senza intestazione)
  function leggiAnagrafica(testo) {
    const email = {};
    for (const riga of String(testo).split(/\r?\n/)) {
      const parti = riga.split(/[;,\t]/).map((s) => s.trim().replace(/^"|"$/g, ''));
      if (parti.length < 2) continue;
      const indirizzo = parti.find((p) => /@/.test(p));
      const nome = parti.find((p) => p && !/@/.test(p));
      if (indirizzo && nome && !/^nome$/i.test(nome)) email[nome] = indirizzo;
    }
    return email;
  }

  const api = { TIPI, analizza, comunicazioni, descriviOpzione, mailto, leggiAnagrafica, oraRomana, giornoSettimana, chiaveOpzione, dataLunga };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Supplenze = api;
})(typeof window !== 'undefined' ? window : globalThis);
