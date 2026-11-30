# Abbonamenti Premium con Paddle: come attivarli

Questa guida spiega come accendere gli abbonamenti, passo per passo, senza installare niente: servono solo il pannello di Paddle e quello di Render.

Finché le impostazioni non sono complete, il sito funziona come prima. La pagina **/prezzi** mostra i piani con il pulsante «Presto disponibile».

## Prima di iniziare

1. **Commercialista.** Chiedi conferma su partita IVA e regime fiscale. Paddle vende l'abbonamento al posto tuo e ti versa il netto, ma quei soldi vanno dichiarati.
2. **Dati legali.** Completa i dati in `src/lib/legal.js`: nome o ragione sociale, indirizzo, email ed eventuale partita IVA.
   - Paddle controlla il sito prima di attivare i pagamenti veri.
   - Vuole vedere la pagina prezzi, i termini e la privacy con dati veri.
3. **Render.** Con il piano gratuito il server si addormenta. Gli avvisi di Paddle arrivano comunque, perché Paddle riprova più volte, ma per chi paga conviene il piano Starter.

## 1. Prova con l'ambiente di prova (sandbox)

L'ambiente di prova è identico a quello vero, ma i pagamenti sono finti.

1. Crea un account su **sandbox-vendors.paddle.com**.
2. **Catalog → Products → New product.**
   - Nome: «AiuolaLab Premium».
   - Categoria fiscale: software / servizi digitali (*Standard digital goods* o *SaaS*).
3. Nel prodotto aggiungi **due prezzi**:
   - **3,99 EUR**, ricorrente **ogni mese**;
   - **30 EUR**, ricorrente **ogni anno**.

   Per tutti e due scegli l'**IVA inclusa nel prezzo** (*tax included*): chi compra deve pagare esattamente il prezzo mostrato. Copia i due codici dei prezzi, quelli che iniziano con `pri_`.
4. **Checkout → Checkout settings.** Come *Default payment link* metti l'indirizzo della pagina prezzi, per esempio `https://tuosito.it/prezzi`.
5. **Developer tools → Authentication:**
   - crea una **API key** e copiala (si vede una volta sola). Dalle questi permessi:

     | Permesso | Livello |
     |---|---|
     | Prices | Read |
     | Products | Read |
     | Customers | Read |
     | Transactions | Read e Write |
     | Subscriptions | Read e Write |
     | Adjustments | Write |
     | Customer portal sessions | Write |

     Se ne manca uno, nei log di Render compare «You aren't permitted to perform this request».
   - crea un **Client-side token** e copialo.
6. **Developer tools → Notifications → New destination:**
   - URL: `https://tuosito.it/api/billing/webhook`, scritto **esattamente** come l'indirizzo del sito, `www` compreso (per AiuolaLab: `https://www.aiuolalab.it/api/billing/webhook`).
     - Senza `www` il sito risponde con un reindirizzamento e l'avviso non arriva.
   - Eventi da spuntare:
     - tutti quelli che iniziano con `subscription.` (created, updated, activated, canceled, past_due, paused, resumed, trialing);
     - `transaction.completed`.
   - Salva e copia la **Secret key** della destinazione.
7. Su **Render**, apri il servizio, vai in **Environment** e aggiungi queste variabili:

   | Nome | Valore |
   |---|---|
   | `PADDLE_API_KEY` | la API key |
   | `PADDLE_CLIENT_TOKEN` | il client-side token |
   | `PADDLE_WEBHOOK_SECRET` | la secret key della destinazione |
   | `PADDLE_PRICE_MONTHLY` | il codice `pri_` del prezzo mensile |
   | `PADDLE_PRICE_YEARLY` | il codice `pri_` del prezzo annuale |

   Non aggiungere ancora `PADDLE_ENV`: senza, il sito usa l'ambiente di prova.
8. Dopo il riavvio, nei **Logs** di Render deve comparire `[pagamenti] Paddle attivo (ambiente: prova)`.
   - Se compare un avviso «Prezzo Paddle da controllare», il messaggio dice cosa non torna (prezzo, valuta, IVA o durata).
9. **Prova un acquisto** dalla pagina /prezzi con un account di prova:
   - carta di prova `4242 4242 4242 4242`, una scadenza futura qualsiasi e CVC `100`;
   - entro pochi secondi la pagina dice «Benvenuto in Premium»;
   - nell'Account compare la scheda Abbonamento.
10. Prova anche, dalla pagina Account:
    - «Disdici il rinnovo» e poi «Riattiva il rinnovo»;
    - «Pagamento e ricevute», che apre il portale di Paddle;
    - «Recedi e chiedi il rimborso». Nell'ambiente di prova Paddle approva i rimborsi da solo ogni 10 minuti circa.

## 2. Passare ai pagamenti veri

1. Su **vendors.paddle.com** (l'account vero) completa la verifica che chiede Paddle:
   - dati dell'attività e documento d'identità;
   - controllo del sito e approvazione del dominio.
2. Rifai i passi 2-6 sull'account vero. Niente viene copiato dall'ambiente di prova, e tutti i codici sono diversi:
   - prodotto e due prezzi;
   - *Default payment link*: si può impostare solo **dopo** che il dominio è approvato;
   - API key (con gli stessi permessi), client-side token (inizia con `live_`) e destinazione degli avvisi con la sua secret key;
   - in *Settings → Sales tax* scegli i prezzi IVA inclusa e in *Settings → Currencies* la valuta EUR;
   - in *Business account → Payouts* l'IBAN.
3. Su Render sostituisci **tutte e cinque** le variabili con i valori veri e aggiungi `PADDLE_ENV` = `production` (tutto minuscolo, senza spazi).
4. Nei log deve comparire `[pagamenti] Paddle attivo (ambiente: pagamenti veri)`, senza avvisi «Prezzo Paddle da controllare» sotto.
5. **Prova un acquisto vero a costo zero.** Nell'account vero le carte di prova non funzionano:
   - in *Catalog → Discounts* crea uno sconto **100%** con un codice, utilizzabile una volta, che non si ripete ai rinnovi e con *Enabled for checkout* attivo;
   - dalla pagina /prezzi abbonati con la tua carta e inserisci il codice con «Aggiungi sconto»: il totale è 0 €;
   - controlla che su /account compaia Premium, poi prova «Disdici», «Riattiva» e il recesso, come al passo 10;
   - con un pagamento da 0 € il recesso manda l'email «DA RIMBORSARE A MANO»: in questo caso non c'è niente da rimborsare;
   - alla fine archivia lo sconto.

## Se qualcosa non va

| Cosa vedi | Causa | Cosa fare |
|---|---|---|
| Nei log: `ambiente: prova` dopo il passaggio al vero | `PADDLE_ENV` manca o è scritto diverso da `production` | Correggi la variabile su Render |
| Nei log: «Prezzo Paddle da controllare — You aren't permitted…» | Alla API key manca un permesso | Aggiungi i permessi della tabella al passo 5 |
| Il pagamento si apre con «Page Not Found» | Pagina aperta da prima del cambio, oppure token e API key di account diversi | Ricarica con Ctrl+F5; controlla il client-side token |
| Pagamento riuscito ma l'utente non diventa Premium | Gli avvisi di Paddle non arrivano o vengono scartati | Vedi le due righe sotto |
| Nei log: «avviso con firma non valida, scartato» | `PADDLE_WEBHOOK_SECRET` non è quello della destinazione | Copia la secret key della destinazione (controlla le ultime lettere) e incollala su Render |
| Su Paddle gli avvisi restano «Queued for retry» | URL sbagliato (spesso manca il `www`) o secret sbagliato | Correggi, poi dal menu ⋯ di ogni avviso fai *Retry*: Paddle li rimanda e l'utente diventa Premium |

## Gestione di tutti i giorni

- **Ricevute, IVA e rimborsi** li gestisce Paddle: li vedi nel suo pannello, alla voce *Transactions*.
- **Recesso entro 14 giorni.** Il sito disdice e chiede il rimborso a Paddle in automatico. All'indirizzo `SUPPORT_EMAIL` arriva un'email per ogni recesso.
  - Se l'email dice «DA RIMBORSARE A MANO», apri la transazione su Paddle e fai il rimborso da lì.
- **Regalare Premium** a qualcuno: in Supabase, tabella `users`, metti `premium` nella colonna `plan`. Non serve un abbonamento.
- **Non modificare a mano la tabella `subscriptions`**: la aggiorna Paddle con i suoi avvisi.
- **Cambiare prezzo:**
  1. crea i nuovi prezzi su Paddle;
  2. aggiorna `PRICES` in `src/lib/plans.js` e le due variabili `PADDLE_PRICE_*` su Render;
  3. avvisa via email chi è già abbonato almeno 30 giorni prima: lo promettono i Termini, al punto 3.

  Chi è già abbonato resta al vecchio prezzo finché non lo cambi tu sul suo abbonamento da Paddle.
