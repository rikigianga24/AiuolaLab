# Foto satellitare nell'editor: come attivarla

Con la foto satellitare si disegnano le aiuole sopra la vista dall'alto del proprio giardino. Il Nord del disegno e la posizione per il calcolo del sole si impostano da soli.

Le foto vengono da **Esri** (World Imagery). Per un sito con abbonamenti serve una **chiave API**. È gratuita fino a 2 milioni di tasselli al mese; un tassello è un quadratino di foto. Finché la chiave non c'è, il pulsante «Foto satellitare» non compare e il resto del sito funziona come prima.

> I nomi delle voci nel pannello di Esri possono cambiare: se non trovi una voce, cerca quella con il significato più simile.

## 1. Crea l'account e la chiave

1. Vai su **location.arcgis.com** e crea un account gratuito di **ArcGIS Location Platform**. Non serve la carta per il piano gratuito.
2. Nel pannello (*Developer dashboard*) apri **API keys** e crea una nuova chiave (*New API key*), di tipo *API key credentials*.
3. Tra i permessi (*privileges*) attiva **Basemaps**: è quello che dà accesso alle foto satellitari.
4. Nelle restrizioni (*Referrer* o *Allowed referrers*) scrivi gli indirizzi del sito, per esempio:
   - `https://tuosito.it/*`
   - `https://tuosito.onrender.com/*`

   Questo passaggio è importante: la chiave viene mandata al browser di chi usa l'editor, quindi è visibile. Con la restrizione funziona solo sul tuo sito.
5. Copia la chiave.

## 2. Mettila su Render

1. Su Render apri il servizio del sito, poi **Environment**.
2. Aggiungi la variabile `ESRI_API_KEY` e incolla la chiave.
3. Salva: Render riavvia il sito da solo.

Per controllare, apri l'editor (**Progetta**): nella colonna di pulsanti a destra compare l'icona del satellite.

## 3. Tieni d'occhio i consumi

- Nel pannello di Esri, alla voce **Usage**, vedi quanti tasselli sono stati scaricati nel mese.
- L'editor scarica solo i tasselli della zona visibile e li tiene in memoria mentre la pagina resta aperta. Una sessione normale ne usa qualche decina.
- Se un giorno ti avvicini al limite gratuito, Esri avvisa per email. Oltre il limite il costo è di qualche centesimo ogni mille tasselli: controlla il prezzo aggiornato sulla pagina dei prezzi di Esri.

## Cosa vede chi usa il sito

- Il pulsante con l'icona del satellite apre il dialogo «Il tuo giardino sulla mappa». Lì si cerca l'indirizzo, si mette il mirino sul giardino e si conferma.
- Dallo stesso pulsante si nasconde la foto o la si sposta.
- La posizione del giardino è salvata nel progetto. **Non** compare nei link condivisi.
- L'attribuzione richiesta da Esri («Powered by Esri · Source: …») è sempre visibile in basso a destra quando la foto è accesa.
- L'informativa privacy cita già Esri tra i servizi negli Stati Uniti.
