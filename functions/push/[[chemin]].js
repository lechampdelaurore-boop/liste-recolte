// Notification sur le téléphone quand le magasin a saisi son stock (étape 26, docs/CONTRAT_NOTIFICATIONS_TELEPHONE.md) :
// un petit programme Cloudflare Pages (« Pages Function »), servi avec l'appli sous https://<site>/push/… seulement.
// Le reste du site ne passe jamais par ici.
//
// La notification elle-même existe déjà : c'est celle de la cloche (étape 25), notifs/ferme/<id>, type « stock-fini »,
// écrite par la page du magasin (bouton ou envoi automatique) ou par l'appli de la ferme (envoi automatique). Dès qu'une
// page l'a écrite, elle appelle POST /push/envoi avec SEULEMENT son identifiant. Le programme relit lui-même la
// notification dans la base, vérifie qu'elle existe, qu'elle est récente et qu'elle n'est pas déjà partie
// (push/envoyes/<id>, écrit une seule fois : la règle de la base refuse un second envoi, même à deux appels en même
// temps), puis l'envoie à chaque téléphone abonné (push/abonnements/<id>, écrit par le téléphone lui-même dans
// Réglages → Compte). Un identifiant inventé ne fait rien. Jamais une notification par produit, jamais deux fois la même.
//
// Notifications : standard « Web Push » (VAPID, contenu chiffré aes128gcm), sans bibliothèque, comme le rappel du matin
// de Farm tasks (dépôt aurore-task, functions/rappel/). La paire de clés d'envoi est créée par le programme lui-même au
// premier besoin et gardée dans la base sous push/cles, que seul le compte « push » lit : personne n'a de clé à copier.
//
// Le programme se connecte à la base avec le compte au profil « push », qui lit notifs/ferme, les débouchés
// (listes/reglages/debouches, pour leur nom) et push/, efface les abonnements morts, écrit push/cles et push/envoyes.
// Rien d'autre.
//
// Réglages, saisis par la ferme dans Cloudflare (Paramètres du projet, Variables et secrets) ; jamais dans le dépôt :
//   PUSH_MDP       (secret, obligatoire) mot de passe du compte « push » de Firebase.
//   PUSH_COMPTE    (facultatif) identifiant du compte, « push » par défaut (complété par « @ferme.invalid »).
//   CLE_WEB, DB_URL (facultatifs) : sinon lus dans cle-web.js et config.js du site, comme l'appli.
//   AUTH_URL       (essais seulement) adresse de Firebase Authentication (émulateur).
//   PUSH_HTTP      (essais seulement) « oui » : accepte un service de notification en http (faux serveur local).
// Appels (réponses en texte court, sans donnée de la ferme) :
//   GET  /push/etat    le programme est-il prêt ?
//   GET  /push/cle     clé publique d'envoi (l'appli en a besoin pour abonner un téléphone)
//   POST /push/envoi   {id} : envoie la notification notifs/ferme/<id> aux téléphones abonnés (une seule fois)
//   POST /push/essai   {endpoint} : envoie une notification d'essai à ce téléphone seulement (s'il est abonné)
// Rien de propre à une ferme ici : comptes, adresse de la base et nom du débouché viennent des réglages.

const DOMAINE_COMPTES = 'ferme.invalid';
const MAX_CORPS = 4096;
const APPELS_MINUTE = 60;
const AGE_MAX = 24 * 3600 * 1000; // une notification de plus d'un jour ne part plus (elle reste dans la cloche)
const AVANCE_MAX = 5 * 60 * 1000; // heure d'un téléphone un peu en avance
const TTL = 12 * 3600; // téléphone éteint : la notification attend au plus 12 heures chez le service de notification

// Mémoire de l'instance (Cloudflare la garde quelques minutes) : jeton du compte, fichiers du site, clés, appels.
const memo = { jeton: null, fin: 0, fichiers: {}, vapid: null, essais: {}, appels: [] };

function texte(corps, statut) {
  return new Response(corps + '\n', { status: statut || 200, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}
class Refus extends Error { constructor(statut, msg) { super(msg); this.statut = statut; } }

// ---------- Base64 « url » et octets ----------
export function b64u(octets) {
  let s = ''; const u = new Uint8Array(octets);
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function deB64u(s) {
  s = String(s || '').replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
  const b = atob(s), u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  return u;
}
function concat(...parts) {
  const n = parts.reduce((a, p) => a + p.length, 0), r = new Uint8Array(n); let i = 0;
  for (const p of parts) { r.set(p, i); i += p.length; }
  return r;
}
const enc = (s) => new TextEncoder().encode(s);
function tableau(x) { if (!x) return []; return Array.isArray(x) ? x.filter(Boolean) : Object.keys(x).sort((a, b) => a - b).map((k) => x[k]).filter(Boolean); }
const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;

// ---------- Ce que dit la notification (contrat, C2) ----------
// Numéro de semaine ISO d'un lundi AAAA-MM-JJ (le même que l'appli).
export function numSem(w) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(w || ''));
  if (!m) return '?';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  d.setUTCDate(d.getUTCDate() + 3 - (d.getUTCDay() + 6) % 7);
  const j4 = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d - j4) / 864e5 - 3 + (j4.getUTCDay() + 6) % 7) / 7);
}
// Nom d'un débouché : réglages de la ferme (base), sinon fichier de départ du site, sinon son identifiant.
export function nomDebouche(reglages, depart, did) {
  for (const src of [reglages, depart]) {
    const d = tableau(src && src.debouches).find((x) => x && x.id === did);
    if (d && d.nom) return String(d.nom);
  }
  return String(did || 'Le magasin');
}
// Aucune quantité ni prénom : l'écran verrouillé est lisible par tous.
export function message(id, n, nom) {
  const manque = tableau(n.manque).filter((x) => typeof x === 'string');
  const incomplet = !!n.auto && manque.length > 0;
  return {
    titre: incomplet ? 'Le stock du magasin est incomplet' : 'Le magasin a saisi son stock',
    texte: `${nom} · semaine ${numSem(n.w)} · ` + (incomplet ? `${pluriel(manque.length, 'produit')} sans quantité` : pluriel(Number(n.n) || 0, 'produit')),
    tag: 'stock-' + id, url: './?notif=' + encodeURIComponent(id),
  };
}
export function messageEssai() {
  return { titre: 'Essai · Le magasin a saisi son stock', texte: 'Ce téléphone recevra cette notification quand le magasin aura saisi son stock.', tag: 'stock-essai', url: './', essai: true };
}
// Identifiant d'une notification de la cloche : lettres, chiffres, tirets (règles de la base : 120 signes au plus).
export function idValide(id) { return typeof id === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(id); }

// ---------- Web Push : signature VAPID (RFC 8292) et chiffrement aes128gcm (RFC 8291) ----------
async function hmac(cle, donnees) {
  const k = await crypto.subtle.importKey('raw', cle, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, donnees));
}
export async function chiffrer(contenu, p256dh, auth) {
  const uaPub = deB64u(p256dh), secret = deB64u(auth);
  const paire = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', paire.publicKey));
  const uaCle = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const partage = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaCle }, paire.privateKey, 256));
  const prkCle = await hmac(secret, partage);
  const ikm = await hmac(prkCle, concat(enc('WebPush: info\0'), uaPub, asPub, new Uint8Array([1])));
  const sel = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(sel, ikm);
  const cek = (await hmac(prk, concat(enc('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(enc('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const k = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const chiffre = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, k, concat(enc(contenu), new Uint8Array([2]))));
  const entete = new Uint8Array(21); entete.set(sel, 0); new DataView(entete.buffer).setUint32(16, 4096); entete[20] = asPub.length;
  return concat(entete, asPub, chiffre);
}
async function jetonVapid(vapid, endpoint, sujet) {
  const aud = new URL(endpoint).origin;
  const tete = b64u(enc(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const corps = b64u(enc(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: sujet })));
  const k = await crypto.subtle.importKey('jwk', vapid.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, enc(tete + '.' + corps)));
  return `vapid t=${tete}.${corps}.${b64u(sig)}, k=${vapid.publique}`;
}
// Envoie une notification à un téléphone. Renvoie le statut du service de notification (201 = remis ; 404/410 = abonnement mort).
async function pousser(abo, contenu, vapid, sujet) {
  const corps = await chiffrer(JSON.stringify(contenu), abo.cles.p256dh, abo.cles.auth);
  const r = await fetch(abo.endpoint, { method: 'POST', headers: {
    Authorization: await jetonVapid(vapid, abo.endpoint, sujet), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream',
    TTL: String(TTL), Urgency: 'high' }, body: corps });
  return r.status;
}

// ---------- Fichiers du site et base (compte « push ») ----------
async function fichier(env, url, chemin, json) {
  const m = memo.fichiers[chemin];
  if (m && Date.now() - m.t < 10 * 60 * 1000) return m.v;
  if (!env.ASSETS) throw new Refus(503, 'ERREUR programme mal installé (fichiers du site illisibles)');
  const r = await env.ASSETS.fetch(new URL(chemin, url));
  if (!r.ok) throw new Refus(503, 'ERREUR fichier du site illisible : ' + chemin);
  const v = json ? await r.json() : await r.text();
  memo.fichiers[chemin] = { t: Date.now(), v };
  return v;
}
// Dernière valeur non vide de « window.NOM = '…' » dans un fichier du site (cle-web.js, config.js).
export function valeurDe(js, nom) {
  const re = new RegExp(nom + '\\s*=\\s*([\'"])([^\'"]*)\\1', 'g');
  let m, v = '';
  while ((m = re.exec(js))) if (m[2].trim()) v = m[2].trim();
  return v;
}
async function base(env, url) {
  const cleWeb = env.CLE_WEB || valeurDe(await fichier(env, url, '/cle-web.js'), 'RECOLTE_CLE_WEB');
  const db = env.DB_URL || valeurDe(await fichier(env, url, '/config.js'), 'RECOLTE_DB_URL');
  if (!cleWeb || !db) throw new Refus(503, 'ERREUR site pas encore relié à sa base (clé web ou adresse de la base absente)');
  if (!memo.jeton || memo.fin - Date.now() < 5 * 60 * 1000) {
    const id = String(env.PUSH_COMPTE || 'push').trim();
    const email = id.includes('@') ? id : id.toLowerCase() + '@' + DOMAINE_COMPTES;
    const auth = (env.AUTH_URL || 'https://identitytoolkit.googleapis.com').replace(/\/+$/, '');
    const r = await fetch(`${auth}/v1/accounts:signInWithPassword?key=${encodeURIComponent(cleWeb)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: env.PUSH_MDP, returnSecureToken: true }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.idToken) {
      const m = String((j.error && j.error.message) || r.status);
      throw new Refus(503, 'ERREUR le compte « push » ne se connecte pas (' + (/INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND|USER_DISABLED/.test(m) ? 'identifiant ou mot de passe refusé' : m.slice(0, 60)) + ')');
    }
    memo.jeton = j.idToken; memo.fin = Date.now() + (Number(j.expiresIn) || 3600) * 1000;
  }
  const [racine, q0] = db.replace(/\/+$/, '').split('?');
  const u = (chemin, q) => racine + '/' + chemin + '.json?' + [q0, 'auth=' + encodeURIComponent(memo.jeton), q].filter(Boolean).join('&');
  const appel = (chemin, o, q) => fetch(u(chemin, q), Object.assign({ cache: 'no-store' }, o || {}));
  const lit = async (chemin, q) => {
    const r = await appel(chemin, null, q);
    if (!r.ok) throw new Refus(503, `ERREUR la base refuse la lecture (${r.status}) : profil « push » ou règles pas encore publiés`);
    return r.json();
  };
  return {
    lit,
    litSiPermis: async (chemin) => { const r = await appel(chemin); return r.ok ? r.json().catch(() => null) : undefined; },
    ecrit: async (chemin, v) => (await appel(chemin, { method: 'PUT', body: JSON.stringify(v) })).ok,
    efface: async (chemin) => (await appel(chemin, { method: 'DELETE' })).ok,
  };
}
// Paire de clés d'envoi : lue dans push/cles, créée au premier besoin.
async function cles(b) {
  if (memo.vapid) return memo.vapid;
  let v = await b.lit('push/cles');
  if (!v || !v.jwk || !v.publique) {
    const p = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', p.privateKey);
    v = { jwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }, publique: b64u(await crypto.subtle.exportKey('raw', p.publicKey)), at: Date.now() };
    if (!(await b.ecrit('push/cles', v))) throw new Refus(503, 'ERREUR la base refuse l\'écriture des clés d\'envoi : profil « push » ou règles pas encore publiés');
    v = (await b.lit('push/cles')) || v; // deux appels en même temps : celle qui reste dans la base gagne
  }
  memo.vapid = v; return v;
}
function abonnementsDe(abos, httpPermis) {
  const r = [];
  Object.keys(abos && typeof abos === 'object' ? abos : {}).forEach((k) => {
    const a = abos[k];
    if (a && (httpPermis ? /^https?:\/\//.test(a.endpoint || '') : /^https:\/\//.test(a.endpoint || '')) && a.cles && a.cles.p256dh && a.cles.auth) r.push({ k, endpoint: a.endpoint, cles: a.cles });
  });
  return r;
}
async function envoyerA(b, liste, contenu, vapid, sujet) {
  let remis = 0, morts = 0, refus = 0;
  for (const a of liste) {
    let s = 0;
    try { s = await pousser(a, contenu, vapid, sujet); } catch (e) { s = 0; }
    if (s >= 200 && s < 300) remis++;
    else if (s === 404 || s === 410) { morts++; await b.efface(`push/abonnements/${a.k}`); }
    else refus++;
  }
  return { remis, morts, refus };
}

// ---------- Appels ----------
async function corpsJson(request) {
  const t = await request.text();
  if (t.length > MAX_CORPS) throw new Refus(413, 'ERREUR message trop long');
  try { const j = JSON.parse(t || '{}'); return j && typeof j === 'object' ? j : {}; } catch (e) { throw new Refus(400, 'ERREUR message illisible'); }
}
async function envoi(env, url, request, maintenant) {
  const { id } = await corpsJson(request);
  if (!idValide(id)) return texte('ERREUR identifiant de notification illisible', 400);
  const b = await base(env, url);
  const n = await b.lit('notifs/ferme/' + id);
  // Un identifiant inventé, une autre sorte de notification, ou une trop vieille : rien ne part.
  if (!n || typeof n !== 'object' || n.type !== 'stock-fini') return texte('ERREUR pas de notification du magasin sous cet identifiant : rien d\'envoyé', 404);
  if (!(typeof n.at === 'number' && n.at > maintenant - AGE_MAX && n.at < maintenant + AVANCE_MAX)) return texte('OK notification trop ancienne pour le téléphone : rien d\'envoyé (elle reste dans la cloche)');
  if (await b.lit('push/envoyes/' + id) !== null) return texte('OK déjà envoyée : rien de plus');
  // Réservation : la règle de la base n'accepte qu'une écriture par identifiant (deux appels en même temps : un seul passe).
  if (!(await b.ecrit('push/envoyes/' + id, { at: maintenant }))) {
    if (await b.lit('push/envoyes/' + id) !== null) return texte('OK déjà envoyée : rien de plus');
    throw new Refus(503, 'ERREUR la base refuse l\'écriture : profil « push » ou règles pas encore publiés');
  }
  const [abos, reglages] = await Promise.all([b.lit('push/abonnements'), b.litSiPermis('listes/reglages/debouches')]);
  const tous = abonnementsDe(abos, env.PUSH_HTTP === 'oui');
  if (!tous.length) return texte('OK aucun téléphone abonné : rien d\'envoyé');
  const depart = await fichier(env, url, '/referentiel/debouches.json', true).catch(() => null);
  const res = await envoyerA(b, tous, message(id, n, nomDebouche(reglages, depart, n.did)), await cles(b), url.origin);
  return texte(`OK envoyée : ${pluriel(res.remis, 'téléphone')}` + (res.morts ? `, ${res.morts} disparu(s) retiré(s)` : '') + (res.refus ? `, ${res.refus} refusé(s)` : ''));
}
async function essai(env, url, request, maintenant) {
  const { endpoint } = await corpsJson(request);
  if (!/^https?:\/\//.test(String(endpoint || ''))) return texte('ERREUR téléphone inconnu', 400);
  if (memo.essais[endpoint] && maintenant - memo.essais[endpoint] < 30000) return texte('ERREUR un essai vient de partir : attendre 30 secondes', 429);
  const b = await base(env, url);
  const a = abonnementsDe(await b.lit('push/abonnements'), env.PUSH_HTTP === 'oui').find((x) => x.endpoint === endpoint);
  if (!a) return texte('ERREUR ce téléphone n\'est pas abonné : touchez « Activer »', 404);
  memo.essais[endpoint] = maintenant;
  const res = await envoyerA(b, [a], messageEssai(), await cles(b), url.origin);
  if (res.remis) return texte('OK Essai envoyé : la notification arrive dans quelques secondes.');
  if (res.morts) return texte('ERREUR ce téléphone n\'est plus abonné : touchez « Activer »', 410);
  return texte('ERREUR le service de notification du téléphone a refusé l\'envoi', 502);
}
async function etat(env, url) {
  const l = [];
  l.push('réglage Cloudflare PUSH_MDP : ' + (env.PUSH_MDP ? 'saisi' : 'manquant'));
  if (!env.PUSH_MDP) return texte(l.join('\n') + '\nPUSH PAS PRÊT');
  try {
    const b = await base(env, url);
    l.push('compte « push » : connecté');
    const v = await cles(b);
    l.push('clés d\'envoi : ' + (v && v.publique ? 'prêtes' : 'absentes'));
    await b.lit('notifs/ferme', 'shallow=true');
    l.push('notifications du magasin : lisibles');
    l.push(`téléphones abonnés : ${abonnementsDe(await b.lit('push/abonnements'), env.PUSH_HTTP === 'oui').length}`);
    l.push('PUSH PRÊT');
  } catch (e) { l.push(e instanceof Refus ? e.message : 'erreur imprévue'); l.push('PUSH PAS PRÊT'); }
  return texte(l.join('\n'));
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url), chemin = url.pathname.replace(/^\/push\/?/, '').replace(/\/+$/, ''), maintenant = Date.now();
  try {
    if (chemin === 'etat' && request.method === 'GET') return await etat(env, url);
    if (!env.PUSH_MDP) return texte('ERREUR notifications pas encore installées : la ferme n\'a pas saisi ses réglages dans Cloudflare', 503);
    if (chemin === 'cle' && request.method === 'GET') { const v = await cles(await base(env, url)); return texte(v.publique); }
    if (request.method !== 'POST' || (chemin !== 'envoi' && chemin !== 'essai')) return texte('ERREUR appel inconnu', 404);
    memo.appels = memo.appels.filter((x) => maintenant - x < 60e3);
    if (memo.appels.length >= APPELS_MINUTE) return texte(`ERREUR trop d'appels (au plus ${APPELS_MINUTE} par minute)`, 429);
    memo.appels.push(maintenant);
    return chemin === 'envoi' ? await envoi(env, url, request, maintenant) : await essai(env, url, request, maintenant);
  } catch (e) {
    if (e instanceof Refus) return texte(e.message, e.statut);
    return texte('ERREUR imprévue du programme des notifications', 500);
  }
}
