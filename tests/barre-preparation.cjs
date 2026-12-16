// Test de la barre « Préparé » de l'onglet Préparation (étape 57, demande de François du 16/12/2026, contrat
// docs/CONTRAT_BARRE_PREPARATION.md) : dans l'onglet Préparation, plus de caisses à remplir, mais une barre « Préparé »
// identique à « Récolté », qui avance avec les lignes cochées (produit × client). Deux téléphones et un ordinateur,
// liste d'exemple du 4/11 (tests/donnees/listes/), faux Firebase.
// Lancement depuis la racine du dépôt : node tests/barre-preparation.cjs (APPARENCE=pixel pour le pixel art ;
// CAPTURES=dossier pour des captures)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');
const { PIXEL } = require('./apparence-env.cjs');
const fauxFirebase = require('./faux-firebase.cjs');

const RACINE = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const PORT_SITE = 9120, PORT_BASE = 9121;
const BASE = `http://localhost:${PORT_BASE}`;
const CAPTURES = process.env.CAPTURES || '';
const L = 'listes/2026-11-04';

function serveurSite() {
  return new Promise((ok) => {
    const s = http.createServer((q, r) => {
      let f = decodeURIComponent(new URL(q.url, 'http://x').pathname);
      if (f.endsWith('/')) f += 'index.html';
      if (f === '/cle-web.js') { r.writeHead(200, { 'Content-Type': 'text/javascript' }); return r.end("window.RECOLTE_CLE_WEB='';"); }
      if (f === '/config.js') { r.writeHead(200, { 'Content-Type': 'text/javascript' }); return r.end(`window.RECOLTE_DB_URL='${BASE}';`); }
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
const attendreQue = async (fn, ms = 8000) => { const fin = Date.now() + ms; while (Date.now() < fin) { if (await fn()) return true; await new Promise((x) => setTimeout(x, 150)); } return false; };
const net = (t) => String(t || '').replace(/\s+/g, ' ').trim();

(async () => {
  const site = await serveurSite();
  const base = await fauxFirebase(PORT_BASE);
  const put = (p, v) => fetch(`${BASE}/${p}.json`, { method: 'PUT', body: JSON.stringify(v) });
  const liste = JSON.parse(fs.readFileSync(path.join(RACINE, 'tests', 'donnees', 'listes', '2026-11-04.json'), 'utf8'));
  const nav = await chromium.launch();
  const erreurs = [];
  const appareil = async (opts, qui) => {
    const ctx = await nav.newContext({ ...opts, serviceWorkers: 'block' });
    await ctx.addInitScript((n) => localStorage.setItem('recolte.qui', JSON.stringify(n)), qui);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => erreurs.push(qui + ' : ' + e.message));
    await p.goto(`http://localhost:${PORT_SITE}/?liste=2026-11-04`);
    await p.waitForSelector('li.item');
    return p;
  };
  const cap = async (p, nom, sel) => { if (CAPTURES) await (sel ? (await p.$(sel)).screenshot({ path: path.join(CAPTURES, nom + '.png') }) : p.screenshot({ path: path.join(CAPTURES, nom + '.png') })); };
  const vue = async (p, v) => { await p.click(`#tabs [data-view="${v}"]`); await p.waitForTimeout(300); };
  const barre = (p) => p.evaluate(() => ({
    pct: document.querySelector('#progPrepPct').textContent,
    sum: document.querySelector('#progPrepSum').textContent,
    note: document.querySelector('#progPrepNote').textContent,
    rec: document.querySelector('#progSum').textContent,
  }));
  const visible = (p, sel) => p.$eval(sel, (e) => !!(e.offsetWidth || e.offsetHeight) && getComputedStyle(e).display !== 'none').catch(() => false);

  // ---------- Téléphone de François ----------
  const T = await appareil(devices['Pixel 7'], 'François');
  // 1. Onglet Récolte : les caisses sont là, pas de barre « Préparé »
  verifie(await visible(T, '#crates') && await visible(T, '#prog') && !(await visible(T, '#progPrep')), 'Récolte : caisses et barre « Récolté » affichées, pas de barre « Préparé »');
  // 2. Onglet Préparation : plus de caisses, « Récolté » puis « Préparé »
  await vue(T, 'prep');
  await T.waitForSelector('#prepList li.pitem');
  verifie(!(await visible(T, '#crates')), 'Préparation : la carte « Caisses à remplir » n\'est plus affichée');
  verifie(await visible(T, '#prog') && await visible(T, '#progPrep'), 'Préparation : la barre « Récolté » reste, la barre « Préparé » est là');
  const ordre = await T.evaluate(() => { const a = document.querySelector('#prog').getBoundingClientRect(), b = document.querySelector('#progPrep').getBoundingClientRect(), c = document.querySelector('#prepView').getBoundingClientRect(); return { sous: b.top >= a.bottom - 1, avant: b.bottom <= c.top + 1, suit: document.querySelector('#prog').nextElementSibling.id }; });
  verifie(ordre.sous && ordre.avant && ordre.suit === 'progPrep', 'Préparation : « Préparé » juste sous « Récolté », avant les commandes (' + JSON.stringify(ordre) + ')');
  verifie(net(await T.textContent('#progPrep summary .prog-top')).startsWith('Préparé'), 'le titre est « Préparé »');
  let b = await barre(T);
  verifie(b.pct === '0 %' && b.sum === '0 sur 183 kg, 0 sur 66 unités', 'barre à 0 % : « ' + b.pct + ' », « ' + b.sum + ' »');
  const totRec = b.rec.replace(/^[\d,]+ sur /, '').replace(/, [\d,]+ sur /, ', ');
  const totPrep = b.sum.replace(/^[\d,]+ sur /, '').replace(/, [\d,]+ sur /, ', ');
  verifie(totRec === totPrep, 'mêmes totaux que la barre « Récolté » : « ' + totPrep + ' » / « ' + totRec + ' »');
  verifie(b.note.includes('Non compté (pas de quantité) : Tomates (ronde rouge, cerise, ancienne pop.) (Très Allier).'), 'la note nomme la ligne sans quantité, tomates « tout » pour Très Allier (« ' + b.note + ' »)');
  // 3. Même habillage que « Récolté » (apparence en cours)
  const styles = await T.evaluate(() => {
    const st = (s) => { const c = getComputedStyle(document.querySelector(s)); return [c.fontFamily, c.fontSize, c.fontWeight, c.color, c.height, c.backgroundColor, c.borderRadius].join('|'); };
    return { pct: [st('#progPct'), st('#progPrepPct')], bar: [st('#progBar'), st('#progPrepBar')], fill: [st('#progBar > i'), st('#progPrepBar > i')].map((x) => x.split('|').slice(5).join('|')), carte: [st('#prog'), st('#progPrep')] };
  });
  verifie(styles.pct[0] === styles.pct[1] && styles.bar[0] === styles.bar[1] && styles.fill[0] === styles.fill[1] && styles.carte[0] === styles.carte[1], 'même habillage que « Récolté » (titre, barre, remplissage, carte)' + (PIXEL ? ' en pixel art' : ''));
  await cap(T, '1-telephone-preparation');

  // 4. Une ligne cochée fait avancer la barre, chez François et chez Aurore
  const A = await appareil(devices['Pixel 7'], 'Aurore');
  await vue(A, 'prep');
  await T.click('#prepList li.pitem[data-k="ta/mesclun"] .prod');
  verifie(await attendreQue(() => base.lire(L + '/prep/ta/mesclun') !== null), 'base : prep/ta/mesclun écrit');
  b = await barre(T);
  verifie(b.pct === '1 %' && b.sum === '1 sur 183 kg, 0 sur 66 unités', 'mesclun de Très Allier coché (1 kg) : « ' + b.pct + ' », « ' + b.sum + ' »');
  await T.click('#prepList li.pitem[data-k="ta/aromatiques"] .prod');
  verifie(await attendreQue(async () => (await barre(T)).sum === '1 sur 183 kg, 3 sur 66 unités'), 'aromatiques de Très Allier cochées (0,5 colis de 6 bottes = 3 bottes) : « ' + (await barre(T)).sum + ' »');
  verifie(await attendreQue(async () => (await barre(A)).sum === '1 sur 183 kg, 3 sur 66 unités'), 'la barre avance aussi chez Aurore : « ' + (await barre(A)).sum + ' »');
  const recAvant = (await barre(T)).rec;
  verifie(recAvant === '0 sur 183 kg, 0 sur 66 unités', 'la barre « Récolté » ne bouge pas (« ' + recAvant + ' »)');
  // 5. « Commande prête » ne change pas la barre
  const avantPret = await barre(T);
  await T.click('.grp[data-circ="el"] .grp-head .box[data-client]');
  verifie(await attendreQue(() => base.lire(L + '/prepClient/el') !== null), 'base : commande d\'Élie marquée prête');
  await T.waitForTimeout(400);
  b = await barre(T);
  verifie(b.pct === avantPret.pct && b.sum === avantPret.sum, '« Commande prête » ne change pas la barre (« ' + b.sum + ' »)');
  // 6. Une coche de récolte ne change pas la barre « Préparé »
  await put(L + '/done/mesclun', { by: 'Aurore', at: Date.now() });
  verifie(await attendreQue(async () => (await barre(T)).rec !== recAvant), 'coche de récolte reçue (« Récolté » : « ' + (await barre(T)).rec + ' »)');
  b = await barre(T);
  verifie(b.sum === avantPret.sum, 'une coche de récolte ne change pas « Préparé » (« ' + b.sum + ' »)');
  // 7. Filtre d'un client : la barre compte toujours toute la liste
  await T.click('#circs .chip[data-c="mk"]');
  await T.waitForTimeout(300);
  b = await barre(T);
  verifie(await visible(T, '#progPrep') && b.sum === avantPret.sum, 'filtre « Marché » : la barre compte toujours toutes les commandes (« ' + b.sum + ' »)');
  verifie(!(await visible(T, '#crates')), 'filtre « Marché » : toujours pas de caisses');
  await T.click('#circs .chip[data-c=""]').catch(() => T.click('#circs .chip:first-child'));
  await T.waitForTimeout(300);
  // 8. Annulations hors du total : produit annulé pour un client, récolte annulée
  await put(L + '/prepAnnule/mk/mesclun', { by: 'Aurore', at: Date.now() });
  verifie(await attendreQue(async () => (await barre(T)).sum === '1 sur 182 kg, 3 sur 66 unités'), 'mesclun annulé pour le marché : total 183 → 182 kg (« ' + (await barre(T)).sum + ' »)');
  b = await barre(T);
  verifie(/Non compté \(annulé\) : Mesclun \(Marché ven\.\)/.test(b.note), 'la note nomme la ligne annulée (« ' + (b.note.match(/Non compté \(annulé\)[^.]*\./) || [''])[0] + ' »)');
  await put(L + '/annule/aromatiques', { by: 'Aurore', at: Date.now() });
  verifie(await attendreQue(async () => /, 0 sur 60 unités$/.test((await barre(T)).sum)), 'récolte des aromatiques annulée : 6 bottes sorties du total, ligne cochée comprise (« ' + (await barre(T)).sum + ' »)');
  await put(L + '/annule/aromatiques', null);
  await put(L + '/prepAnnule/mk/mesclun', null);
  verifie(await attendreQue(async () => (await barre(T)).sum === avantPret.sum), 'annulations retirées : la barre revient (« ' + (await barre(T)).sum + ' »)');
  // 9. La flèche : Unités et Kilos, gardée sur l'appareil, indépendante de « Récolté »
  verifie(!(await T.$eval('#progPrep', (d) => d.open)) && !(await T.$eval('#prog', (d) => d.open)), 'les deux barres sont fermées au départ');
  await T.click('#progPrep .arrow');
  await T.waitForTimeout(300);
  const lignes = await T.evaluate(() => ['#progPrepU', '#progPrepK'].map((s) => { const e = document.querySelector(s); return [e.hidden, e.querySelector('.prog-top').textContent.replace(/\s+/g, ' ').trim(), e.querySelector('.prog-rest').textContent]; }));
  verifie(!lignes[0][0] && lignes[0][1] === 'Unités 3 sur 665 %' && /^Reste : /.test(lignes[0][2]), 'Unités : « ' + lignes[0][1] + ' », « ' + lignes[0][2] + ' »');
  verifie(!lignes[1][0] && lignes[1][1] === 'Kilos 1 sur 183 kg1 %' && lignes[1][2] === 'Reste : 182 kg', 'Kilos : « ' + lignes[1][1] + ' », « ' + lignes[1][2] + ' »');
  await cap(T, '2-telephone-preparation-ouverte');
  if (CAPTURES) { await T.evaluate(() => scrollTo(0, document.querySelector('#progPrep').getBoundingClientRect().top + scrollY - 260)); await T.waitForTimeout(300); await cap(T, '3-telephone-barre-preparee'); await T.evaluate(() => scrollTo(0, 0)); }
  await T.reload();
  await T.waitForSelector('#prepList li.pitem');
  verifie(await T.$eval('#progPrep', (d) => d.open) && !(await T.$eval('#prog', (d) => d.open)), 'après rechargement : « Préparé » reste ouverte, « Récolté » reste fermée');
  // 10. Tout coché : 100 %, « Rien à préparer. »
  const tout = {};
  liste.items.forEach((it) => Object.keys(it.circ).forEach((c) => { if (it.circ[c]) (tout[c] = tout[c] || {})[it.id] = { by: 'Martin', at: Date.now() }; }));
  await put(L + '/prep', tout);
  verifie(await attendreQue(async () => (await barre(T)).pct === '100 %'), 'tout coché : 100 % (« ' + (await barre(T)).sum + ' »)');
  const fin = await T.evaluate(() => ['#progPrepU', '#progPrepK'].map((s) => document.querySelector(s + ' .prog-rest').textContent));
  verifie(fin[0] === 'Rien à préparer.' && fin[1] === 'Rien à préparer.', 'tout coché : « Rien à préparer. » sous Unités et Kilos');
  // Retour à l'onglet Récolte : caisses revenues, pas de « Préparé »
  await vue(T, 'recolte');
  verifie(await visible(T, '#crates') && !(await visible(T, '#progPrep')), 'retour à la Récolte : les caisses reviennent, pas de barre « Préparé »');
  await vue(T, 'semaine');
  verifie(!(await visible(T, '#progPrep')) && !(await visible(T, '#crates')), 'onglet Semaine : ni caisses ni barre « Préparé »');

  // ---------- Ordinateur ----------
  const O = await appareil({ viewport: { width: 1366, height: 900 } }, 'Aurore');
  verifie(await visible(O, '#crates') && !(await visible(O, '#progPrep')), 'ordinateur, Récolte : caisses affichées, pas de barre « Préparé »');
  await vue(O, 'prep');
  await O.waitForSelector('#prepList li.pitem');
  verifie(!(await visible(O, '#crates')) && await visible(O, '#prog') && await visible(O, '#progPrep'), 'ordinateur, Préparation : pas de caisses, « Récolté » et « Préparé »');
  verifie((await barre(O)).pct === '100 %', 'ordinateur : 100 %, comme les téléphones');
  await put(L + '/prep', null);
  verifie(await attendreQue(async () => (await barre(O)).pct === '0 %'), 'coches retirées : 0 % sur l\'ordinateur');
  await O.waitForTimeout(600);   // fin de l'animation de la barre (0,3 s)
  await cap(O, '4-ordinateur-preparation');

  const cles = Object.keys(base.lire(L) || {}).sort();
  verifie(cles.every((k) => ['annule', 'done', 'maj', 'prep', 'prepAnnule', 'prepClient'].includes(k)) && !base.lire('listes/semaines') && !base.lire('listes/reglages'), 'base : rien d\'autre que des coches écrit (' + cles.join(', ') + ')');
  verifie(erreurs.length === 0, 'aucune erreur JavaScript' + (erreurs.length ? ' : ' + erreurs.join(' | ') : ''));
  await nav.close(); site.close(); base.close && base.close();
  console.log(echecs ? `\n${echecs} vérification(s) en échec` : '\nTout est bon.');
  process.exit(echecs ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
