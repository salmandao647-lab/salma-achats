// Module de Synchronisation Hybride Cloudflare R2 & Secours Local VPS pour Salma Achats
// Assure la persistance absolue : Cloudflare R2 (primaire distant) + Snapshots rotatifs locaux VPS (fallback)

const fs = require('fs');
const path = require('path');

let S3Client = null;
let PutObjectCommand = null;
let GetObjectCommand = null;
let ListObjectsV2Command = null;

try {
  const s3Sdk = require('@aws-sdk/client-s3');
  S3Client = s3Sdk.S3Client;
  PutObjectCommand = s3Sdk.PutObjectCommand;
  GetObjectCommand = s3Sdk.GetObjectCommand;
  ListObjectsV2Command = s3Sdk.ListObjectsV2Command;
} catch (err) {
  console.warn('⚠️ Module @aws-sdk/client-s3 non disponible. Mode Fallback Local VPS activé par défaut.');
}

// Configuration R2 (priorité aux variables d'environnement)
const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID || '94e100115988b15f6d2193321261ed19';
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID || 'c2fc009eb1e41067a4567bd4bc76972a';
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY || '12d9ef6cee16e034f724afe2fd7a9f4ce128f9b601f6b4a52212ca2dc5b683e9';
const R2_ENDPOINT = process.env.R2_ENDPOINT || `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME || 'salma-achats';
const R2_ENABLED = process.env.R2_ENABLED !== 'false';

const FICHIERS_SYNC = [
  'achats.json',
  'paiements.json',
  'listes.json',
  'config.json',
  'subscriptions.json'
];

let s3ClientInstance = null;
let lastSyncTime = null;
let lastError = null;
let syncStatus = 'idle'; // 'idle' | 'syncing' | 'synced' | 'fallback_vps' | 'error' | 'disabled'
let syncTimer = null;
let retryIntervalTimer = null;

// État du Fallback VPS
let fallbackVpsActif = false;
let modificationsEnAttenteR2 = false;
let dernierBackupLocal = null;

function obtenirClientS3() {
  if (!R2_ENABLED || !S3Client) {
    return null;
  }
  if (!R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_ENDPOINT) {
    return null;
  }
  if (!s3ClientInstance) {
    try {
      s3ClientInstance = new S3Client({
        region: 'auto',
        endpoint: R2_ENDPOINT,
        credentials: {
          accessKeyId: R2_ACCESS_KEY_ID,
          secretAccessKey: R2_SECRET_ACCESS_KEY
        }
      });
    } catch (err) {
      console.error('❌ Erreur initialisation S3/R2 :', err.message);
      lastError = err.message;
      return null;
    }
  }
  return s3ClientInstance;
}

// Convertir un flux de lecture ReadableStream en chaîne UTF-8
async function streamToString(stream) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on('data', (chunk) => chunks.push(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

// -----------------------------------------------------------------
// SYSTÈME DE SECOURS LOCAL SUR LE VPS (SNAPSHOTS ROTATIFS DANS data/backups)
// -----------------------------------------------------------------

/**
 * Crée un instantané (snapshot) local sur le VPS dans data/backups/
 * Conserve l'historique et évite toute perte même si Cloudflare est coupé
 */
function creerSnapshotLocalVPS(dossierData) {
  try {
    const dossierBackups = path.join(dossierData, 'backups');
    if (!fs.existsSync(dossierBackups)) {
      fs.mkdirSync(dossierBackups, { recursive: true });
    }

    const maintenant = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const dateStr = `${maintenant.getFullYear()}-${pad(maintenant.getMonth() + 1)}-${pad(maintenant.getDate())}_${pad(maintenant.getHours())}h${pad(maintenant.getMinutes())}`;

    // Copie de sécurité de achats.json et paiements.json
    const achatsSource = path.join(dossierData, 'achats.json');
    if (fs.existsSync(achatsSource)) {
      const backupDest = path.join(dossierBackups, `achats_${dateStr}.json`);
      fs.copyFileSync(achatsSource, backupDest);
    }

    const paiementsSource = path.join(dossierData, 'paiements.json');
    if (fs.existsSync(paiementsSource)) {
      const backupDest = path.join(dossierBackups, `paiements_${dateStr}.json`);
      fs.copyFileSync(paiementsSource, backupDest);
    }

    dernierBackupLocal = maintenant.toISOString();

    // Règle de rétention : limiter aux 30 derniers snapshots pour préserver le disque du VPS
    nettoyerAnciensSnapshotsVPS(dossierBackups, 30);
  } catch (err) {
    console.warn('⚠️ [Fallback VPS] Note création snapshot local :', err.message);
  }
}

/**
 * Nettoie les anciens snapshots pour ne pas encombrer le disque du VPS
 */
function nettoyerAnciensSnapshotsVPS(dossierBackups, maxSnapshots = 30) {
  try {
    const fichiers = fs.readdirSync(dossierBackups);
    const backups = fichiers
      .filter(f => f.startsWith('achats_') && f.endsWith('.json'))
      .map(f => ({
        nom: f,
        chemin: path.join(dossierBackups, f),
        mtime: fs.statSync(path.join(dossierBackups, f)).mtimeMs
      }))
      .sort((a, b) => b.mtime - a.mtime);

    if (backups.length > maxSnapshots) {
      const aSupprimer = backups.slice(maxSnapshots);
      for (const item of aSupprimer) {
        try {
          fs.unlinkSync(item.chemin);
          // Supprimer le fichier paiements correspondant si présent
          const nomPaiement = item.nom.replace('achats_', 'paiements_');
          const cheminPaiement = path.join(dossierBackups, nomPaiement);
          if (fs.existsSync(cheminPaiement)) {
            fs.unlinkSync(cheminPaiement);
          }
        } catch (e) {}
      }
    }
  } catch (e) {}
}

/**
 * En cas de corruption ou de disque vierge sans R2, tente de restaurer depuis le dernier snapshot VPS
 */
function restaurerDepuisDernierSnapshotVPS(dossierData) {
  try {
    const dossierBackups = path.join(dossierData, 'backups');
    if (!fs.existsSync(dossierBackups)) return false;

    const fichiers = fs.readdirSync(dossierBackups);
    const backupsAchats = fichiers
      .filter(f => f.startsWith('achats_') && f.endsWith('.json'))
      .map(f => ({
        nom: f,
        chemin: path.join(dossierBackups, f),
        mtime: fs.statSync(path.join(dossierBackups, f)).mtimeMs
      }))
      .sort((a, b) => b.mtime - a.mtime);

    if (backupsAchats.length === 0) return false;

    const plusRecent = backupsAchats[0];
    const destAchats = path.join(dossierData, 'achats.json');
    fs.copyFileSync(plusRecent.chemin, destAchats);
    console.log(`🛡️ [Secours VPS] Restauration locale réussie depuis le snapshot : ${plusRecent.nom}`);

    // Tenter également de restaurer le snapshot paiements correspondant
    const nomPaiement = plusRecent.nom.replace('achats_', 'paiements_');
    const cheminPaiement = path.join(dossierBackups, nomPaiement);
    if (fs.existsSync(cheminPaiement)) {
      const destPaiements = path.join(dossierData, 'paiements.json');
      fs.copyFileSync(cheminPaiement, destPaiements);
      console.log(`🛡️ [Secours VPS] Restauration locale réussie depuis : ${nomPaiement}`);
    }

    return true;
  } catch (err) {
    console.warn('⚠️ [Secours VPS] Erreur tentative restauration snapshot local :', err.message);
    return false;
  }
}

// -----------------------------------------------------------------
// GESTION CLOUDFLARE R2 AVEC BASCULEMENT DE SECOURS (FALLBACK AUTO)
// -----------------------------------------------------------------

/**
 * Envoie un fichier local vers Cloudflare R2
 */
async function uploaderFichier(nomFichier, cheminLocal) {
  const client = obtenirClientS3();
  if (!client) return { success: false, reason: 'R2 non configuré ou désactivé' };

  if (!fs.existsSync(cheminLocal)) {
    return { success: false, reason: `Fichier local ${nomFichier} introuvable` };
  }

  try {
    const contenu = fs.readFileSync(cheminLocal, 'utf8');
    const commande = new PutObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: nomFichier,
      Body: contenu,
      ContentType: 'application/json'
    });

    await client.send(commande);
    return { success: true };
  } catch (err) {
    lastError = err.message;
    return { success: false, error: err.message };
  }
}

/**
 * Synchronise l'ensemble des fichiers du dossier data vers Cloudflare R2
 * En cas d'échec de R2, bascule automatiquement en mode Fallback Local VPS
 */
async function synchroniserTout(dossierData) {
  // Toujours créer un snapshot local de sécurité sur le VPS en premier
  creerSnapshotLocalVPS(dossierData);

  const client = obtenirClientS3();
  if (!client) {
    fallbackVpsActif = true;
    syncStatus = 'fallback_vps';
    return {
      success: true,
      mode: 'fallback_vps',
      message: 'Mode Secours Local VPS actif (R2 non configuré). Données 100% sécurisées sur le VPS.',
      dernierBackupLocal
    };
  }

  syncStatus = 'syncing';
  const resultats = {};
  let auMoinsUneErreur = false;

  for (const fichier of FICHIERS_SYNC) {
    const chemin = path.join(dossierData, fichier);
    if (fs.existsSync(chemin)) {
      const res = await uploaderFichier(fichier, chemin);
      resultats[fichier] = res;
      if (!res.success) {
        auMoinsUneErreur = true;
      }
    }
  }

  if (auMoinsUneErreur) {
    // Basculement automatique en mode Fallback VPS sans interruption de service
    fallbackVpsActif = true;
    modificationsEnAttenteR2 = true;
    syncStatus = 'fallback_vps';
    console.warn(`🛡️ [Fallback VPS Actif] R2 momentanément inaccessible (${lastError || 'erreur réseau'}). Les données sont enregistrées en local sur le VPS.`);
    programmerTentativeReconnexionR2(dossierData);
  } else {
    // R2 a répondu avec succès
    fallbackVpsActif = false;
    modificationsEnAttenteR2 = false;
    syncStatus = 'synced';
    lastSyncTime = new Date().toISOString();
    lastError = null;
  }

  return {
    success: !auMoinsUneErreur,
    mode: fallbackVpsActif ? 'fallback_vps' : 'cloud_r2',
    status: syncStatus,
    lastSync: lastSyncTime,
    details: resultats,
    lastError: lastError,
    dernierBackupLocal
  };
}

/**
 * Programme une tentative de reconnexion automatique en arrière-plan
 * Dès que R2 redevient accessible, les modifications en attente sont synchronisées
 */
function programmerTentativeReconnexionR2(dossierData) {
  if (retryIntervalTimer) return; // Déjà programmé

  // Teste la reconnexion toutes les 2 minutes
  retryIntervalTimer = setInterval(async () => {
    if (!modificationsEnAttenteR2 && !fallbackVpsActif) {
      clearInterval(retryIntervalTimer);
      retryIntervalTimer = null;
      return;
    }

    try {
      console.log('🔄 [R2 Reconnexion] Test de connectivité vers Cloudflare R2...');
      const res = await synchroniserTout(dossierData);
      if (res.success && !fallbackVpsActif) {
        console.log('🎉 [Cloudflare R2 Reconnecté] Rattrapage des modifications vers R2 terminé avec succès !');
        clearInterval(retryIntervalTimer);
        retryIntervalTimer = null;
      }
    } catch (e) {
      // R2 toujours indisponible, le mode fallback VPS continue sans bruit
    }
  }, 120000);
}

/**
 * Déclenche une synchronisation avec temporisation (debounce)
 */
function declencherSynchroR2(dossierData, delaiMs = 2000) {
  if (syncTimer) {
    clearTimeout(syncTimer);
  }

  syncTimer = setTimeout(async () => {
    try {
      await synchroniserTout(dossierData);
    } catch (err) {
      // Jamais de crash serveur
      console.warn(`🛡️ [Fallback VPS] Enregistrement local sécurisé sur VPS (${err.message})`);
    }
  }, delaiMs);
}

/**
 * Au démarrage du serveur / conteneur :
 * 1. Tente de restaurer depuis Cloudflare R2 si le disque est vierge
 * 2. Si R2 échoue ou est inaccessible, tente la restauration depuis le dernier snapshot VPS local
 */
async function restaurerSiVierge(dossierData) {
  const achatsPath = path.join(dossierData, 'achats.json');
  let estVierge = true;

  if (fs.existsSync(achatsPath)) {
    try {
      const contenu = JSON.parse(fs.readFileSync(achatsPath, 'utf8'));
      if (Array.isArray(contenu) && contenu.length > 0) {
        estVierge = false;
      }
    } catch (e) {
      estVierge = true;
    }
  }

  if (!estVierge) {
    // Le disque local possède déjà des données valides
    creerSnapshotLocalVPS(dossierData);
    return { restored: false, message: 'Fichiers locaux déjà existants et peuplés' };
  }

  console.log('🔄 [Restauration] Disque vierge détecté. Étape 1 : Tentative via Cloudflare R2...');
  const client = obtenirClientS3();
  let restaureDepuisR2 = false;

  if (client) {
    try {
      let fichiersRestaures = 0;
      for (const fichier of FICHIERS_SYNC) {
        try {
          const commande = new GetObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: fichier
          });
          const reponse = await client.send(commande);
          if (reponse.Body) {
            const contenu = await streamToString(reponse.Body);
            const cheminDest = path.join(dossierData, fichier);
            const cheminTmp = `${cheminDest}.${Date.now()}.tmp`;
            fs.writeFileSync(cheminTmp, contenu, 'utf8');
            fs.renameSync(cheminTmp, cheminDest);
            fichiersRestaures++;
            console.log(`   ✅ Restauration R2 réussie : ${fichier}`);
          }
        } catch (e) {}
      }

      if (fichiersRestaures > 0) {
        lastSyncTime = new Date().toISOString();
        syncStatus = 'synced';
        fallbackVpsActif = false;
        creerSnapshotLocalVPS(dossierData);
        console.log(`🎉 [Cloudflare R2] ${fichiersRestaures} fichier(s) restauré(s) depuis R2 !`);
        return { restored: true, source: 'cloud_r2', count: fichiersRestaures };
      }
    } catch (err) {
      console.warn(`⚠️ [R2 Indisponible] Restauration R2 impossible (${err.message})`);
    }
  }

  // Étape 2 (Fallback VPS) : Restauration depuis les snapshots de secours locaux sur le VPS
  console.log('🛡️ [Restauration Secours] Étape 2 : Recherche de snapshots de secours sur le VPS...');
  const restaureLocalement = restaurerDepuisDernierSnapshotVPS(dossierData);
  if (restaureLocalement) {
    fallbackVpsActif = true;
    syncStatus = 'fallback_vps';
    return { restored: true, source: 'vps_snapshot', message: 'Restauré depuis snapshot local de secours VPS' };
  }

  console.log('ℹ️ Démarrage à blanc standard (aucun fichier préalable ni local ni distant).');
  fallbackVpsActif = !client;
  syncStatus = client ? 'idle' : 'fallback_vps';
  return { restored: false, message: 'Démarrage à blanc standard' };
}

/**
 * Retourne le statut complet de la persistance (Cloudflare R2 + Secours VPS)
 */
function obtenirStatutR2(dossierData = null) {
  const clientExiste = Boolean(R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY && R2_ENDPOINT);

  let nbBackupsLocaux = 0;
  if (dossierData) {
    try {
      const dossierBackups = path.join(dossierData, 'backups');
      if (fs.existsSync(dossierBackups)) {
        nbBackupsLocaux = fs.readdirSync(dossierBackups).filter(f => f.endsWith('.json')).length;
      }
    } catch (e) {}
  }

  return {
    enabled: R2_ENABLED,
    configured: clientExiste,
    bucket: R2_BUCKET_NAME,
    mode: fallbackVpsActif ? 'fallback_vps' : (syncStatus === 'synced' ? 'cloud_r2' : 'hybride'),
    fallbackVpsActif: fallbackVpsActif,
    modificationsEnAttenteR2: modificationsEnAttenteR2,
    status: syncStatus,
    lastSync: lastSyncTime,
    dernierBackupLocal: dernierBackupLocal,
    nbBackupsLocaux: nbBackupsLocaux,
    lastError: lastError,
    filesTracked: FICHIERS_SYNC
  };
}

module.exports = {
  R2_BUCKET_NAME,
  uploaderFichier,
  synchroniserTout,
  declencherSynchroR2,
  restaurerSiVierge,
  creerSnapshotLocalVPS,
  restaurerDepuisDernierSnapshotVPS,
  obtenirStatutR2
};
