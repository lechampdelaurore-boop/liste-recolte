// Test de bout en bout de l'onglet « Semaine » (étape 13A) : deux téléphones (François et Aurore) répartissent
// la semaine via un faux Firebase. Vérifie le reste, les unités (colis, kilos, bottes), la case « tout »,
// le reste Auvabio 03 → 63, le hors ligne, la grille sur ordinateur, et que la liste de récolte n'est pas touchée.
// Lancement depuis la racine du dépôt : node tests/semaine.cjs
// Captures d'écran (facultatif) : CAPTURES=dossier node tests/semaine.cjs
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');
const { PIXEL, sautePixel } = require('./apparence-env.cjs'); // APPARENCE=pixel : le même test dans l'apparence pixel art (étape 48)
const fauxFirebase = require('./faux-firebase.cjs');

const RACINE = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const PORT_SITE = 8794, PORT_BASE = 8795;
const CAPTURES = process.env.CAPTURES || '';

function serveurSite() {
  return new Promise((ok) => {
    const s = http.createServer((q, r) => {
      let f = decodeURIComponent(new URL(q.url, 'http://x').pathname);
      if (f.endsWith('/')) f += 'index.html';
      // Sans clé web : pas de compte (le fichier du dépôt, une fois rempli par François, n'est pas lu par les tests).
      if (f === '/cle-web.js') { r.writeHead(200, { 'Content-Type': 'text/javascript' }); return r.end("window.RECOLTE_CLE_WEB='';"); }
      if (f === '/config.js') { r.writeHead(200, { 'Content-Type': 'text/javascript' }); return r.end(`window.RECOLTE_DB_URL='http://localhost:${PORT_BASE}';`); }
      const chemin = require('./site.cjs').chemin(RACINE, f);
      if (!chemin.startsWith(RACINE) || !fs.existsSync(chemin)) { r.writeHead(404); return r.end(); }
      r.writeHead(200, { 'Content-Type': TYPES[path.extname(chemin)] || 'application/octet-stream' });
      fs.createReadStream(chemin).pipe(r);
    });
    s.listen(PORT_SITE, () => ok(s));
  });
}

let echecs = 0;
function verifie(cond, msg) { console.log((cond ? 'OK    ' : 'ÉCHEC ') + msg); if (!cond) echecs++; }
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const lundi = (decal) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7 + 7 * decal); return d; };
// Numéro de semaine ISO, calculé autrement que dans l'appli (jeudi de la semaine, en UTC), pour vérifier l'affichage.
const numSemaine = (d) => { if (typeof d === 'string') { const p = d.split('-'); d = new Date(+p[0], p[1] - 1, +p[2]); } const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7)); return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7); };
// « du lundi 9 au dimanche 15 novembre » (écrit autrement que dans l'appli, pour la vérifier)
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const duAuAttendu = (d) => { if (typeof d === 'string') { const p = d.split('-'); d = new Date(+p[0], p[1] - 1, +p[2]); } const f = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 6); const an = d.getFullYear() !== new Date().getFullYear() || f.getFullYear() !== d.getFullYear(); if (f.getFullYear() !== d.getFullYear()) return `du lundi ${d.getDate()} ${MOIS[d.getMonth()]} ${d.getFullYear()} au dimanche ${f.getDate()} ${MOIS[f.getMonth()]} ${f.getFullYear()}`; return `du lundi ${d.getDate()}${f.getMonth() === d.getMonth() ? '' : ' ' + MOIS[d.getMonth()]} au dimanche ${f.getDate()} ${MOIS[f.getMonth()]}` + (an ? ' ' + f.getFullYear() : ''); };

(async () => {
  const site = await serveurSite();
  const base = await fauxFirebase(PORT_BASE);
  // Une coche existe déjà dans la liste de récolte : l'onglet Semaine ne doit jamais y toucher.
  const listeAvant = { done: { mesclun: { by: 'Aurore', at: 1793730000000 } }, order: ['bette', 'mesclun'] };
  await fetch(`http://localhost:${PORT_BASE}/listes/2026-11-04.json`, { method: 'PUT', body: JSON.stringify(listeAvant) });
  const nav = await chromium.launch();
  const erreurs = [];
  const telephone = async (nom) => {
    const ctx = await nav.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' });
    await ctx.addInitScript((n) => localStorage.setItem('recolte.qui', JSON.stringify(n)), nom);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => erreurs.push(nom + ' : ' + e.message));
    p.on('dialog', (d) => d.accept());
    await p.goto(`http://localhost:${PORT_SITE}/?liste=2026-11-04`);
    await p.waitForSelector('li.item');
    return { p, ctx };
  };
  const { p: A, ctx: ctxA } = await telephone('François');
  const { p: B } = await telephone('Aurore');
  const SEM = iso(lundi(0)), CHEMIN = 'listes/semaines/' + SEM;
  const capture = async (p, nom) => { if (CAPTURES) await p.screenshot({ path: path.join(CAPTURES, nom + '.png'), fullPage: true }); };
  const attendre = (p) => p.waitForTimeout(500);
  const carte = (pid) => `section.sp[data-pid="${pid}"]`;
  const ligne = (pid, k) => `${carte(pid)} .sr[data-k="${k}"]`;
  const saisir = async (p, pid, k, txt) => { await p.fill(ligne(pid, k) + ' input', txt); await p.press(ligne(pid, k) + ' input', 'Enter'); };
  const reste = (p, pid) => p.textContent(carte(pid) + ' .sp-head .reste');
  const ouvrir = async (p, pid) => { if ((await p.getAttribute(carte(pid) + ' .sp-head', 'aria-expanded')) !== 'true') await p.click(carte(pid) + ' .sp-head'); };

  // 0. Les onglets (refonte du 8/11) : même place et même taille quel que soit l'onglet ouvert
  const onglets = (p) => p.evaluate(() => { scrollTo(0, 0); return [...document.querySelectorAll('#tabs button')].filter((b) => !b.hidden).map((b) => { const r = b.getBoundingClientRect(); return b.dataset.view + ':' + [r.x, r.y, r.width, r.height].map(Math.round).join(','); }).join(' '); });
  const tailles = async (p) => { const r = []; for (const v of ['semaine', 'recolte', 'prep', 'reglages', 'semaine', 'recolte']) { await p.click(`[data-view="${v}"]`); await p.waitForTimeout(250); r.push(await onglets(p)); } return r; };
  const tA = await tailles(A);
  verifie(tA.every((x) => x === tA[0]) && tA[0].split(' ').map((x) => x.split(':')[0]).join() === 'semaine,recolte,prep,reglages', 'téléphone : quatre onglets (Semaine, Récolte, Préparation, Réglages), même place et même taille sur chaque page (' + tA[0] + ')');
  verifie(await A.evaluate(() => { const n = document.querySelector('#tabs').getBoundingClientRect(); return n.bottom === innerHeight && n.width === innerWidth; }), 'téléphone : les onglets sont en bas de l\'écran');
  const basOk = await A.evaluate(() => { scrollTo(0, document.documentElement.scrollHeight); const f = document.querySelector('#source').getBoundingClientRect(), n = document.querySelector('#tabs').getBoundingClientRect(); scrollTo(0, 0); return f.bottom <= n.top; });
  verifie(basOk, 'téléphone : tout en bas de la liste, rien n\'est caché sous les onglets');

  // 1. L'onglet
  verifie(await A.isVisible('[data-view="semaine"]'), 'un onglet « Semaine » à côté de Récolte et Préparation');
  await A.click('[data-view="semaine"]');
  await B.click('[data-view="semaine"]');
  await attendre(A);
  verifie(await A.isVisible('#semView') && !(await A.isVisible('#todo')) && !(await A.isVisible('#crates')) && !(await A.isVisible('#circs')), 'l\'onglet Semaine remplace la liste, les caisses et les filtres de circuit');
  const titre = await A.textContent('#semTitre');
  verifie(titre.includes(duAuAttendu(lundi(0))) && (await A.textContent('#semQuand')) === 'Cette semaine', 's\'ouvre sur la semaine en cours (obtenu « ' + titre + ' »)');
  verifie(titre === 'Semaine ' + numSemaine(lundi(0)) + ' · ' + duAuAttendu(lundi(0)), 'le titre donne le numéro de la semaine, puis le lundi et le dimanche, « Semaine ' + numSemaine(lundi(0)) + ' · ' + duAuAttendu(lundi(0)) + ' » (obtenu « ' + titre + ' »)');
  {
    // Passage de mois et d'année : la fonction de l'appli, essayée sur des semaines choisies.
    const cas = { '2026-11-09': 'du lundi 9 au dimanche 15 novembre', '2026-11-30': 'du lundi 30 novembre au dimanche 6 décembre', '2026-12-28': 'du lundi 28 décembre 2026 au dimanche 3 janvier 2027', '2027-02-24': 'du lundi 22 au dimanche 28 février' };
    // Les fonctions de date sont prises telles quelles dans index.html et dans magasin.html, et essayées ici.
    const fonctions = (fichier) => { const src = fs.readFileSync(path.join(__dirname, '..', fichier), 'utf8'); const prendre = (nom) => { const i = src.indexOf('function ' + nom + '('); const j = src.indexOf('\nfunction ', i + 1); return src.slice(i, j); }; return new Function(['jourIso', 'deIso', 'lundiDe', 'duAu'].map(prendre).join('\n') + '\nreturn duAu;')(); };
    const duAuIndex = fonctions('index.html'), duAuMagasin = fonctions('magasin.html');
    const obtenu = Object.keys(cas).map((k) => duAuIndex(k));
    verifie(Object.keys(cas).every((k) => duAuMagasin(k) === duAuIndex(k)), 'la page du magasin écrit les semaines comme l\'appli');
    verifie(obtenu.join(' | ') === Object.values(cas).join(' | '), 'date de fin : même mois, passage de mois, passage d\'année, un mercredi ramené à son lundi (obtenu « ' + obtenu.join(' | ') + ' »)');
    const avecAn = duAuIndex('2026-11-09', true);
    verifie(avecAn === 'du lundi 9 au dimanche 15 novembre 2026', 'avec l\'année (impression) : « ' + avecAn + ' »');
  }
  await A.click('[data-a="semSuiv"]'); await attendre(A);
  const titreSuiv = await A.textContent('#semTitre');
  verifie(titreSuiv === 'Semaine ' + numSemaine(lundi(1)) + ' · ' + duAuAttendu(lundi(1)), 'la semaine suivante a son numéro (obtenu « ' + titreSuiv + ' »)');
  await A.click('[data-a="semPrec"]'); await attendre(A);
  verifie((await A.isVisible('#semVide')) && (await A.$$('section.sp')).length === 0, 'semaine vide au départ');
  await capture(A, '1-semaine-vide');

  // 2. Ajouter des produits depuis la base des produits (référentiel)
  await A.click('[data-a="ajouter"]');
  await A.fill('#addQ', 'bett');
  const trouves = await A.$$eval('#addList [data-nom]', (e) => e.map((x) => x.dataset.nom));
  verifie(trouves.includes('Bette') && trouves.includes('Betterave Rouge') && !trouves.includes('Mesclun'), 'la recherche « bett » propose bette et betteraves (obtenu ' + trouves.length + ' produits)');
  await A.click('#addList [data-nom="Bette"]');
  verifie(!(await A.$$eval('#addList [data-nom]', (e) => e.map((x) => x.dataset.nom))).includes('Bette'), 'un produit ajouté sort de la liste à ajouter');
  for (const n of ['Radis long rose', 'Tomate Ronde Rouge', 'Mesclun']) { await A.fill('#addQ', n); await A.click(`#addList [data-nom="${n}"]`); }
  await A.click('#addClose');
  await attendre(B);
  const prodsB = await B.$$eval('section.sp', (e) => e.map((x) => x.dataset.pid));
  verifie(prodsB.join() === 'bette,mesclun,radis-long-rose,tomate-ronde-rouge', 'les 4 produits ajoutés par François arrivent chez Aurore, par ordre alphabétique (obtenu ' + prodsB.join() + ')');
  verifie((await B.textContent(carte('bette') + ' .sp-colis')) === 'GH de 5 kg' && (await B.textContent(carte('radis-long-rose') + ' .sp-colis')) === 'GB de 12 bottes', 'chaque produit rappelle le contenu d\'un colis (GH de 5 kg ; GB de 12 bottes)');
  verifie((await reste(B, 'bette')) === 'À remplir', 'un produit sans chiffre est « À remplir »');

  // 3. Répartition de la bette en colis et en kilos ; Reste = disponible − réparti
  await ouvrir(A, 'bette');
  await saisir(A, 'bette', 'dispo', '10');
  verifie((await A.textContent(ligne('bette', 'dispo') + ' .sr-eq')).startsWith('= 50 kg'), 'disponible 10 colis de bette : l\'équivalent 50 kg s\'affiche');
  for (let i = 0; i < 4; i++) await A.click(ligne('bette', 'q/ta-mar') + ' [data-a="plus"]');
  verifie((await A.inputValue(ligne('bette', 'q/ta-mar') + ' input')) === '2', 'quatre appuis sur + : Très Allier mardi à 2 colis (par demi-colis)');
  await A.click(ligne('bette', 'q/ta-mar') + ' [data-a="moins"]');
  await A.click(ligne('bette', 'q/ta-mar') + ' [data-a="plus"]');
  await saisir(A, 'bette', 'q/ps', '10 kg');
  verifie((await A.textContent(ligne('bette', 'q/ps') + ' [data-a="unite"]')) === 'kg' && (await A.textContent(ligne('bette', 'q/ps') + ' .sr-eq')).startsWith('= 2 GH'), '« 10 kg » tapé pour Panier adéquat reste en kilos, = 2 colis');
  await attendre(B);
  verifie((await reste(B, 'bette')) === 'À placer : 6 GH (30 kg)', 'chez Aurore : reste bette = 10 − 2 − 2 = 6 GH (30 kg), à placer (obtenu « ' + (await reste(B, 'bette')) + ' »)');
  verifie(await B.$eval(carte('bette') + ' .sp-head .reste', (x) => x.classList.contains('aplacer')), 'le reste à placer est en orange');
  verifie((await B.textContent(carte('bette') + ' .sp-resume')) === 'Dispo 10 · TA mar 2 · Panier adéq. 10 kg', 'la ligne repliée résume la répartition (obtenu « ' + (await B.textContent(carte('bette') + ' .sp-resume')) + ' »)');
  const q = base.lire(CHEMIN + '/q/bette/ps');
  verifie(q && q.n === 10 && q.u === 'kg' && q.by === 'François' && typeof q.at === 'number', 'la base garde la case telle que saisie (10 kg), avec le prénom et l\'heure');

  // 4. Changer d'unité d'une case : 10 kg → 7,69 unités (poids moyen 1,3 kg, depuis le 25/11) → 2 colis
  await A.click(ligne('bette', 'q/ps') + ' [data-a="unite"]');
  verifie((await A.inputValue(ligne('bette', 'q/ps') + ' input')) === '7,69' && (await A.textContent(ligne('bette', 'q/ps') + ' [data-a="unite"]')) === 'unités', 'le bouton d\'unité passe 10 kg en 7,69 unités (bette de 1,3 kg)');
  await A.click(ligne('bette', 'q/ps') + ' [data-a="unite"]');
  verifie((await A.inputValue(ligne('bette', 'q/ps') + ' input')) === '2' && (await A.textContent(ligne('bette', 'q/ps') + ' [data-a="unite"]')) === 'GH', 'le bouton d\'unité convertit 10 kg en 2 colis');

  // 5. Auvabio : un débouché en deux livraisons, reste 03 → 63 calculé, à part, modifiable
  await saisir(A, 'bette', 'q/av03', '5');
  verifie(await A.isChecked(carte('bette') + ' input[data-a="propose"]'), 'une quantité pour Auvabio 03 coche « Proposé à Auvabio »');
  verifie((await A.inputValue(ligne('bette', 'report/av63') + ' input')) === '1' && (await A.textContent(ligne('bette', 'report/av63') + ' .sr-nom')).includes('calculé'), 'reste proposé à Auvabio 63 calculé : 10 − 2 − 2 − 5 = 1 colis');
  await A.click(ligne('bette', 'report/av63') + ' [data-a="moins"]');
  await attendre(B);
  await ouvrir(B, 'bette');
  verifie((await B.inputValue(ligne('bette', 'report/av63') + ' input')) === '0,5' && (await B.textContent(ligne('bette', 'report/av63') + ' .sr-nom')).includes('modifié'), 'François baisse le reste proposé à la 63 à 0,5 : Aurore le voit, marqué « modifié »');
  verifie((await B.textContent(ligne('bette', 'report/av63') + ' .sr-eq')).includes('Calcul : 1 GH (5 kg)'), 'le calcul reste affiché à côté de la valeur modifiée');
  verifie((await reste(B, 'bette')) === 'À placer : 1 GH (5 kg)', 'le reste proposé à la 63 n\'entre pas dans le reste de la ligne (toujours 1 colis)');
  await B.click(ligne('bette', 'report/av63') + ' [data-a="auto"]');
  verifie((await B.inputValue(ligne('bette', 'report/av63') + ' input')) === '1', '« Revenir au calcul » remet 1 colis');
  await B.click(carte('bette') + ' input[data-a="propose"]');
  verifie((await B.$$(ligne('bette', 'report/av63'))).length === 0, 'décocher « Proposé à Auvabio » cache le reste reporté');
  await B.click(carte('bette') + ' input[data-a="propose"]');
  await attendre(A);

  // 6. Manque (rouge)
  await saisir(A, 'bette', 'q/ta-jeu', '3');
  await attendre(B);
  verifie((await reste(B, 'bette')) === 'Manque : 2 GH (10 kg)' && await B.$eval(carte('bette') + ' .sp-head .reste', (x) => x.classList.contains('manque')), 'trop réparti : « Manque : 2 GH (10 kg) » en rouge (obtenu « ' + (await reste(B, 'bette')) + ' »)');
  verifie((await B.inputValue(ligne('bette', 'report/av63') + ' input')) === '0', 'plus rien à proposer à la 63 quand il manque');

  // 7. Produit à l'unité (bottes), unité tapée invalide
  await ouvrir(A, 'radis-long-rose');
  await saisir(A, 'radis-long-rose', 'dispo', '36 bottes');
  verifie((await A.textContent(ligne('radis-long-rose', 'dispo') + ' [data-a="unite"]')) === 'bottes' && (await A.textContent(ligne('radis-long-rose', 'dispo') + ' .sr-eq')).startsWith('= 3 GB'), '« 36 bottes » de radis = 3 colis');
  await saisir(A, 'radis-long-rose', 'q/ta-mar', '2');
  verifie((await reste(A, 'radis-long-rose')) === 'À placer : 1 GB (12 bottes)', 'radis : 3 colis − 2 colis = « 1 GB (12 bottes) » (obtenu « ' + (await reste(A, 'radis-long-rose')) + ' »)');
  await saisir(A, 'radis-long-rose', 'q/mk', '5 kg');
  await A.waitForTimeout(100);
  verifie((await A.textContent(ligne('radis-long-rose', 'q/mk') + ' .sr-err')).includes('Ce produit se compte en GB (grande basse) ou en bottes'), '« 5 kg » pour un produit en bottes est refusé avec une explication');
  verifie(base.lire(CHEMIN + '/q/radis-long-rose/mk') === null, 'rien n\'est enregistré pour une saisie refusée');

  // 8. Case « tout » : un seul créneau par produit, sans chiffre, prend ce qui reste
  await A.click(ligne('radis-long-rose', 'q/mk') + ' [data-a="tout"]');
  verifie((await A.textContent(ligne('radis-long-rose', 'q/mk') + ' .sr-toutv')) === 'Tout ce qui reste : 1 GB (12 bottes)', '« tout » au marché : tout ce qui reste, 1 GB (12 bottes)');
  verifie((await reste(A, 'radis-long-rose')) === 'Placé · tout → Marché ven', 'avec « tout », le radis est placé');
  await ouvrir(A, 'tomate-ronde-rouge');
  await A.click(ligne('tomate-ronde-rouge', 'q/ta-mar') + ' [data-a="tout"]');
  verifie((await reste(A, 'tomate-ronde-rouge')) === 'Placé · tout → TA mar', 'tomate sans disponible connu, « tout » chez Très Allier mardi : placée');
  await A.click(ligne('tomate-ronde-rouge', 'q/ta-jeu') + ' [data-a="tout"]');
  const touts = await A.$$eval(carte('tomate-ronde-rouge') + ' .tout[aria-pressed="true"]', (e) => e.map((x) => x.closest('.sr').dataset.k));
  verifie(touts.join() === 'q/ta-jeu', 'cocher « tout » jeudi décoche mardi : un seul « tout » par produit (obtenu ' + touts.join() + ')');
  await attendre(B);
  verifie((await B.textContent(carte('tomate-ronde-rouge') + ' .sp-resume')).includes('TA jeu tout'), 'Aurore voit « TA jeu tout »');
  const sommaire = (await B.$$eval('#semSum > span', (e) => e.map((x) => x.textContent))).join(', ');
  verifie(sommaire === '4 produits, 2 placés, 0 à placer, 1 en manque, 1 à remplir', 'le haut de l\'onglet compte les produits placés, à placer, en manque (obtenu « ' + sommaire + ' »)');
  await capture(B, '2-semaine-repartie');

  // 9. Cumul de la semaine (page « Cumul » de l'onglet Semaine, ex-« Tableau », renommée le 8/11)
  await B.click('[data-sem="cumul"]');
  verifie(await B.isVisible('#semTable') && !(await B.isVisible('#semList')) && (await B.isVisible('#semNav')) && (await B.textContent('[data-sem="cumul"]')) === 'Cumul', 'page « Cumul » : le tableau du cumul à la place des fiches, le choix de la semaine reste en haut, le bouton s\'appelle « Cumul »');
  const enTetes = await B.$$eval('#semTable th', (e) => e.map((x) => x.textContent));
  verifie(enTetes.join('|') === 'Produit|Dispo|Stock Très Allier|TA mar|La Magic|Panier adéq.|Locavore|TA jeu|Auvabio 03|Auvabio 63|Marché ven|Élie|Reste|Proposé à Auvabio 63', 'le tableau a le stock chez Très Allier, une colonne par créneau, le reste, puis la colonne « Proposé à Auvabio 63 » à part (obtenu ' + enTetes.join('|') + ')');
  const rangBette = await B.$$eval('#semTable tr[data-pid="bette"] td', (e) => e.map((x) => x.textContent));
  verifie(rangBette.join('|') === 'Bette|10||2||2||3|5||||−2 GH (−10 kg)|0', 'ligne bette du tableau (obtenu ' + rangBette.join('|') + ')');
  verifie(await B.evaluate(() => innerWidth === 412 && document.documentElement.scrollWidth <= innerWidth), 'tableau ouvert : la page garde la largeur du téléphone, le tableau défile dans son cadre');
  await capture(B, '3-tableau');
  await B.click('[data-sem="repartir"]');
  verifie(await B.isVisible('#semList section.sp') && !(await B.isVisible('#semTable')), 'page « Répartir » : retour aux fiches');

  // 10. Hors ligne : le changement attend, puis part ; la dernière action gagne
  await ctxA.setOffline(true); base.couperFlux();
  await A.waitForTimeout(300);
  await ouvrir(A, 'mesclun');
  await saisir(A, 'mesclun', 'dispo', '4');
  verifie((await A.textContent('#sync')).trim() === 'Hors ligne · 1 changement en attente', 'sans réseau : « Hors ligne · 1 changement en attente » (obtenu « ' + (await A.textContent('#sync')).trim() + ' »)');
  await B.waitForTimeout(800);
  await ouvrir(B, 'radis-long-rose');
  await saisir(B, 'radis-long-rose', 'dispo', '4'); // Aurore change le radis après François
  await A.waitForTimeout(50);
  await ctxA.setOffline(false);
  await A.waitForFunction(() => document.querySelector('#sync').textContent.includes('Partagé'), null, { timeout: 20000 });
  await attendre(B);
  verifie((await B.textContent(carte('mesclun') + ' .sp-resume')).startsWith('Dispo 4'), 'au retour du réseau, le disponible du mesclun saisi hors ligne arrive chez Aurore');
  verifie((await A.textContent(carte('radis-long-rose') + ' .sp-resume')).startsWith('Dispo 4'), 'le changement d\'Aurore pendant ce temps arrive chez François');

  // 11. Semaines : chacune ses données ; reprendre les produits de la semaine précédente
  await A.click('[data-a="semSuiv"]');
  verifie((await A.textContent('#semQuand')) === 'Semaine prochaine' && (await A.$$('section.sp')).length === 0, 'semaine suivante : vide, marquée « Semaine prochaine »');
  await A.click('[data-a="reprendre"]');
  await attendre(A);
  const repris = await A.$$eval('section.sp', (e) => e.map((x) => x.dataset.pid));
  verifie(repris.join() === 'bette,mesclun,radis-long-rose,tomate-ronde-rouge' && (await A.textContent(carte('bette') + ' .reste')) === 'À remplir', 'reprendre les produits de la semaine précédente : mêmes produits, sans les quantités');
  verifie(base.lire('listes/semaines/' + iso(lundi(1)) + '/q') === null, 'la semaine suivante n\'a aucune quantité copiée');
  await A.click('[data-a="semPrec"]');
  verifie((await reste(A, 'bette')) === 'Manque : 2 GH (10 kg)', 'retour à cette semaine : la répartition est toujours là');

  // 12. Retirer un produit
  await ouvrir(A, 'mesclun');
  await A.click(carte('mesclun') + ' [data-a="retirer"]');
  await attendre(B);
  verifie((await B.$$(carte('mesclun'))).length === 0 && base.lire(CHEMIN + '/dispo/mesclun') === null, 'retirer le mesclun l\'enlève chez Aurore, avec ses quantités');

  // 13. Rechargement, base, liste de récolte intacte
  await B.reload(); await B.waitForSelector('#semView:not([hidden]) section.sp');
  verifie((await B.getAttribute('[data-view="semaine"]', 'aria-pressed')) === 'true' && (await reste(B, 'bette')) === 'Manque : 2 GH (10 kg)', 'après rechargement : onglet Semaine et répartition gardés');
  const cr = base.lire(CHEMIN + '/creneaux');
  verifie(Array.isArray(cr) && cr.length === 9 && cr[6].reprend === 'av03', 'la semaine garde sa copie des créneaux dans la base (9 créneaux, Auvabio 63 reprend Auvabio 03)');
  verifie(JSON.stringify(base.lire('listes/2026-11-04')) === JSON.stringify(listeAvant), 'la liste de récolte du 04/11 dans la base est inchangée');
  await B.click('[data-view="recolte"]');
  verifie(await B.isVisible('#todo') && !(await B.isVisible('#semView')) && (await B.textContent('#doneCount')) === '1', 'retour à l\'onglet Récolte : liste et coches inchangées');


  // 14. Sur ordinateur : grille façon tableur (demande de François du 6/11 au soir)
  const ctxC = await nav.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: CAPTURES ? 2 : 1, serviceWorkers: 'block' });
  await ctxC.addInitScript(() => localStorage.setItem('recolte.qui', JSON.stringify('Martin')));
  const C = await ctxC.newPage();
  C.on('pageerror', (e) => erreurs.push('Martin (PC) : ' + e.message));
  await C.goto(`http://localhost:${PORT_SITE}/?liste=2026-11-04`);
  await C.waitForSelector('li.item');
  await C.click('[data-view="semaine"]');
  await C.waitForSelector('#semGrid tbody tr');
  const cellule = (pid, k) => `#semGrid input[data-cell="${pid}|${k}"]`;
  const valeur = (p, pid, k) => p.inputValue(cellule(pid, k));
  const resteG = (p, pid) => p.textContent(`#semGrid tr[data-pid="${pid}"] .g-reste`);
  const focusG = (p) => p.evaluate(() => { const a = document.activeElement; return a && a.dataset.cell ? a.dataset.cell : ''; });
  verifie(await C.isVisible('#semGrid') && !(await C.isVisible('#semList')) && !(await C.isVisible('#semTab')) && !(await C.isVisible('[data-sem="cumul"]')), 'sur ordinateur, l\'onglet Semaine montre la grille à la place des fiches et du tableau du téléphone (pas de page « Cumul »)');
  const tC = await tailles(C);
  verifie(tC.every((x) => x === tC[0]), 'ordinateur : les onglets gardent leur place et leur taille d\'une page à l\'autre, grille large comprise (' + tC[0] + ')');
  verifie(await C.evaluate(() => document.querySelector('#tabs').getBoundingClientRect().top < 100), 'ordinateur : les onglets sont en haut');
  await C.click('[data-view="semaine"]');
  await C.waitForSelector('#semGrid tbody tr');
  const larg = await C.evaluate(() => ({ menu: document.querySelector('#tabs').getBoundingClientRect().width, wrap: document.querySelector('.wrap').getBoundingClientRect().width, deborde: document.querySelector('#semGridWrap').scrollWidth > document.querySelector('#semGridWrap').clientWidth, page: document.documentElement.scrollWidth > innerWidth }));
  verifie(larg.wrap > 1366 - larg.menu - 40 && !larg.deborde && !larg.page, 'écran de 1366 px : la grille prend la largeur à droite du menu (charte douce, étape 42) et tient en entier, sans défilement de côté (largeur ' + Math.round(larg.wrap) + ' px)');
  const rangG = await C.$$eval('#semGrid tr[data-pid="bette"] input[data-cell]', (e) => e.map((x) => x.value));
  verifie(rangG.join('|') === '10||2||2||3|5||||' + '0', 'ligne bette de la grille : 10 | (stock vide) | 2 | | 2 | | 3 | 5 | | | | puis le reste 03 → 63 (obtenu ' + rangG.join('|') + ')');
  verifie((await resteG(C, 'bette')) === 'Manque : 2 GH (10 kg)', 'reste bette dans la grille : Manque : 2 GH (10 kg)');
  // Taper dans une case, Tab : le reste se met à jour, le curseur est dans la case de droite
  await C.click(cellule('bette', 'q/ta-jeu'));
  await C.keyboard.type('1');
  await C.keyboard.press('Tab');
  await C.waitForTimeout(200);
  verifie((await resteG(C, 'bette')) === 'Placé' && (await focusG(C)) === 'bette|q/av03', 'Très Allier jeudi tapé « 1 » puis Tab : la bette passe à « Placé », le curseur est sur Auvabio 03 (obtenu « ' + (await resteG(C, 'bette')) + ' », ' + (await focusG(C)) + ')');
  await A.waitForTimeout(500);
  verifie((await reste(A, 'bette')) === 'Placé', 'le téléphone de François voit la bette placée');
  // Entrée : case du dessous
  await C.click(cellule('bette', 'dispo'));
  await C.keyboard.press('Enter');
  verifie((await focusG(C)) === 'radis-long-rose|dispo', 'Entrée descend dans la même colonne (disponible du radis)');
  // « tout » tapé au clavier
  await C.click(cellule('tomate-ronde-rouge', 'q/mk'));
  await C.keyboard.type('tout');
  await C.keyboard.press('Enter');
  await C.waitForTimeout(200);
  verifie((await valeur(C, 'tomate-ronde-rouge', 'q/mk')) === 'tout' && (await valeur(C, 'tomate-ronde-rouge', 'q/ta-jeu')) === '', '« tout » tapé au marché pour la tomate : il quitte Très Allier jeudi (un seul « tout »)');
  await C.click(cellule('tomate-ronde-rouge', 'q/mk'));
  await C.keyboard.press('Delete');
  await C.keyboard.press('Enter');
  await C.waitForTimeout(200);
  verifie((await valeur(C, 'tomate-ronde-rouge', 'q/mk')) === '' && base.lire(CHEMIN + '/tout/tomate-ronde-rouge') === null, 'vider la case « tout » retire le « tout »');
  // Unité refusée
  await C.click(cellule('radis-long-rose', 'q/lm'));
  await C.keyboard.type('5 kg');
  await C.keyboard.press('Enter');
  await C.waitForTimeout(200);
  verifie((await C.textContent('#semErrs')).includes('Radis long rose, Panier La Magic · mardi ou jeudi : Ce produit se compte en GB (grande basse) ou en bottes.') && await C.$eval(cellule('radis-long-rose', 'q/lm'), (x) => x.classList.contains('err')), '« 5 kg » pour le radis : message au-dessus de la grille et case en rouge');
  // Reste 03 → 63 : calculé, modifiable, vidé = retour au calcul
  verifie(await C.$eval(cellule('bette', 'report/av63'), (x) => x.classList.contains('auto') && x.value === '0'), 'reste bette proposé à la 63 : 0, calculé (en italique)');
  await C.click(cellule('bette', 'report/av63'));
  await C.keyboard.type('1');
  await C.keyboard.press('Enter');
  await C.waitForTimeout(200);
  verifie((await valeur(C, 'bette', 'report/av63')) === '1' && !(await C.$eval(cellule('bette', 'report/av63'), (x) => x.classList.contains('auto'))) && (await resteG(C, 'bette')) === 'Placé', 'reste proposé à la 63 modifié à 1 : gardé, sans changer le reste de la ligne');
  await C.click(cellule('bette', 'report/av63'));
  await C.keyboard.press('Delete');
  await C.keyboard.press('Enter');
  await C.waitForTimeout(200);
  verifie(await C.$eval(cellule('bette', 'report/av63'), (x) => x.classList.contains('auto') && x.value === '0'), 'case vidée : retour au calcul');
  // Un changement d'un autre téléphone pendant une saisie ne l'efface pas
  await C.click(cellule('radis-long-rose', 'q/ta-jeu'));
  await C.keyboard.type('0,5');
  await ouvrir(A, 'bette');
  await saisir(A, 'bette', 'dispo', '12');
  await C.waitForTimeout(600);
  verifie((await resteG(C, 'bette')) === 'À placer : 2 GH (10 kg)' && (await focusG(C)) === 'radis-long-rose|q/ta-jeu' && (await valeur(C, 'radis-long-rose', 'q/ta-jeu')) === '0,5', 'pendant une saisie, le changement de François arrive (bette à placer : 2 colis) sans effacer « 0,5 » en cours de frappe');
  await C.keyboard.press('Enter');
  await C.waitForTimeout(300);
  const qr = base.lire(CHEMIN + '/q/radis-long-rose/ta-jeu');
  verifie(qr && qr.n === 0.5 && qr.u === 'colis' && qr.by === 'Martin', 'la saisie est ensuite enregistrée : 0,5 colis par Martin');
  // 15. Unité choisie case par case (demande de François du 8/11) : caisse du produit (PB, PH, GB, GH), kg ou bottes
  const menu = (pid, k) => `#semGrid select[data-cell="${pid}|${k}"]`;
  verifie((await C.$$eval(menu('bette', 'q/ta-mar') + ' option', (o) => o.map((x) => x.textContent))).join() === 'GH,kg,unités' && (await C.$$eval(menu('radis-long-rose', 'dispo') + ' option', (o) => o.map((x) => x.textContent))).join() === 'GB,bottes', 'chaque case a son menu d\'unité : GH, kg ou unités pour la bette (poids moyen, 25/11), GB ou bottes pour le radis');
  verifie((await valeur(C, 'radis-long-rose', 'dispo')) === '4' && (await C.$eval(menu('radis-long-rose', 'dispo'), (x) => x.value)) === 'u', 'le disponible du radis saisi en bottes s\'affiche « 4 » avec « bottes » dans le menu');
  await C.selectOption(menu('radis-long-rose', 'q/ps'), 'u');
  await C.click(cellule('radis-long-rose', 'q/ps'));
  await C.keyboard.type('24');
  await C.keyboard.press('Enter');
  await C.waitForTimeout(300);
  const qps = base.lire(CHEMIN + '/q/radis-long-rose/ps');
  verifie(qps && qps.n === 24 && qps.u === 'u' && (await C.$eval(menu('radis-long-rose', 'q/ps'), (x) => x.value)) === 'u', 'case vide mise en bottes puis « 24 » tapé : enregistré 24 bottes (Panier adéquat commande en bottes)');
  verifie((await C.getAttribute(cellule('radis-long-rose', 'q/ps'), 'title')).startsWith('24 bottes · = 2 GB'), 'au survol : 24 bottes = 2 GB');
  await A.waitForTimeout(300);
  await ouvrir(A, 'radis-long-rose');
  verifie((await A.inputValue(ligne('radis-long-rose', 'q/ps') + ' input')) === '24' && (await A.textContent(ligne('radis-long-rose', 'q/ps') + ' [data-a="unite"]')) === 'bottes', 'le téléphone de François voit 24 bottes pour Panier adéquat');
  await C.selectOption(menu('bette', 'q/ta-mar'), 'kg');
  await C.waitForTimeout(300);
  const qtm = base.lire(CHEMIN + '/q/bette/ta-mar');
  verifie((await valeur(C, 'bette', 'q/ta-mar')) === '10' && qtm.n === 10 && qtm.u === 'kg', 'menu d\'une case remplie passé de GH à kg : 2 GH deviennent 10 kg (même quantité)');
  await C.click(cellule('bette', 'dispo'));
  await C.keyboard.type('10 GH');
  await C.keyboard.press('Enter');
  await C.waitForTimeout(300);
  const qd = base.lire(CHEMIN + '/dispo/bette');
  verifie(qd.n === 10 && qd.u === 'colis' && (await resteG(C, 'bette')) === 'Placé', '« 10 GH » tapé pour la bette : 10 caisses GH, la bette est placée');
  await C.click(cellule('bette', 'q/lv'));
  await C.keyboard.type('3 petites basses');
  await C.keyboard.press('Enter');
  await C.waitForTimeout(300);
  verifie((await C.textContent('#semErrs')).includes('Bette part en GH (grande haute), pas en PB.') && base.lire(CHEMIN + '/q/bette/lv') === null, '« 3 petites basses » pour la bette (en GH) est refusé avec une explication');
  await C.click(cellule('bette', 'q/lv'));
  await C.keyboard.type('1 grande haute');
  await C.keyboard.press('Enter');
  await C.waitForTimeout(300);
  verifie(base.lire(CHEMIN + '/q/bette/lv').n === 1 && base.lire(CHEMIN + '/q/bette/lv').u === 'colis', '« 1 grande haute » est accepté pour la bette');
  await C.click(cellule('bette', 'q/lv'));
  await C.keyboard.press('Delete');
  await C.keyboard.press('Enter');
  await C.waitForTimeout(300);
  await C.evaluate(() => document.activeElement && document.activeElement.blur());
  await capture(C, '4-semaine-ordinateur');
  // Pas d'ascenseur à la grille (demande de François du 8/11) : elle s'affiche en entier, c'est la page qui défile,
  // la ligne des titres reste collée en haut de l'écran et la colonne des produits à gauche.
  const deuxImages = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  await C.setViewportSize({ width: 1366, height: 240 });
  await C.waitForTimeout(200);
  const asc = await C.evaluate(() => { const w = document.querySelector('#semGridWrap'), t = document.querySelector('#semGrid'); return { ov: getComputedStyle(w).overflowY, wrapH: w.clientHeight, tabH: t.offsetHeight, lignes: t.querySelectorAll('tbody tr').length, page: document.documentElement.scrollHeight > innerHeight }; });
  verifie(!['auto', 'scroll', 'hidden'].includes(asc.ov) && asc.wrapH >= asc.tabH && asc.tabH > 240 && asc.page, 'grille plus haute que l\'écran (' + asc.lignes + ' produits, ' + asc.tabH + ' px pour un écran de 240 px) : pas d\'ascenseur à elle, elle s\'affiche en entier et c\'est la page qui défile (cadre ' + asc.ov + ', ' + asc.wrapH + ' px)');
  // La ligne des titres se colle sous la barre des pages (Répartir, À récolter, Stock), elle-même collée en haut.
  await C.setViewportSize({ width: 1366, height: 500 });
  await C.waitForTimeout(200);
  const colle = await C.evaluate(async () => { const t = document.querySelector('#semGrid'), barre = document.querySelector('.controls'); scrollTo(0, t.getBoundingClientRect().top + scrollY - barre.offsetHeight + 40); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return { tete: Math.round(document.querySelector('#semGrid thead th').getBoundingClientRect().top), barre: Math.round(barre.getBoundingClientRect().bottom), table: Math.round(t.getBoundingClientRect().top), y: Math.round(scrollY) }; });
  verifie(colle.y > 0 && colle.table < colle.tete && colle.tete === colle.barre, 'page descendue : la ligne des titres (débouchés) reste collée juste sous la barre « Répartir · À récolter · Stock » (titres à ' + colle.tete + ' px, barre jusqu\'à ' + colle.barre + ' px, haut de la grille à ' + colle.table + ' px)');
  const curseur = await C.evaluate(async () => { scrollTo(0, document.documentElement.scrollHeight); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); const c = document.querySelector('#semGrid tbody tr:first-child input[data-cell$="|dispo"]'); c.focus(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); const r = c.getBoundingClientRect(), h = document.querySelector('#semGrid thead').getBoundingClientRect(); c.blur(); return { haut: Math.round(r.top), titres: Math.round(h.bottom), bas: Math.round(r.bottom), y: Math.round(scrollY) }; });
  verifie(curseur.haut >= curseur.titres && curseur.bas <= 500, 'curseur remis dans une case du haut, page descendue : la case se montre sous les titres collés, pas dessous (case à ' + curseur.haut + ' px, titres jusqu\'à ' + curseur.titres + ' px)');
  await C.setViewportSize({ width: 1020, height: 600 });
  await C.waitForTimeout(200);
  const cote = await C.evaluate(async () => { const t = document.querySelector('#semGrid'), w = document.querySelector('#semGridWrap'); const deborde = document.documentElement.scrollWidth > innerWidth; scrollTo(document.documentElement.scrollWidth, t.getBoundingClientRect().top + scrollY + 150); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); const p = document.querySelector('#semGrid tbody tr:last-child .g-prod').getBoundingClientRect(), d = t.querySelector('thead th:last-child').getBoundingClientRect(); const res = { deborde, cadre: w.scrollWidth > w.clientWidth + 1, x: Math.round(scrollX), prod: Math.round(p.left), menu: Math.round(document.querySelector('#tabs').getBoundingClientRect().right), droite: Math.round(d.right), larg: innerWidth }; scrollTo(0, 0); return res; });
  verifie(!cote.cadre && (!cote.deborde || (cote.x > 0 && cote.prod === cote.menu && cote.droite <= cote.larg)), 'fenêtre de 1020 px : la grille n\'a pas non plus d\'ascenseur de côté ; ' + (cote.deborde ? 'la page défile de côté (' + cote.x + ' px), la colonne des produits reste collée contre le menu de gauche (' + cote.prod + ' px) et la dernière colonne se voit en entier' : 'elle tient en entier'));
  await C.setViewportSize({ width: 1366, height: 768 });
  await C.waitForTimeout(200);
  // Fenêtre étroite : retour aux fiches du téléphone
  await C.setViewportSize({ width: 800, height: 900 });
  await C.waitForTimeout(200);
  verifie(await C.isVisible('#semList section.sp') && !(await C.isVisible('#semGrid')), 'fenêtre rétrécie sous 1000 px : retour aux fiches du téléphone');
  await ctxC.close();

  // 15. Semaine en cours par défaut (demande de François du 16/11/2026) : une autre semaine choisie un autre jour
  // (passée ou à venir) n'est pas gardée ; choisie aujourd'hui, elle reste après un rechargement.
  const hier = new Date(); hier.setDate(hier.getDate() - 1);
  const ouvreSur = async (ui) => {
    const ctxD = await nav.newContext({ ...devices['Pixel 5'], serviceWorkers: 'block' });
    await ctxD.addInitScript((u) => { localStorage.setItem('recolte.qui', JSON.stringify('Aurore')); if (!sessionStorage.getItem('pose')) { sessionStorage.setItem('pose', '1'); localStorage.setItem('recolte.ui', JSON.stringify(u)); } }, ui);
    const D = await ctxD.newPage();
    D.on('pageerror', (e) => erreurs.push('Aurore (semaine par défaut) : ' + e.message));
    await D.goto(`http://localhost:${PORT_SITE}/?liste=2026-11-04`);
    await D.waitForSelector('li.item', { state: 'attached' });
    await D.click('[data-view="semaine"]');
    await D.waitForSelector('#semView:not([hidden])');
    await D.waitForFunction(() => document.querySelector('#semTitre').textContent.length > 0);
    const r = { titre: await D.textContent('#semTitre'), quand: await D.textContent('#semQuand') };
    await D.reload(); await D.waitForSelector('li.item', { state: 'attached' }); await D.click('[data-view="semaine"]'); await D.waitForSelector('#semView:not([hidden])');
    await D.waitForFunction(() => document.querySelector('#semTitre').textContent.length > 0);
    r.apres = await D.textContent('#semTitre');
    await D.goto(`http://localhost:${PORT_SITE}/`); await D.waitForTimeout(300);
    await D.click('[data-view="recolte"]'); await D.waitForFunction(() => document.querySelector('#recSem').textContent.length > 0);
    r.recolte = await D.textContent('#recSem');
    await ctxD.close();
    return r;
  };
  const cetteSem = 'Semaine ' + numSemaine(lundi(0)) + ' · ';
  let o = await ouvreSur({ view: 'semaine', semaine: iso(lundi(1)), semaineLe: iso(hier) });
  verifie(o.titre.startsWith(cetteSem) && o.quand === 'Cette semaine' && o.recolte.startsWith(cetteSem), 'semaine prochaine choisie hier : l\'appli s\'ouvre sur la semaine en cours, Semaine et Récolte (obtenu « ' + o.titre + ' », « ' + o.recolte + ' »)');
  o = await ouvreSur({ view: 'semaine', semaine: iso(lundi(-1)), semaineLe: iso(hier) });
  verifie(o.titre.startsWith(cetteSem) && o.quand === 'Cette semaine', 'semaine dernière choisie hier : l\'appli s\'ouvre sur la semaine en cours (obtenu « ' + o.titre + ' »)');
  o = await ouvreSur({ view: 'semaine', semaine: iso(lundi(3)) });
  verifie(o.titre.startsWith(cetteSem), 'semaine lointaine gardée sans date du choix : l\'appli s\'ouvre sur la semaine en cours (obtenu « ' + o.titre + ' »)');
  o = await ouvreSur({ view: 'semaine' });
  verifie(o.titre.startsWith(cetteSem) && o.recolte.startsWith(cetteSem), 'premier lancement : semaine en cours, Semaine et Récolte');
  const prochaine = 'Semaine ' + numSemaine(lundi(1)) + ' · ';
  o = await ouvreSur({ view: 'semaine', semaine: iso(lundi(1)), semaineLe: iso(new Date()) });
  verifie(o.titre.startsWith(prochaine) && o.quand === 'Semaine prochaine' && o.apres.startsWith(prochaine) && o.recolte.startsWith(prochaine), 'semaine prochaine choisie aujourd\'hui : gardée, même après un rechargement (obtenu « ' + o.apres + ' »)');

  verifie(erreurs.length === 0, 'aucune erreur JavaScript' + (erreurs.length ? ' : ' + erreurs.join(' | ') : ''));
  await nav.close(); site.close(); base.close();
  process.exit(echecs ? 1 : 0);
})();
