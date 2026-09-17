// Script de tests automatisés complet pour Salma Achats V3
const http = require('http');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const PORT = 3999;
process.env.PORT = PORT;

const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'achats.json');
const LISTES_FILE = path.join(DATA_DIR, 'listes.json');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const COMPTE_ACHAT_FILE = path.join(DATA_DIR, 'compte_achat.json');

// Sauvegarder les données réelles
const BACKUP_DATA = path.join(DATA_DIR, 'achats.bak.json');
const BACKUP_LISTES = path.join(DATA_DIR, 'listes.bak.json');
const BACKUP_COMPTE_ACHAT = path.join(DATA_DIR, 'compte_achat.bak.json');
if (fs.existsSync(DATA_FILE)) fs.copyFileSync(DATA_FILE, BACKUP_DATA);
if (fs.existsSync(LISTES_FILE)) fs.copyFileSync(LISTES_FILE, BACKUP_LISTES);
if (fs.existsSync(COMPTE_ACHAT_FILE)) fs.copyFileSync(COMPTE_ACHAT_FILE, BACKUP_COMPTE_ACHAT);

fs.writeFileSync(DATA_FILE, '[]', 'utf8');
fs.writeFileSync(LISTES_FILE, '[]', 'utf8');
fs.writeFileSync(COMPTE_ACHAT_FILE, JSON.stringify({ solde: 0, demandes: [], mouvements: [] }), 'utf8');
fs.writeFileSync(CONFIG_FILE, JSON.stringify({ pins: { salma: '1234', shopkeeper: '0000' } }), 'utf8');

// Démarrer le serveur
require('./server.js');

function request(method, pathName, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const dataString = body ? JSON.stringify(body) : '';
    const req = http.request({
      hostname: 'localhost',
      port: PORT,
      path: pathName,
      method: method,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(dataString),
        ...headers
      }
    }, (res) => {
      let responseBody = '';
      res.on('data', chunk => responseBody += chunk);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(responseBody);
          resolve({ status: res.statusCode, body: parsed });
        } catch (e) {
          resolve({ status: res.statusCode, body: responseBody });
        }
      });
    });

    req.on('error', reject);
    if (dataString) req.write(dataString);
    req.end();
  });
}

async function runTests() {
  console.log('--- DÉBUT DES TESTS COMPLETS SALMA ACHATS V3 ---');

  // Test 1: Authentification PIN Salma (1234) et Khady (0000)
  console.log('Test 1: Authentification PIN...');
  const authFaux = await request('POST', '/api/auth/login', { role: 'salma', pin: '9999' });
  assert.strictEqual(authFaux.status, 401);

  const authSalma = await request('POST', '/api/auth/login', { role: 'salma', pin: '1234' });
  assert.strictEqual(authSalma.status, 200);
  assert.strictEqual(authSalma.body.succes, true);

  const authKhady = await request('POST', '/api/auth/login', { role: 'khady', pin: '0000' });
  assert.strictEqual(authKhady.status, 200);
  assert.strictEqual(authKhady.body.succes, true);

  const authShop = await request('POST', '/api/auth/login', { role: 'shopkeeper', pin: '0000' });
  assert.strictEqual(authShop.status, 200);
  console.log('✓ Test 1 réussi (Authentification PIN validée pour Salma et Khady) !');

  // Test 1b: Compte Achat à 0 FCFA bloque la commande et les achats de Salma
  console.log('Test 1b: Vérification du blocage si le Compte Achat est à 0 FCFA...');
  const resListeBloquee = await request('POST', '/api/listes', {
    articles: ['1kg Sucre'],
    note: 'Commande test bloquée'
  });
  assert.strictEqual(resListeBloquee.status, 403);
  assert.strictEqual(resListeBloquee.body.compteAchatEpuise, true);

  const resAchatBloque = await request('POST', '/api/achats', {
    montant: 2000,
    description: 'Achat direct bloqué'
  }, { 'x-user-role': 'salma' });
  assert.strictEqual(resAchatBloque.status, 403);
  assert.strictEqual(resAchatBloque.body.compteAchatEpuise, true);
  console.log('✓ Test 1b réussi (Salma bloquée avec 403 lorsque le solde est à 0 FCFA) !');

  // Test 1c: Salma envoie une demande de crédit, tentative de validation par Salma bloquée (403), puis validée par Khady
  console.log('Test 1c: Demande de rechargement par Salma et validation par Khady...');
  const resDemande = await request('POST', '/api/compte-achat/demande', {
    montant: 50000,
    moyenPaiement: 'Wave',
    demandePar: 'Salma'
  }, { 'x-user-role': 'salma' });
  assert.strictEqual(resDemande.status, 201);
  assert.strictEqual(resDemande.body.demande.montant, 50000);
  assert.strictEqual(resDemande.body.demande.statut, 'en_attente');
  const demandeId = resDemande.body.demande.id;

  // Salma tente de valider sa propre demande -> bloquée 403
  const resValideSalma = await request('POST', '/api/compte-achat/valider', {
    demandeId,
    valideePar: 'Salma'
  }, { 'x-user-role': 'salma' });
  assert.strictEqual(resValideSalma.status, 403);

  // Khady valide la demande -> 200
  const resValideKhady = await request('POST', '/api/compte-achat/valider', {
    demandeId,
    valideePar: 'Khady'
  }, { 'x-user-role': 'khady' });
  assert.strictEqual(resValideKhady.status, 200);
  assert.strictEqual(resValideKhady.body.solde, 50000);

  // Vérification GET /api/compte-achat
  const resGetCA = await request('GET', '/api/compte-achat');
  assert.strictEqual(resGetCA.status, 200);
  assert.strictEqual(resGetCA.body.solde, 50000);
  console.log('✓ Test 1c réussi (Demande de crédit validée par Khady, solde crédité à 50 000 FCFA) !');

  // Test 2: Salma soumet une liste de courses (sans prix)
  console.log('Test 2: Salma soumet une liste de courses...');
  const resListe = await request('POST', '/api/listes', {
    articles: ['1kg Sucre', '2 Pains'],
    note: 'Merci de préparer pour 17h'
  });
  assert.strictEqual(resListe.status, 201);
  assert.strictEqual(resListe.body.liste.articles.length, 2);
  assert.strictEqual(resListe.body.liste.statut, 'en_attente_prix');
  const listeId = resListe.body.liste.id;
  console.log('✓ Test 2 réussi (Liste de Salma créée en attente de prix) !');

  // Test 3: Le Shopkeeper chiffre les articles de Salma
  console.log('Test 3: Le Shopkeeper chiffre les prix...');
  const resChiffrage = await request('POST', `/api/listes/${listeId}/chiffrer`, {
    items: [
      { description: '1kg Sucre', montant: 800 },
      { description: '2 Pains', montant: 300 }
    ]
  }, { 'x-user-role': 'shopkeeper' });
  assert.strictEqual(resChiffrage.status, 200);
  assert.strictEqual(resChiffrage.body.liste.statut, 'chiffree');
  assert.strictEqual(resChiffrage.body.synthese.totalDu, 1100);
  assert.strictEqual(resChiffrage.body.achats.length, 2);
  const idAchat1 = resChiffrage.body.achats[0].id;
  console.log('✓ Test 3 réussi (Articles chiffrés : Total dû = 1 100 FCFA) !');

  // Test 3b: Vérification déduction automatique du Compte Achat
  console.log('Test 3b: Vérification de la déduction automatique sur le Compte Achat...');
  const resCAGresChiffrage = await request('GET', '/api/compte-achat');
  assert.strictEqual(resCAGresChiffrage.body.solde, 50000 - 1100);
  console.log('✓ Test 3b réussi (Solde Compte Achat automatiquement déduit : 48 900 FCFA) !');

  // Test 4: Règle de protection : Salma NE PEUT PAS supprimer ce que le Shopkeeper a saisi
  console.log('Test 4: Tentative de suppression par Salma d\'un achat du Shopkeeper...');
  const resSupprSalma = await request('DELETE', `/api/achats/${idAchat1}`, null, { 'x-user-role': 'salma' });
  assert.strictEqual(resSupprSalma.status, 403);
  console.log('✓ Test 4 réussi (Salma est bloquée avec 403, intégrité garantie) !');

  // Test 4b: Règle stricte : Tout paiement coché par Khady NE PEUT PAS être décoché par Salma
  console.log('Test 4b: Khady coche un achat comme payé...');
  const resCocherKhady = await request('PATCH', `/api/achats/${idAchat1}/payer`, null, { 'x-user-role': 'khady' });
  assert.strictEqual(resCocherKhady.status, 200);
  assert.strictEqual(resCocherKhady.body.achat.paye, true);

  console.log('Test 4c: Salma tente de décocher le paiement coché par Khady...');
  const resDecocherSalma = await request('PATCH', `/api/achats/${idAchat1}/payer`, null, { 'x-user-role': 'salma' });
  assert.strictEqual(resDecocherSalma.status, 403);
  console.log('✓ Test 4c réussi (Salma est bloquée avec 403, impossible de décocher un paiement validé par Khady) !');

  console.log('Test 4d: Khady peut décocher son propre paiement...');
  const resDecocherKhady = await request('PATCH', `/api/achats/${idAchat1}/payer`, null, { 'x-user-role': 'khady' });
  assert.strictEqual(resDecocherKhady.status, 200);
  assert.strictEqual(resDecocherKhady.body.achat.paye, false);
  console.log('✓ Test 4d réussi (Khady a bien le droit d\'annuler ou décocher son paiement) !');

  // Test 5: Sécurité financière : Salma NE PEUT PAS solder les dettes directement (403)
  console.log('Test 5: Tentative de solder les dettes directement par Salma...');
  const resSolderSalma = await request('PATCH', '/api/achats/solder-tout', null, { 'x-user-role': 'salma' });
  assert.strictEqual(resSolderSalma.status, 403);
  console.log('✓ Test 5 réussi (Salma est bloquée avec 403, les dettes restent intactes) !');

  // Test 5b: Workflow Wave : Salma initie le paiement, Khady valide
  console.log('Test 5b: Salma initie son paiement Wave...');
  const resInitWave = await request('POST', '/api/paiements/initier-wave', { montant: 1100 }, { 'x-user-role': 'salma' });
  assert.strictEqual(resInitWave.status, 201);
  assert.strictEqual(resInitWave.body.paiement.statut, 'en_attente_validation');

  console.log('Test 5c: Khady valide l\'encaissement Wave...');
  const resValiderWave = await request('POST', '/api/paiements/valider-wave', null, { 'x-user-role': 'khady' });
  assert.strictEqual(resValiderWave.status, 200);
  assert.strictEqual(resValiderWave.body.synthese.totalDu, 0);
  assert.strictEqual(resValiderWave.body.synthese.totalPaye, 1100);
  console.log('✓ Test 5c réussi (Khady a validé l\'encaissement : Total dû = 0 FCFA) !');

  // Test 5d: Endpoint Web Push VAPID public key
  console.log('Test 5d: Récupération de la clé publique VAPID pour notifications hors connexion...');
  const resVapid = await request('GET', '/api/push/vapid-key');
  assert.strictEqual(resVapid.status, 200);
  assert.strictEqual(typeof resVapid.body.publicKey, 'string');
  assert.ok(resVapid.body.publicKey.length > 20);
  console.log('✓ Test 5d réussi (Clé VAPID Web Push opérationnelle) !');

  // Test 5e: Endpoint Info notifications mobiles (ntfy.sh & topics)
  console.log('Test 5e: Récupération des topics de notifications mobiles...');
  const resNotifInfo = await request('GET', '/api/notifications/info');
  assert.strictEqual(resNotifInfo.status, 200);
  assert.strictEqual(resNotifInfo.body.succes, true);
  assert.ok(resNotifInfo.body.topics.salma);
  assert.ok(resNotifInfo.body.topics.khady);
  console.log('✓ Test 5e réussi (Topics de notifications Salma et Khady configurés) !');

  // Test 5f: Envoi d'une notification de test mobile (Android Volet / ntfy.sh)
  console.log('Test 5f: Envoi d\'une notification push de test vers le smartphone...');
  const resTestPush = await request('POST', '/api/notifications/test-push', { role: 'salma' });
  assert.strictEqual(resTestPush.status, 200);
  assert.strictEqual(resTestPush.body.succes, true);
  console.log('✓ Test 5f réussi (Notification de test mobile envoyée avec succès) !');

  // Test 5g: Endpoint Cloudflare R2 Statut & Secours Local VPS
  console.log('Test 5g: Vérification du module Cloudflare R2 & Secours Local VPS (/api/r2/status)...');
  const resR2Status = await request('GET', '/api/r2/status');
  assert.strictEqual(resR2Status.status, 200);
  assert.strictEqual(resR2Status.body.configured, true);
  assert.strictEqual(resR2Status.body.bucket, 'salma-achats');
  assert.ok(typeof resR2Status.body.fallbackVpsActif === 'boolean');
  assert.ok(typeof resR2Status.body.nbBackupsLocaux === 'number');
  assert.ok(Array.isArray(resR2Status.body.filesTracked));
  console.log('✓ Test 5g réussi (Cloudflare R2 + Secours Local VPS opérationnels) !');

  // Test 6: Modification du code PIN
  console.log('Test 6: Modification du code PIN...');
  const resChangePin = await request('POST', '/api/auth/change-pin', {
    role: 'salma',
    ancienPin: '1234',
    nouveauPin: '5678'
  });
  assert.strictEqual(resChangePin.status, 200);

  const testNouveauPin = await request('POST', '/api/auth/login', { role: 'salma', pin: '5678' });
  assert.strictEqual(testNouveauPin.status, 200);
  console.log('✓ Test 6 réussi (Nouveau code PIN opérationnel) !');

  // Test 7: Flux temps réel SSE (/api/events)
  console.log('Test 7: Flux temps réel Server-Sent Events (/api/events)...');
  const sseConnected = await new Promise((resolve) => {
    const sseReq = http.request({
      hostname: 'localhost',
      port: PORT,
      path: '/api/events',
      method: 'GET'
    }, (res) => {
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.headers['content-type'], 'text/event-stream; charset=utf-8');
      res.on('data', chunk => {
        const str = chunk.toString();
        if (str.includes('connecte')) {
          sseReq.destroy();
          resolve(true);
        }
      });
    });
    sseReq.end();
  });
  assert.strictEqual(sseConnected, true);
  console.log('✓ Test 7 réussi (Flux SSE temps réel opérationnel) !');

  // Nettoyage des données de test
  if (fs.existsSync(BACKUP_DATA)) {
    fs.copyFileSync(BACKUP_DATA, DATA_FILE);
    fs.unlinkSync(BACKUP_DATA);
  } else {
    fs.writeFileSync(DATA_FILE, '[]', 'utf8');
  }
  if (fs.existsSync(BACKUP_LISTES)) {
    fs.copyFileSync(BACKUP_LISTES, LISTES_FILE);
    fs.unlinkSync(BACKUP_LISTES);
  } else {
    fs.writeFileSync(LISTES_FILE, '[]', 'utf8');
  }
  if (fs.existsSync(BACKUP_COMPTE_ACHAT)) {
    fs.copyFileSync(BACKUP_COMPTE_ACHAT, COMPTE_ACHAT_FILE);
    fs.unlinkSync(BACKUP_COMPTE_ACHAT);
  } else {
    fs.writeFileSync(COMPTE_ACHAT_FILE, JSON.stringify({ solde: 0, demandes: [], mouvements: [] }), 'utf8');
  }
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({ pins: { salma: '1234', khady: '0000', shopkeeper: '0000' } }, null, 2), 'utf8');

  console.log('--- TOUS LES TESTS V3 SONT PASSÉS AVEC 100% DE SUCCÈS ! ---');
  process.exit(0);
}

setTimeout(runTests, 200);
