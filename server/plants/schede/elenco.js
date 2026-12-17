// Le ~100 piante più conosciute, che hanno una pagina propria su
// /piante/<slug> (generata durante il build da scripts/genera-schede.js).
// Dati e testi vengono dal catalogo; qui ci sono solo indirizzo, nome e
// quando potare (indicazioni per il Centro Italia).

const ROSA = "A fine inverno (febbraio-marzo): via il secco e i rami deboli, gli altri si accorciano di circa un terzo sopra una gemma rivolta all'esterno. In stagione togli i fiori appassiti.";
const PERENNE = "Niente potatura vera: togli i fiori appassiti e taglia gli steli secchi alla base a fine autunno o a fine inverno.";
const ANNUALE = "Non si pota: togli i fiori appassiti per farla fiorire più a lungo.";
const BULBO = "Non si pota: dopo la fioritura togli lo stelo e lascia le foglie finché ingialliscono da sole, servono a ricaricare il bulbo.";
const DOPO = "Subito dopo la fioritura: accorcia i rami che hanno fiorito e togli il secco. Potando in inverno perderesti i fiori.";
const FINE_INVERNO = "A fine inverno (febbraio-marzo): fiorisce sui rami nuovi, quindi puoi accorciarla prima che riparta.";
const POCO = "Ha bisogno di pochissima potatura: togli solo rami secchi, rotti o fuori forma.";
const PULIZIA = "Non si pota: togli solo foglie secche o rovinate e gli steli sfioriti.";
const CIMA = "Cima spesso i rami giovani per tenerla folta e togli i fiori man mano che compaiono o appassiscono.";
const GRAMINACEA = "A fine inverno (febbraio-marzo), prima dei nuovi germogli: taglia o pettina via la parte secca.";

// [slug, nome nella pagina, nome scientifico nel catalogo, potatura]
export const SCHEDE = [
  // rose
  ["rosa-pierre-de-ronsard", "Rosa Pierre de Ronsard", "Rosa 'Pierre de Ronsard'", "A fine inverno: conserva le branche principali legandole più orizzontali possibile e accorcia a 2-3 gemme i rametti laterali che hanno fiorito."],
  ["rosa-iceberg", "Rosa Iceberg", "Rosa 'Iceberg'", ROSA],
  ["rosa-peace", "Rosa Peace (Mme A. Meilland)", "Rosa 'Peace'", ROSA],
  ["rosa-graham-thomas", "Rosa inglese Graham Thomas", "Rosa 'Graham Thomas'", ROSA],
  ["rosa-papa-meilland", "Rosa Papa Meilland", "Rosa 'Papa Meilland'", ROSA],
  ["rosa-canina", "Rosa canina", "Rosa canina", DOPO],
  ["rosa-rugosa", "Rosa rugosa", "Rosa rugosa", POCO],
  // perenni
  ["echinacea", "Echinacea", "Echinacea purpurea", PERENNE],
  ["lupino", "Lupino", "Lupinus polyphyllus", PERENNE],
  ["delphinium", "Delphinium", "Delphinium elatum", PERENNE],
  ["digitale", "Digitale", "Digitalis purpurea", PERENNE],
  ["peonia", "Peonia", "Paeonia officinalis", PERENNE],
  ["flox", "Flox", "Phlox paniculata", PERENNE],
  ["salvia-ornamentale", "Salvia ornamentale", "Salvia nemorosa", "Dopo la prima fioritura taglia gli steli fioriti: spesso rifiorisce. A fine inverno togli il secco."],
  ["nepeta", "Nepeta", "Nepeta x faassenii", "Dopo la prima fioritura accorciala di un terzo o della metà: ributta e rifiorisce."],
  ["aquilegia", "Aquilegia", "Aquilegia vulgaris", PERENNE],
  ["elleboro", "Elleboro (rosa di Natale)", "Helleborus niger", PULIZIA],
  ["margherita", "Margherita perenne", "Leucanthemum x superbum", PERENNE],
  ["rudbeckia", "Rudbeckia", "Rudbeckia fulgida", PERENNE],
  ["coreopsis", "Coreopsis", "Coreopsis verticillata", PERENNE],
  ["achillea", "Achillea", "Achillea millefolium", PERENNE],
  ["iris", "Iris (giaggiolo)", "Iris germanica", PULIZIA],
  ["emerocallide", "Emerocallide", "Hemerocallis fulva", PULIZIA],
  ["verbena-bonariensis", "Verbena di Buenos Aires", "Verbena bonariensis", "A fine inverno: taglia gli steli dell'anno prima."],
  ["gaura", "Gaura", "Gaura lindheimeri", "A fine inverno accorciala vicino alla base; a metà estate una spuntata la fa rifiorire."],
  ["sedum", "Sedum (borracina)", "Sedum spectabile", "A fine inverno: taglia gli steli secchi, che in inverno restano decorativi."],
  ["hosta", "Hosta", "Hosta sieboldiana", PULIZIA],
  ["heuchera", "Heuchera", "Heuchera micrantha", PULIZIA],
  ["astilbe", "Astilbe", "Astilbe x arendsii", PERENNE],
  ["bergenia", "Bergenia", "Bergenia cordifolia", PULIZIA],
  ["mughetto", "Mughetto", "Convallaria majalis", PULIZIA],
  ["pervinca", "Pervinca", "Vinca minor", "Se si allarga troppo, accorciala a fine inverno o dopo la fioritura."],
  ["nontiscordardime", "Nontiscordardimé", "Myosotis sylvatica", ANNUALE],
  ["primula", "Primula", "Primula vulgaris", PULIZIA],
  ["acanto", "Acanto", "Acanthus mollis", PERENNE],
  // annuali
  ["cosmea", "Cosmea", "Cosmos bipinnatus", ANNUALE],
  ["zinnia", "Zinnia", "Zinnia elegans", ANNUALE],
  ["bocca-di-leone", "Bocca di leone", "Antirrhinum majus", ANNUALE],
  ["fiordaliso", "Fiordaliso", "Centaurea cyanus", ANNUALE],
  ["papavero", "Papavero", "Papaver rhoeas", ANNUALE],
  ["calendula", "Calendula", "Calendula officinalis", ANNUALE],
  ["pisello-odoroso", "Pisello odoroso", "Lathyrus odoratus", ANNUALE],
  ["girasole", "Girasole", "Helianthus annuus", "Non si pota."],
  ["nasturzio", "Nasturzio", "Tropaeolum majus", ANNUALE],
  ["tagete", "Tagete", "Tagetes patula", ANNUALE],
  ["pratolina", "Pratolina", "Bellis perennis", ANNUALE],
  ["malvone", "Malvone", "Alcea rosea", PERENNE],
  ["bella-di-notte", "Bella di notte", "Mirabilis jalapa", PERENNE],
  // bulbose
  ["tulipano", "Tulipano", "Tulipa gesneriana", BULBO],
  ["narciso", "Narciso", "Narcissus pseudonarcissus", BULBO],
  ["bucaneve", "Bucaneve", "Galanthus nivalis", BULBO],
  ["croco", "Croco", "Crocus vernus", BULBO],
  ["zafferano", "Zafferano", "Crocus sativus", BULBO],
  ["muscari", "Muscari", "Muscari armeniacum", BULBO],
  ["giacinto", "Giacinto", "Hyacinthus orientalis", BULBO],
  ["anemone", "Anemone", "Anemone coronaria", BULBO],
  ["ranuncolo", "Ranuncolo", "Ranunculus asiaticus", BULBO],
  ["agapanto", "Agapanto", "Agapanthus africanus", BULBO],
  ["gladiolo", "Gladiolo", "Gladiolus x hortulanus", BULBO],
  ["calla", "Calla", "Zantedeschia aethiopica", PULIZIA],
  ["amarillide", "Amarillide", "Hippeastrum hybridum", BULBO],
  // arbusti
  ["ortensia", "Ortensia", "Hydrangea macrophylla", "A fine inverno, leggera: togli i fiori secchi tagliando sopra la prima coppia di gemme grosse. Fiorisce soprattutto sui rami dell'anno prima, quindi niente tagli drastici."],
  ["lilla", "Lillà", "Syringa vulgaris", DOPO],
  ["buddleia", "Buddleia (albero delle farfalle)", "Buddleja davidii", FINE_INVERNO],
  ["weigela", "Weigela", "Weigela florida", DOPO],
  ["abelia", "Abelia", "Abelia x grandiflora", POCO],
  ["ibisco", "Ibisco da giardino", "Hibiscus syriacus", FINE_INVERNO],
  ["lagerstroemia", "Lagerstroemia", "Lagerstroemia indica", FINE_INVERNO],
  ["lavanda", "Lavanda", "Lavandula angustifolia", "Dopo la fioritura (agosto-settembre): accorcia di circa un terzo, senza mai tagliare nel legno vecchio senza foglie."],
  ["camelia", "Camelia", "Camellia japonica", DOPO],
  ["azalea", "Azalea", "Rhododendron japonicum", DOPO],
  ["gardenia", "Gardenia", "Gardenia jasminoides", DOPO],
  ["erica", "Erica invernale", "Erica carnea", DOPO],
  ["bosso", "Bosso", "Buxus sempervirens", "A maggio-giugno e, se serve, una seconda volta a settembre."],
  ["agrifoglio", "Agrifoglio", "Ilex aquifolium", POCO],
  ["alloro", "Alloro", "Laurus nobilis", "A fine primavera; le siepi anche una seconda volta a fine estate."],
  ["mirto", "Mirto", "Myrtus communis", DOPO],
  ["pittosporo", "Pittosporo", "Pittosporum tobira", DOPO],
  ["oleandro", "Oleandro", "Nerium oleander", "Dopo la fioritura o a fine inverno. Sempre con i guanti: la linfa è velenosa, e i rami tagliati non vanno bruciati né lasciati agli animali."],
  ["olivo", "Olivo", "Olea europaea", "A fine inverno-inizio primavera, passate le gelate forti: apri la chioma alla luce e togli succhioni e rami secchi."],
  ["melograno", "Melograno", "Punica granatum", "A fine inverno: togli polloni, rami secchi e rami che si incrociano."],
  ["forsizia", "Forsizia", "Forsythia x intermedia", DOPO],
  ["lauroceraso", "Lauroceraso", "Prunus laurocerasus", "A fine primavera; le siepi anche a fine estate. Non lasciare gli scarti dove mangiano gli animali."],
  // rampicanti
  ["glicine", "Glicine", "Wisteria sinensis", "Due volte: in estate accorcia i getti lunghi a 5-6 foglie, a fine inverno riporta gli stessi rami a 2-3 gemme."],
  ["gelsomino", "Gelsomino", "Jasminum officinale", DOPO],
  ["rincospermo", "Rincospermo (falso gelsomino)", "Trachelospermum jasminoides", DOPO],
  ["edera", "Edera", "Hedera helix", "In primavera, e ogni volta che esce dai suoi spazi."],
  ["bouganville", "Bouganville", "Bougainvillea glabra", "A fine inverno, passato il rischio di gelo; dopo ogni fioritura accorcia i rami che hanno fiorito."],
  ["passiflora", "Passiflora", "Passiflora caerulea", FINE_INVERNO],
  // graminacee
  ["pennisetum", "Pennisetum", "Pennisetum alopecuroides", GRAMINACEA],
  ["stipa", "Stipa (lino delle fate)", "Stipa tenuissima", GRAMINACEA],
  ["festuca-blu", "Festuca blu", "Festuca glauca", GRAMINACEA],
  // aromatiche
  ["rosmarino", "Rosmarino", "Rosmarinus officinalis", "Dopo la fioritura: accorcia i rami verdi, senza tagliare nel legno vecchio senza foglie."],
  ["salvia", "Salvia da cucina", "Salvia officinalis", "In primavera: accorcia di un terzo, senza tagliare nel legno vecchio."],
  ["timo", "Timo", "Thymus vulgaris", "Dopo la fioritura: una spuntata leggera, senza arrivare al legno."],
  ["origano", "Origano", "Origanum vulgare", "Raccogli in fioritura e taglia gli steli secchi a fine inverno."],
  ["menta", "Menta romana", "Mentha spicata", CIMA],
  ["basilico", "Basilico", "Ocimum basilicum", CIMA],
  ["prezzemolo", "Prezzemolo", "Petroselinum crispum", "Raccogli le foglie esterne, dalla base, lasciando crescere quelle al centro."],
  ["camomilla", "Camomilla", "Matricaria chamomilla", ANNUALE],
  // balcone
  ["geranio", "Geranio", "Pelargonium zonale", "Togli i fiori sfioriti per tutta la stagione; a fine inverno accorcia i rami di un terzo o più."],
  ["geranio-edera", "Geranio edera (parigino)", "Pelargonium peltatum", "Togli i fiori sfioriti per tutta la stagione; a fine inverno accorcia i rami di un terzo o più."],
  ["petunia", "Petunia", "Petunia x hybrida", "Togli i fiori appassiti; se a metà estate si sfila, accorcia i rami di un terzo."],
  ["begonia", "Begonia semprefiorita", "Begonia semperflorens", ANNUALE],
  ["dipladenia", "Dipladenia", "Mandevilla sanderi", "A fine inverno: accorcia i rami. Usa i guanti, il lattice può irritare."],
  ["gerbera", "Gerbera", "Gerbera jamesonii", PULIZIA],
  ["fucsia", "Fucsia", "Fuchsia x hybrida", FINE_INVERNO],
  ["lantana", "Lantana", "Lantana camara", FINE_INVERNO],
  ["ciclamino", "Ciclamino", "Cyclamen persicum", PULIZIA],
  ["viola-del-pensiero", "Viola del pensiero", "Viola x wittrockiana", ANNUALE],
  ["crisantemo", "Crisantemo", "Chrysanthemum x morifolium", "In primavera-inizio estate cima i germogli per avere più fiori; dopo la fioritura taglia basso."],
  ["aloe", "Aloe", "Aloe vera", PULIZIA],
  ["kalanchoe", "Kalanchoe", "Kalanchoe blossfeldiana", ANNUALE],
  ["limone", "Limone in vaso", "Citrus x limon", "A fine inverno-inizio primavera, leggera: togli secco, succhioni e rami che si incrociano."],
  ["cicas", "Cicas", "Cycas revoluta", PULIZIA],
];
