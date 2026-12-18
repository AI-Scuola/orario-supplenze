// node --test test/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../logica.js');
const { leggiOrario } = require('../xlsx.js');

// Orario minimo: un solo giorno (lunedì), 4 ore. Celle: 'nA' classe, 'P', '' libero, 'X' non in servizio, '+' compresenza
function orario(righe, sostegno = {}) {
  const docenti = Object.entries(righe).map(([nome, celle]) => ({
    nome,
    sostegno: !!sostegno[nome],
    celle: [celle.map((v) => {
      if (!v) return null;
      if (v === 'X') return { t: 'X' };
      if (v === 'P') return { t: 'P' };
      const c = { t: 'C', c: v.replace('+', '') };
      if (v.endsWith('+')) c.co = true;
      return c;
    })],
  }));
  return { giorni: ['Lunedì'], ore: [4], docenti, classi: [] };
}
const LUN = '2026-12-21', DOM_PRIMA = '2026-12-20';
const assente = (nome, extra = {}) => ({ nome, dal: LUN, al: LUN, oraDa: null, oraA: null, ...extra });
const tipoPer = (r, classe, h) => r.buchi.find((b) => b.classe === classe && b.h === h).scelta;

test('uscita anticipata se l\'ora scoperta è l\'ultima della classe', () => {
  const o = orario({ Rossa: ['1A', '1A', '1A', '1A'], Blu: ['', '', '', ''], Verde: ['', '', '', 'P'] });
  // Rossa assente solo alla IV ora
  const r = S.analizza(o, { docenti: [assente('Rossa', { oraDa: 4, oraA: 4 })], classi: [] }, LUN, { oggi: LUN });
  assert.equal(tipoPer(r, '1A', 4).tipo, 'uscita');
  assert.equal(r.classiModificate[0].ultima, 3);
});

test('prima priorità: chi ha l\'ultima ora la anticipa nell\'ora scoperta', () => {
  const o = orario({ Rossa: ['1A', '', '', ''], Gialla: ['', '1A', '1A', '1A'], Verde: ['P', '', '', ''] });
  const r = S.analizza(o, { docenti: [assente('Rossa')], classi: [] }, LUN, { oggi: LUN });
  const s = tipoPer(r, '1A', 1);
  assert.equal(s.tipo, 'anticipo');
  assert.equal(s.docente, 'Gialla');
  assert.equal(s.da, 4);
});

test('lo spostamento della prima ora si propone solo per i giorni futuri', () => {
  const o = orario({ Rossa: ['', '', '', '1A'], Gialla: ['1A', '1A', '1A', ''], Verde: ['', '', '', 'P'] });
  const ass = { docenti: [assente('Rossa')], classi: [] };
  const oggi = S.analizza(o, ass, LUN, { oggi: LUN });
  // IV ora scoperta è anche l'ultima: uscita anticipata
  assert.equal(tipoPer(oggi, '1A', 4).tipo, 'uscita');
  assert.ok(!oggi.buchi[0].opzioni.some((x) => x.tipo === 'posticipo' || x.tipo === 'ingresso'));
  const prima = S.analizza(o, ass, LUN, { oggi: DOM_PRIMA });
  assert.ok(prima.buchi[0].opzioni.some((x) => x.tipo === 'posticipo' && x.docente === 'Gialla'));
});

test('ordine: classe assente, poi potenziamento, poi straordinario', () => {
  const o = orario({
    Rossa: ['1A', '1A', '1A', '1A'], Mora: ['2A', '2A', '2A', '2A'],
    Blu: ['', '', '3A', ''], Verde: ['P', '', '', ''],
  });
  // 2A in gita: Blu ha 3A, Verde ha P alla I, Bianca no
  const base = { docenti: [assente('Rossa', { oraDa: 1, oraA: 1 })], classi: [] };
  let r = S.analizza(o, base, LUN, { oggi: LUN });
  assert.equal(tipoPer(r, '1A', 1).tipo, 'potenziamento');
  assert.equal(tipoPer(r, '1A', 1).docente, 'Verde');
  r = S.analizza(o, { ...base, classi: [{ classe: '2A', dal: LUN, al: LUN, oraDa: null }] }, LUN, { oggi: LUN });
  assert.equal(tipoPer(r, '1A', 1).tipo, 'disponibile');
  assert.equal(tipoPer(r, '1A', 1).docente, 'Mora');
  const senzaP = orario({ Rossa: ['1A', '1A', '1A', '1A'], Blu: ['', '3A', '3A', ''] });
  r = S.analizza(senzaP, base, LUN, { oggi: LUN });
  assert.equal(tipoPer(r, '1A', 1).tipo, 'straordinario');
  assert.equal(tipoPer(r, '1A', 1).nota, 'fuori dal suo orario');
});

test('le ore non in servizio (rosse) non sono disponibili', () => {
  const o = orario({ Rossa: ['1A', '1A', '1A', '1A'], Blu: ['X', 'X', '', ''] });
  const r = S.analizza(o, { docenti: [assente('Rossa', { oraDa: 1, oraA: 1 })], classi: [] }, LUN, { oggi: LUN });
  assert.equal(tipoPer(r, '1A', 1).tipo, 'scoperta');
});

test('compresenza: se resta l\'altro docente non serve sostituire', () => {
  const o = orario({ Rossa: ['1A+', '', '', ''], Gialla: ['1A', '1A', '1A', '1A'] });
  const r = S.analizza(o, { docenti: [assente('Rossa')], classi: [] }, LUN, { oggi: LUN });
  assert.equal(r.buchi.length, 0);
  assert.equal(r.note[0].motivo, 'compresenza');
});

test('stesso docente mai in due classi nella stessa ora', () => {
  const o = orario({ Rossa: ['1A', '1A', '1A', '1A'], Mora: ['2A', '2A', '2A', '2A'], Verde: ['P', 'P', '', ''], Blu: ['', '3A', '3A', '3A'] });
  const r = S.analizza(o, { docenti: [assente('Rossa', { oraDa: 1, oraA: 1 }), assente('Mora', { oraDa: 1, oraA: 1 })], classi: [] }, LUN, { oggi: LUN });
  const a = tipoPer(r, '1A', 1), b = tipoPer(r, '2A', 1);
  assert.notEqual(a.docente, b.docente);
  assert.deepEqual([a.tipo, b.tipo].sort(), ['potenziamento', 'straordinario']);
});

test('una scelta fissata resta e il resto si ricalcola', () => {
  const o = orario({ Rossa: ['1A', '1A', '1A', '1A'], Mora: ['2A', '2A', '2A', '2A'], Verde: ['P', '', '', ''], Blu: ['', '', '', ''] });
  const ass = { docenti: [assente('Rossa', { oraDa: 1, oraA: 1 }), assente('Mora', { oraDa: 1, oraA: 1 })], classi: [] };
  let r = S.analizza(o, ass, LUN, { oggi: LUN });
  const id2A = r.buchi.find((b) => b.classe === '2A').id;
  r = S.analizza(o, ass, LUN, { oggi: LUN, bloccate: { [id2A]: 'potenziamento|Verde|' } });
  assert.equal(tipoPer(r, '2A', 1).docente, 'Verde');
  assert.equal(tipoPer(r, '1A', 1).docente, 'Blu');
  assert.equal(r.conflitto, false);
});

test('un rifiuto esclude la proposta', () => {
  const o = orario({ Rossa: ['1A', '', '', ''], Gialla: ['', '1A', '1A', '1A'], Verde: ['P', '', '', ''] });
  const ass = { docenti: [assente('Rossa')], classi: [] };
  const id = S.analizza(o, ass, LUN, { oggi: LUN }).buchi[0].id;
  const r = S.analizza(o, ass, LUN, { oggi: LUN, rifiutate: { [id]: ['anticipo|Gialla|4'] } });
  assert.equal(r.buchi[0].scelta.tipo, 'potenziamento');
});

test('lo straordinario va a chi ne ha fatti meno nel mese', () => {
  const o = orario({ Rossa: ['1A', '1A', '1A', '1A'], Blu: ['', '3A', '', ''], Bianca: ['', '4A', '', ''] });
  const storico = [{ data: '2026-12-02', docente: 'Bianca', tipo: 'straordinario' }];
  const r = S.analizza(o, { docenti: [assente('Rossa', { oraDa: 1, oraA: 1 })], classi: [] }, LUN, { oggi: LUN, storico });
  assert.equal(tipoPer(r, '1A', 1).docente, 'Blu');
});

test('comunicazioni: tre modelli di testo', () => {
  const o = orario({
    Rossa: ['1A', '', '', ''], Gialla: ['', '1A', '1A', '1A'],
    Mora: ['2A', '2A', '2A', '2A'], Verde: ['P', '', '', ''], Blu: ['', '', '', ''],
    Nera: ['3A', '3A', '3A', '3A'],
  });
  const r = S.analizza(o, { docenti: [assente('Rossa'), assente('Mora', { oraDa: 1, oraA: 1 }), assente('Nera', { oraDa: 1, oraA: 1 })], classi: [] }, LUN, { oggi: LUN });
  const c = S.comunicazioni(r, { orari: [{ inizio: '08:00', fine: '09:00' }, {}, {}, { inizio: '11:00', fine: '12:00' }], firma: 'La vicepresidenza', email: { Gialla: 'g@scuola.example' } });
  const per = Object.fromEntries(c.elenco.map((e) => [e.docente, e]));
  assert.match(per.Gialla.testo, /saresti disponibile a spostare la tua IV ora \(11:00–12:00\) con la classe 1A/);
  assert.match(per.Verde.testo, /avendo tu un'ora di potenziamento, ti è stata assegnata la classe 2A/);
  assert.match(per.Blu.testo, /attività di sostituzione a pagamento, in straordinario, nella classe 3A/);
  assert.equal(per.Gialla.email, 'g@scuola.example');
  assert.ok(per.Blu.richiesta && !per.Verde.richiesta);
  assert.match(S.mailto(per.Gialla), /^mailto:g%40scuola\.example\?subject=/);
});

test('anagrafica: nome;email con o senza intestazione', () => {
  assert.deepEqual(S.leggiAnagrafica('nome;email\r\nRossi;r@x.it\nBianchi , b@x.it\n\n'), { Rossi: 'r@x.it', Bianchi: 'b@x.it' });
});

test('legge l\'orario di esempio con rosso, verde e sostegno', async () => {
  const b = fs.readFileSync(path.join(__dirname, '..', 'esempio', 'orario-esempio.xlsx'));
  const o = await leggiOrario(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  assert.deepEqual(o.ore, [6, 6, 6, 6, 5]);
  assert.equal(o.docenti.filter((d) => d.sostegno).length, 4);
  assert.equal(o.classi.length, 10);
  const celle = o.docenti.flatMap((d) => d.celle.flat());
  assert.ok(celle.some((c) => c && c.t === 'X'));
  assert.ok(celle.some((c) => c && c.co));
  assert.ok(celle.some((c) => c && c.t === 'P'));
  const r = S.analizza(o, { docenti: [{ nome: 'Chaberton', dal: LUN, al: LUN, oraDa: null }], classi: [] }, LUN, { oggi: LUN });
  assert.ok(!r.errore);
  assert.ok(r.costo != null);
});
