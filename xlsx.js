/* Orario Supplenze – lettura dell'orario da un file Excel (.xlsx), senza librerie esterne.
   Funziona nel browser (anche aperto con doppio clic) e in Node per i test. */
(function (root) {
  'use strict';

  // ---------- ZIP ----------
  async function inflateRaw(dati) {
    const flusso = new Blob([dati]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(flusso).arrayBuffer());
  }

  function apriZip(buffer) {
    const dv = new DataView(buffer);
    let fine = buffer.byteLength - 22;
    while (fine >= 0 && dv.getUint32(fine, true) !== 0x06054b50) fine--;
    if (fine < 0) throw new Error('Il file non è un .xlsx valido. Aprilo in Excel e salvalo come "Cartella di lavoro di Excel (.xlsx)".');
    const n = dv.getUint16(fine + 10, true);
    let p = dv.getUint32(fine + 16, true);
    const voci = {};
    const dec = new TextDecoder();
    for (let i = 0; i < n; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const metodo = dv.getUint16(p + 10, true);
      const compresso = dv.getUint32(p + 20, true);
      const lNome = dv.getUint16(p + 28, true), lExtra = dv.getUint16(p + 30, true), lCommento = dv.getUint16(p + 32, true);
      const locale = dv.getUint32(p + 42, true);
      const nome = dec.decode(new Uint8Array(buffer, p + 46, lNome));
      voci[nome] = { metodo, compresso, locale };
      p += 46 + lNome + lExtra + lCommento;
    }
    return {
      ha: (nome) => nome in voci,
      async testo(nome) {
        const v = voci[nome];
        if (!v) return null;
        const ln = dv.getUint16(v.locale + 26, true), le = dv.getUint16(v.locale + 28, true);
        const dati = new Uint8Array(buffer, v.locale + 30 + ln + le, v.compresso);
        const grezzi = v.metodo === 0 ? dati : await inflateRaw(dati);
        return dec.decode(grezzi);
      },
    };
  }

  // ---------- XML minimo ----------
  const ENTITA = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  function decodifica(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
      if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
      return ENTITA[e] ?? m;
    });
  }
  function attributo(tag, nome) {
    const m = tag.match(new RegExp('\\s' + nome + '="([^"]*)"'));
    return m ? decodifica(m[1]) : null;
  }
  function testiT(xml) {
    let s = '';
    for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) s += decodifica(m[1]);
    return s;
  }

  function colonna(rif) {
    const lettere = rif.match(/^[A-Z]+/)[0];
    let n = 0;
    for (const c of lettere) n = n * 26 + (c.charCodeAt(0) - 64);
    return n; // A = 1
  }

  // Colore di sfondo → significato
  function significatoColore(rgb) {
    if (!rgb || rgb.length < 6) return null;
    const h = rgb.slice(-6);
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    if (r > 180 && g < 90 && b < 90) return 'fuori';          // rosso: non in servizio
    if (g > 150 && r < 170 && b < 120) return 'compresenza';  // verde
    return null;
  }

  async function leggiCartella(buffer) {
    const zip = apriZip(buffer);
    const condivise = [];
    const xmlSS = await zip.testo('xl/sharedStrings.xml');
    if (xmlSS) for (const m of xmlSS.matchAll(/<si>([\s\S]*?)<\/si>/g)) condivise.push(testiT(m[1]));

    // Stili: indice di stile → significato del riempimento
    const xmlStili = (await zip.testo('xl/styles.xml')) || '';
    const riempimenti = [];
    const bloccoFill = (xmlStili.match(/<fills[^>]*>([\s\S]*?)<\/fills>/) || [])[1] || '';
    for (const m of bloccoFill.matchAll(/<fill>([\s\S]*?)<\/fill>|<fill\/>/g)) {
      const fg = (m[1] || '').match(/<fgColor[^>]*\/?>/);
      riempimenti.push(significatoColore(fg ? attributo(fg[0], 'rgb') : null));
    }
    const stili = [];
    const bloccoXf = (xmlStili.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/) || [])[1] || '';
    for (const m of bloccoXf.matchAll(/<xf\b[^>]*>/g)) stili.push(riempimenti[+(attributo(m[0], 'fillId') || 0)] || null);

    // Fogli con nome
    const xmlWb = await zip.testo('xl/workbook.xml');
    const xmlRel = (await zip.testo('xl/_rels/workbook.xml.rels')) || '';
    const rel = {};
    for (const m of xmlRel.matchAll(/<Relationship\b[^>]*>/g)) rel[attributo(m[0], 'Id')] = attributo(m[0], 'Target');
    const fogli = [];
    for (const m of xmlWb.matchAll(/<sheet\b[^>]*>/g)) {
      let dest = rel[attributo(m[0], 'r:id')] || '';
      dest = dest.replace(/^\/?xl\//, '');
      const xml = await zip.testo('xl/' + dest);
      if (!xml) continue;
      const celle = {}; // riga -> colonna -> {v, colore}
      for (const c of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const tag = '<c' + c[1] + '>';
        const rif = attributo(tag, 'r');
        if (!rif) continue;
        const tipo = attributo(tag, 't');
        const corpo = c[2] || '';
        let v = '';
        const vm = corpo.match(/<v>([\s\S]*?)<\/v>/);
        if (tipo === 's' && vm) v = condivise[+vm[1]] ?? '';
        else if (tipo === 'inlineStr') v = testiT(corpo);
        else if (vm) v = decodifica(vm[1]);
        const riga = +rif.match(/\d+/)[0];
        (celle[riga] ||= {})[colonna(rif)] = { v: String(v).trim(), colore: stili[+(attributo(tag, 's') || 0)] || null };
      }
      fogli.push({ nome: attributo(m[0], 'name') || dest, celle });
    }
    return fogli;
  }

  // ---------- Interpretazione dell'orario ----------
  const ROMANI = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10 };
  const GIORNI = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
  const NOMI_GIORNI = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];

  function numeroOra(v) {
    const s = String(v).trim().toUpperCase().replace(/\.$/, '');
    if (ROMANI[s]) return ROMANI[s];
    if (/^\d{1,2}$/.test(s) && +s >= 1 && +s <= 10) return +s;
    return null;
  }
  function indiceGiorno(v) {
    const s = String(v).toLowerCase().normalize('NFD').replace(/[^a-z]/g, '');
    return GIORNI.findIndex((g) => s.startsWith(g));
  }

  function normClasse(s) {
    const t = String(s).replace(/\s+/g, '');
    const m = t.match(/^(\d+)([A-Za-z].*)$/);
    if (!m) return t;
    return m[1] + ' ' + m[2].charAt(0).toUpperCase() + m[2].slice(1).toLowerCase();
  }

  function interpretaCella(c) {
    const v = c ? c.v : '';
    const colore = c ? c.colore : null;
    if (!v) return colore === 'fuori' ? { t: 'X' } : null;
    if (/^p$/i.test(v)) return { t: 'P' };
    if (/^\d+\s*[A-Za-z]/.test(v)) {
      const cella = { t: 'C', c: normClasse(v) };
      if (colore === 'compresenza') cella.co = true;
      return cella;
    }
    return { t: 'A', s: v }; // altro impegno: occupato
  }

  function interpretaFoglio(foglio) {
    const righe = Object.keys(foglio.celle).map(Number).sort((a, b) => a - b);
    // Riga delle ore: quella con più numeri d'ora
    let rigaOre = null, migliore = 0;
    for (const r of righe) {
      const n = Object.values(foglio.celle[r]).filter((c) => numeroOra(c.v)).length;
      if (n > migliore) { migliore = n; rigaOre = r; }
    }
    if (!rigaOre || migliore < 5) return null;
    // Riga dei giorni: la più vicina sopra con nomi di giorni
    let rigaGiorni = null;
    for (const r of righe.filter((x) => x < rigaOre).reverse()) {
      if (Object.values(foglio.celle[r]).some((c) => indiceGiorno(c.v) >= 0)) { rigaGiorni = r; break; }
    }
    if (!rigaGiorni) return null;
    const inizioGiorno = Object.entries(foglio.celle[rigaGiorni])
      .map(([col, c]) => [+col, indiceGiorno(c.v)]).filter(([, g]) => g >= 0).sort((a, b) => a[0] - b[0]);
    const mappa = {}; // colonna -> [giorno, ora]
    for (const [col, c] of Object.entries(foglio.celle[rigaOre])) {
      const h = numeroOra(c.v);
      if (!h) continue;
      const g = inizioGiorno.filter(([cg]) => cg <= +col).pop();
      if (g) mappa[col] = [g[1], h];
    }
    const primaOra = Math.min(...Object.keys(mappa).map(Number));
    const candidate = righe.filter((x) => x > rigaOre)
      .flatMap((r) => Object.entries(foglio.celle[r]).filter(([col, c]) => +col < primaOra && c.v).map(([col]) => +col));
    const colNome = candidate.length ? Math.min(...candidate) : 1;
    const docenti = [];
    for (const r of righe.filter((x) => x > rigaOre)) {
      const nome = foglio.celle[r][colNome] && foglio.celle[r][colNome].v;
      if (!nome) continue;
      const celle = {};
      for (const [col, [g, h]] of Object.entries(mappa)) {
        (celle[g] ||= [])[h - 1] = interpretaCella(foglio.celle[r][col]);
      }
      docenti.push({ nome: nome.replace(/\s+/g, ' ').trim(), celle });
    }
    const ore = {};
    for (const [g, h] of Object.values(mappa)) ore[g] = Math.max(ore[g] || 0, h);
    return { docenti, ore };
  }

  async function leggiOrario(buffer) {
    const fogli = await leggiCartella(buffer);
    const ore = {};
    const perNome = new Map();
    const fogliUsati = [];
    for (const f of fogli) {
      const o = interpretaFoglio(f);
      if (!o || !o.docenti.length) continue;
      const sostegno = /sosteg/i.test(f.nome);
      const celle = o.docenti.flatMap((d) => Object.values(d.celle).flat());
      fogliUsati.push({
        nome: f.nome, docenti: o.docenti.length, sostegno,
        fuori: celle.filter((c) => c && c.t === 'X').length,
        compresenze: celle.filter((c) => c && c.co).length,
      });
      for (const [g, n] of Object.entries(o.ore)) ore[g] = Math.max(ore[g] || 0, n);
      for (const d of o.docenti) {
        const esistente = perNome.get(d.nome);
        if (!esistente) { perNome.set(d.nome, { nome: d.nome, sostegno, celle: d.celle }); continue; }
        for (const [g, lista] of Object.entries(d.celle)) {
          const dest = (esistente.celle[g] ||= []);
          lista.forEach((c, i) => { if (c && (!dest[i] || dest[i].t === 'X')) dest[i] = c; });
        }
      }
    }
    if (!perNome.size) throw new Error('Non ho trovato l\'orario nel file. Serve una riga con i giorni (Lunedì, Martedì…), sotto una riga con le ore (I, II, III… oppure 1, 2, 3…) e una riga per docente con il nome nella prima colonna.');
    const nGiorni = Math.max(...Object.keys(ore).map(Number)) + 1;
    const docenti = [...perNome.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'it'));
    for (const d of docenti) {
      const celle = [];
      for (let g = 0; g < nGiorni; g++) {
        celle[g] = [];
        for (let h = 0; h < (ore[g] || 0); h++) celle[g][h] = (d.celle[g] && d.celle[g][h]) || null;
      }
      d.celle = celle;
    }
    const classi = new Set();
    for (const d of docenti) for (const giorno of d.celle) for (const c of giorno) if (c && c.t === 'C') classi.add(c.c);
    return {
      giorni: NOMI_GIORNI.slice(0, nGiorni),
      ore: Array.from({ length: nGiorni }, (_, g) => ore[g] || 0),
      docenti,
      classi: [...classi].sort((a, b) => a.localeCompare(b, 'it', { numeric: true })),
      fogli: fogliUsati,
    };
  }

  const api = { leggiOrario, normClasse, apriZip };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OrarioXlsx = api;
})(typeof window !== 'undefined' ? window : globalThis);
