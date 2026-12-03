// Livraison sans jour de récolte qui a des quantités (demande de François du 30/11/2026 : Élie mis au lundi comme jour
// de livraison, mais coché dans aucun jour de récolte, ses récoltes n'étaient dans aucune liste, sans rien pour le dire).
// Vérifie : l'encadré jaune dans la Récolte (même un jour « Rien à récolter ») et la Préparation, rien n'est coché tout
// seul, le bouton d'un jour y met la livraison pour cette semaine seulement (réglages inchangés), la liste se remplit,
// l'encadré disparaît, et pas d'encadré pour une livraison sans quantité.
// Lancement depuis la racine du dépôt : node tests/sans-jour.cjs   (CAPTURES=dossier pour les captures ; APPARENCE=pixel)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');
require('./apparence-env.cjs'); // APPARENCE=pixel : le même test dans l'apparence pixel art (étape 48)
const fauxFirebase = require('./faux-firebase.cjs');

const RACINE = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const PORT_SITE = 9014, PORT_BASE = 9015;
const CAPTURES = process.env.CAPTURES || '';
const BASE = `http://localhost:${PORT_BASE}`;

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
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const lundi = (decal) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7 + 7 * decal); return d; };
const plus = (id, n) => { const p = id.split('-'); const d = new Date(+p[0], p[1] - 1, +p[2]); d.setDate(d.getDate() + n); return iso(d); };
const at = 1793730000000;

(async () => {
  const site = await serveurSite();
  const base = await fauxFirebase(PORT_BASE);
  const put = (p, v) => fetch(`${BASE}/${p}.json`, { method: 'PUT', body: JSON.stringify(v) });
  // La semaine prochaine : son lundi est le prochain jour de récolte, il s'ouvre tout seul.
  const W = iso(lundi(1)), LUN = W, MER = plus(W, 2);
  const deb0 = JSON.parse(fs.readFileSync(path.join(RACINE, 'referentiel/debouches.json'), 'utf8'));
  const reglages = JSON.parse(JSON.stringify({ source: deb0.source, debouches: deb0.debouches, recoltes: deb0.recoltes, rec: true, by: 'François', at }));
  // Comme le 30/11 : Élie livré le lundi (jour de livraison), coché dans aucun jour de récolte.
  reglages.debouches.find((d) => d.id === 'el').livraisons[0].jours = ['lundi'];
  await put('listes/reglages/debouches', reglages);
  const avant = JSON.stringify(base.lire('listes/reglages/debouches'));
  await put('listes/semaines/' + W, {
    produits: { bette: { nom: 'Bette', caisse: 'GH', unite: '5 kg', kg: 5 }, mesclun: { nom: 'Mesclun', caisse: 'PH', unite: '1 kg', kg: 1 } },
    q: { bette: { el: { n: 2, u: 'kg', by: 'François', at } }, mesclun: { el: { n: 1, u: 'kg', by: 'François', at } } },
  });

  const nav = await chromium.launch();
  const erreurs = [];
  const ctx = await nav.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' });
  await ctx.addInitScript((w) => {
    localStorage.setItem('recolte.qui', JSON.stringify('François'));
    if (!localStorage.getItem('recolte.ui')) localStorage.setItem('recolte.ui', JSON.stringify({ semaineLe: ((d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'))(new Date()), semaine: w }));
  }, W);
  const A = await ctx.newPage();
  A.on('pageerror', (e) => erreurs.push(e.message));
  await A.goto(`http://localhost:${PORT_SITE}/`);
  const capture = async (nom) => { if (CAPTURES) await A.screenshot({ path: path.join(CAPTURES, nom + '.png'), fullPage: true }); };
  const texte = async (sel) => ((await A.$(sel)) ? (await A.textContent(sel)).trim() : '');

  // 1. Lundi (Très Allier mardi et La Magic, sans quantité) : « Rien à récolter », et l'encadré jaune pour Élie lundi.
  await A.waitForSelector('#ecartsBox .sans-jour');
  verifie((await texte('#titre')).startsWith('Récolte du lundi'), 'la Récolte ouvre le lundi');
  const enc = await texte('#ecartsBox .sans-jour');
  verifie(enc.startsWith('Élie lundi n\'a pas de jour de récolte.') && enc.includes('dans aucune liste de récolte'), 'encadré : « ' + enc.slice(0, 100) + '… »');
  verifie((await A.$$('#ecartsBox .sans-jour')).length === 1, 'un seul encadré : les livraisons sans quantité n\'en ont pas');
  const boutons = await A.$$eval('#ecartsBox [data-a="sj-mettre"]', (e) => e.map((x) => x.dataset.date));
  verifie(boutons.join() === [LUN, MER].join(), 'un bouton par jour de récolte de la semaine (lundi, mercredi)');
  verifie(!(await A.$('li.item')), 'rien n\'est ajouté tout seul : la liste du lundi reste vide');
  verifie(!base.lire('listes/semaines/' + W + '/recoltes'), 'rien n\'est écrit dans la semaine tant qu\'on n\'a pas choisi');
  await capture('1-recolte-encadre');
  // 2. Préparation : même encadré
  await A.click('[data-view="prep"]');
  await A.waitForSelector('#ecartsBox .sans-jour');
  verifie(await A.isVisible('#ecartsBox .sans-jour'), 'Préparation : même encadré');
  await capture('2-preparation-encadre');
  await A.click('[data-view="recolte"]');
  await A.waitForSelector('#ecartsBox .sans-jour');
  // 3. « Lundi » : Élie est mis au lundi pour cette semaine, la liste se remplit, l'encadré disparaît.
  await A.click(`#ecartsBox [data-a="sj-mettre"][data-date="${LUN}"]`);
  await A.waitForSelector('li.item[data-id="bette"]');
  const ids = await A.$$eval('#todo li.item', (e) => e.map((x) => x.dataset.id).sort());
  verifie(ids.join() === 'bette,mesclun', 'la liste du lundi a maintenant la bette et le mesclun d\'Élie (obtenu ' + ids.join() + ')');
  verifie(!(await A.$('#ecartsBox .sans-jour')), 'l\'encadré a disparu');
  const rec = base.lire('listes/semaines/' + W + '/recoltes/' + LUN);
  verifie(rec && rec.livraisons.includes('el') && rec.by === 'François', 'écrit pour cette semaine seulement : lundi = ' + (rec && rec.livraisons.join()));
  verifie(JSON.stringify(base.lire('listes/reglages/debouches')) === avant, 'les réglages (débouchés, jours habituels) sont inchangés');
  await capture('3-recolte-lundi-elie');
  verifie(erreurs.length === 0, 'aucune erreur dans la page' + (erreurs.length ? ' : ' + erreurs.join(' | ') : ''));

  await nav.close(); site.close();
  console.log(echecs ? `\n${echecs} échec(s)` : '\nTout est bon.');
  process.exit(echecs ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
