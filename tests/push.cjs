// Notification sur le téléphone quand le magasin a saisi son stock (étape 26, docs/CONTRAT_NOTIFICATIONS_TELEPHONE.md) :
//  1. sans base : ce que dit la notification (texte « a saisi son stock » ou « incomplet », sans quantité ni prénom),
//     numéro de semaine, nom du débouché, chiffrement aes128gcm relu par une autre mise en œuvre (Node) ;
//  2. le service du téléphone (sw.js) : notification montrée, ou pas si le Cumul est ouvert à l'écran ; appui ;
//  3. le programme du site (functions/push/[[chemin]].js) appelé comme Cloudflare l'appelle (onRequest), sur les
//     émulateurs officiels de Firebase avec les vraies règles (docs/regles-base/fermees.json), et un faux service de
//     notification local qui DÉCHIFFRE chaque envoi : clés créées une seule fois, identifiant inventé refusé, jamais deux
//     fois la même (même à deux appels en même temps), abonnement mort effacé, notification trop ancienne, essai ;
//  4. les droits du compte « push » et des autres comptes sur push/ (vraies règles) ;
//  5. l'appli : Réglages → Compte (Activer, Essayer, Désactiver, refusées, iPhone, non disponibles), l'envoi automatique
//     de l'appli de la ferme et « Envoyer une notification » de la page du magasin qui arrivent sur le téléphone, et
//     l'appui sur la notification qui ouvre la bonne semaine. APPARENCE=pixel : la même chose en pixel art.
// Ce test ne touche jamais la vraie base, Cloudflare ni un vrai service de notification.
// Émulateurs : comme tests/regles.cjs (voir son en-tête). Puis : node tests/push.cjs   (CAPTURES=dossier pour les captures)
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { PIXEL } = require('./apparence-env.cjs');

const RACINE = path.join(__dirname, '..');
const NS = 'demo-push-default-rtdb';
const DB = 'http://127.0.0.1:9000', AUTH = 'http://127.0.0.1:9099';
const PORT_SITE = 8846, PORT_PUSH = 8847;
const SITE = `http://localhost:${PORT_SITE}`, PUSH = `http://localhost:${PORT_PUSH}`;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
const CAPTURES = process.env.CAPTURES || '';

let echecs = 0;
function verifie(cond, msg) { console.log((cond ? 'OK    ' : 'ÉCHEC ') + msg); if (!cond) echecs++; }
const attendreQue = async (fn, ms = 10000) => { const fin = Date.now() + ms; while (Date.now() < fin) { try { if (await fn()) return true; } catch (e) { /* pas encore */ } await new Promise((x) => setTimeout(x, 150)); } return false; };
const admin = { Authorization: 'Bearer owner' };
const lit = async (chemin) => (await fetch(`${DB}/${chemin}.json?ns=${NS}`, { headers: admin })).json();
const pose = (chemin, v) => fetch(`${DB}/${chemin}.json?ns=${NS}`, { method: 'PUT', headers: admin, body: JSON.stringify(v) });
const compte = async (email, mdp) => (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=cle-demo`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: mdp, returnSecureToken: true }) })).json();
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const lundi = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d; };
const numSemaine = (d) => { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7)); return Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7); };

// ---------- Faux service de notification : garde chaque envoi, répond 201 (ou 410 pour /p/mort) ----------
const recus = [];
function serveurPush() {
  return new Promise((ok) => {
    const s = http.createServer((q, r) => {
      const morceaux = []; q.on('data', (d) => morceaux.push(d));
      q.on('end', () => { recus.push({ chemin: q.url, entetes: q.headers, corps: Buffer.concat(morceaux) }); r.writeHead(q.url === '/p/mort' ? 410 : 201); r.end(); });
    });
    s.listen(PORT_PUSH, () => ok(s));
  });
}
const pour = (n) => recus.filter((x) => x.chemin === '/p/' + n);
// Un « téléphone » : sa paire de clés (p256dh) et son secret (auth), comme le navigateur les crée.
function telephone(n) {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return { n, ecdh, auth, endpoint: `${PUSH}/p/${n}`, cles: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } };
}
// Déchiffrement aes128gcm (RFC 8291) avec Node, indépendant du code du site (qui chiffre avec WebCrypto).
function hmac(cle, d) { return crypto.createHmac('sha256', cle).update(d).digest(); }
function dechiffrer(tel, corps) {
  const sel = corps.subarray(0, 16), rs = corps.readUInt32BE(16), lg = corps[20], asPub = corps.subarray(21, 21 + lg), chiffre = corps.subarray(21 + lg);
  const partage = tel.ecdh.computeSecret(asPub), uaPub = tel.ecdh.getPublicKey();
  const ikm = hmac(hmac(tel.auth, partage), Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub, Buffer.from([1])]));
  const prk = hmac(sel, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12);
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(chiffre.subarray(-16));
  const clair = Buffer.concat([d.update(chiffre.subarray(0, -16)), d.final()]);
  if (rs !== 4096 || clair[clair.length - 1] !== 2) throw new Error('enregistrement mal formé');
  return JSON.parse(clair.subarray(0, -1).toString('utf8'));
}
// Signature VAPID (RFC 8292) vérifiée avec la clé publique annoncée (k=…).
function vapidOk(entete, endpoint) {
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(entete || ''); if (!m) return false;
  const [tete, corps, sig] = m[1].split('.');
  const brut = Buffer.from(m[2], 'base64url');
  const pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: brut.subarray(1, 33).toString('base64url'), y: brut.subarray(33).toString('base64url') }, format: 'jwk' });
  const ok = crypto.verify('sha256', Buffer.from(tete + '.' + corps), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'));
  const c = JSON.parse(Buffer.from(corps, 'base64url').toString());
  return ok && c.aud === new URL(endpoint).origin && c.exp > Date.now() / 1000 && /^(https:|http:\/\/localhost)/.test(c.sub);
}

// Fichiers du site comme Cloudflare les donne au programme (env.ASSETS) ; cle-web.js est celui des essais, jamais le vrai.
const ASSETS = { fetch: async (u) => {
  const p = new URL(u).pathname;
  if (p === '/cle-web.js') return new Response("window.RECOLTE_CLE_WEB = 'cle-demo';\n");
  if (p === '/config.js') return new Response(`window.RECOLTE_DB_URL = '${DB}?ns=${NS}';`);
  const c = path.join(RACINE, p);
  if (!c.startsWith(RACINE) || !fs.existsSync(c)) return new Response('', { status: 404 });
  return new Response(fs.readFileSync(c));
} };
const ENV = { PUSH_MDP: 'essai-push', AUTH_URL: AUTH + '/identitytoolkit.googleapis.com', PUSH_HTTP: 'oui', ASSETS };
const copie = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'push-')), 'push.mjs');
fs.copyFileSync(path.join(RACINE, 'functions/push/[[chemin]].js'), copie);
let nInst = 0;
const charger = () => import(pathToFileURL(copie).href + '?v=' + (++nInst)); // nouvelle instance : mémoire vide
const appeler = async (mod, env, methode, chemin, corps) => {
  const r = await mod.onRequest({ request: new Request('http://localhost:' + PORT_SITE + chemin, { method: methode, headers: corps === undefined ? {} : { 'Content-Type': 'application/json' }, body: corps === undefined ? undefined : (typeof corps === 'string' ? corps : JSON.stringify(corps)) }), env, params: {} });
  return { s: r.status, t: (await r.text()).trim() };
};

// ---------- Le service du téléphone (sw.js) dans un faux navigateur ----------
const SW = fs.readFileSync(path.join(RACINE, 'sw.js'), 'utf8');
async function evenementSw(type, ev, fenetres) {
  const h = {}, montres = [], ouverts = [];
  const self = { addEventListener: (t, f) => { h[t] = f; }, skipWaiting() {},
    registration: { scope: 'https://site.example/', showNotification: (t, o) => { montres.push({ t, o }); return Promise.resolve(); } },
    clients: { matchAll: () => Promise.resolve(fenetres), openWindow: (u) => { ouverts.push(u); return Promise.resolve(); }, claim() {} } };
  new Function('self', 'caches', 'fetch', 'location', SW)(self, {}, () => {}, { origin: 'https://site.example' });
  let attente = null;
  h[type](Object.assign({ waitUntil: (p) => { attente = p; } }, ev));
  await attente;
  return { montres, ouverts };
}
function fenetre(url, visible) {
  const f = { url, visibilityState: visible ? 'visible' : 'hidden', focused: !!visible, messages: [], navigue: null, focusee: false,
    postMessage(m) { f.messages.push(m); }, navigate(u) { f.navigue = u; return Promise.resolve(f); }, focus() { f.focusee = true; return Promise.resolve(f); } };
  return f;
}
const donnees = (d) => ({ data: { json: () => d, text: () => JSON.stringify(d) } });

(async () => {
  // ---------- 1. Sans base ----------
  const P = await charger();
  verifie(P.numSem('2026-12-07') === 50 && P.numSem('2026-12-28') === 53 && P.numSem('2027-01-04') === 1 && P.numSem('2026-01-05') === 2, 'numéro de semaine ISO, comme l\'appli (semaine 50, 53, changement d\'année)');
  const deb = JSON.parse(fs.readFileSync(path.join(RACINE, 'referentiel/debouches.json'), 'utf8'));
  verifie(P.nomDebouche({ debouches: { 0: { id: 'ta', nom: 'Très Allier Montluçon' } } }, deb, 'ta') === 'Très Allier Montluçon' && P.nomDebouche(undefined, deb, 'ta') === 'Très Allier' && P.nomDebouche(null, null, 'zz') === 'zz',
    'nom du débouché : réglages de la ferme, sinon fichier de départ, sinon son identifiant (rien de propre à une ferme dans le code)');
  const m1 = P.message('171-abc', { type: 'stock-fini', did: 'ta', w: '2026-12-07', by: 'Igor', n: 12, at: 1 }, 'Très Allier');
  verifie(m1.titre === 'Le magasin a saisi son stock' && m1.texte === 'Très Allier · semaine 50 · 12 produits' && m1.tag === 'stock-171-abc' && m1.url === './?notif=171-abc',
    'notification du bouton : « Le magasin a saisi son stock », « Très Allier · semaine 50 · 12 produits »');
  const m2 = P.message('x', { type: 'stock-fini', auto: true, did: 'ta', w: '2026-12-07', by: 'Igor', n: 10, manque: ['Poireau', 'Ail sec'], at: 1 }, 'Très Allier');
  verifie(m2.titre === 'Le stock du magasin est incomplet' && m2.texte === 'Très Allier · semaine 50 · 2 produits sans quantité', 'envoi automatique avec des produits sans quantité : « Le stock du magasin est incomplet », « 2 produits sans quantité » (choix de François du 9/12)');
  const m3 = P.message('x', { type: 'stock-fini', auto: true, did: 'ta', w: '2026-12-07', by: 'Igor', n: 1, at: 1 }, 'Très Allier');
  verifie(m3.titre === 'Le magasin a saisi son stock' && m3.texte.endsWith('· 1 produit'), 'envoi automatique complet : « a saisi son stock », « 1 produit » au singulier');
  verifie(![m1, m2, m3].some((m) => /Igor|Poireau/.test(JSON.stringify(m))), 'aucun prénom ni nom de produit dans le texte (l\'écran verrouillé est lisible par tous)');
  verifie(P.idValide('1765-auto-ta-2026-12-07') && P.idValide('1765123-ab12c') && !P.idValide('../x') && !P.idValide('a.b') && !P.idValide('') && !P.idValide('x'.repeat(121)) && !P.idValide(12), 'identifiant de notification : lettres, chiffres, tirets, 120 signes au plus');
  const t0 = telephone(0);
  verifie(dechiffrer(t0, Buffer.from(await P.chiffrer(JSON.stringify({ x: 'é€' }), t0.cles.p256dh, t0.cles.auth))).x === 'é€', 'contenu chiffré (aes128gcm) relu par une autre mise en œuvre (Node)');

  // ---------- 2. Le service du téléphone (sw.js) ----------
  const msg = { titre: 'Le magasin a saisi son stock', texte: 'Très Allier · semaine 50 · 12 produits', tag: 'stock-1', url: './?notif=1' };
  let F1 = fenetre('https://site.example/', false), s1 = await evenementSw('push', donnees(msg), [F1]);
  verifie(s1.montres.length === 1 && s1.montres[0].t === msg.titre && s1.montres[0].o.body === msg.texte && s1.montres[0].o.tag === 'stock-1' && s1.montres[0].o.data.url === './?notif=1' && s1.montres[0].o.icon === 'icons/cumul-cagette-192.png',
    'sw.js : Cumul fermé ou en arrière-plan → notification du téléphone (titre, texte, étiquette, icône de l\'appli)');
  verifie(F1.messages.length === 1 && F1.messages[0].type === 'push-stock', 'sw.js : un Cumul ouvert en arrière-plan est prévenu (sa cloche relit tout de suite)');
  const F2 = fenetre('https://site.example/?x=1', true), s2 = await evenementSw('push', donnees(msg), [F2]);
  verifie(s2.montres.length === 0 && F2.messages.length === 1, 'sw.js : Cumul ouvert et à l\'écran → pas de notification du téléphone, la cloche suffit');
  const s3 = await evenementSw('push', donnees(Object.assign({}, msg, { essai: true })), [fenetre('https://site.example/', true)]);
  verifie(s3.montres.length === 1, 'sw.js : un essai se montre toujours, même Cumul ouvert');
  const s4 = await evenementSw('push', donnees(msg), [fenetre('https://site.example/magasin', true)]);
  verifie(s4.montres.length === 1, 'sw.js : seule la page du magasin à l\'écran → la notification se montre');
  const ferme = { close() { ferme.fermee = true; }, data: { url: './?notif=1' } };
  const F5 = fenetre('https://site.example/', false), s5 = await evenementSw('notificationclick', { notification: ferme }, [F5]);
  verifie(ferme.fermee && F5.navigue === 'https://site.example/?notif=1' && F5.focusee && !s5.ouverts.length, 'sw.js : appui sur la notification → le Cumul déjà ouvert va à la bonne semaine');
  const s6 = await evenementSw('notificationclick', { notification: { close() {}, data: { url: './?notif=2' } } }, []);
  verifie(s6.ouverts[0] === 'https://site.example/?notif=2', 'sw.js : appui sur la notification, Cumul fermé → il s\'ouvre sur la bonne semaine');

  // ---------- 3. Le programme, avec les émulateurs et les vraies règles ----------
  try { await fetch(`${DB}/.json?ns=${NS}&shallow=true`, { headers: admin }); await fetch(AUTH); }
  catch (e) { console.log('NON LANCÉ : les émulateurs Firebase ne répondent pas (voir l\'en-tête de tests/regles.cjs).'); process.exit(echecs ? 1 : 2); }
  await fetch(`${AUTH}/emulator/v1/projects/demo-recolte/accounts`, { method: 'DELETE' });
  const regles = fs.readFileSync(path.join(RACINE, 'docs/regles-base/fermees.json'), 'utf8');
  verifie((await fetch(`${DB}/.settings/rules.json?ns=${NS}`, { method: 'PUT', headers: admin, body: regles })).ok, 'règles fermées acceptées par l\'émulateur');
  await fetch(`${DB}/.json?ns=${NS}`, { method: 'PUT', headers: admin, body: '{}' });
  const debBase = JSON.parse(JSON.stringify(deb)); debBase.debouches[0].nom = 'Très Allier (réglages)';
  await pose('listes/reglages/debouches', debBase);
  const cpt = {};
  for (const [id, profil] of [['francois', 'ferme'], ['aurore', 'ferme'], ['push', 'push'], ['tresallier', 'magasin:ta'], ['sauvegarde', 'sauvegarde'], ['autre', null]]) {
    cpt[id] = await compte(id + '@ferme.invalid', 'essai-' + id);
    if (profil) await pose('profils/' + cpt[id].localId, profil);
  }
  const push = await serveurPush();
  const SEM = iso(lundi()), NUM = numSemaine(lundi());

  let M = await charger(), r;
  r = await appeler(M, { ASSETS }, 'POST', '/push/envoi', { id: 'x' });
  const e0 = await appeler(M, { ASSETS }, 'GET', '/push/etat');
  verifie(r.s === 503 && /pas encore installées/.test(r.t) && /PUSH_MDP : manquant/.test(e0.t) && /PUSH PAS PRÊT/.test(e0.t), 'mot de passe pas encore saisi dans Cloudflare : « PUSH PAS PRÊT », rien ne part');
  const e1 = await appeler(M, Object.assign({}, ENV, { PUSH_MDP: 'faux' }), 'GET', '/push/etat');
  verifie(/PUSH PAS PRÊT/.test(e1.t) && /identifiant ou mot de passe refusé/.test(e1.t) && !e1.t.includes('faux'), 'mauvais mot de passe : signalé, sans le répéter');
  M = await charger();
  const e2 = await appeler(M, ENV, 'GET', '/push/etat');
  verifie(e2.s === 200 && /compte « push » : connecté/.test(e2.t) && /clés d'envoi : prêtes/.test(e2.t) && /notifications du magasin : lisibles/.test(e2.t) && /téléphones abonnés : 0/.test(e2.t) && /PUSH PRÊT/.test(e2.t),
    '/push/etat : compte connecté, clés prêtes, notifications lisibles, « PUSH PRÊT » (« ' + e2.t.split('\n').join(' / ') + ' »)');
  const cles = await lit('push/cles');
  verifie(!!(cles && cles.publique && cles.jwk && cles.jwk.d), 'clés d\'envoi créées par le programme lui-même et gardées dans la base (push/cles) : personne n\'a de clé à saisir');
  r = await appeler(M, ENV, 'GET', '/push/cle');
  verifie(r.s === 200 && r.t === cles.publique && Buffer.from(r.t, 'base64url').length === 65, '/push/cle : la clé publique (65 octets), la même que dans la base');
  M = await charger();
  await appeler(M, ENV, 'GET', '/push/cle');
  verifie(JSON.stringify(await lit('push/cles')) === JSON.stringify(cles), 'clés d\'envoi créées une seule fois (nouvelle instance : mêmes clés)');

  // Abonnements, écrits comme le téléphone les écrit (compte de la ferme, vraies règles).
  const tA = telephone(1), tB = telephone(2), tMort = telephone('mort');
  const abo = (t, by) => ({ endpoint: t.endpoint, cles: t.cles, by, appareil: 'Android', at: Date.now() });
  const ecrit = async (chemin, v, jeton, m) => (await fetch(`${DB}/${chemin}.json?ns=${NS}&auth=${jeton}`, { method: m || 'PUT', body: v === undefined ? undefined : JSON.stringify(v) })).status;
  verifie(await ecrit('push/abonnements/a1', abo(tA, 'francois'), cpt.francois.idToken) === 200 && await ecrit('push/abonnements/a2', abo(tB, 'aurore'), cpt.aurore.idToken) === 200 &&
    await ecrit('push/abonnements/amort', abo(tMort, 'francois'), cpt.francois.idToken) === 200, 'un téléphone de la ferme écrit son propre abonnement (push/abonnements/<id>)');

  r = await appeler(M, ENV, 'POST', '/push/envoi', { id: 'invente-123' });
  let r2 = await appeler(M, ENV, 'POST', '/push/envoi', { id: '../listes' });
  const r3 = await appeler(M, ENV, 'POST', '/push/envoi', '{pas du json');
  verifie(r.s === 404 && r2.s === 400 && r3.s === 400 && recus.length === 0 && (await lit('push/envoyes')) === null, 'identifiant inventé, mal formé ou message illisible : refusé, rien d\'envoyé ni d\'écrit');

  const idM = Date.now() + '-abc12';
  await pose('notifs/ferme/' + idM, { type: 'stock-fini', did: 'ta', w: SEM, by: 'Igor', n: 12, at: Date.now() });
  r = await appeler(M, ENV, 'POST', '/push/envoi', { id: idM });
  verifie(r.s === 200 && r.t === 'OK envoyée : 2 téléphones, 1 disparu(s) retiré(s)', 'notification du magasin envoyée : « ' + r.t + ' »');
  const nA = pour(1), nB = pour(2);
  verifie(nA.length === 1 && nB.length === 1 && nA[0].entetes['content-encoding'] === 'aes128gcm' && nA[0].entetes.urgency === 'high' && nA[0].entetes.ttl === '43200', 'chaque téléphone reçoit une notification chiffrée (aes128gcm), urgente, gardée 12 heures s\'il est éteint');
  verifie(vapidOk(nA[0].entetes.authorization, tA.endpoint) && nA[0].entetes.authorization.endsWith('k=' + cles.publique), 'signature VAPID valable, avec la clé de la base');
  const dA = dechiffrer(tA, nA[0].corps), dB = dechiffrer(tB, nB[0].corps);
  verifie(dA.titre === 'Le magasin a saisi son stock' && dA.texte === `Très Allier (réglages) · semaine ${NUM} · 12 produits` && dA.tag === 'stock-' + idM && dA.url === './?notif=' + idM && JSON.stringify(dA) === JSON.stringify(dB),
    'contenu déchiffré : « ' + dA.titre + ' » / « ' + dA.texte + ' » (nom du débouché lu dans les réglages de la ferme)');
  verifie((await lit('push/abonnements/amort')) === null && !!(await lit('push/abonnements/a1')), 'téléphone disparu (réponse 410) retiré de la base, les autres gardés');
  verifie(typeof ((await lit('push/envoyes/' + idM)) || {}).at === 'number', 'envoi noté une fois pour toutes (push/envoyes/<id>)');
  r = await appeler(M, ENV, 'POST', '/push/envoi', { id: idM });
  r2 = await appeler(await charger(), ENV, 'POST', '/push/envoi', { id: idM });
  verifie(/déjà envoyée/.test(r.t) && /déjà envoyée/.test(r2.t) && pour(1).length === 1, 'le même identifiant une deuxième fois (même depuis une autre instance) : « déjà envoyée », rien de plus');
  const idDeux = Date.now() + '-deux1';
  await pose('notifs/ferme/' + idDeux, { type: 'stock-fini', did: 'ta', w: SEM, by: 'Igor', n: 3, at: Date.now() });
  const [x1, x2] = await Promise.all([appeler(await charger(), ENV, 'POST', '/push/envoi', { id: idDeux }), appeler(await charger(), ENV, 'POST', '/push/envoi', { id: idDeux })]);
  verifie(pour(1).length === 2 && pour(2).length === 2 && [x1.t, x2.t].filter((t) => /déjà envoyée/.test(t)).length === 1, 'deux appels en même temps (page du magasin et appli de la ferme) : un seul envoi (« ' + x1.t + ' » / « ' + x2.t + ' »)');
  const idAuto = (Date.now() - 60000) + '-auto-ta-' + SEM;
  await pose('notifs/ferme/' + idAuto, { type: 'stock-fini', auto: true, did: 'ta', w: SEM, by: 'Igor', n: 10, manque: ['Poireau', 'Ail sec'], at: Date.now() - 60000 });
  r = await appeler(M, ENV, 'POST', '/push/envoi', { id: idAuto });
  const dI = dechiffrer(tA, pour(1)[2].corps);
  verifie(r.s === 200 && dI.titre === 'Le stock du magasin est incomplet' && dI.texte === `Très Allier (réglages) · semaine ${NUM} · 2 produits sans quantité`, 'envoi automatique incomplet : « ' + dI.titre + ' » / « ' + dI.texte + ' »');
  const idVieux = (Date.now() - 2 * 864e5) + '-vieux';
  await pose('notifs/ferme/' + idVieux, { type: 'stock-fini', did: 'ta', w: SEM, by: 'Igor', n: 3, at: Date.now() - 2 * 864e5 });
  r = await appeler(M, ENV, 'POST', '/push/envoi', { id: idVieux });
  verifie(r.s === 200 && /trop ancienne/.test(r.t) && pour(1).length === 3 && (await lit('push/envoyes/' + idVieux)) === null, 'notification de plus d\'un jour : pas envoyée au téléphone (elle reste dans la cloche)');
  await pose('notifs/magasin/ta/lm1', { type: 'liste-misealajour', w: SEM, by: 'François', n: 3, at: Date.now() });
  r = await appeler(M, ENV, 'POST', '/push/envoi', { id: 'lm1' });
  verifie(r.s === 404 && pour(1).length === 3, 'une notification de la ferme au magasin (autre fil) : pas envoyée (ce contrat ne couvre que le sens magasin → ferme)');

  r = await appeler(M, ENV, 'POST', '/push/essai', { endpoint: 'https://inconnu.example/x' });
  verifie(r.s === 404 && /pas abonné/.test(r.t), '« Essayer » d\'un téléphone pas abonné : refusé');
  r = await appeler(M, ENV, 'POST', '/push/essai', { endpoint: tB.endpoint });
  const dE = dechiffrer(tB, pour(2)[pour(2).length - 1].corps);
  verifie(r.s === 200 && /Essai envoyé/.test(r.t) && dE.titre.startsWith('Essai · ') && dE.essai === true && pour(1).length === 3, '« Essayer » : notification d\'essai à ce téléphone seulement');
  r = await appeler(M, ENV, 'POST', '/push/essai', { endpoint: tB.endpoint });
  verifie(r.s === 429, 'deux essais de suite : le second attend 30 secondes');
  r = await appeler(M, ENV, 'GET', '/push/abonnements');
  r2 = await appeler(M, ENV, 'DELETE', '/push/envoi');
  verifie(r.s === 404 && r2.s === 404, 'tout autre appel : « appel inconnu »');
  M = await charger();
  const codes = [];
  for (let i = 0; i < 61; i++) codes.push((await appeler(M, ENV, 'POST', '/push/envoi', { id: 'invente' })).s);
  verifie(codes.slice(0, 60).every((s) => s === 404) && codes[60] === 429, 'au plus 60 appels par minute (le 61e : « trop d\'appels », 429)');
  const cAutre = await appeler(await charger(), Object.assign({}, ENV, { PUSH_COMPTE: 'autre', PUSH_MDP: 'essai-autre' }), 'GET', '/push/etat');
  verifie(/PUSH PAS PRÊT/.test(cAutre.t) && /refuse/.test(cAutre.t), 'compte sans profil « push » : « PUSH PAS PRÊT », la base refuse');
  await fetch(`${DB}/.settings/rules.json?ns=${NS}`, { method: 'PUT', headers: admin, body: fs.readFileSync(path.join(RACINE, 'docs/regles-base/fermees-sans-push.json'), 'utf8') });
  const idAvant = Date.now() + '-avant';
  await pose('notifs/ferme/' + idAvant, { type: 'stock-fini', did: 'ta', w: SEM, by: 'Igor', n: 3, at: Date.now() });
  r = await appeler(await charger(), ENV, 'POST', '/push/envoi', { id: idAvant });
  const eAv = await appeler(await charger(), ENV, 'GET', '/push/etat');
  verifie(r.s === 503 && /profil « push » ou règles pas encore publiés/.test(r.t) && /PUSH PAS PRÊT/.test(eAv.t) && pour(1).length === 3, 'règles d\'avant (pas encore publiées) : rien ne part, le programme le dit');
  await fetch(`${DB}/.settings/rules.json?ns=${NS}`, { method: 'PUT', headers: admin, body: regles });

  // ---------- 4. Droits sur push/ (vraies règles) ----------
  const st = async (m, chemin, jeton, v) => (await fetch(`${DB}/${chemin}.json?ns=${NS}&auth=${jeton}`, { method: m, body: v === undefined ? undefined : JSON.stringify(v) })).status;
  const jP = cpt.push.idToken, jF = cpt.francois.idToken, jM = cpt.tresallier.idToken, jS = cpt.sauvegarde.idToken, jX = cpt.autre.idToken;
  verifie(await st('GET', 'push/cles', jF) === 401 && await st('GET', 'push/abonnements', jF) === 401 && await st('PUT', 'push/cles', jF, { publique: 'x' }) === 401 && await st('PUT', 'push/envoyes/zz', jF, { at: 1 }) === 401,
    'un compte de la ferme ne lit ni les clés ni les abonnements des autres, n\'écrit ni les clés ni les envois');
  verifie(await st('PUT', 'push/abonnements/a9', jF, { endpoint: 'ftp://x', cles: tA.cles, by: 'f', at: 1 }) === 401 && await st('PUT', 'push/abonnements/a9', jF, Object.assign(abo(tA, 'f'), { pirate: 1 })) === 401 && await st('PUT', 'push/abonnements/../x', jF, abo(tA, 'f')) !== 200,
    'abonnement mal formé (adresse pas en http(s), champ en trop) : refusé');
  verifie(await st('DELETE', 'push/abonnements/a2', jF) === 200 && (await lit('push/abonnements/a2')) === null, '« Désactiver » : le téléphone efface son abonnement');
  verifie(await st('PUT', 'push/abonnements/a3', jM, abo(tA, 'm')) === 401 && await st('PUT', 'push/abonnements/a3', jX, abo(tA, 'x')) === 401 && await st('GET', 'push', jM) === 401 && await st('GET', 'push/cles', jX) === 401,
    'le magasin et un compte sans profil : ni abonnement, ni lecture de push/');
  verifie(await st('PUT', 'push/abonnements/a1', jP, abo(tB, 'p')) === 401 && await st('DELETE', 'push/abonnements/a1', jP) === 200 && await st('PUT', 'push/envoyes/' + idM, jP, { at: 2 }) === 401,
    'le compte « push » efface un abonnement mais n\'en écrit pas ; un envoi noté ne se réécrit pas');
  verifie(await st('PUT', 'listes/2026-11-04/done/x', jP, { by: 'x', at: 1 }) === 401 && await st('PUT', 'notifs/ferme/zz', jP, { type: 'stock-fini', did: 'ta', w: SEM, by: 'x', n: 1, at: 1 }) === 401 && await st('GET', 'listes/semaines', jP) === 401 && await st('GET', 'profils', jP) === 401 && await st('GET', 'notifs/magasin', jP) === 401,
    'le compte « push » ne lit que notifs/ferme et les débouchés : ni la semaine, ni les profils, ni les notifications du magasin ; n\'écrit ni listes ni notifications');
  verifie(await st('GET', 'notifs/ferme', jP) === 200 && await st('GET', 'listes/reglages/debouches', jP) === 200, 'le compte « push » lit les notifications du magasin et les débouchés (pour leur nom)');
  verifie(await st('GET', 'push/abonnements', jS) === 200 && await st('GET', 'push/envoyes', jS) === 200 && await st('GET', 'push/cles', jS) === 401 && await st('GET', 'push', jS) === 401 && await st('PUT', 'push/envoyes/sv', jS, { at: 1 }) === 401,
    'la sauvegarde de nuit lit les abonnements et les envois, jamais les clés d\'envoi (push/cles), et n\'écrit rien');

  // ---------- 5. L'appli ----------
  let chromium, devices;
  try { ({ chromium, devices } = require('playwright')); } catch (e) { chromium = null; }
  if (!chromium) { console.log('NON LANCÉ : partie appli (Playwright absent)'); }
  else {
    await pose('push', null);
    await pose('notifs', null);
    const MOD = await charger();
    const site = await new Promise((ok) => {
      const s = http.createServer(async (q, rep) => {
        let fi = decodeURIComponent(new URL(q.url, 'http://x').pathname);
        if (fi.startsWith('/push/')) {
          const morceaux = []; for await (const d of q) morceaux.push(d);
          const rr = await MOD.onRequest({ request: new Request(SITE + q.url, { method: q.method, headers: { 'Content-Type': 'application/json' }, body: q.method === 'GET' ? undefined : Buffer.concat(morceaux) }), env: ENV, params: {} });
          rep.writeHead(rr.status, { 'Content-Type': 'text/plain; charset=utf-8' }); return rep.end(await rr.text());
        }
        if (fi.endsWith('/')) fi += 'index.html';
        if (fi === '/magasin') fi = '/magasin.html';
        if (fi === '/config.js') { rep.writeHead(200, { 'Content-Type': 'text/javascript' }); return rep.end(`window.RECOLTE_DB_URL='http://${NS}.localhost:9000';window.RECOLTE_AUTH_URL='${AUTH}/identitytoolkit.googleapis.com/v1';window.RECOLTE_JETON_URL='${AUTH}/securetoken.googleapis.com/v1';`); }
        if (fi === '/cle-web.js') { rep.writeHead(200, { 'Content-Type': 'text/javascript' }); return rep.end("window.RECOLTE_CLE_WEB='cle-demo';"); }
        const c = require('./site.cjs').chemin(RACINE, fi);
        if (!c.startsWith(RACINE) || !fs.existsSync(c) || fs.statSync(c).isDirectory()) { rep.writeHead(404); return rep.end(); }
        rep.writeHead(200, { 'Content-Type': TYPES[path.extname(c)] || 'application/octet-stream' });
        fs.createReadStream(c).pipe(rep);
      });
      s.listen(PORT_SITE, () => ok(s));
    });
    const nav = await chromium.launch();
    const erreurs = [];
    // Un téléphone Android « sans vrai service de notification » : le navigateur sans écran n'en a pas. Son abonnement
    // est simulé (adresse du faux service, clés créées ici, pour que le test puisse déchiffrer ce qui arrive).
    const tel = telephone(10);
    const ouvrir = async (opts, simule) => {
      const ctx = await nav.newContext(Object.assign({}, devices['Pixel 7'], opts || {}));
      await ctx.addInitScript((t) => { if (!localStorage.getItem('recolte.qui')) localStorage.setItem('recolte.qui', JSON.stringify('François')); }, null);
      if (simule !== false) await ctx.addInitScript((t) => {
        if (!window.PushManager || !window.Notification) return;
        const k = 'essai.abo';
        const fabriquer = (cle) => ({ endpoint: t.endpoint, options: { applicationServerKey: cle }, toJSON: () => ({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }), unsubscribe: () => { localStorage.removeItem(k); return Promise.resolve(true); } });
        PushManager.prototype.getSubscription = function () { const v = localStorage.getItem(k); return Promise.resolve(v ? fabriquer(new Uint8Array(JSON.parse(v)).buffer) : null); };
        PushManager.prototype.subscribe = function (o) { const c = new Uint8Array(o.applicationServerKey); localStorage.setItem(k, JSON.stringify(Array.from(c))); return Promise.resolve(fabriquer(c.buffer)); };
        Object.defineProperty(Notification, 'permission', { get: () => localStorage.getItem('essai.perm') || 'default', configurable: true });
        Notification.requestPermission = () => { localStorage.setItem('essai.perm', localStorage.getItem('essai.refus') ? 'denied' : 'granted'); return Promise.resolve(Notification.permission); };
      }, { endpoint: tel.endpoint, p256dh: tel.cles.p256dh, auth: tel.cles.auth });
      const p = await ctx.newPage();
      p.on('pageerror', (e) => erreurs.push(e.message));
      p.on('dialog', (d) => d.accept());
      return { p, ctx };
    };
    const connecter = async (p, id, url) => {
      await p.goto(SITE + (url || '/'));
      await p.fill('#authId', id); await p.fill('#authMdp', 'essai-' + id); await p.click('#authOk');
      await p.waitForFunction(() => document.querySelector('#sync').textContent.includes('Partagé'), null, { timeout: 20000 }).catch(() => {});
    };
    const versCompte = async (p) => {
      await p.click('#tabs [data-view="reglages"]');
      await p.click('#regSub button[data-reg="compte"]');
      await p.waitForSelector('#pushBloc');
    };
    const bloc = (p) => p.$eval('#pushBloc', (b) => b.textContent);
    const capture = async (p, nom) => { if (!CAPTURES) return; await p.$eval('#pushBloc', (b) => b.scrollIntoView({ block: 'center' })); await p.waitForTimeout(200); await p.screenshot({ path: path.join(CAPTURES, (PIXEL ? 'pixel-' : 'classique-') + nom + '.png') }); };

    const { p: F, ctx: ctxF } = await ouvrir();
    await connecter(F, 'francois');
    await versCompte(F);
    await attendreQue(async () => /Pas activées/.test(await bloc(F)));
    const b0 = await bloc(F);
    verifie(/Notifications du stock sur ce téléphone/.test(b0) && /Pas activées sur ce téléphone/.test(b0) && await F.isVisible('#pushBloc [data-push="activer"]'), 'Réglages → Compte : cadre « Notifications du stock sur ce téléphone », « Pas activées », bouton « Activer »');
    const coul = await F.$eval('#pushBloc [data-push="activer"]', (b) => { const s = getComputedStyle(b); return { fond: s.backgroundColor, h: b.getBoundingClientRect().height }; });
    verifie(coul.h >= 44 && (PIXEL ? coul.fond === 'rgb(168, 64, 111)' : coul.fond === 'rgb(11, 105, 77)'), 'bouton « Activer » assez grand pour un doigt (' + Math.round(coul.h) + ' px), ' + (PIXEL ? 'rose foncé du pixel art' : 'vert plein de la charte') + ' (' + coul.fond + ')');
    await capture(F, '1-pas-activees');
    verifie(await F.evaluate(() => localStorage.getItem('essai.perm')) === null, 'rien n\'est demandé tout seul à l\'ouverture (autorisation pas encore demandée)');
    await F.click('#pushBloc [data-push="activer"]');
    await attendreQue(async () => /Activées/.test(await bloc(F)));
    const aid = (() => { let h = 2166136261; for (let i = 0; i < tel.endpoint.length; i++) { h ^= tel.endpoint.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return 'a' + h.toString(36); })(); // même calcul que l'appli (pushId)
    const enBase = await lit('push/abonnements/' + aid);
    verifie(/Activées sur ce téléphone/.test(await bloc(F)) && /Touchez « Essayer »/.test(await bloc(F)) && await F.isVisible('#pushBloc [data-push="essai"]') && await F.isVisible('#pushBloc [data-push="desactiver"]'), '« Activer » : « Activées », boutons « Essayer » et « Désactiver »');
    verifie(enBase && enBase.endpoint === tel.endpoint && enBase.cles.p256dh === tel.cles.p256dh && enBase.by === 'francois' && enBase.appareil === 'Android', 'abonnement écrit dans la base par le téléphone (push/abonnements/' + aid + ') avec les vraies règles');
    await capture(F, '2-activees');
    await F.click('#pushBloc [data-push="essai"]');
    await attendreQue(() => pour(10).length === 1);
    verifie(pour(10).length === 1 && dechiffrer(tel, pour(10)[0].corps).titre === 'Essai · Le magasin a saisi son stock', '« Essayer » : la notification d\'essai arrive sur ce téléphone (déchiffrée ici)');
    await attendreQue(async () => /Essai envoyé/.test(await bloc(F)));
    verifie(/Essai envoyé : la notification arrive dans quelques secondes/.test(await bloc(F)), 'message après « Essayer » : « Essai envoyé… »');
    await capture(F, '3-essai');
    await F.reload(); await versCompte(F); await attendreQue(async () => /Activées/.test(await bloc(F)));
    verifie(/Activées sur ce téléphone/.test(await bloc(F)), 'après rechargement : toujours « Activées » (réglage gardé sur ce téléphone)');

    // L'appli de la ferme envoie elle-même la notification automatique (magasin fermé sans bouton) : elle part sur le téléphone.
    await pose('magasins/ta/suivi', { w: SEM, at: Date.now() - 16 * 60000, by: 'Paul', n: 1, manque: { 0: 'Ail sec' } });
    await F.click('#tabs [data-view="semaine"]');
    await attendreQue(() => pour(10).length === 2, 40000);
    const auto = pour(10)[1] ? dechiffrer(tel, pour(10)[1].corps) : {};
    verifie(auto.titre === 'Le stock du magasin est incomplet' && auto.texte === `Très Allier (réglages) · semaine ${NUM} · 1 produit sans quantité`, 'envoi automatique écrit par l\'appli de la ferme : la notification part sur le téléphone (« ' + auto.titre + ' » / « ' + auto.texte + ' »)');

    // La page du magasin : « Envoyer une notification » → la notification arrive sur le téléphone de la ferme.
    const { p: MG, ctx: ctxM } = await ouvrir({}, false);
    await MG.goto(SITE + '/magasin');
    await MG.fill('#authId', 'tresallier'); await MG.fill('#authMdp', 'essai-tresallier'); await MG.click('#authOk');
    await MG.waitForSelector('#quiDlg[open]', { timeout: 20000 });
    await MG.fill('#quiAutre', 'Igor'); await MG.click('#quiForm button[type="submit"]');
    await MG.waitForSelector('#actions:not([hidden])');
    await MG.click('#ajouter'); await MG.waitForSelector('#addDlg[open]'); await MG.fill('#addQ', ''); await MG.click('#addList button[data-pid="poireau"]');
    await MG.waitForSelector('#liste .p[data-pid="poireau"]');
    await MG.fill('#liste .p[data-pid="poireau"] input', '5'); await MG.press('#liste .p[data-pid="poireau"] input', 'Enter');
    await MG.waitForFunction(() => document.querySelector('#sync').textContent.includes('Enregistré'), null, { timeout: 15000 }).catch(() => {});
    await MG.click('#envoyer');
    await attendreQue(() => pour(10).length === 3, 30000);
    const nm = pour(10)[2] ? dechiffrer(tel, pour(10)[2].corps) : {};
    const ids = Object.keys((await lit('notifs/ferme')) || {}).filter((k) => !/-auto-/.test(k));
    verifie(nm.titre === 'Le magasin a saisi son stock' && nm.texte === `Très Allier (réglages) · semaine ${NUM} · 1 produit` && ids.length === 1 && nm.url === './?notif=' + ids[0],
      'page du magasin, « Envoyer une notification » : la notification arrive sur le téléphone de la ferme (« ' + nm.titre + ' » / « ' + nm.texte + ' »)');
    await MG.waitForTimeout(1500);
    verifie(pour(10).length === 3 && Object.keys((await lit('push/envoyes')) || {}).length === 2, 'une seule notification sur le téléphone par notification du magasin (deux notifications, deux envois notés ; « Essayer » n\'en note pas)');
    await ctxM.close();

    // Appui sur la notification : le Cumul s'ouvre sur l'onglet Semaine, page Stock, de la bonne semaine.
    await F.evaluate(() => { const u = JSON.parse(localStorage.getItem('recolte.ui') || '{}'); u.view = 'recolte'; localStorage.setItem('recolte.ui', JSON.stringify(u)); });
    await F.goto(SITE + '/?notif=' + encodeURIComponent(ids[0]));
    await attendreQue(() => F.evaluate(() => { const u = JSON.parse(localStorage.getItem('recolte.ui') || '{}'); return u.view === 'semaine' && u.semPage === 'stock'; }), 20000);
    const ui = await F.evaluate(() => JSON.parse(localStorage.getItem('recolte.ui') || '{}'));
    verifie(ui.view === 'semaine' && ui.semPage === 'stock' && !/notif=/.test(await F.evaluate(() => location.search)), 'appui sur la notification (« ?notif=… ») : onglet Semaine, page Stock ; l\'adresse redevient propre');
    verifie(await F.evaluate((id) => (JSON.parse(localStorage.getItem('recolte.notifs.vus') || '[]')).includes(id), ids[0]), 'la notification touchée compte comme lue dans la cloche');

    // Désactiver
    await versCompte(F); await attendreQue(async () => /Activées/.test(await bloc(F)));
    await F.click('#pushBloc [data-push="desactiver"]');
    await attendreQue(async () => /Pas activées/.test(await bloc(F)));
    verifie(/ne recevra plus/.test(await bloc(F)) && await F.isVisible('#pushBloc [data-push="activer"]') && (await lit('push/abonnements/' + aid)) === null && await F.evaluate(() => localStorage.getItem('recolte.push')) === 'null',
      '« Désactiver » : abonnement effacé de la base, « Pas activées », bouton « Activer » de nouveau');
    await capture(F, '4-desactivees');
    await ctxF.close();

    // Refusées dans le navigateur ; non disponibles ; iPhone sans écran d'accueil
    const { p: R, ctx: ctxR } = await ouvrir();
    await R.addInitScript(() => { localStorage.setItem('essai.refus', '1'); });
    await connecter(R, 'aurore'); await versCompte(R);
    await attendreQue(async () => /Activer/.test(await bloc(R)));
    await R.click('#pushBloc [data-push="activer"]');
    await attendreQue(async () => /Refusées dans le navigateur/.test(await bloc(R)));
    verifie(/Refusées dans le navigateur/.test(await bloc(R)) && /réglages du téléphone/.test(await bloc(R)) && !(await R.$('#pushBloc [data-push]')) && (await lit('push/abonnements')) === null,
      'notifications refusées dans le navigateur : « Refusées dans le navigateur », où les autoriser, aucun bouton, rien d\'écrit');
    await capture(R, '5-refusees');
    await ctxR.close();
    const { p: N, ctx: ctxN } = await ouvrir({}, false);
    await N.addInitScript(() => { try { delete window.PushManager; } catch (e) { window.PushManager = undefined; } });
    await connecter(N, 'aurore'); await versCompte(N);
    verifie(/Non disponibles sur cet appareil/.test(await bloc(N)) && !(await N.$('#pushBloc [data-push]')), 'navigateur qui ne sait pas faire : « Non disponibles sur cet appareil », sans bouton');
    await ctxN.close();
    const { p: I, ctx: ctxI } = await ouvrir(devices['iPhone 13'], false);
    await I.addInitScript(() => { try { delete window.PushManager; } catch (e) { window.PushManager = undefined; } });
    await connecter(I, 'aurore'); await versCompte(I);
    verifie(/écran d'accueil/.test(await bloc(I)) && !(await I.$('#pushBloc [data-push]')), 'iPhone sans le Cumul à l\'écran d\'accueil : le cadre explique comment l\'y ajouter, sans bouton');
    await capture(I, '6-iphone');
    await ctxI.close();
    verifie(erreurs.length === 0, 'appli + émulateurs : aucune erreur JavaScript' + (erreurs.length ? ' : ' + erreurs.join(' | ') : ''));
    await nav.close(); site.close();
  }
  push.close();
  console.log(echecs ? `\n${echecs} échec(s)` : '\nTout est bon.');
  process.exit(echecs ? 1 : 0);
})().catch((e) => { console.log('ÉCHEC imprévu : ' + (e && e.stack || e)); process.exit(1); });
