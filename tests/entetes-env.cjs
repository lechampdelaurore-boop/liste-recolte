// En-têtes de sécurité (fichier _headers, 30/11/2026) : fait tourner n'importe quel test du dépôt avec les en-têtes que
// Cloudflare Pages envoie en ligne, Content-Security-Policy compris, et fait échouer le test si le navigateur refuse quoi
// que ce soit (script, style, image, police, appel à la base...). Aucun test n'est modifié : on le charge avant lui.
//   node -r ./tests/entetes-env.cjs tests/connexion.cjs
//   APPARENCE=pixel node -r ./tests/entetes-env.cjs tests/connexion.cjs
// Les en-têtes sont lus dans _headers (bloc « /* ») et posés sur chaque page (document) servie par le serveur de test.
// Seule différence avec le site : connect-src accepte aussi http://localhost:* (et 127.0.0.1), où tournent le faux Firebase et la
// fausse connexion des tests (en ligne, la base est en https://…firebasedatabase.app).
// Les autres fichiers (scripts, images, flux de la base) ne sont pas touchés : la CSP d'une page vaut pour tout ce
// qu'elle charge. Pages servies par le service worker d'un test : pas d'en-têtes ajoutés (comptées à part).
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

function lireEntetes(fichier) {
  const lignes = fs.readFileSync(fichier, 'utf8').split('\n');
  const e = {};
  let dansBloc = false;
  for (const l of lignes) {
    if (/^\S/.test(l) && !l.startsWith('#')) { dansBloc = l.trim() === '/*'; continue; }
    const m = dansBloc && /^\s+([A-Za-z-]+):\s*(.+)$/.exec(l);
    if (m) e[m[1]] = m[2].trim();
  }
  return e;
}

const ENTETES = lireEntetes(path.join(__dirname, '..', '_headers'));
const POUR_TEST = { ...ENTETES };
if (POUR_TEST['Content-Security-Policy']) POUR_TEST['Content-Security-Policy'] = POUR_TEST['Content-Security-Policy'].replace(/connect-src ([^;]*)/, 'connect-src $1 http://localhost:* http://127.0.0.1:*');

const refus = [];
let pages = 0, navigateurs = 0;

if (!chromium.__entetes) {
  chromium.__entetes = true;
  const lancer = chromium.launch.bind(chromium);
  // Une page servie par route.fulfill est vue par Chromium comme venant d'Internet : il refuserait alors ses appels au faux
  // Firebase de localhost (protection du réseau local, sans rapport avec les en-têtes). On coupe cette protection-là seulement.
  const RESEAU_LOCAL = '--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults';
  chromium.launch = async (o = {}, ...a) => {
    const nav = await lancer({ ...o, args: [...(o.args || []), RESEAU_LOCAL] }, ...a);
    navigateurs++;
    const nouveau = nav.newContext.bind(nav);
    nav.newContext = async (...o) => {
      const ctx = await nouveau(...o);
      // Une « page » : adresse de localhost sans extension de fichier, ou en .html.
      const estPage = (u) => (u.hostname === 'localhost' || u.hostname === '127.0.0.1') && /(^|\/)([^./:]*|[^/]*\.html)$/.test(u.pathname);
      await ctx.route(estPage, async (route) => {
        if (route.request().resourceType() !== 'document') return route.fallback();
        let rep;
        try { rep = await route.fetch(); } catch (e) { return route.fallback(); }
        pages++;
        await route.fulfill({ response: rep, headers: { ...rep.headers(), ...POUR_TEST } });
      });
      await ctx.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (e) => console.error('CSP-REFUS ' + e.effectiveDirective + ' ' + e.blockedURI));
      });
      ctx.on('console', (m) => {
        const t = m.text();
        if (t.startsWith('CSP-REFUS ') || /Content Security Policy|Permissions-Policy/.test(t)) refus.push((m.page() ? new URL(m.page().url()).pathname + ' : ' : '') + (t.length > 300 ? t.slice(0, 300) + '…' : t));
      });
      return ctx;
    };
    nav.newPage = async (...o) => (await nav.newContext(...o)).newPage();
    return nav;
  };
  console.log('En-têtes de _headers posés sur chaque page (ENTETES)');
  process.on('exit', (code) => {
    const uniques = [...new Set(refus)];
    console.log(`En-têtes : ${pages} page(s) servie(s) avec les en-têtes ; ${uniques.length} refus du navigateur`);
    uniques.slice(0, 30).forEach((r) => console.log('  REFUS ' + r));
    if (uniques.length || (navigateurs && !pages)) { console.log('ÉCHEC en-têtes de sécurité' + (uniques.length ? '' : ' (navigateur ouvert, mais aucune page servie avec les en-têtes)')); if (!code) process.exitCode = 1; }
  });
}

module.exports = { ENTETES, lireEntetes };
