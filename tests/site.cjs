// Fichier servi par les petits serveurs de test du site (3/12/2026). Les listes de récolte en fichier
// (/listes/AAAA-MM-JJ.json) ne sont plus dans le site : le dépôt est public et ces listes étaient celles de la ferme.
// Les tests gardent une liste d'exemple, dans tests/donnees/listes/, servie à la même adresse que l'ancienne.
const path = require('path');
const RACINE = path.join(__dirname, '..');
exports.chemin = (racine, f) => (f.startsWith('/listes/') ? path.join(RACINE, 'tests', 'donnees', f) : path.join(racine, f));
