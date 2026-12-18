"""Crea un orario di esempio completamente inventato (orario-esempio.xlsx) e i relativi
indirizzi fittizi (docenti-email.csv). Solo libreria standard: python crea-esempio.py"""
import random
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

random.seed(7)
QUI = Path(__file__).parent

GIORNI = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì']
ORE = [6, 6, 6, 6, 5]
ROMANI = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII']
CLASSI = [f'{n} {s}' for s in 'AB' for n in range(1, 6)]
DOCENTI = ['Rocciamelone', 'Chaberton', 'Niblé', 'Orsiera', 'Civrari', 'Musinè', 'Ciusalet', 'Lunella',
           'Bessanese', 'Charbonnel', 'Ciamarella', 'Uja', 'Granero', 'Barifreddo', 'Frioland', 'Freidour',
           'Pintas', 'Cristalliera', 'Robinet', 'Vaccarone', 'Seguret', 'Ferrand']
SOSTEGNO = ['Avigliana', 'Arpone', 'Malciaussia', 'Rouen']

# Una lezione per ogni classe in ogni ora, senza che un docente sia in due classi insieme.
celle = {d: {(g, h): '' for g in range(5) for h in range(ORE[g])} for d in DOCENTI}
riposo = {d: random.randrange(5) for d in DOCENTI}  # un giorno libero ciascuno
carico = {d: 0 for d in DOCENTI}
for g in range(5):
    for h in range(ORE[g]):
        liberi = [d for d in DOCENTI if riposo[d] != g and not celle[d][(g, h)]]
        random.shuffle(liberi)
        liberi.sort(key=lambda d: carico[d])
        for c in CLASSI:
            d = liberi.pop(0)
            celle[d][(g, h)] = c
            carico[d] += 1
# Ore di potenziamento: due per docente dove è libero
for d in DOCENTI:
    vuote = [k for k, v in celle[d].items() if not v and riposo[d] != k[0]]
    for k in random.sample(vuote, min(2, len(vuote))):
        celle[d][k] = 'P'
# Due compresenze (verde): un secondo docente nella stessa classe e ora
compresenze = []
for d in random.sample(DOCENTI, 2):
    vuote = [k for k, v in celle[d].items() if not v and riposo[d] != k[0]]
    k = random.choice(vuote)
    altro = next(x for x in DOCENTI if celle[x][k] not in ('', 'P') and x != d)
    celle[d][k] = celle[altro][k]
    compresenze.append((d, k))

sost = {d: {(g, h): '' for g in range(5) for h in range(ORE[g])} for d in SOSTEGNO}
for i, d in enumerate(SOSTEGNO):
    classe = CLASSI[i * 2]
    for k in random.sample(sorted(sost[d]), 16):
        sost[d][k] = classe.replace(' ', '')


def col(n):
    s = ''
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


def foglio(titolo, nomi, dati, rossi, verdi):
    righe = [[(1, titolo, 0)], [], []]
    intest, ore = [], [(1, 'NOME', 0)]
    c = 2
    colonne = []
    for g in range(5):
        intest.append((c, GIORNI[g], 0))
        for h in range(ORE[g]):
            ore.append((c, ROMANI[h], 0))
            colonne.append((c, g, h))
            c += 1
    righe += [intest, ore]
    for d in nomi:
        r = [(1, d, 0)]
        for c, g, h in colonne:
            stile = 1 if rossi(d, g) else 2 if (d, (g, h)) in verdi else 0
            v = dati[d][(g, h)]
            if v or stile:
                r.append((c, v, stile))
        righe.append(r)
    xml = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
           '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>']
    for i, r in enumerate(righe, 1):
        xml.append(f'<row r="{i}">')
        for c, v, s in r:
            rif = f'{col(c)}{i}'
            if v:
                xml.append(f'<c r="{rif}" s="{s}" t="inlineStr"><is><t>{escape(v)}</t></is></c>')
            else:
                xml.append(f'<c r="{rif}" s="{s}"/>')
        xml.append('</row>')
    xml.append('</sheetData></worksheet>')
    return ''.join(xml)


STILI = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
         '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
         '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>'
         '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
         '<fill><patternFill patternType="solid"><fgColor rgb="00FF0000"/></patternFill></fill>'
         '<fill><patternFill patternType="solid"><fgColor rgb="0092D050"/></patternFill></fill></fills>'
         '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>'
         '<cellXfs count="3"><xf fillId="0"/><xf fillId="2" applyFill="1"/><xf fillId="3" applyFill="1"/></cellXfs>'
         '</styleSheet>')

with zipfile.ZipFile(QUI / 'orario-esempio.xlsx', 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('[Content_Types].xml',
               '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
               '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
               '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
               '<Default Extension="xml" ContentType="application/xml"/>'
               '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
               '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
               '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
               '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
               '</Types>')
    z.writestr('_rels/.rels',
               '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
               '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
               '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
               '</Relationships>')
    z.writestr('xl/workbook.xml',
               '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
               '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
               'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
               '<sheet name="Orario" sheetId="1" r:id="rId1"/><sheet name="Sostegno" sheetId="2" r:id="rId2"/>'
               '</sheets></workbook>')
    z.writestr('xl/_rels/workbook.xml.rels',
               '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
               '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
               '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
               '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>'
               '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
               '</Relationships>')
    z.writestr('xl/styles.xml', STILI)
    z.writestr('xl/worksheets/sheet1.xml',
               foglio('ORARIO DI ESEMPIO (inventato)', DOCENTI, celle, lambda d, g: riposo[d] == g, set(compresenze)))
    z.writestr('xl/worksheets/sheet2.xml',
               foglio('ORARIO SOSTEGNO DI ESEMPIO', SOSTEGNO, sost, lambda d, g: False, set()))

import unicodedata
def semplice(s):
    return ''.join(c for c in unicodedata.normalize('NFD', s.lower()) if c.isalpha() and ord(c) < 128)

with open(QUI / 'docenti-email.csv', 'w', encoding='utf-8', newline='') as f:
    f.write('nome;email\r\n')
    for d in DOCENTI + SOSTEGNO:
        f.write(f'{d};{semplice(d)}@scuola.example\r\n')
print('Creati orario-esempio.xlsx e docenti-email.csv')
