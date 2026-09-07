// Serveur Web & API REST ultra-léger pour Salma Achats
// Fonctionne avec Node.js natif — Zéro dépendance externe requise

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const url = require('url');
const os = require('os');
const r2Storage = require('./r2Storage');

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'achats.json');
const LISTES_FILE = path.join(DATA_DIR, 'listes.json');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const VAPID_FILE = path.join(DATA_DIR, 'vapid.json');
const SUBSCRIPTIONS_FILE = path.join(DATA_DIR, 'subscriptions.json');
const PAIEMENTS_FILE = path.join(DATA_DIR, 'paiements.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

let webpush = null;
try {
  webpush = require('web-push');
} catch (e) {}

// S'assurer que le dossier data et les fichiers nécessaires existent
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(DATA_FILE)) {
  fs.writeFileSync(DATA_FILE, '[]', 'utf8');
}
if (!fs.existsSync(LISTES_FILE)) {
  fs.writeFileSync(LISTES_FILE, '[]', 'utf8');
}
if (!fs.existsSync(SUBSCRIPTIONS_FILE)) {
  fs.writeFileSync(SUBSCRIPTIONS_FILE, '[]', 'utf8');
}
if (!fs.existsSync(PAIEMENTS_FILE)) {
  fs.writeFileSync(PAIEMENTS_FILE, '[]', 'utf8');
}
if (!fs.existsSync(CONFIG_FILE)) {
  const configInitiale = {
    pins: {
      salma: '1234',       // Code PIN par défaut pour Salma
      khady: '0000',       // Code PIN par défaut pour Khady
      shopkeeper: '0000'   // Alias technique
    }
  };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(configInitiale, null, 2), 'utf8');
}

// Lecture / Écriture sécurisées des données
function lireFichierJson(chemin, defaut) {
  try {
    const raw = fs.readFileSync(chemin, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    return defaut;
  }
}

function ecrireFichierJsonAtomique(chemin, donnees) {
  const tmpFile = `${chemin}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(donnees, null, 2), 'utf8');
  fs.renameSync(tmpFile, chemin);
}

function lireAchats() {
  return lireFichierJson(DATA_FILE, []);
}

function sauvegarderAchats(achats) {
  ecrireFichierJsonAtomique(DATA_FILE, achats);
  r2Storage.declencherSynchroR2(DATA_DIR);
}

function lireListes() {
  return lireFichierJson(LISTES_FILE, []);
}

function sauvegarderListes(listes) {
  ecrireFichierJsonAtomique(LISTES_FILE, listes);
  r2Storage.declencherSynchroR2(DATA_DIR);
}

function lireConfig() {
  const cfg = lireFichierJson(CONFIG_FILE, { pins: { salma: '1234', khady: '0000', shopkeeper: '0000' } });
  if (!cfg.pins) cfg.pins = {};
  if (!cfg.pins.salma) cfg.pins.salma = '1234';
  if (!cfg.pins.khady) cfg.pins.khady = cfg.pins.shopkeeper || '0000';
  if (!cfg.pins.shopkeeper) cfg.pins.shopkeeper = cfg.pins.khady || '0000';
  return cfg;
}

function sauvegarderConfig(cfg) {
  ecrireFichierJsonAtomique(CONFIG_FILE, cfg);
  r2Storage.declencherSynchroR2(DATA_DIR);
}

// -----------------------------------------------------------------
// GESTION DES CLÉS VAPID & NOTIFICATIONS WEB PUSH (HORS LIGNE / ARRIÈRE-PLAN)
// -----------------------------------------------------------------
let vapidKeys = lireFichierJson(VAPID_FILE, null);
if (!vapidKeys || !vapidKeys.publicKey || !vapidKeys.privateKey) {
  if (webpush) {
    try {
      vapidKeys = webpush.generateVAPIDKeys();
      ecrireFichierJsonAtomique(VAPID_FILE, vapidKeys);
    } catch (e) {}
  }
}
if (webpush && vapidKeys && vapidKeys.publicKey && vapidKeys.privateKey) {
  try {
    webpush.setVapidDetails('mailto:admin@salma-achats.com', vapidKeys.publicKey, vapidKeys.privateKey);
  } catch (e) {}
}

function lireSubscriptions() {
  return lireFichierJson(SUBSCRIPTIONS_FILE, []);
}

function sauvegarderSubscriptions(subs) {
  ecrireFichierJsonAtomique(SUBSCRIPTIONS_FILE, subs);
  r2Storage.declencherSynchroR2(DATA_DIR);
}

function lirePaiements() {
  return lireFichierJson(PAIEMENTS_FILE, []);
}

function sauvegarderPaiements(pays) {
  ecrireFichierJsonAtomique(PAIEMENTS_FILE, pays);
  r2Storage.declencherSynchroR2(DATA_DIR);
}

function formatFCFA(val) {
  const n = Math.round(Number(val) || 0);
  return n.toLocaleString('fr-FR') + ' FCFA';
}

async function envoyerNotificationPush(roleCible, titre, corps, donnees = {}) {
  if (!webpush || !vapidKeys) return;
  const subs = lireSubscriptions();
  const cible = (roleCible || '').toLowerCase();

  const subsValides = [];
  let aEnvoye = false;

  for (const s of subs) {
    const r = (s.role || '').toLowerCase();
    const estConcerne = (cible === 'khady' ? (r === 'khady' || r === 'shopkeeper') : (r === cible));
    if (estConcerne && s.subscription && s.subscription.endpoint) {
      try {
        const payload = JSON.stringify({
          title: titre,
          body: corps,
          data: donnees
        });
        await webpush.sendNotification(s.subscription, payload);
        subsValides.push(s);
        aEnvoye = true;
      } catch (err) {
        // Supprimer seulement si le endpoint est définitivement invalide / expiré
        if (err.statusCode !== 404 && err.statusCode !== 410) {
          subsValides.push(s);
        }
      }
    } else {
      subsValides.push(s);
    }
  }

  if (subsValides.length !== subs.length) {
    sauvegarderSubscriptions(subsValides);
  }
}

async function envoyerNotificationMobile(roleCible, titre, corps, donnees = {}) {
  const cible = (roleCible || '').toLowerCase();
  const cfg = lireConfig();
  if (!cfg.ntfyTopics) {
    cfg.ntfyTopics = {
      salma: 'salma_achats_notifs_salma',
      khady: 'salma_achats_notifs_khady',
      shopkeeper: 'salma_achats_notifs_khady'
    };
    sauvegarderConfig(cfg);
  }

  const topic = (cible === 'khady' || cible === 'shopkeeper')
    ? (cfg.ntfyTopics.khady || 'salma_achats_notifs_khady')
    : (cfg.ntfyTopics.salma || 'salma_achats_notifs_salma');

  const ips = getLocalIpAddresses();
  const ipPreferee = ips.length > 0 ? ips[0] : 'localhost';
  const urlApp = donnees.url ? (donnees.url.startsWith('http') ? donnees.url : `http://${ipPreferee}:${PORT}${donnees.url}`) : `http://${ipPreferee}:${PORT}/`;

  // 1. Relai HTTPS ntfy.sh (Google FCM officiel & système Android natif garanti même fermé)
  try {
    const prioriteNtfy = (donnees.priorite === 'urgent') ? 5 : 4;
    const tagsArray = donnees.tags ? donnees.tags.split(',') : ['shopping_bags'];

    const payloadNtfy = JSON.stringify({
      topic: topic,
      title: titre || 'Salma Achats',
      message: corps || 'Nouvelle notification',
      priority: prioriteNtfy,
      tags: tagsArray,
      click: urlApp
    });

    const reqOptions = {
      hostname: 'ntfy.sh',
      port: 443,
      path: '/',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(payloadNtfy, 'utf8')
      },
      timeout: 5000
    };

    const reqNtfy = https.request(reqOptions, (resNtfy) => {
      resNtfy.resume();
    });
    reqNtfy.on('error', (err) => {
      console.warn(`[Notification Mobile ntfy.sh] Erreur envoi topic ${topic}:`, err.message);
    });
    reqNtfy.write(payloadNtfy, 'utf8');
    reqNtfy.end();
  } catch (err) {
    console.warn('[Notification Mobile ntfy.sh] Exception:', err.message);
  }

  // 2. Web Push local standard (VAPID / Service Worker si le navigateur le supporte)
  await envoyerNotificationPush(roleCible, titre, corps, donnees);
}

// Calcul strict des totaux financiers en FCFA
function calculerSynthese(achats) {
  let totalDu = 0;
  let totalPaye = 0;
  let nbAchatsEnCours = 0;
  let nbAchatsPayes = 0;

  for (const a of achats) {
    const montant = Math.round(Number(a.montant) || 0);
    if (a.paye) {
      totalPaye += montant;
      nbAchatsPayes++;
    } else {
      totalDu += montant;
      nbAchatsEnCours++;
    }
  }

  return {
    totalDu,
    totalPaye,
    totalGeneral: totalDu + totalPaye,
    nbAchatsEnCours,
    nbAchatsPayes,
    devise: 'FCFA',
    codeDevise: 'XOF'
  };
}

// Helper pour parser le body JSON
function getJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => {
      data += chunk;
      if (data.length > 1e6) {
        req.destroy();
        reject(new Error('Payload trop grand'));
      }
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

// Types MIME
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

// Diffusion temps réel via Server-Sent Events (SSE) — Zéro dépendance
const sseClients = new Set();

function diffuserEvenement(type, payload = {}) {
  const message = `data: ${JSON.stringify({ type, timestamp: Date.now(), ...payload })}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(message);
    } catch (err) {
      sseClients.delete(client);
    }
  }
}

// Heartbeat pour maintenir active la connexion sur mobile / Wi-Fi / Cloudflare Tunnel
setInterval(() => {
  for (const client of sseClients) {
    try {
      client.write(': ping\n\n');
    } catch (err) {
      sseClients.delete(client);
    }
  }
}, 12000);

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-user-role');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;
  const userRoleHeader = (req.headers['x-user-role'] || '').toLowerCase();

  // Flux d'événements temps réel (Server-Sent Events) optimisé pour Cloudflare Tunnel & Mobile
  if (req.method === 'GET' && pathname === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Content-Encoding': 'none',
      'Access-Control-Allow-Origin': '*'
    });
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }
    // Padding 2KB pour forcer Cloudflare Tunnel, Nginx et les proxies mobiles à vider leur tampon immédiatement
    res.write(':\n' + ' '.repeat(2048) + '\n\n');
    res.write(`data: ${JSON.stringify({ type: 'connecte', message: 'SSE prêt' })}\n\n`);
    sseClients.add(res);

    req.on('close', () => {
      sseClients.delete(res);
    });
    return;
  }

  // ==========================================
  // AUTHENTIFICATION PAR CODE PIN
  // ==========================================
  if (req.method === 'POST' && pathname === '/api/auth/login') {
    try {
      const body = await getJsonBody(req);
      let role = (body.role || '').toLowerCase();
      if (role === 'shopkeeper') role = 'khady';
      const pin = String(body.pin || '').trim();

      const cfg = lireConfig();
      const pinAttendu = cfg.pins[role] || (role === 'khady' ? cfg.pins['shopkeeper'] : null);

      if (!pinAttendu || pin !== pinAttendu) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ succes: false, message: 'Code PIN incorrect' }));
      }

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: true, role, message: 'Connexion réussie' }));
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: false, message: 'Erreur requête' }));
    }
  }

  // Changer son code PIN
  if (req.method === 'POST' && pathname === '/api/auth/change-pin') {
    try {
      const body = await getJsonBody(req);
      let role = (body.role || '').toLowerCase();
      if (role === 'shopkeeper') role = 'khady';
      const ancienPin = String(body.ancienPin || '').trim();
      const nouveauPin = String(body.nouveauPin || '').trim();

      if (!nouveauPin || nouveauPin.length < 4) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ succes: false, message: 'Le nouveau code PIN doit comporter au moins 4 chiffres' }));
      }

      const cfg = lireConfig();
      const pinActuel = cfg.pins[role] || (role === 'khady' ? cfg.pins['shopkeeper'] : null);
      if (pinActuel !== ancienPin) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ succes: false, message: 'Ancien code PIN incorrect' }));
      }

      cfg.pins[role] = nouveauPin;
      if (role === 'khady') cfg.pins['shopkeeper'] = nouveauPin;
      sauvegarderConfig(cfg);

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: true, message: 'Code PIN modifié avec succès' }));
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: false, message: 'Erreur requête' }));
    }
  }

  // ==========================================
  // NOTIFICATIONS WEB PUSH (VAPID / ARRIÈRE-PLAN)
  // ==========================================
  if (req.method === 'GET' && pathname === '/api/push/vapid-key') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ succes: true, publicKey: (vapidKeys && vapidKeys.publicKey) ? vapidKeys.publicKey : null }));
  }

  if (req.method === 'POST' && pathname === '/api/push/subscribe') {
    try {
      const body = await getJsonBody(req);
      const role = (body.role || 'salma').toLowerCase();
      const sub = body.subscription;
      if (!sub || !sub.endpoint) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ succes: false, message: 'Souscription invalide' }));
      }
      let subs = lireSubscriptions();
      subs = subs.filter(s => s.subscription && s.subscription.endpoint !== sub.endpoint);
      subs.push({ role, subscription: sub, dateAjout: new Date().toISOString() });
      sauvegarderSubscriptions(subs);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: true, message: 'Souscription push enregistrée' }));
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: false, message: 'Erreur souscription' }));
    }
  }

  // Informations sur les topics de notifications mobiles
  if (req.method === 'GET' && pathname === '/api/notifications/info') {
    const cfg = lireConfig();
    if (!cfg.ntfyTopics) {
      cfg.ntfyTopics = {
        salma: 'salma_achats_notifs_salma',
        khady: 'salma_achats_notifs_khady',
        shopkeeper: 'salma_achats_notifs_khady'
      };
      sauvegarderConfig(cfg);
    }
    const ips = getLocalIpAddresses();
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({
      succes: true,
      topics: cfg.ntfyTopics,
      ipLocale: ips.length > 0 ? ips[0] : 'localhost',
      port: PORT
    }));
  }

  // Test d'envoi de notification vers le centre de notification Android
  if (req.method === 'POST' && pathname === '/api/notifications/test-push') {
    try {
      const body = await getJsonBody(req);
      const role = (body.role || 'salma').toLowerCase();
      const destinataire = (role === 'salma') ? 'Salma' : 'Khady';
      await envoyerNotificationMobile(role, '🛍️ Salma Achats — Test Réussi', `Félicitations ${destinataire} ! Les notifications sur votre téléphone fonctionnent parfaitement même quand l'application est fermée.`, {
        type: 'test_notification',
        priorite: 'urgent',
        tags: 'white_check_mark,bell,tada'
      });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: true, message: `Notification de test envoyée vers le téléphone de ${destinataire} !` }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: false, message: 'Erreur lors du test de notification' }));
    }
  }

  // ==========================================
  // GESTION DU PAIEMENT WAVE & VALIDATION KHADY
  // ==========================================
  if (req.method === 'GET' && pathname === '/api/paiements/en-attente') {
    const paiements = lirePaiements();
    const enAttente = paiements.filter(p => p.statut === 'en_attente_validation');
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ succes: true, paiement: enAttente.length > 0 ? enAttente[0] : null }));
  }

  // Salma initie son paiement Wave (sans remettre les dettes à zéro unilatéralement)
  if (req.method === 'POST' && pathname === '/api/paiements/initier-wave') {
    try {
      const body = await getJsonBody(req);
      const montant = Math.round(Number(body.montant)) || 0;
      if (montant <= 0) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ succes: false, message: 'Montant invalide' }));
      }
      const paiements = lirePaiements();
      const now = new Date().toISOString();
      const nouveauPaiement = {
        id: 'pay_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        montant,
        emetteur: 'Salma',
        statut: 'en_attente_validation',
        creeLe: now,
        dateValidation: null
      };
      paiements.push(nouveauPaiement);
      sauvegarderPaiements(paiements);

      // Notification SSE instantanée vers Khady (et Salma)
      diffuserEvenement('paiement_wave_initie', { paiement: nouveauPaiement });

      // Notification Mobile & Web Push vers Khady (même appli fermée)
      envoyerNotificationMobile('khady', '🌊 Salma Achats — Paiement Wave reçu !', `Salma vous a envoyé un règlement Wave de ${formatFCFA(montant)}. Touchez pour valider l'encaissement.`, {
        type: 'paiement_wave',
        montant,
        priorite: 'urgent',
        tags: 'wave,credit_card,warning',
        url: '/'
      });

      res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: true, paiement: nouveauPaiement }));
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: false, message: 'Erreur initiation paiement' }));
    }
  }

  // Khady valide l'encaissement définitif du paiement Wave
  if (req.method === 'POST' && pathname === '/api/paiements/valider-wave') {
    try {
      if (userRoleHeader === 'salma') {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ succes: false, message: 'Seule Khady peut valider le paiement Wave.' }));
      }

      const paiements = lirePaiements();
      const enAttente = paiements.find(p => p.statut === 'en_attente_validation');
      const now = new Date().toISOString();

      // Solder tous les achats en dette
      const achats = lireAchats();
      let nbSoldes = 0;
      for (const a of achats) {
        if (!a.paye) {
          a.paye = true;
          a.datePaiement = now;
          a.payePar = 'Khady';
          nbSoldes++;
        }
      }
      sauvegarderAchats(achats);
      achats.sort((a, b) => new Date(b.dateAchat) - new Date(a.dateAchat));
      const synthese = calculerSynthese(achats);

      let paiementValide = null;
      if (enAttente) {
        enAttente.statut = 'valide';
        enAttente.dateValidation = now;
        enAttente.validePar = 'Khady';
        paiementValide = enAttente;
        sauvegarderPaiements(paiements);
      }

      const montantRegle = paiementValide ? paiementValide.montant : synthese.totalPaye;

      // Notification SSE vers tous les terminaux (déclenche son fort et popup de célébration)
      diffuserEvenement('paiement_valide', {
        synthese,
        achats,
        paiement: paiementValide,
        montantRegle,
        validePar: 'Khady'
      });

      // Notification Mobile & Web Push vers Salma
      envoyerNotificationMobile('salma', '🎉 Salma Achats — Compte Soldé !', `Khady a validé votre règlement Wave de ${formatFCFA(montantRegle)}. Votre dette est entièrement soldée (0 FCFA restant dû) !`, {
        type: 'paiement_valide',
        montant: montantRegle,
        priorite: 'high',
        tags: 'tada,white_check_mark',
        url: '/'
      });

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: true, synthese, achats, paiement: paiementValide }));
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: false, message: 'Erreur validation paiement' }));
    }
  }

  // ==========================================
  // LISTES DE COURSES DE SALMA (EN ATTENTE DE PRIX)
  // ==========================================
  if (req.method === 'GET' && pathname === '/api/listes') {
    const listes = lireListes();
    listes.sort((a, b) => new Date(b.dateCreation) - new Date(a.dateCreation));
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ succes: true, listes }));
  }

  // Salma soumet une liste d'articles à chiffrer
  if (req.method === 'POST' && pathname === '/api/listes') {
    try {
      const body = await getJsonBody(req);
      const articles = Array.isArray(body.articles) ? body.articles.filter(a => String(a).trim().length > 0) : [];

      if (articles.length === 0) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ succes: false, message: 'La liste doit contenir au moins un article' }));
      }

      const nouvelleListe = {
        id: 'lst_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
        articles: articles.map(art => ({ nom: String(art).trim(), prix: null })),
        note: body.note ? String(body.note).trim() : '',
        statut: 'en_attente_prix', // 'en_attente_prix' ou 'chiffree'
        creePar: 'Salma',
        dateCreation: new Date().toISOString(),
        dateChiffrage: null
      };

      const listes = lireListes();
      listes.push(nouvelleListe);
      sauvegarderListes(listes);

      // Notification instantanée vers le Shopkeeper
      diffuserEvenement('nouvelle_liste', { liste: nouvelleListe, listes });

      // Notification Mobile vers Khady
      envoyerNotificationMobile('khady', '📝 Nouvelle liste de courses de Salma', `Salma vous a envoyé une liste de ${articles.length} article(s) à chiffrer.`, {
        type: 'nouvelle_liste',
        priorite: 'high',
        tags: 'memo,bell',
        url: '/'
      });

      res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: true, liste: nouvelleListe, listes }));
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: false, message: 'Erreur soumission liste' }));
    }
  }

  // Le Shopkeeper chiffre les articles et les ajoute automatiquement aux dettes
  const matchChiffrer = pathname.match(/^\/api\/listes\/([a-zA-Z0-9_-]+)\/chiffrer$/);
  if (req.method === 'POST' && matchChiffrer) {
    try {
      const listeId = matchChiffrer[1];
      const body = await getJsonBody(req);
      const itemsChiffres = Array.isArray(body.items) ? body.items : [];

      const listes = lireListes();
      const liste = listes.find(l => l.id === listeId);

      if (!liste) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ succes: false, message: 'Liste non trouvée' }));
      }

      const now = new Date().toISOString();
      const achats = lireAchats();
      const nouveauxAchats = [];

      for (const item of itemsChiffres) {
        const montant = Math.round(Number(item.montant));
        if (montant > 0) {
          const ach = {
            id: 'ach_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
            montant,
            description: item.description ? String(item.description).trim() : 'Article chiffré',
            dateAchat: now,
            paye: false,
            datePaiement: null,
            creePar: 'Khady',
            sourceListeId: liste.id,
            creeLe: now
          };
          achats.push(ach);
          nouveauxAchats.push(ach);
        }
      }

      liste.statut = 'chiffree';
      liste.dateChiffrage = now;
      sauvegarderListes(listes);
      sauvegarderAchats(achats);

      achats.sort((a, b) => new Date(b.dateAchat) - new Date(a.dateAchat));
      const synthese = calculerSynthese(achats);

      // Notification instantanée vers Salma (total dû mis à jour, liste validée)
      diffuserEvenement('liste_chiffree', { liste, nouveauxAchats, synthese, achats, listes });

      // Notification Mobile vers Salma
      envoyerNotificationMobile('salma', '🛒 Courses chiffrées par Khady', `Khady a validé et chiffré votre liste de courses. Total restant dû : ${formatFCFA(synthese.totalDu)}.`, {
        type: 'liste_chiffree',
        priorite: 'high',
        tags: 'shopping_cart,bell',
        url: '/'
      });

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: true, liste, nouveauxAchats, synthese, achats }));
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: false, message: 'Erreur lors du chiffrage' }));
    }
  }

  // ==========================================
  // GESTION DES ACHATS ET DETTES
  // ==========================================
  if (req.method === 'GET' && pathname === '/api/achats') {
    const achats = lireAchats();
    achats.sort((a, b) => new Date(b.dateAchat) - new Date(a.dateAchat));
    const synthese = calculerSynthese(achats);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ succes: true, synthese, achats }));
  }

  // POST /api/achats : Ajout direct (réservé principalement au Shopkeeper)
  if (req.method === 'POST' && pathname === '/api/achats') {
    try {
      const body = await getJsonBody(req);
      const montant = Math.round(Number(body.montant));

      if (isNaN(montant) || montant <= 0) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ succes: false, message: 'Le montant doit être supérieur à 0 FCFA' }));
      }

      let dateAchat = body.dateAchat;
      if (!dateAchat) {
        dateAchat = new Date().toISOString();
      } else {
        const d = new Date(dateAchat);
        dateAchat = isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
      }

      const nouvelAchat = {
        id: 'ach_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
        montant,
        description: (body.description && body.description.trim()) ? body.description.trim() : 'Achat à crédit',
        dateAchat,
        paye: false,
        datePaiement: null,
        creePar: (body.creePar === 'Salma') ? 'Salma' : 'Khady',
        creeLe: new Date().toISOString()
      };

      const achats = lireAchats();
      achats.push(nouvelAchat);
      sauvegarderAchats(achats);

      achats.sort((a, b) => new Date(b.dateAchat) - new Date(a.dateAchat));
      const synthese = calculerSynthese(achats);

      // Notification instantanée vers tous les clients connectés (avec signal sonore + popup pour Salma)
      const estParKhady = (nouvelAchat.creePar === 'Khady');
      diffuserEvenement('achats_modifies', {
        achat: nouvelAchat,
        synthese,
        achats,
        nouvelAchatParKhady: estParKhady
      });

      // Notification Mobile & Web Push vers Salma si c'est Khady qui a enregistré
      if (estParKhady) {
        envoyerNotificationMobile('salma', '🛍️ Nouvel achat enregistré', `Khady a enregistré un achat de ${formatFCFA(montant)} (${nouvelAchat.description}). Total restant dû : ${formatFCFA(synthese.totalDu)}.`, {
          type: 'nouvel_achat',
          montant,
          description: nouvelAchat.description,
          totalDu: synthese.totalDu,
          priorite: 'high',
          tags: 'shopping_bags,moneybag',
          url: '/'
        });
      }

      res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: true, achat: nouvelAchat, synthese, achats }));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: false, message: 'Données invalides' }));
    }
  }

  // PATCH /api/achats/:id/payer
  const matchPayer = pathname.match(/^\/api\/achats\/([a-zA-Z0-9_-]+)\/payer$/);
  if (req.method === 'PATCH' && matchPayer) {
    const id = matchPayer[1];
    const achats = lireAchats();
    const achat = achats.find(a => a.id === id);

    if (!achat) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: false, message: 'Achat non trouvé' }));
    }

    // RÈGLE STRICTE : Tout paiement coché par Khady comme payé ne peut pas être décoché par Salma
    if (userRoleHeader === 'salma' && achat.paye) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({
        succes: false,
        message: 'Ce paiement a été validé par Khady et ne peut pas être décoché par Salma.'
      }));
    }

    achat.paye = !achat.paye;
    achat.datePaiement = achat.paye ? new Date().toISOString() : null;
    if (achat.paye) {
      achat.payePar = (userRoleHeader === 'salma') ? 'Salma' : 'Khady';
    } else {
      achat.payePar = null;
    }

    sauvegarderAchats(achats);
    achats.sort((a, b) => new Date(b.dateAchat) - new Date(a.dateAchat));
    const synthese = calculerSynthese(achats);

    // Notification instantanée vers tous les clients connectés
    diffuserEvenement('achats_modifies', { achat, synthese, achats });

    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ succes: true, achat, synthese, achats }));
  }

  // PATCH /api/semaines/payer
  if (req.method === 'PATCH' && pathname === '/api/semaines/payer') {
    try {
      const body = await getJsonBody(req);
      const ids = Array.isArray(body.ids) ? body.ids : [];

      if (ids.length === 0) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ succes: false, message: 'Aucun identifiant fourni' }));
      }

      const achats = lireAchats();
      let modifies = 0;
      const now = new Date().toISOString();

      // Salma ne peut pas décocher des achats déjà payés
      if (userRoleHeader === 'salma') {
        const tentativeDecocher = achats.some(a => ids.includes(a.id) && a.paye);
        if (tentativeDecocher) {
          res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
          return res.end(JSON.stringify({
            succes: false,
            message: 'Seule Khady peut décocher les achats déjà payés.'
          }));
        }
      }

      for (const a of achats) {
        if (ids.includes(a.id) && !a.paye) {
          a.paye = true;
          a.datePaiement = now;
          a.payePar = (userRoleHeader === 'salma') ? 'Salma' : 'Khady';
          modifies++;
        }
      }

      sauvegarderAchats(achats);
      achats.sort((a, b) => new Date(b.dateAchat) - new Date(a.dateAchat));
      const synthese = calculerSynthese(achats);

      // Notification instantanée vers tous les clients connectés
      diffuserEvenement('achats_modifies', { modifies, synthese, achats });

      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: true, modifies, synthese, achats }));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: false, message: 'Données invalides' }));
    }
  }

  // PATCH /api/achats/solder-tout (Seule Khady peut solder définitivement l'ensemble des dettes)
  if (req.method === 'PATCH' && pathname === '/api/achats/solder-tout') {
    if (userRoleHeader === 'salma') {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: false, message: 'Seule Khady peut valider et solder définitivement les dettes.' }));
    }

    const achats = lireAchats();
    let modifies = 0;
    const now = new Date().toISOString();

    for (const a of achats) {
      if (!a.paye) {
        a.paye = true;
        a.datePaiement = now;
        modifies++;
      }
    }

    sauvegarderAchats(achats);
    achats.sort((a, b) => new Date(b.dateAchat) - new Date(a.dateAchat));
    const synthese = calculerSynthese(achats);

    // Notification instantanée vers tous les clients connectés
    diffuserEvenement('achats_modifies', { modifies, synthese, achats });

    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ succes: true, modifies, synthese, achats }));
  }

  // DELETE /api/achats/:id (Règle stricte : Salma ne peut pas supprimer ce que le Shopkeeper a saisi)
  const matchDelete = pathname.match(/^\/api\/achats\/([a-zA-Z0-9_-]+)$/);
  if (req.method === 'DELETE' && matchDelete) {
    const id = matchDelete[1];
    let achats = lireAchats();
    const achat = achats.find(a => a.id === id);

    if (!achat) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: false, message: 'Achat non trouvé' }));
    }

    // Protection : Salma ne peut pas supprimer une saisie de Khady
    if (userRoleHeader === 'salma' && (achat.creePar === 'Khady' || achat.creePar === 'Shopkeeper')) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ succes: false, message: 'Salma ne peut pas supprimer un achat enregistré par Khady.' }));
    }

    achats = achats.filter(a => a.id !== id);
    sauvegarderAchats(achats);
    achats.sort((a, b) => new Date(b.dateAchat) - new Date(a.dateAchat));
    const synthese = calculerSynthese(achats);

    // Notification instantanée vers tous les clients connectés
    diffuserEvenement('achats_modifies', { synthese, achats });

    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify({ succes: true, message: 'Achat supprimé', synthese, achats }));
  }

  // ==========================================
  // CLOUDFLARE R2 : STATUT ET SYNCHRONISATION
  // ==========================================
  if (req.method === 'GET' && pathname === '/api/r2/status') {
    const statut = r2Storage.obtenirStatutR2(DATA_DIR);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify(statut));
  }

  if (req.method === 'POST' && pathname === '/api/r2/sync') {
    try {
      const resSync = await r2Storage.synchroniserTout(DATA_DIR);
      res.writeHead(resSync.success ? 200 : 500, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify(resSync));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ success: false, error: err.message }));
    }
  }

  if (req.method === 'POST' && pathname === '/api/r2/restore') {
    try {
      const resRestore = await r2Storage.restaurerSiVierge(DATA_DIR);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify(resRestore));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ success: false, error: err.message }));
    }
  }

  // Service des fichiers statiques (public)
  if (req.method === 'GET') {
    let safePath = path.normalize(pathname).replace(/^(\.\.[\/\\])+/, '');
    if (safePath === '/' || safePath === '\\') {
      safePath = '/index.html';
    }

    const filePath = path.join(PUBLIC_DIR, safePath);

    if (!filePath.startsWith(PUBLIC_DIR)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Accès interdit');
    }

    fs.stat(filePath, (err, stats) => {
      if (err || !stats.isFile()) {
        const indexPath = path.join(PUBLIC_DIR, 'index.html');
        if (fs.existsSync(indexPath)) {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          return fs.createReadStream(indexPath).pipe(res);
        }
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Fichier non trouvé');
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': contentType });
      fs.createReadStream(filePath).pipe(res);
    });
    return;
  }

  res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Méthode non autorisée');
});

function getLocalIpAddresses() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(interfaces)) {
    for (const net of interfaces[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n⚠️ ATTENTION : Le port ${PORT} est déjà occupé par un ancien processus Node.js !`);
    console.error(`👉 Pour libérer le port ${PORT} : Faites Ctrl+C dans l'autre terminal, ou fermez "Node.js" dans le Gestionnaire des tâches.`);
    const fallbackPort = Number(PORT) + 1;
    console.log(`🔄 Démarrage alternatif automatique sur le port : ${fallbackPort}...\n`);
    server.listen(fallbackPort, '0.0.0.0', () => {
      const ips = getLocalIpAddresses();
      console.log(`====================================================`);
      console.log(` Salma Achats — Serveur opérationnel (Port alternatif) !`);
      console.log(` Port : ${fallbackPort}`);
      console.log(` PC (Navigateur) : http://localhost:${fallbackPort}`);
      if (ips.length > 0) {
        console.log(` Smartphone (Wi-Fi) : http://${ips[0]}:${fallbackPort}`);
      }
      console.log(`====================================================`);
    });
  } else {
    console.error('Erreur serveur:', err);
  }
});

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLocalIpAddresses();
  console.log(`====================================================`);
  console.log(` Salma Achats — Serveur opérationnel !`);
  console.log(` Port : ${PORT}`);
  console.log(` PC (Navigateur) : http://localhost:${PORT}`);
  if (ips.length > 0) {
    console.log(` Smartphone (Wi-Fi) : http://${ips[0]}:${PORT}`);
  }
  console.log(` Données stockées dans : ${DATA_DIR}`);
  console.log(`====================================================`);

  // Restauration R2 si disque vierge (ex: déploiement neuf sur VPS)
  r2Storage.restaurerSiVierge(DATA_DIR).catch(err => {
    console.warn('⚠️ Note Cloudflare R2 au démarrage :', err.message);
  });
});
