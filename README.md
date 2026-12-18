# Orario Supplenze

**Autori:** Enrico Bassi e Liceo Norberto Rosa

Orario Supplenze propone le sostituzioni per i docenti assenti a partire dall'orario delle lezioni, e prepara le comunicazioni per i docenti coinvolti. Funziona nel browser, senza connessione e senza installare niente: i dati restano sul computer.

## Cosa fa

1. **Orario**: legge l'orario dal file Excel (.xlsx) usato a scuola, con una riga per docente e una colonna per ogni ora della settimana.
   - Celle **rosse**: ore in cui il docente non è in servizio.
   - Celle **verdi**: compresenze. Se uno dei due docenti è assente, la classe resta con l'altro.
   - **P**: ora di potenziamento.
   - Cella vuota: ora libera.
   - Un foglio con "sostegno" nel nome contiene l'orario dei docenti di sostegno.
2. **Assenze**: inserisci i docenti e le classi assenti (gite, uscite), per un giorno o per più giorni, tutto il giorno o solo per alcune ore. Le proposte si calcolano un giorno alla volta.
3. **Proposte**: per ogni docente assente, una tabella con le ore scoperte e la proposta migliore. L'ordine di preferenza è questo:
   - uscita anticipata o ingresso posticipato, quando l'ora scoperta è l'ultima o la prima della classe;
   - il docente che ha la classe all'ultima ora anticipa la sua lezione nell'ora scoperta e la classe esce prima (serve la sua conferma);
   - lo stesso con la prima ora: la classe entra dopo. Solo per i giorni successivi a oggi (serve la conferma);
   - un docente disponibile perché la sua classe è assente (basta comunicarlo);
   - un docente con un'ora di potenziamento (basta comunicarlo);
   - un docente in un'ora libera, pagata come straordinario. È da limitare: si sceglie chi ne ha fatte meno nel mese (serve la conferma).

   Il calcolo considera tutte le ore scoperte del giorno insieme: non usa lo stesso docente due volte nella stessa ora e cerca la combinazione con meno richieste e meno straordinari. Puoi cambiare ogni proposta: la tua scelta resta fissa e il resto viene ricalcolato. Se un docente rifiuta, premi "Ha rifiutato" e viene proposta un'alternativa.
4. **Comunicazioni**: tabella dei cambiamenti da stampare, avvisi per le classi che entrano dopo o escono prima, e un messaggio per ogni docente coinvolto. Il messaggio è una comunicazione o una richiesta di conferma, secondo il caso. Puoi correggere il testo, copiarlo o aprirlo già compilato nel programma di posta. L'invio resta a te. Le sostituzioni confermate si registrano nello storico del mese.

## Come si usa

1. Scarica lo ZIP del repository ed estrailo.
2. Apri `index.html` con un doppio clic (Chrome o Edge).
3. Carica l'orario e, se vuoi, il file con gli indirizzi email: una riga `nome;email` per docente, con i nomi scritti come nell'orario.
4. Compila gli orari di inizio e fine di ogni ora e la firma delle comunicazioni.

Per provarlo senza dati veri usa i file nella cartella `esempio`: un orario inventato e indirizzi fittizi.

## Ricominciare

- **Ricomincia**, in alto a destra, riporta alla prima pagina per organizzare un nuovo giorno. Restano orario, indirizzi email, orari delle ore, firma e storico. Si cancellano le assenze già concluse e le proposte modificate a mano. Le assenze che continuano dopo oggi restano in elenco.
- **Cancella tutti i dati**, nella prima pagina, azzera tutto. Prima conviene salvare una copia dei dati.

## Dove stanno i dati

Orario, indirizzi, assenze e storico restano nel browser di questo computer. Con "Salva una copia dei dati" scarichi un file che puoi ripristinare su un altro computer.

I file con dati veri (orario, indirizzi, copie) tienili nella cartella `dati-locali`: è esclusa da Git e non viene mai caricata su GitHub.

## Per chi sviluppa

- `xlsx.js` legge il file Excel senza librerie esterne.
- `logica.js` calcola le proposte e scrive i testi.
- `app.js` contiene l'interfaccia.
- `stile.css`, `font/` e `logo/` vengono dall'[immagine coordinata](https://github.com/AI-Scuola/aiascuola/tree/main/immagine-coordinata).
- Test: `node --test test/`
- Orario di esempio: `python esempio/crea-esempio.py`

## Licenza e crediti

Copyright © 2026 Enrico Bassi e Liceo Norberto Rosa.

Orario Supplenze è software libero, distribuito con licenza [EUPL-1.2](LICENSE) (European Union Public Licence): puoi usarlo, modificarlo e ridistribuirlo. Se distribuisci una versione modificata, o la fai usare ad altri in rete, devi renderne disponibile il codice con la stessa licenza o con una compatibile. Il programma è fornito senza garanzie. Il testo ufficiale in italiano è su [Joinup](https://joinup.ec.europa.eu/collection/eupl/eupl-text-eupl-12).

La licenza non riguarda il logo del Liceo Norberto Rosa, né i componenti di terzi, che mantengono le proprie:

- Carattere Titillium Web: SIL Open Font License, testo in `font/LICENZA-OFL.txt`.
