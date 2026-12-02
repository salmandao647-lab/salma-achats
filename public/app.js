// Logique Frontend Salma Achats V3 — Gestion PIN, Workflow Salma & Shopkeeper, Wave & Zéro Scrolling
// Zéro dépendance externe — Pur JavaScript Vanilla

let currentUser = localStorage.getItem('salma_user_profil') || 'Salma';
let isAuthentifie = localStorage.getItem('salma_auth_token') === 'true';

let tousLesAchats = [];
let syntheseActuelle = { totalDu: 0, totalPaye: 0, nbAchatsEnCours: 0 };
let toutesLesListes = [];
let semainesGroupes = [];
let semaineIndexCourant = 0;
let extraAmountsCount = 0;

// État de la saisie PIN
let pinInputBuffer = '';
let pinRoleSelectionne = 'salma';

// Brouillon liste de courses de Salma
let salmaDraftArticles = [];
let listeAChiffrerActuelle = null;

// -----------------------------------------------------------------
// RETOUR HAPTIQUE (VIBRATION ANDROID) & EFFET SONORE PUISSANT (WEB AUDIO)
// -----------------------------------------------------------------
let audioCtx = null;

function getAudioContext() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) audioCtx = new AudioContextClass();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
}

// Son fort d'enregistrement (double accord carillon percutant)
function playSoundEnregistrement() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    // Accord lumineux et très audible : Do5 (523Hz), Mi5 (659Hz), Do6 (1046Hz)
    const notes = [
      { freq: 523.25, time: 0, dur: 0.28 },
      { freq: 659.25, time: 0.05, dur: 0.28 },
      { freq: 1046.50, time: 0.11, dur: 0.40 }
    ];
    notes.forEach(n => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle'; // timbre chaud, dense et puissant
      osc.frequency.setValueAtTime(n.freq, t + n.time);
      gain.gain.setValueAtTime(0.70, t + n.time);
      gain.gain.exponentialRampToValueAtTime(0.001, t + n.time + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t + n.time);
      osc.stop(t + n.time + n.dur);
    });
  } catch (e) {}
}

// Son fort de solde / célébration (fanfare triomphale)
function playSoundSolde() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = [
      { f: 523.25, d: 0.12 },
      { f: 659.25, d: 0.12 },
      { f: 783.99, d: 0.14 },
      { f: 1046.50, d: 0.50 }
    ];
    let offset = 0;
    notes.forEach((note) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(note.f, t + offset);
      gain.gain.setValueAtTime(0.75, t + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, t + offset + note.d);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t + offset);
      osc.stop(t + offset + note.d);
      offset += note.d * 0.70;
    });
  } catch (e) {}
}

// Son fort de notification / alerte
function playSoundNotification() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    [659.25, 987.77].forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t + i * 0.10);
      gain.gain.setValueAtTime(0.70, t + i * 0.10);
      gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.10 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t + i * 0.10);
      osc.stop(t + i * 0.10 + 0.28);
    });
  } catch (e) {}
}

// Déclenchement de la vibration du téléphone avec contrôle physique
function vibrerTelephone(pattern = 80) {
  if (typeof window !== 'undefined' && 'navigator' in window && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch (e) {}
  }
}

function declencherRetourHaptiqueEtSonore(type = 'tap') {
  if (type === 'tap') {
    vibrerTelephone(80);
  } else if (type === 'enregistrement') {
    vibrerTelephone([160, 70, 160]);
    playSoundEnregistrement();
  } else if (type === 'solde') {
    vibrerTelephone([180, 80, 260]);
    playSoundSolde();
  } else if (type === 'notification') {
    vibrerTelephone([180, 80, 180]);
    playSoundNotification();
  }
}

// Attachement synchrone des vibrations sur contact tactile direct (Mobile First)
function initHaptiquesEtAudioGlobaux() {
  ['pointerdown', 'touchstart', 'click'].forEach(evtType => {
    document.addEventListener(evtType, () => {
      getAudioContext();
    }, { once: true, passive: true });
  });

  // Déclenchement synchrone lors de l'appui physique avant expiration du jeton Android
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('button, .chip-btn, .pin-key-btn, .article-chip, .btn-enregistrer-khady, .submit-btn, .btn-confirm-next, .btn-check-paid, .btn-confirm-cancel, .add-amount-link');
    if (el) {
      vibrerTelephone(80);
    }
  }, { passive: true });
}

// -----------------------------------------------------------------
// OUVERTURE NATIVE APPLICATION WAVE
// -----------------------------------------------------------------
function ouvrirWave() {
  declencherRetourHaptiqueEtSonore('tap');
  const waveDeepLink = 'wave://';
  const playStoreWave = 'https://play.google.com/store/apps/details?id=com.wave.personal';

  const start = Date.now();
  window.location.href = waveDeepLink;

  setTimeout(() => {
    if (Date.now() - start < 1800) {
      window.open(playStoreWave, '_blank');
    }
  }, 1200);
}

// -----------------------------------------------------------------
// FORMATAGE FINANCIER & DATES
// -----------------------------------------------------------------
function formatFCFA(valeur) {
  const n = Math.round(Number(valeur) || 0);
  return n.toLocaleString('fr-FR') + ' FCFA';
}

function formatNombre(valeur) {
  const n = Math.round(Number(valeur) || 0);
  return n.toLocaleString('fr-FR');
}

function formatDateTime(isoString) {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return '';
  const optionsDate = { weekday: 'short', day: 'numeric', month: 'short' };
  const dateStr = d.toLocaleDateString('fr-FR', optionsDate);
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${dateStr} à ${hours}h${minutes}`;
}

function getLocalDateTimeISO() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function getSemaineLundiDimanche(dateObj) {
  const d = new Date(dateObj);
  const jour = d.getDay();
  const diffLundi = jour === 0 ? -6 : 1 - jour;
  
  const lundi = new Date(d);
  lundi.setDate(d.getDate() + diffLundi);
  lundi.setHours(0, 0, 0, 0);

  const dimanche = new Date(lundi);
  dimanche.setDate(lundi.getDate() + 6);
  dimanche.setHours(23, 59, 59, 999);

  const y = lundi.getFullYear();
  const m = String(lundi.getMonth() + 1).padStart(2, '0');
  const j = String(lundi.getDate()).padStart(2, '0');
  return { lundi, dimanche, cle: `${y}-${m}-${j}` };
}

function estSemaineActuelle(lundi, dimanche) {
  const now = new Date();
  return now >= lundi && now <= dimanche;
}

function showToast(message) {
  const toast = document.getElementById('toastMsg');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 2300);
}

// -----------------------------------------------------------------
// AUTHENTIFICATION PAR CODE PIN
// -----------------------------------------------------------------
function verifierAuthentificationInitiale() {
  const pinOverlay = document.getElementById('pinScreenOverlay');
  if (!isAuthentifie) {
    if (pinOverlay) pinOverlay.style.display = 'flex';
    pinRoleSelectionne = currentUser.toLowerCase();
    choisirRolePin(pinRoleSelectionne);
  } else {
    if (pinOverlay) pinOverlay.style.display = 'none';
    appliquerRoleInterface();
  }
}

function choisirRolePin(role) {
  pinRoleSelectionne = (role === 'salma') ? 'salma' : 'khady';
  const tabSalma = document.getElementById('tabPinSalma');
  const tabShop = document.getElementById('tabPinShopkeeper');
  const helper = document.getElementById('pinHelperText');

  if (tabSalma && tabShop) {
    if (role === 'salma') {
      tabSalma.className = 'pin-user-tab active salma';
      tabShop.className = 'pin-user-tab';
      if (helper) helper.innerHTML = 'Code PIN par défaut pour Salma : <strong>1234</strong>';
    } else {
      tabSalma.className = 'pin-user-tab';
      tabShop.className = 'pin-user-tab active';
      if (helper) helper.innerHTML = 'Code PIN par défaut pour Khady : <strong>0000</strong>';
    }
  }
  effacerToutPin();
}

function taperChiffrePin(chiffre) {
  if (pinInputBuffer.length < 4) {
    pinInputBuffer += chiffre;
    declencherRetourHaptiqueEtSonore('tap');
    mettreAJourDotsPin();
    if (pinInputBuffer.length === 4) {
      setTimeout(soumettreCodePin, 150);
    }
  }
}

function effacerDernierPin() {
  if (pinInputBuffer.length > 0) {
    pinInputBuffer = pinInputBuffer.slice(0, -1);
    declencherRetourHaptiqueEtSonore('tap');
    mettreAJourDotsPin();
  }
}

function effacerToutPin() {
  pinInputBuffer = '';
  mettreAJourDotsPin();
}

function mettreAJourDotsPin() {
  for (let i = 1; i <= 4; i++) {
    const dot = document.getElementById(`pDot${i}`);
    if (dot) {
      if (i <= pinInputBuffer.length) dot.classList.add('filled');
      else dot.classList.remove('filled');
    }
  }
}

async function soumettreCodePin() {
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: pinRoleSelectionne, pin: pinInputBuffer })
    });

    // Si l'ancien serveur tourne encore (405 Method Not Allowed), gestion transparente
    if (!res.ok) {
      if (res.status === 405) {
        const pinAttendu = (pinRoleSelectionne === 'salma') ? '1234' : '0000';
        if (pinInputBuffer === pinAttendu) {
          currentUser = (pinRoleSelectionne === 'salma') ? 'Salma' : 'Khady';
          localStorage.setItem('salma_user_profil', currentUser);
          localStorage.setItem('salma_auth_token', 'true');
          isAuthentifie = true;

          const pinOverlay = document.getElementById('pinScreenOverlay');
          if (pinOverlay) pinOverlay.style.display = 'none';

          declencherRetourHaptiqueEtSonore('solde');
          showToast(`Bienvenue ${currentUser} ! (Note: Relancez "node server.js")`);
          appliquerRoleInterface();
          chargerDonnees();
          return;
        } else {
          declencherRetourHaptiqueEtSonore('tap');
          showToast('❌ Code PIN incorrect');
          effacerToutPin();
          return;
        }
      }
      showToast('❌ Erreur de réponse serveur');
      effacerToutPin();
      return;
    }

    const data = await res.json();

    if (data.succes) {
      currentUser = (pinRoleSelectionne === 'salma') ? 'Salma' : 'Khady';
      localStorage.setItem('salma_user_profil', currentUser);
      localStorage.setItem('salma_auth_token', 'true');
      isAuthentifie = true;

      const pinOverlay = document.getElementById('pinScreenOverlay');
      if (pinOverlay) pinOverlay.style.display = 'none';

      declencherRetourHaptiqueEtSonore('solde');
      showToast(`Bienvenue ${currentUser} !`);
      appliquerRoleInterface();
      chargerDonnees();
    } else {
      declencherRetourHaptiqueEtSonore('tap');
      showToast('❌ Code PIN incorrect');
      effacerToutPin();
    }
  } catch (e) {
    // Fallback d'urgence si coupure réseau ou erreur de parse
    const pinAttendu = (pinRoleSelectionne === 'salma') ? '1234' : '0000';
    if (pinInputBuffer === pinAttendu) {
      currentUser = (pinRoleSelectionne === 'salma') ? 'Salma' : 'Khady';
      localStorage.setItem('salma_user_profil', currentUser);
      localStorage.setItem('salma_auth_token', 'true');
      isAuthentifie = true;

      const pinOverlay = document.getElementById('pinScreenOverlay');
      if (pinOverlay) pinOverlay.style.display = 'none';

      declencherRetourHaptiqueEtSonore('solde');
      showToast(`Bienvenue ${currentUser} !`);
      appliquerRoleInterface();
      chargerDonnees();
      return;
    }
    showToast('Erreur de connexion');
    effacerToutPin();
  }
}

function deconnecterUtilisateur() {
  localStorage.removeItem('salma_auth_token');
  isAuthentifie = false;
  effacerToutPin();
  const pinOverlay = document.getElementById('pinScreenOverlay');
  if (pinOverlay) pinOverlay.style.display = 'flex';
  choisirRolePin(currentUser.toLowerCase());
}

// -----------------------------------------------------------------
// MODALE CHANGER MON CODE PIN
// -----------------------------------------------------------------
function ouvrirModalChangePin() {
  const overlay = document.getElementById('changePinModalOverlay');
  const desc = document.getElementById('changePinDesc');
  const oldInput = document.getElementById('oldPinInput');
  const newInput = document.getElementById('newPinInput');

  if (desc) desc.textContent = `Modifier le code PIN pour votre compte ${currentUser}.`;
  if (oldInput) oldInput.value = '';
  if (newInput) newInput.value = '';
  if (overlay) overlay.classList.add('active');
}

function fermerModalChangePin() {
  const overlay = document.getElementById('changePinModalOverlay');
  if (overlay) overlay.classList.remove('active');
}

async function sauvegarderNouveauPin() {
  const ancienPin = document.getElementById('oldPinInput').value.trim();
  const nouveauPin = document.getElementById('newPinInput').value.trim();

  if (!ancienPin || !nouveauPin) {
    showToast('Veuillez remplir les deux champs PIN');
    return;
  }
  if (nouveauPin.length < 4) {
    showToast('Le code PIN doit comporter au moins 4 chiffres');
    return;
  }

  try {
    const res = await fetch('/api/auth/change-pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: currentUser.toLowerCase(), ancienPin, nouveauPin })
    });
    if (!res.ok) {
      showToast('⚠️ Serveur non actualisé (Redémarrez node server.js)');
      return;
    }
    const data = await res.json();
    if (data.succes) {
      showToast('✓ Code PIN modifié avec succès !');
      fermerModalChangePin();
    } else {
      showToast('❌ ' + (data.message || 'Ancien PIN incorrect'));
    }
  } catch (e) {
    showToast('Erreur serveur');
  }
}

// -----------------------------------------------------------------
// APPLICATION DES PERMISSIONS ET INTERFACE SELON LE RÔLE
// -----------------------------------------------------------------
function appliquerRoleInterface() {
  const isSalma = (currentUser === 'Salma');

  // En-tête : Badge profil
  const userRoleName = document.getElementById('userRoleName');
  const userRoleIcon = document.getElementById('userRoleIcon');
  const userSwitchBtn = document.getElementById('userSwitchBtn');

  if (userRoleName) userRoleName.textContent = currentUser;
  if (userRoleIcon) userRoleIcon.textContent = isSalma ? '👤' : '🏪';
  if (userSwitchBtn) {
    userSwitchBtn.className = `nav-user-badge ${currentUser.toLowerCase()}`;
  }

  // Zone Shopkeeper vs Zone Salma
  const shopkeeperCard = document.getElementById('shopkeeperEntryCard');
  const salmaCard = document.getElementById('salmaCommandBox');
  const submitBtn = document.getElementById('submitBtn');
  const totalCardLabel = document.getElementById('totalCardLabel');
  const btnSolderTout = document.getElementById('btnSolderTout');

  if (isSalma) {
    // Profil Salma : Récapitulatif + Commandes
    if (shopkeeperCard) shopkeeperCard.style.display = 'none';
    if (salmaCard) salmaCard.style.display = 'flex';
    if (submitBtn) submitBtn.style.display = 'none';
    if (totalCardLabel) totalCardLabel.textContent = 'Mes dettes à payer';
    if (btnSolderTout) {
      btnSolderTout.innerHTML = '<span>⚡ Solder TOUT (Wave)</span>';
      btnSolderTout.title = 'Régler immédiatement toute ma dette via l\'application Wave';
    }
    afficherListesSalma();
  } else {
    // Profil Shopkeeper : Saisie directe comptoir + Alertes
    if (shopkeeperCard) shopkeeperCard.style.display = 'flex';
    if (salmaCard) salmaCard.style.display = 'none';
    if (submitBtn) submitBtn.style.display = 'inline-flex';
    if (totalCardLabel) totalCardLabel.textContent = 'Total restant dû (Salma)';
    if (btnSolderTout) {
      btnSolderTout.innerHTML = '<span>⚡ Solder TOUT</span>';
      btnSolderTout.title = 'Marquer l\'intégralité des dettes comme soldées';
    }
    verifierAlertesShopkeeper();
  }
  mettreAJourBandeauxPaiement();
  mettreAJourAffichageCompteAchat();
}

// -----------------------------------------------------------------
// INITIALISATION DE L'INTERFACE
// -----------------------------------------------------------------
document.addEventListener('DOMContentLoaded', () => {
  initHaptiquesEtAudioGlobaux();
  initUI();
  initSwipeEvents();
  verifierAuthentificationInitiale();
  chargerDonnees();
  chargerPaiementsEnAttente();
  chargerCompteAchat();
  initServerEvents();
  initServiceWorkerAndPush();
  verifierEtatNotifications();
  initPwaInstallPrompt();

  // Écran de démarrage avec logo : affichage garanti pendant 3,5 secondes pour apprécier le logo
  setTimeout(() => {
    const splash = document.getElementById('appSplashScreen');
    if (splash) {
      splash.classList.add('fade-out');
      setTimeout(() => {
        splash.style.display = 'none';
      }, 500);
    }
  }, 3500);
});

function initUI() {
  const statusDot = document.getElementById('statusDot');
  function updateNetworkStatus() {
    if (statusDot) {
      if (navigator.onLine) {
        statusDot.classList.remove('offline');
        statusDot.title = 'Connecté au serveur';
      } else {
        statusDot.classList.add('offline');
        statusDot.title = 'Hors ligne / Réseau déconnecté';
      }
    }
  }
  window.addEventListener('online', updateNetworkStatus);
  window.addEventListener('offline', updateNetworkStatus);
  updateNetworkStatus();

  // Clic sur le badge profil : ouverture du centre de réglages et notifications mobiles
  const userSwitchBtn = document.getElementById('userSwitchBtn');
  if (userSwitchBtn) {
    userSwitchBtn.addEventListener('click', () => {
      declencherRetourHaptiqueEtSonore('tap');
      ouvrirModalProfileSettings();
    });
  }
  verifierBannierePushPromo();

  // Bouton Actualiser
  const refreshBtn = document.getElementById('refreshBtn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => chargerDonnees(true));
  }

  // Bouton Historique global
  const historyBtn = document.getElementById('historyBtn');
  if (historyBtn) {
    historyBtn.addEventListener('click', ouvrirPopupHistorique);
  }

  // Date/heure automatique
  const dateInput = document.getElementById('achatDate');
  if (dateInput) {
    dateInput.value = getLocalDateTimeISO();
  }

  // Accordéon options masqué par défaut
  const accordionToggle = document.getElementById('accordionToggle');
  const accordionBody = document.getElementById('accordionBody');
  const toggleIcon = document.getElementById('toggleIcon');
  if (accordionToggle && accordionBody) {
    accordionToggle.addEventListener('click', () => {
      const isOpen = accordionBody.classList.toggle('open');
      if (toggleIcon) toggleIcon.textContent = isOpen ? '▲' : '▼';
    });
  }

  // Suggestions d'articles fréquents
  const articleChips = document.querySelectorAll('.article-chip');
  const descInput = document.getElementById('achatDesc');
  articleChips.forEach(chip => {
    chip.addEventListener('click', () => {
      const nom = chip.getAttribute('data-article') || '';
      if (descInput) {
        descInput.value = nom;
        descInput.focus();
      }
      declencherRetourHaptiqueEtSonore('tap');
    });
  });

  // Montant principal avec aperçu et bouton effacer
  const mainAmountInput = document.getElementById('mainAmount');
  const btnClearAmount = document.getElementById('btnClearAmount');
  const liveAmountPreview = document.getElementById('liveAmountPreview');

  function updateAmountVisuals() {
    const total = getMontantTotalSaisi();
    if (btnClearAmount) {
      btnClearAmount.style.display = mainAmountInput.value ? 'flex' : 'none';
    }
    if (liveAmountPreview) {
      if (total > 0) {
        liveAmountPreview.style.display = 'block';
        liveAmountPreview.textContent = `Aperçu total : ${formatFCFA(total)}`;
      } else {
        liveAmountPreview.style.display = 'none';
      }
    }
  }

  if (mainAmountInput) mainAmountInput.addEventListener('input', updateAmountVisuals);
  if (btnClearAmount) {
    btnClearAmount.addEventListener('click', () => {
      mainAmountInput.value = '';
      updateAmountVisuals();
      mainAmountInput.focus();
      declencherRetourHaptiqueEtSonore('tap');
    });
  }

  // Puces montants rapides
  const chips = document.querySelectorAll('.chip-btn');
  chips.forEach(chip => {
    chip.addEventListener('click', () => {
      const addVal = parseInt(chip.getAttribute('data-val'), 10) || 0;
      const current = parseInt(mainAmountInput.value, 10) || 0;
      mainAmountInput.value = current + addVal;
      updateAmountVisuals();
      mainAmountInput.focus();
      declencherRetourHaptiqueEtSonore('tap');
    });
  });

  // Montant additionnel
  const addAmountBtn = document.getElementById('addAmountBtn');
  const extraAmountsContainer = document.getElementById('extraAmountsContainer');
  if (addAmountBtn && extraAmountsContainer) {
    addAmountBtn.addEventListener('click', () => {
      extraAmountsCount++;
      const div = document.createElement('div');
      div.className = 'extra-amount-row';
      div.innerHTML = `
        <input type="number" inputmode="numeric" class="extra-input" placeholder="Autre montant FCFA" />
        <button type="button" class="remove-amount-btn" title="Retirer">✕</button>
      `;
      div.querySelector('input').addEventListener('input', updateAmountVisuals);
      div.querySelector('.remove-amount-btn').addEventListener('click', () => {
        div.remove();
        updateAmountVisuals();
      });
      extraAmountsContainer.appendChild(div);
      div.querySelector('input').focus();
    });
  }

  // Soumission du formulaire (Shopkeeper)
  const achatForm = document.getElementById('achatForm');
  if (achatForm) {
    achatForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      await enregistrerAchat();
    });
  }

  // Bouton "Solder TOUT"
  const btnSolderTout = document.getElementById('btnSolderTout');
  if (btnSolderTout) {
    btnSolderTout.addEventListener('click', declencherSolderTout);
  }

  // Bouton "Solder la semaine"
  const btnSolderSemaine = document.getElementById('btnSolderSemaine');
  if (btnSolderSemaine) {
    btnSolderSemaine.addEventListener('click', declencherSolderSemaineCourante);
  }

  // Bouton "Voir les achats de la semaine"
  const btnVoirListe = document.getElementById('btnVoirListe');
  if (btnVoirListe) {
    btnVoirListe.addEventListener('click', ouvrirPopupSemaineCourante);
  }

  // Flèches navigation semaines
  const prevWeekBtn = document.getElementById('prevWeekBtn');
  const nextWeekBtn = document.getElementById('nextWeekBtn');
  if (prevWeekBtn) prevWeekBtn.addEventListener('click', () => changerSemaine(semaineIndexCourant + 1));
  if (nextWeekBtn) nextWeekBtn.addEventListener('click', () => changerSemaine(semaineIndexCourant - 1));
}

// -----------------------------------------------------------------
// GESTION DU SWIPE HORIZONTAL
// -----------------------------------------------------------------
function initSwipeEvents() {
  const swipeZone = document.getElementById('swipeActiveCard');
  if (!swipeZone) return;

  let touchStartX = 0, touchStartY = 0, touchEndX = 0, touchEndY = 0;

  swipeZone.addEventListener('touchstart', (e) => {
    touchStartX = e.changedTouches[0].screenX;
    touchStartY = e.changedTouches[0].screenY;
  }, { passive: true });

  swipeZone.addEventListener('touchend', (e) => {
    touchEndX = e.changedTouches[0].screenX;
    touchEndY = e.changedTouches[0].screenY;
    const deltaX = touchEndX - touchStartX;
    const deltaY = touchEndY - touchStartY;
    if (Math.abs(deltaX) > 40 && Math.abs(deltaX) > Math.abs(deltaY)) {
      if (deltaX < 0) changerSemaine(semaineIndexCourant + 1);
      else changerSemaine(semaineIndexCourant - 1);
    }
  }, { passive: true });
}

function changerSemaine(nouvelIndex) {
  if (semainesGroupes.length === 0) return;
  if (nouvelIndex < 0 || nouvelIndex >= semainesGroupes.length) return;
  semaineIndexCourant = nouvelIndex;
  declencherRetourHaptiqueEtSonore('tap');
  mettreAJourAffichageSemaine();
}

// -----------------------------------------------------------------
// SYNCHRONISATION EN TEMPS RÉEL (DOUBLE CANAL : SSE + POLLING 3,5s)
// -----------------------------------------------------------------
let eventSourceInstance = null;

function initServerEvents() {
  // 1. Canal EventSource (SSE) avec reconnexion automatique garantie
  if (window.EventSource) {
    if (eventSourceInstance) {
      try { eventSourceInstance.close(); } catch (e) {}
      eventSourceInstance = null;
    }

    try {
      eventSourceInstance = new EventSource('/api/events');

      eventSourceInstance.onmessage = (e) => {
        try {
          const payload = JSON.parse(e.data);
          gererEvenementServeur(payload);
        } catch (err) {}
      };

      eventSourceInstance.onerror = () => {
        if (eventSourceInstance) {
          try { eventSourceInstance.close(); } catch (e) {}
          eventSourceInstance = null;
        }
        // Tentative de reconnexion après 3,5s
        setTimeout(initServerEvents, 3500);
      };
    } catch (err) {}
  }

  // 2. Double canal : Polling haute fréquence ultra-léger toutes les 3,5 secondes
  // Garantit la mise à jour immédiate des montants même si le réseau mobile coupe le SSE
  if (!window._salmaPollingInitialise) {
    window._salmaPollingInitialise = true;
    setInterval(async () => {
      try {
        await chargerDonnees(false, true);
        await chargerPaiementsEnAttente();
      } catch (e) {}
    }, 3500);

    // Réveil immédiat dès que l'utilisateur déverrouille son téléphone ou revient sur l'application
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        chargerDonnees(false, true);
        chargerPaiementsEnAttente();
        chargerListes();
        if (!eventSourceInstance && window.EventSource) {
          initServerEvents();
        }
      }
    });

    window.addEventListener('focus', () => {
      chargerDonnees(false, true);
      chargerPaiementsEnAttente();
    });
  }
}

function gererEvenementServeur(evt) {
  if (!evt || !evt.type) return;

  switch (evt.type) {
    case 'nouvelle_liste':
      // Salma a envoyé une nouvelle liste de courses
      toutesLesListes = evt.listes || toutesLesListes;
      if (currentUser === 'Khady' || currentUser === 'Shopkeeper') {
        declencherRetourHaptiqueEtSonore('notification');
        verifierAlertesShopkeeper();
        const nb = (evt.liste && evt.liste.articles) ? evt.liste.articles.length : 1;
        showToast(`🔔 Nouvelle liste de courses reçue de Salma (${nb} article(s)) !`);
      } else {
        afficherListesSalma();
      }
      break;

    case 'liste_chiffree':
      // Khady a chiffré les articles et les a validés en dettes
      toutesLesListes = evt.listes || toutesLesListes;
      if (evt.achats) tousLesAchats = evt.achats;
      if (evt.synthese) mettreAJourSynthese(evt.synthese);
      construireGroupesSemaines();

      if (currentUser === 'Salma') {
        declencherRetourHaptiqueEtSonore('notification');
        afficherListesSalma();
        showToast('✨ Khady a validé et chiffré votre liste de courses !');
      } else {
        verifierAlertesShopkeeper();
      }
      break;

    case 'paiement_wave_initie':
      paiementWaveEnAttente = evt.paiement;
      mettreAJourBandeauxPaiement();
      if (currentUser === 'Khady' || currentUser === 'Shopkeeper') {
        declencherRetourHaptiqueEtSonore('notification');
        showToast(`🌊 Salma a envoyé un paiement Wave de ${formatFCFA(evt.paiement.montant)} !`);
      }
      break;

    case 'paiement_valide':
      paiementWaveEnAttente = null;
      mettreAJourBandeauxPaiement();
      if (evt.achats) tousLesAchats = evt.achats;
      if (evt.synthese) mettreAJourSynthese(evt.synthese);
      construireGroupesSemaines();
      semaineIndexCourant = 0;
      mettreAJourAffichageSemaine();
      declencherRetourHaptiqueEtSonore('solde');
      ouvrirModalCelebration(evt.montantRegle || (evt.paiement ? evt.paiement.montant : 0));
      break;

    case 'achats_modifies':
      // Modification, ajout direct ou règlement de dettes
      if (evt.achats) tousLesAchats = evt.achats;
      if (evt.synthese) mettreAJourSynthese(evt.synthese);
      construireGroupesSemaines();

      // Si c'est un nouvel achat enregistré par Khady et que l'on est sur le compte Salma
      if (evt.nouvelAchatParKhady && currentUser === 'Salma' && evt.achat) {
        declencherRetourHaptiqueEtSonore('enregistrement');
        ouvrirModalAchatSuccess(evt.achat, evt.synthese, true);
      }

      // Si le tiroir d'historique ou de semaine est ouvert, le rafraîchir en direct
      const sheet = document.getElementById('sheetModalOverlay');
      if (sheet && sheet.classList.contains('active')) {
        const title = document.getElementById('sheetTitle');
        if (title && title.textContent.includes('Semaine')) {
          ouvrirPopupSemaineCourante();
        } else if (title && title.textContent.includes('Historique')) {
          ouvrirPopupHistorique();
        }
      }
      chargerCompteAchat();
      break;

    case 'demande_credit_creee':
      chargerCompteAchat();
      if (currentUser === 'Khady' || currentUser === 'Shopkeeper') {
        declencherRetourHaptiqueEtSonore('notification');
        showToast(`💳 Salma demande un rechargement de ${formatFCFA(evt.demande.montant)} (${evt.demande.moyenPaiement || 'Wave'}) !`);
      }
      break;

    case 'credit_compte_valide':
      chargerCompteAchat();
      declencherRetourHaptiqueEtSonore('solde');
      fermerModalCompteEpuiseCritical();
      if (currentUser === 'Salma') {
        showToast(`🎉 Compte Achat crédité de ${formatFCFA(evt.montantCredite)} par Khady !`);
      }
      break;

    case 'compte_achat_epuise':
      chargerCompteAchat();
      declencherRetourHaptiqueEtSonore('notification');
      ouvrirModalCompteEpuiseCritical(evt.message);
      break;

    case 'demande_credit_refusee':
      chargerCompteAchat();
      if (currentUser === 'Salma') {
        showToast(`⚠️ Demande de rechargement non validée par Khady.`);
      }
      break;
  }
}

// -----------------------------------------------------------------
// SYSTÈME DE DOUBLE CONFIRMATION
// -----------------------------------------------------------------
function demanderDoubleConfirmation({ titre, montant, description, onValider }) {
  const overlay = document.getElementById('confirmModalOverlay');
  const box = document.getElementById('confirmModalBox');
  if (!overlay || !box) return;

  const isSalma = (currentUser === 'Salma');

  renderModalStep({
    etape: 1,
    titre: titre || 'Confirmation de paiement',
    montant,
    description: description || 'Confirmez-vous cette opération ?',
    texteBouton: isSalma ? '🌊 Payer avec Wave (1/2) ➔' : 'Continuer (Étape 1/2) ➔',
    classeBouton: isSalma ? 'btn-confirm-next' : 'btn-confirm-next',
    inclureCalculateurMonnaie: !isSalma,
    onContinuer: () => {
      renderModalStep({
        etape: 2,
        titre: isSalma ? '🌊 PAIEMENT IMMÉDIAT VIA WAVE' : '⚠️ DOUBLE CONFIRMATION REQUISE',
        montant,
        description: isSalma 
          ? `Vous allez être redirigée vers votre application Wave pour régler ${formatFCFA(montant)}. Confirmez-vous ?`
          : 'Êtes-vous certain ? Cette action marquera définitivement la dette comme soldée.',
        texteBouton: isSalma ? '✓ OUVRIR WAVE ET VALIDER' : '✓ OUI, SOLDER DÉFINITIVEMENT',
        classeBouton: 'btn-confirm-next success',
        inclureCalculateurMonnaie: false,
        onContinuer: () => {
          fermerModalConfirmation();
          declencherRetourHaptiqueEtSonore('solde');
          onValider();
          // Pour Salma, ouverture immédiate de Wave
          if (isSalma) ouvrirWave();
        }
      });
    }
  });

  overlay.classList.add('active');
}

function demanderConfirmationSimple({ titre, description, boutonTexte, boutonClasse, onValider }) {
  const overlay = document.getElementById('confirmModalOverlay');
  if (!overlay) return;

  renderModalStep({
    etape: 0,
    titre: titre || 'Confirmer',
    montant: null,
    description,
    texteBouton: boutonTexte || 'Confirmer',
    classeBouton: boutonClasse || 'btn-confirm-next',
    inclureCalculateurMonnaie: false,
    onContinuer: () => {
      fermerModalConfirmation();
      onValider();
    }
  });

  overlay.classList.add('active');
}

function renderModalStep({ etape, titre, montant, description, texteBouton, classeBouton, inclureCalculateurMonnaie, onContinuer }) {
  const box = document.getElementById('confirmModalBox');
  if (!box) return;

  let badgeHtml = '';
  let iconHtml = (currentUser === 'Salma') ? '🌊' : '💰';
  if (etape === 1) badgeHtml = '<span class="confirm-step-badge">Étape 1 sur 2</span>';
  else if (etape === 2) badgeHtml = '<span class="confirm-step-badge" style="background:#fee2e2; color:#b91c1c;">Étape 2 sur 2</span>';

  let calcHtml = '';
  if (inclureCalculateurMonnaie && montant > 0) {
    calcHtml = `
      <div class="change-calc-box">
        <label style="font-size:11px; font-weight:800; color:#475569;">Calcul monnaie à rendre (optionnel) :</label>
        <input type="number" inputmode="numeric" id="cashReceivedInput" class="change-calc-input" placeholder="Billet remis (ex: 10000)" />
        <div class="change-result" id="changeResultText" style="display:none;"></div>
      </div>
    `;
  }

  box.innerHTML = `
    <div class="confirm-header-icon ${etape === 2 ? 'step-2' : ''}">${iconHtml}</div>
    ${badgeHtml}
    <h3 class="confirm-title">${titre}</h3>
    ${montant !== null ? `<div class="confirm-montant-highlight">${formatFCFA(montant)}</div>` : ''}
    ${calcHtml}
    <p class="confirm-desc">${description}</p>
    <div class="confirm-actions">
      <button type="button" class="btn-confirm-cancel" id="btnModalCancel">← Retour</button>
      <button type="button" class="${classeBouton}" id="btnModalAction">${texteBouton}</button>
    </div>
  `;

  if (inclureCalculateurMonnaie && montant > 0) {
    const cashInput = document.getElementById('cashReceivedInput');
    const changeResult = document.getElementById('changeResultText');
    if (cashInput && changeResult) {
      cashInput.addEventListener('input', () => {
        const cash = parseInt(cashInput.value, 10) || 0;
        if (cash >= montant) {
          changeResult.style.display = 'block';
          changeResult.style.color = '#1d4ed8';
          changeResult.textContent = `Monnaie à rendre : ${formatFCFA(cash - montant)}`;
        } else if (cash > 0) {
          changeResult.style.display = 'block';
          changeResult.style.color = '#b91c1c';
          changeResult.textContent = `Montant insuffisant (-${formatFCFA(montant - cash)})`;
        } else {
          changeResult.style.display = 'none';
        }
      });
    }
  }

  document.getElementById('btnModalCancel').addEventListener('click', fermerModalConfirmation);
  document.getElementById('btnModalAction').addEventListener('click', onContinuer);
}

function fermerModalConfirmation() {
  const overlay = document.getElementById('confirmModalOverlay');
  if (overlay) overlay.classList.remove('active');
}

// -----------------------------------------------------------------
// ACTIONS SOLDER TOUT & SEMAINE
// -----------------------------------------------------------------
function declencherSolderTout() {
  if (syntheseActuelle.totalDu <= 0) {
    showToast('Aucune dette à solder');
    return;
  }

  const isSalma = (currentUser === 'Salma');

  if (isSalma) {
    demanderDoubleConfirmation({
      titre: 'Régler mes dettes avec Wave',
      montant: syntheseActuelle.totalDu,
      description: `Vous allez régler ${formatFCFA(syntheseActuelle.totalDu)} via votre application Wave. Une fois envoyé, Khady validera la réception pour solder vos dettes.`,
      onValider: async () => {
        try {
          const res = await fetch('/api/paiements/initier-wave', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-user-role': 'salma'
            },
            body: JSON.stringify({ montant: syntheseActuelle.totalDu })
          });
          const data = await res.json();
          if (data.succes) {
            paiementWaveEnAttente = data.paiement;
            mettreAJourBandeauxPaiement();
            showToast('✓ Règlement Wave envoyé • En attente de validation par Khady');
          }
        } catch (e) {
          showToast('Erreur de connexion');
        }
      }
    });
    return;
  }

  // Côté Khady : Solder l'intégralité des dettes directement
  demanderDoubleConfirmation({
    titre: 'Solder la TOTALITÉ des dettes',
    montant: syntheseActuelle.totalDu,
    description: `Vous vous apprêtez à solder l'intégralité des dettes (${formatFCFA(syntheseActuelle.totalDu)}). Tous les crédits seront marqués comme réglés.`,
    onValider: async () => {
      try {
        const res = await fetch('/api/achats/solder-tout', {
          method: 'PATCH',
          headers: { 'x-user-role': currentUser.toLowerCase() }
        });

        if (res && res.ok) {
          const data = await res.json();
          if (data.succes) {
            tousLesAchats = data.achats;
            mettreAJourSynthese(data.synthese);
            construireGroupesSemaines();
            declencherRetourHaptiqueEtSonore('solde');
            ouvrirModalCelebration(syntheseActuelle.totalPaye);
          }
        } else {
          showToast('Erreur lors du règlement');
        }
      } catch (err) {
        showToast('Erreur lors du règlement');
      }
    }
  });
}

function declencherSolderSemaineCourante() {
  const sem = semainesGroupes[semaineIndexCourant];
  if (!sem || sem.sousTotalDu <= 0 || sem.idsNonPayes.length === 0) {
    showToast('Cette semaine est déjà entièrement réglée');
    return;
  }

  demanderDoubleConfirmation({
    titre: `Solder la ${sem.titreCourt}`,
    montant: sem.sousTotalDu,
    description: `Marquer comme réglés les ${sem.idsNonPayes.length} achat(s) de cette semaine pour un total de ${formatFCFA(sem.sousTotalDu)}.`,
    onValider: async () => {
      try {
        const res = await fetch('/api/semaines/payer', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-user-role': currentUser.toLowerCase()
          },
          body: JSON.stringify({ ids: sem.idsNonPayes })
        });
        const data = await res.json();
        if (data.succes) {
          tousLesAchats = data.achats;
          mettreAJourSynthese(data.synthese);
          construireGroupesSemaines();
          showToast(`✓ Semaine soldée (${formatFCFA(sem.sousTotalDu)}) !`);
        }
      } catch (err) {
        showToast('Erreur lors du règlement');
      }
    }
  });
}

// -----------------------------------------------------------------
// CHARGEMENT DES DONNÉES & SYNTHÈSE (AVEC DÉTECTION EN TEMPS RÉEL)
// -----------------------------------------------------------------
let dernierNombreAchats = -1;
let dernierTotalDu = -1;

async function chargerDonnees(afficheToast = false, modeSilencieuxAuto = false) {
  try {
    const res = await fetch('/api/achats');
    const data = await res.json();
    if (data.succes) {
      const nouveauTotalDu = data.synthese ? data.synthese.totalDu : 0;
      const nouveauNombre = data.achats ? data.achats.length : 0;

      const estPremierChargement = (dernierNombreAchats === -1);
      const aChange = (!estPremierChargement && (nouveauNombre !== dernierNombreAchats || nouveauTotalDu !== dernierTotalDu));

      tousLesAchats = data.achats;
      mettreAJourSynthese(data.synthese);
      construireGroupesSemaines();

      if (data.compteAchat) {
        compteAchatActuel.solde = Number(data.compteAchat.solde || 0);
        mettreAJourAffichageCompteAchat();
      }

      // Si changement détecté lors du polling automatique en direct
      if (aChange && modeSilencieuxAuto) {
        if (nouveauNombre > dernierNombreAchats) {
          declencherRetourHaptiqueEtSonore('enregistrement');
          const nouvelAchat = data.achats[0];
          if (currentUser === 'Salma' && nouvelAchat && (nouvelAchat.creePar === 'Khady' || nouvelAchat.creePar === 'Shopkeeper')) {
            ouvrirModalAchatSuccess(nouvelAchat, data.synthese, true);
          } else {
            showToast(`🔔 Montant mis à jour : ${formatFCFA(nouveauTotalDu)}`);
          }
        } else if (nouveauTotalDu < dernierTotalDu) {
          declencherRetourHaptiqueEtSonore('solde');
          showToast(`✓ Dette mise à jour : ${formatFCFA(nouveauTotalDu)}`);
        }
      }

      dernierNombreAchats = nouveauNombre;
      dernierTotalDu = nouveauTotalDu;

      if (afficheToast) showToast('Synchronisé avec le serveur');
    }
    // Charger aussi les listes de courses
    await chargerListes();
  } catch (err) {
    console.error('Erreur chargement:', err);
  }
}

function mettreAJourSynthese(synthese) {
  syntheseActuelle = synthese;
  const totalValEl = document.getElementById('totalGeneralVal');
  const totalNbAchatsEl = document.getElementById('totalNbAchats');
  const totalPayeInfoEl = document.getElementById('totalPayeInfo');
  const btnSolderTout = document.getElementById('btnSolderTout');

  if (totalValEl) totalValEl.textContent = formatNombre(synthese.totalDu);
  if (totalNbAchatsEl) {
    const s = synthese.nbAchatsEnCours > 1 ? 's' : '';
    totalNbAchatsEl.textContent = `${synthese.nbAchatsEnCours} achat${s} en dette`;
  }
  if (totalPayeInfoEl) {
    totalPayeInfoEl.textContent = `Déjà payé : ${formatFCFA(synthese.totalPaye)}`;
  }
  if (btnSolderTout) {
    btnSolderTout.disabled = (synthese.totalDu <= 0);
  }
}

function construireGroupesSemaines() {
  const map = {};
  const semNow = getSemaineLundiDimanche(new Date());
  map[semNow.cle] = {
    cle: semNow.cle,
    lundi: semNow.lundi,
    dimanche: semNow.dimanche,
    achats: [],
    sousTotalDu: 0,
    sousTotalPaye: 0,
    idsNonPayes: []
  };

  tousLesAchats.forEach(achat => {
    const dateObj = new Date(achat.dateAchat);
    const { lundi, dimanche, cle } = getSemaineLundiDimanche(dateObj);

    if (!map[cle]) {
      map[cle] = {
        cle,
        lundi,
        dimanche,
        achats: [],
        sousTotalDu: 0,
        sousTotalPaye: 0,
        idsNonPayes: []
      };
    }

    map[cle].achats.push(achat);
    const m = Math.round(Number(achat.montant) || 0);
    if (achat.paye) map[cle].sousTotalPaye += m;
    else {
      map[cle].sousTotalDu += m;
      map[cle].idsNonPayes.push(achat.id);
    }
  });

  const clesTriees = Object.keys(map).sort((a, b) => b.localeCompare(a));
  semainesGroupes = clesTriees.map(cle => {
    const sem = map[cle];
    const opts = { day: 'numeric', month: 'short' };
    const strLundi = sem.lundi.toLocaleDateString('fr-FR', opts);
    const strDimanche = sem.dimanche.toLocaleDateString('fr-FR', { ...opts, year: 'numeric' });
    sem.titre = `Semaine du ${strLundi} au ${strDimanche}`;
    sem.titreCourt = `${strLundi} - ${strDimanche}`;
    sem.isCourante = estSemaineActuelle(sem.lundi, sem.dimanche);
    return sem;
  });

  if (semaineIndexCourant >= semainesGroupes.length) semaineIndexCourant = 0;
  mettreAJourAffichageSemaine();
}

function mettreAJourAffichageSemaine() {
  if (semainesGroupes.length === 0) return;

  const sem = semainesGroupes[semaineIndexCourant];
  const titleEl = document.getElementById('swipeWeekTitle');
  const badgeEl = document.getElementById('swipeWeekBadge');
  const subtotalNumberEl = document.getElementById('weekSubtotalNumber');
  const countsEl = document.getElementById('weekSummaryCounts');
  const btnSolderSemaine = document.getElementById('btnSolderSemaine');
  const prevBtn = document.getElementById('prevWeekBtn');
  const nextBtn = document.getElementById('nextWeekBtn');
  const dotsContainer = document.getElementById('swipeDots');

  if (titleEl) titleEl.textContent = sem.titre;
  if (badgeEl) {
    badgeEl.textContent = sem.isCourante ? 'Semaine actuelle' : 'Semaine passée';
    badgeEl.style.color = sem.isCourante ? '#1d4ed8' : '#475569';
    badgeEl.style.background = sem.isCourante ? '#eff6ff' : '#f1f5f9';
  }

  const tousRegles = (sem.sousTotalDu === 0);

  if (subtotalNumberEl) {
    if (tousRegles) {
      subtotalNumberEl.textContent = '0 FCFA (Soldé)';
      subtotalNumberEl.classList.add('all-settled');
    } else {
      subtotalNumberEl.textContent = formatFCFA(sem.sousTotalDu);
      subtotalNumberEl.classList.remove('all-settled');
    }
  }

  if (countsEl) {
    const nbDettes = sem.idsNonPayes.length;
    const totalAchats = sem.achats.length;
    countsEl.textContent = totalAchats === 0
      ? 'Aucun achat enregistré'
      : `${nbDettes} en dette / ${totalAchats} achat(s)`;
  }

  if (btnSolderSemaine) {
    btnSolderSemaine.disabled = (sem.sousTotalDu <= 0);
  }

  if (prevBtn) prevBtn.disabled = (semaineIndexCourant >= semainesGroupes.length - 1);
  if (nextBtn) nextBtn.disabled = (semaineIndexCourant <= 0);

  if (dotsContainer) {
    dotsContainer.innerHTML = semainesGroupes.map((_, idx) => `
      <div class="dot ${idx === semaineIndexCourant ? 'active' : ''}" onclick="changerSemaine(${idx})"></div>
    `).join('');
  }
}

// -----------------------------------------------------------------
// AJOUT RAPIDE D'UN ACHAT (SHOPKEEPER)
// -----------------------------------------------------------------
function getMontantTotalSaisi() {
  const mainInput = document.getElementById('mainAmount');
  let total = parseInt(mainInput.value, 10) || 0;
  const extraInputs = document.querySelectorAll('.extra-input');
  extraInputs.forEach(input => {
    total += (parseInt(input.value, 10) || 0);
  });
  return total;
}

async function enregistrerAchat() {
  const montantTotal = getMontantTotalSaisi();
  if (montantTotal <= 0) {
    showToast('⚠️ Renseignez un montant valide');
    document.getElementById('mainAmount').focus();
    return;
  }

  if (currentUser === 'Salma' && compteAchatActuel && Number(compteAchatActuel.solde) <= 0) {
    ouvrirModalCompteEpuiseCritical('Votre Compte Achat est à <strong>0 FCFA</strong>. Salma ne peut pas acheter tant qu\'une recharge n\'est pas validée par Khady.');
    return;
  }

  const descInput = document.getElementById('achatDesc');
  const dateInput = document.getElementById('achatDate');
  const description = (descInput && descInput.value.trim()) ? descInput.value.trim() : 'Achat à crédit';
  const dateAchat = (dateInput && dateInput.value) ? new Date(dateInput.value).toISOString() : new Date().toISOString();

  const submitBtn = document.getElementById('submitBtn');
  if (submitBtn) submitBtn.disabled = true;

  try {
    const res = await fetch('/api/achats', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-role': currentUser.toLowerCase()
      },
      body: JSON.stringify({
        montant: montantTotal,
        description,
        dateAchat,
        creePar: currentUser
      })
    });

    const data = await res.json();
    if (data.succes) {
      declencherRetourHaptiqueEtSonore('enregistrement');
      ouvrirModalAchatSuccess(data.achat, data.synthese, false);
      
      document.getElementById('mainAmount').value = '';
      if (descInput) descInput.value = '';
      const extraContainer = document.getElementById('extraAmountsContainer');
      if (extraContainer) extraContainer.innerHTML = '';
      if (dateInput) dateInput.value = getLocalDateTimeISO();

      const btnClearAmount = document.getElementById('btnClearAmount');
      const liveAmountPreview = document.getElementById('liveAmountPreview');
      if (btnClearAmount) btnClearAmount.style.display = 'none';
      if (liveAmountPreview) liveAmountPreview.style.display = 'none';

      const accordionBody = document.getElementById('accordionBody');
      const toggleIcon = document.getElementById('toggleIcon');
      if (accordionBody && accordionBody.classList.contains('open')) {
        accordionBody.classList.remove('open');
        if (toggleIcon) toggleIcon.textContent = '▼';
      }

      tousLesAchats = data.achats;
      mettreAJourSynthese(data.synthese);
      construireGroupesSemaines();
      semaineIndexCourant = 0;
      mettreAJourAffichageSemaine();
      chargerCompteAchat();
    } else {
      if (data.compteAchatEpuise) {
        ouvrirModalCompteEpuiseCritical(data.message);
      } else {
        showToast('Erreur : ' + (data.message || 'Impossible d\'enregistrer'));
      }
    }
  } catch (err) {
    showToast('Erreur de connexion');
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

// -----------------------------------------------------------------
// GESTION DES LISTES DE COURSES DE SALMA
// -----------------------------------------------------------------
async function chargerListes() {
  try {
    const res = await fetch('/api/listes');
    const data = await res.json();
    if (data.succes) {
      toutesLesListes = data.listes;
      if (currentUser === 'Salma') afficherListesSalma();
      else verifierAlertesShopkeeper();
    }
  } catch (e) {}
}

function estomperBandeauAlerte() {
  const banner = document.getElementById('shopkeeperAlertBanner');
  if (!banner) return;
  if (banner.style.display !== 'none' && !banner.classList.contains('fading-out')) {
    banner.classList.add('fading-out');
    setTimeout(() => {
      banner.style.display = 'none';
      banner.classList.remove('fading-out');
      listeAChiffrerActuelle = null;
    }, 400);
  } else {
    banner.style.display = 'none';
    listeAChiffrerActuelle = null;
  }
}

function verifierAlertesShopkeeper() {
  const banner = document.getElementById('shopkeeperAlertBanner');
  if (!banner) return;
  const enAttente = toutesLesListes.filter(l => l.statut === 'en_attente_prix');
  if (enAttente.length > 0) {
    banner.classList.remove('fading-out');
    banner.style.display = 'flex';
    listeAChiffrerActuelle = enAttente[0];
  } else {
    estomperBandeauAlerte();
  }
}

function afficherListesSalma() {
  const container = document.getElementById('salmaPendingListsContainer');
  if (!container) return;
  const enAttente = toutesLesListes.filter(l => l.statut === 'en_attente_prix');

  if (enAttente.length === 0) {
    container.innerHTML = `
      <p style="font-size:12px; color:#475569; text-align:center; padding:4px;">
        Aucune liste en attente de prix chez Khady.
      </p>
    `;
  } else {
    container.innerHTML = enAttente.map(l => `
      <div class="salma-pending-tag">
        <span>⏳ <strong>Liste envoyée (${l.articles.length} art.)</strong> • En attente des prix</span>
        <span style="font-size:11px; opacity:0.8;">${formatDateTime(l.dateCreation)}</span>
      </div>
    `).join('');
  }
}

// Modal Salma composer sa liste
function ouvrirModalListeSalma() {
  if (currentUser === 'Salma' && compteAchatActuel && Number(compteAchatActuel.solde) <= 0) {
    ouvrirModalCompteEpuiseCritical('Votre Compte Achat est à <strong>0 FCFA</strong>. Salma ne peut pas commander tant qu\'une recharge n\'a pas été validée par Khady.');
    return;
  }
  salmaDraftArticles = [];
  mettreAJourDraftArticlesSalma();
  const input = document.getElementById('newArticleInput');
  const note = document.getElementById('salmaNoteInput');
  if (input) input.value = '';
  if (note) note.value = '';
  const overlay = document.getElementById('salmaListModalOverlay');
  if (overlay) overlay.classList.add('active');
}

function fermerModalListeSalma() {
  const overlay = document.getElementById('salmaListModalOverlay');
  if (overlay) overlay.classList.remove('active');
}

function ajouterArticleALaListe(nom) {
  if (nom && !salmaDraftArticles.includes(nom)) {
    salmaDraftArticles.push(nom);
    declencherRetourHaptiqueEtSonore('tap');
    mettreAJourDraftArticlesSalma();
  }
}

function ajouterArticleManuel() {
  const input = document.getElementById('newArticleInput');
  if (!input) return;
  const val = input.value.trim();
  if (val) {
    salmaDraftArticles.push(val);
    input.value = '';
    input.focus();
    declencherRetourHaptiqueEtSonore('tap');
    mettreAJourDraftArticlesSalma();
  }
}

function retirerArticleDraft(index) {
  salmaDraftArticles.splice(index, 1);
  declencherRetourHaptiqueEtSonore('tap');
  mettreAJourDraftArticlesSalma();
}

function mettreAJourDraftArticlesSalma() {
  const container = document.getElementById('salmaArticlesDraftList');
  if (!container) return;

  if (salmaDraftArticles.length === 0) {
    container.innerHTML = `<p style="font-size:12px; color:#94a3b8; text-align:center; padding:10px;">Votre liste est vide pour l'instant.</p>`;
  } else {
    container.innerHTML = salmaDraftArticles.map((art, idx) => `
      <div style="display:flex; justify-content:space-between; align-items:center; background:#f8fafc; padding:6px 10px; border-radius:6px; font-size:13px; font-weight:700;">
        <span>• ${escapeHtml(art)}</span>
        <button type="button" style="background:none; border:none; color:#dc2626; font-size:16px; cursor:pointer;" onclick="retirerArticleDraft(${idx})">✕</button>
      </div>
    `).join('');
  }
}

async function confirmerEtEnvoyerListe() {
  if (salmaDraftArticles.length === 0) {
    showToast('⚠️ Ajoutez au moins un article à la liste');
    return;
  }

  const noteInput = document.getElementById('salmaNoteInput');
  const note = noteInput ? noteInput.value.trim() : '';

  demanderConfirmationSimple({
    titre: 'Envoyer la liste à Khady ?',
    description: `Vous allez transmettre cette liste de <strong>${salmaDraftArticles.length} article(s)</strong> à Khady pour qu'elle la prépare et y fixe les prix.`,
    boutonTexte: '📤 Oui, envoyer',
    boutonClasse: 'btn-confirm-next success',
    onValider: async () => {
      const btnAction = document.getElementById('btnModalAction');
      if (btnAction) {
        btnAction.disabled = true;
        btnAction.textContent = 'Envoi en cours...';
      }

      try {
        const res = await fetch('/api/listes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ articles: salmaDraftArticles, note })
        });
        const data = await res.json();
        if (data.succes) {
          fermerModalConfirmation();
          fermerModalListeSalma();

          salmaDraftArticles = [];
          mettreAJourDraftArticlesSalma();
          if (noteInput) noteInput.value = '';
          const newArt = document.getElementById('newArticleInput');
          if (newArt) newArt.value = '';

          declencherRetourHaptiqueEtSonore('enregistrement');
          showToast('✓ Liste transmise à Khady avec succès !');
          toutesLesListes = data.listes;
          afficherListesSalma();
        } else {
          fermerModalConfirmation();
          if (data.compteAchatEpuise) {
            fermerModalListeSalma();
            ouvrirModalCompteEpuiseCritical(data.message);
          } else {
            showToast('❌ ' + (data.message || 'Erreur lors de l\'envoi'));
          }
        }
      } catch (e) {
        fermerModalConfirmation();
        showToast('❌ Erreur réseau lors de l\'envoi');
      }
    }
  });
}

// Modal Shopkeeper chiffrer la liste
function ouvrirModalChiffrage() {
  if (!listeAChiffrerActuelle) return;
  const container = document.getElementById('shopkeeperItemsToPrice');
  if (!container) return;

  container.innerHTML = listeAChiffrerActuelle.articles.map((art, idx) => `
    <div style="background:#f8fafc; border:1px solid #cbd5e1; border-radius:8px; padding:8px 10px;">
      <div style="font-size:13px; font-weight:800; color:#0f172a; margin-bottom:4px;">
        ${escapeHtml(art.nom)}
      </div>
      <div style="display:flex; align-items:center; gap:6px;">
        <input type="number" inputmode="numeric" class="price-input" id="priceItem_${idx}" data-nom="${escapeHtml(art.nom)}" placeholder="Prix en FCFA" style="flex:1; padding:6px 8px; font-size:15px; font-weight:800; border:1px solid #cbd5e1; border-radius:6px;" />
        <span style="font-size:12px; font-weight:800; color:#475569;">FCFA</span>
      </div>
    </div>
  `).join('');

  const overlay = document.getElementById('shopkeeperPriceModalOverlay');
  if (overlay) overlay.classList.add('active');
}

function fermerModalChiffrage() {
  const overlay = document.getElementById('shopkeeperPriceModalOverlay');
  if (overlay) overlay.classList.remove('active');
}

async function validerChiffrageShopkeeper() {
  if (!listeAChiffrerActuelle) return;

  const items = [];
  let totalChiffre = 0;

  listeAChiffrerActuelle.articles.forEach((art, idx) => {
    const input = document.getElementById(`priceItem_${idx}`);
    const montant = input ? parseInt(input.value, 10) : 0;
    if (montant > 0) {
      items.push({ description: art.nom, montant });
      totalChiffre += montant;
    }
  });

  if (items.length === 0) {
    showToast('⚠️ Renseignez au moins un prix en FCFA');
    return;
  }

  try {
    const res = await fetch(`/api/listes/${listeAChiffrerActuelle.id}/chiffrer`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-role': currentUser.toLowerCase()
      },
      body: JSON.stringify({ items })
    });
    const data = await res.json();
    if (data.succes) {
      declencherRetourHaptiqueEtSonore('enregistrement');
      estomperBandeauAlerte();
      fermerModalChiffrage();
      showToast(`✓ ${items.length} articles chiffrés (+ ${formatFCFA(totalChiffre)})`);
      tousLesAchats = data.achats;
      mettreAJourSynthese(data.synthese);
      construireGroupesSemaines();
      await chargerListes();
    } else {
      showToast('Erreur lors du chiffrage');
    }
  } catch (e) {
    showToast('Erreur réseau');
  }
}

// -----------------------------------------------------------------
// TIROIRS DES ACHATS (AVEC PROTECTION DES DROITS SALMA)
// -----------------------------------------------------------------
function ouvrirPopupSemaineCourante() {
  const sem = semainesGroupes[semaineIndexCourant];
  if (!sem) return;

  const isSalma = (currentUser === 'Salma');
  const overlay = document.getElementById('sheetModalOverlay');
  const titleEl = document.getElementById('sheetTitle');
  const bodyEl = document.getElementById('sheetBody');

  if (titleEl) titleEl.textContent = `📋 Achats : ${sem.titreCourt}`;

  if (sem.achats.length === 0) {
    bodyEl.innerHTML = `<div style="text-align:center; padding:30px 10px; color:#475569; font-weight:600;"><p>Aucun achat enregistré pour cette semaine.</p></div>`;
  } else {
    bodyEl.innerHTML = sem.achats.map(a => {
      // Si c'est Salma et que l'achat a été fait par Khady, interdire suppression
      const peutSupprimer = !(isSalma && (a.creePar === 'Shopkeeper' || a.creePar === 'Khady'));

      return `
        <div class="sheet-purchase-item" id="sheet_item_${a.id}">
          <div class="sheet-item-info">
            <span class="sheet-item-desc">${escapeHtml(a.description)}</span>
            <span class="sheet-item-meta">
              🕒 ${formatDateTime(a.dateAchat)}
              ${a.creePar ? ' • 👤 ' + escapeHtml(a.creePar) : ''}
              ${a.paye ? ' • <span style="color:#15803d; font-weight:800;">Soldé</span>' : ' • <span style="color:#b91c1c; font-weight:800;">En dette</span>'}
            </span>
          </div>
          <div class="sheet-item-amount" style="${a.paye ? 'text-decoration:line-through; color:#94a3b8;' : 'color:#020617;'}">
            ${formatFCFA(a.montant)}
          </div>
          <div class="sheet-item-actions">
            <button class="btn-check-paid ${a.paye ? 'paid' : ''} ${isSalma && a.paye ? 'locked' : ''}" 
                    onclick="togglePayeAchat('${a.id}')" 
                    title="${a.paye ? (isSalma ? 'Validé par Khady (Non décochable par Salma)' : 'Remettre en dette') : 'Marquer comme payé'}">
              ${a.paye ? (isSalma ? '✓ 🔒' : '✓') : '○'}
            </button>
            ${peutSupprimer ? `
              <button class="btn-trash-item" onclick="confirmerSuppressionAchat('${a.id}')" title="Supprimer">
                🗑
              </button>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  overlay.classList.add('active');
}

function ouvrirPopupHistorique() {
  const overlay = document.getElementById('sheetModalOverlay');
  const titleEl = document.getElementById('sheetTitle');
  const bodyEl = document.getElementById('sheetBody');
  const isSalma = (currentUser === 'Salma');

  if (titleEl) titleEl.textContent = '📖 Historique des Achats Soldés';

  const payes = tousLesAchats.filter(a => a.paye);

  if (payes.length === 0) {
    bodyEl.innerHTML = `<div style="text-align:center; padding:30px 10px; color:#475569; font-weight:600;"><p>Aucun achat réglé dans l'historique pour le moment.</p></div>`;
  } else {
    bodyEl.innerHTML = `
      <div style="margin-bottom:10px; font-size:13px; font-weight:800; color:#15803d;">
        Total historique réglé : ${formatFCFA(syntheseActuelle.totalPaye)}
      </div>
      ${payes.map(a => `
        <div class="sheet-purchase-item" id="sheet_hist_${a.id}">
          <div class="sheet-item-info">
            <span class="sheet-item-desc">${escapeHtml(a.description)}</span>
            <span class="sheet-item-meta">🕒 ${formatDateTime(a.dateAchat)} • Soldé le ${formatDateTime(a.datePaiement)}</span>
          </div>
          <div class="sheet-item-amount" style="color:#15803d;">
            ${formatFCFA(a.montant)}
          </div>
          <div class="sheet-item-actions">
            <button class="btn-check-paid paid ${isSalma ? 'locked' : ''}" onclick="togglePayeAchat('${a.id}')" title="${isSalma ? 'Validé par Khady (Non décochable par Salma)' : 'Remettre en dette'}">
              ${isSalma ? '✓ 🔒' : '✓'}
            </button>
          </div>
        </div>
      `).join('')}
    `;
  }

  overlay.classList.add('active');
}

function fermerSheetModal() {
  const overlay = document.getElementById('sheetModalOverlay');
  if (overlay) overlay.classList.remove('active');
}

// Coche / Décocher achat
async function togglePayeAchat(id) {
  const achat = tousLesAchats.find(a => a.id === id);
  if (!achat) return;

  const montantTxt = formatFCFA(achat.montant);
  const descTxt = achat.description || 'Achat';

  if (!achat.paye) {
    demanderConfirmationSimple({
      titre: 'Marquer comme payé ?',
      description: `<strong>${escapeHtml(descTxt)} (${montantTxt})</strong><br><br>Cette dette sera marquée comme payée.<br><span style="font-size:12px; color:#15803d; font-weight:700;">💡 Khady pourra la valider ou la décocher si besoin.</span>`,
      boutonTexte: '✓ Marquer payé',
      boutonClasse: 'btn-confirm-next success',
      onValider: () => executerChangementPaiement(id)
    });
  } else {
    // RÈGLE STRICTE : Salma ne peut jamais décocher un paiement validé par Khady
    if (currentUser === 'Salma') {
      declencherRetourHaptiqueEtSonore('tap');
      showToast('❌ Seule Khady peut annuler ou décocher ce paiement');
      return;
    }

    demanderConfirmationSimple({
      titre: 'Remettre en dette ?',
      description: `<strong>${escapeHtml(descTxt)} (${montantTxt})</strong><br><br>Cet achat sera remis dans vos dettes en cours à régler.`,
      boutonTexte: 'Remettre en dette',
      boutonClasse: 'btn-confirm-next danger',
      onValider: () => executerChangementPaiement(id)
    });
  }
}

async function executerChangementPaiement(id) {
  try {
    const res = await fetch(`/api/achats/${id}/payer`, {
      method: 'PATCH',
      headers: { 'x-user-role': currentUser.toLowerCase() }
    });
    const data = await res.json();
    if (data.succes) {
      declencherRetourHaptiqueEtSonore(data.achat.paye ? 'solde' : 'tap');
      tousLesAchats = data.achats;
      mettreAJourSynthese(data.synthese);
      construireGroupesSemaines();
      
      const sheetOverlay = document.getElementById('sheetModalOverlay');
      if (sheetOverlay && sheetOverlay.classList.contains('active')) {
        const titleEl = document.getElementById('sheetTitle');
        if (titleEl && titleEl.textContent.includes('Historique')) ouvrirPopupHistorique();
        else ouvrirPopupSemaineCourante();
      }
      showToast(data.achat.paye ? '✓ Achat marqué comme réglé' : 'Achat remis en dette');
    }
  } catch (err) {
    showToast('Erreur lors du changement d\'état');
  }
}

function confirmerSuppressionAchat(id) {
  const achat = tousLesAchats.find(a => a.id === id);
  if (!achat) return;

  // Règle stricte Salma
  if (currentUser === 'Salma' && (achat.creePar === 'Shopkeeper' || achat.creePar === 'Khady')) {
    showToast('❌ Vous ne pouvez pas supprimer un achat saisi par Khady');
    return;
  }

  const montantTxt = formatFCFA(achat.montant);

  demanderConfirmationSimple({
    titre: 'Supprimer cet achat ?',
    description: `Voulez-vous vraiment supprimer cet achat de ${montantTxt} ?`,
    boutonTexte: 'Supprimer',
    boutonClasse: 'btn-confirm-next danger',
    onValider: async () => {
      try {
        const res = await fetch(`/api/achats/${id}`, {
          method: 'DELETE',
          headers: { 'x-user-role': currentUser.toLowerCase() }
        });
        const data = await res.json();
        if (data.succes) {
          declencherRetourHaptiqueEtSonore('tap');
          tousLesAchats = data.achats;
          mettreAJourSynthese(data.synthese);
          construireGroupesSemaines();
          fermerSheetModal();
          showToast('Achat supprimé');
        } else {
          showToast('❌ ' + (data.message || 'Action non autorisée'));
        }
      } catch (err) {
        showToast('Erreur lors de la suppression');
      }
    }
  });
}

function escapeHtml(text) {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// -----------------------------------------------------------------
// MODALE POPUP CONFIRMATION D'ACHAT (REMPLACE LE TOAST)
// -----------------------------------------------------------------
function ouvrirModalAchatSuccess(achat, synthese, estSalma = false) {
  const overlay = document.getElementById('achatSuccessModalOverlay');
  if (!overlay || !achat) return;

  const iconEl = document.getElementById('achatSuccessIcon');
  const titleEl = document.getElementById('achatSuccessTitle');
  const montantEl = document.getElementById('achatSuccessMontant');
  const descEl = document.getElementById('achatSuccessDesc');
  const totalDuEl = document.getElementById('achatSuccessTotalDu');

  if (iconEl) iconEl.textContent = estSalma ? '🔔' : '💰';
  if (titleEl) titleEl.textContent = estSalma ? 'Nouvel achat enregistré par Khady' : 'Achat enregistré avec succès !';
  if (montantEl) montantEl.textContent = `+ ${formatFCFA(achat.montant)}`;
  if (descEl) {
    descEl.innerHTML = `<strong>${escapeHtml(achat.description || 'Achat')}</strong><br><span style="font-size:12px; opacity:0.8;">🕒 ${formatDateTime(achat.dateAchat)}</span>`;
  }
  if (totalDuEl) {
    const total = synthese ? synthese.totalDu : (syntheseActuelle ? syntheseActuelle.totalDu : 0);
    totalDuEl.innerHTML = estSalma 
      ? `Montant total de vos dettes : <strong>${formatFCFA(total)}</strong>`
      : `Nouveau total restant dû : <strong>${formatFCFA(total)}</strong>`;
  }

  overlay.classList.add('active');
}

function fermerModalAchatSuccess() {
  const overlay = document.getElementById('achatSuccessModalOverlay');
  if (overlay) overlay.classList.remove('active');
}

// -----------------------------------------------------------------
// WORKFLOW DE PAIEMENT WAVE & VALIDATION PAR KHADY
// -----------------------------------------------------------------
let paiementWaveEnAttente = null;

async function chargerPaiementsEnAttente() {
  try {
    const res = await fetch('/api/paiements/en-attente');
    const data = await res.json();
    if (data.succes) {
      paiementWaveEnAttente = data.paiement;
      mettreAJourBandeauxPaiement();
    }
  } catch (e) {}
}

function mettreAJourBandeauxPaiement() {
  const bannerKhady = document.getElementById('khadyWavePaymentBanner');
  const noticeSalma = document.getElementById('salmaWavePendingNotice');
  const textKhady = document.getElementById('waveBannerText');
  const textSalma = document.getElementById('salmaWaveNoticeText');

  const isSalma = (currentUser === 'Salma');

  if (paiementWaveEnAttente && paiementWaveEnAttente.statut === 'en_attente_validation') {
    const montantTxt = formatFCFA(paiementWaveEnAttente.montant);
    if (isSalma) {
      if (bannerKhady) bannerKhady.style.display = 'none';
      if (noticeSalma) {
        noticeSalma.style.display = 'block';
        if (textSalma) textSalma.innerHTML = `⏳ <strong>Paiement Wave de ${montantTxt} envoyé</strong> • En attente de validation par Khady`;
      }
    } else {
      if (noticeSalma) noticeSalma.style.display = 'none';
      if (bannerKhady) {
        bannerKhady.style.display = 'flex';
        if (textKhady) textKhady.innerHTML = `🌊 <strong>Paiement Wave reçu (${montantTxt})</strong>`;
      }
    }
  } else {
    if (bannerKhady) bannerKhady.style.display = 'none';
    if (noticeSalma) noticeSalma.style.display = 'none';
  }
}

function ouvrirModalValidationWave() {
  if (!paiementWaveEnAttente) return;
  const overlay = document.getElementById('waveValidationModalOverlay');
  if (!overlay) return;

  const montantEl = document.getElementById('waveModalMontant');
  const descEl = document.getElementById('waveModalDesc');
  if (montantEl) montantEl.textContent = formatFCFA(paiementWaveEnAttente.montant);
  if (descEl) {
    descEl.innerHTML = `Salma a déclaré avoir envoyé <strong>${formatFCFA(paiementWaveEnAttente.montant)}</strong> via Wave.<br><br>Confirmez-vous la bonne réception de ce virement sur votre compte ? Cette action marquera toutes ses dettes en cours comme soldées.`;
  }
  overlay.classList.add('active');
}

function fermerModalValidationWave() {
  const overlay = document.getElementById('waveValidationModalOverlay');
  if (overlay) overlay.classList.remove('active');
}

async function validerPaiementWaveParKhady() {
  const btn = document.getElementById('btnValiderWaveKhady');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Validation en cours...';
  }

  try {
    const res = await fetch('/api/paiements/valider-wave', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-role': currentUser.toLowerCase()
      }
    });
    const data = await res.json();
    if (data.succes) {
      fermerModalValidationWave();
      paiementWaveEnAttente = null;
      mettreAJourBandeauxPaiement();
      tousLesAchats = data.achats;
      mettreAJourSynthese(data.synthese);
      construireGroupesSemaines();
      semaineIndexCourant = 0;
      mettreAJourAffichageSemaine();

      declencherRetourHaptiqueEtSonore('solde');
      ouvrirModalCelebration(data.paiement ? data.paiement.montant : 0);
    } else {
      showToast('❌ ' + (data.message || 'Erreur lors de la validation'));
    }
  } catch (err) {
    showToast('Erreur de connexion');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '✓ Confirmer & Solder';
    }
  }
}

function ouvrirModalCelebration(montant) {
  const overlay = document.getElementById('paiementSuccessCelebrationOverlay');
  if (!overlay) return;
  const montantEl = document.getElementById('celebrationMontant');
  const descEl = document.getElementById('celebrationDesc');

  if (montantEl) montantEl.textContent = formatFCFA(montant);
  if (descEl) {
    descEl.innerHTML = (currentUser === 'Salma')
      ? `Khady a validé la bonne réception de votre virement Wave de <strong>${formatFCFA(montant)}</strong>.<br>Toutes vos dettes sont intégralement soldées !`
      : `Vous avez validé l'encaissement de <strong>${formatFCFA(montant)}</strong>.<br>Le compte de Salma a été soldé avec succès.`;
  }
  overlay.classList.add('active');
}

function fermerModalCelebration() {
  const overlay = document.getElementById('paiementSuccessCelebrationOverlay');
  if (overlay) overlay.classList.remove('active');
}

// -----------------------------------------------------------------
// NOTIFICATIONS WEB PUSH HORS CONNEXION & SERVICE WORKER
// -----------------------------------------------------------------
function urlB64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function initServiceWorkerAndPush() {
  if (!('serviceWorker' in navigator)) return;

  try {
    const reg = await navigator.serviceWorker.register('/sw.js');

    // Écoute du réveil de l'application lors du clic sur notification
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data && event.data.type === 'NOTIFICATION_CLICK') {
        declencherRetourHaptiqueEtSonore('notification');
        chargerDonnees(true);
        chargerPaiementsEnAttente();
        chargerListes();
      }
    });

    if (!('PushManager' in window)) return;

    // Récupération de la clé VAPID publique
    const res = await fetch('/api/push/vapid-key');
    const data = await res.json();
    if (!data.succes || !data.publicKey) return;

    const applicationServerKey = urlB64ToUint8Array(data.publicKey);

    // Si permission déjà accordée, s'abonner automatiquement
    if (Notification.permission === 'granted') {
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey
        });
      }
      await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          role: currentUser.toLowerCase(),
          roles: ['salma', 'khady', 'shopkeeper', 'tous'],
          subscription: sub
        })
      });
    }
  } catch (e) {}
}

async function demanderPermissionPush() {
  if (!('Notification' in window)) {
    showToast('Notifications non supportées par ce navigateur');
    return;
  }
  try {
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      declencherRetourHaptiqueEtSonore('tap');
      await initServiceWorkerAndPush();
      showToast('✓ Notifications d\'arrière-plan activées !');
    } else {
      showToast('Notifications désactivées ou bloquées');
    }
  } catch (e) {
    showToast('Erreur lors de l\'activation');
  }
}

// -----------------------------------------------------------------
// GESTION DU MODAL PROFIL & NOTIFICATIONS TÉLÉPHONE ANDROID
// -----------------------------------------------------------------
function getTopicActuel() {
  const role = (currentUser || 'salma').toLowerCase();
  return (role === 'khady' || role === 'shopkeeper') ? 'salma_achats_notifs_khady' : 'salma_achats_notifs_salma';
}

function ouvrirModalProfileSettings() {
  const overlay = document.getElementById('profileSettingsModalOverlay');
  const title = document.getElementById('profileModalTitle');
  const icon = document.getElementById('profileModalIcon');

  if (title) title.textContent = `Compte : ${currentUser}`;
  if (icon) icon.textContent = (currentUser === 'Salma') ? '👤' : '🏪';

  verifierEtatNotifications();

  if (overlay) overlay.classList.add('active');
}

function fermerModalProfileSettings() {
  const overlay = document.getElementById('profileSettingsModalOverlay');
  if (overlay) overlay.classList.remove('active');
}

async function verifierEtatNotifications() {
  const badgeDot = document.getElementById('notifStatusDot');
  const badgeText = document.getElementById('notifStatusText');
  const actionContainer = document.getElementById('notifActionContainer');

  let estActive = false;

  // 1. Vérification Web Push navigateur
  if ('Notification' in window && Notification.permission === 'granted') {
    estActive = true;
  }

  // 2. Vérification statut local
  if (localStorage.getItem('salma_notifs_activees') === 'true') {
    estActive = true;
  }

  if (estActive) {
    if (badgeDot) {
      badgeDot.className = 'pastille-verte';
      badgeDot.style.background = '#10b981';
    }
    if (badgeText) {
      badgeText.textContent = 'Activé';
      badgeText.style.color = '#15803d';
    }
    if (actionContainer) {
      actionContainer.innerHTML = `
        <div class="notif-activated-box">
          <span class="pastille-verte"></span>
          <span>Notifications activées sur ce téléphone</span>
        </div>
      `;
    }
  } else {
    if (badgeDot) {
      badgeDot.className = '';
      badgeDot.style.background = '#94a3b8';
    }
    if (badgeText) {
      badgeText.textContent = 'Désactivé';
      badgeText.style.color = '#64748b';
    }
    if (actionContainer) {
      actionContainer.innerHTML = `
        <button type="button" class="btn-confirm-next" id="btnActiverNotifDirect" style="width:100%; justify-content:center; padding:10px; font-size:13px; font-weight:800;" onclick="activerNotificationsDirectement()">
          🔔 Activer les notifications
        </button>
      `;
    }
  }
}

async function activerNotificationsDirectement() {
  declencherRetourHaptiqueEtSonore('tap');

  if (!('Notification' in window)) {
    localStorage.setItem('salma_notifs_activees', 'true');
    verifierEtatNotifications();
    showToast('✓ Notifications activées');
    return;
  }

  try {
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      localStorage.setItem('salma_notifs_activees', 'true');
      await initServiceWorkerAndPush();
      verifierEtatNotifications();
      declencherRetourHaptiqueEtSonore('solde');
      showToast('✓ Notifications activées avec succès !');
      setTimeout(() => {
        testerNotificationDirecte();
      }, 500);
    } else if (perm === 'denied') {
      showToast('⚠️ Notifications bloquées par le navigateur. Activez-les dans les réglages du site.');
    } else {
      showToast('Demande reportée.');
    }
  } catch (err) {
    localStorage.setItem('salma_notifs_activees', 'true');
    verifierEtatNotifications();
    showToast('✓ Notifications activées');
  }
}

async function testerNotificationDirecte() {
  declencherRetourHaptiqueEtSonore('notification');
  showToast('🚀 Envoi du test de notification...');

  try {
    const res = await fetch('/api/notifications/test-push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: currentUser.toLowerCase() })
    });
    const data = await res.json();
    if (data.succes) {
      showToast('🔔 Notification envoyée ! Regardez le haut de votre écran.');
    } else {
      showToast('✓ Son puissant et vibration testés !');
    }
  } catch (err) {
    showToast('✓ Son puissant et vibration testés !');
  }
}

function testerVibrationEtSonProfil() {
  declencherRetourHaptiqueEtSonore('solde');
  showToast('🔊 Son puissant et vibration testés !');
}

function fermerPushPromoBanner() {
  const banner = document.getElementById('pushPromoBanner');
  if (banner) banner.style.display = 'none';
  localStorage.setItem('salma_push_banner_dismissed', 'true');
}

function verifierBannierePushPromo() {
  const banner = document.getElementById('pushPromoBanner');
  if (!banner) return;
  const dismissed = localStorage.getItem('salma_push_banner_dismissed');
  const activated = (Notification.permission === 'granted' || localStorage.getItem('salma_notifs_activees') === 'true');
  if (!dismissed && !activated) {
    banner.style.display = 'flex';
  } else {
    banner.style.display = 'none';
  }
}

// -----------------------------------------------------------------
// 12. GESTION DE L'INSTALLATION PWA PERSONNALISÉE (ACHATS-SALMA)
// -----------------------------------------------------------------
let deferredPwaPrompt = null;

function initPwaInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPwaPrompt = e;
    const isDismissed = sessionStorage.getItem('pwa_prompt_dismissed');
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    if (!isDismissed && !isStandalone) {
      setTimeout(() => {
        ouvrirModalPwaInstall();
      }, 1500);
    }
  });

  window.addEventListener('appinstalled', () => {
    deferredPwaPrompt = null;
    localStorage.setItem('pwa_installed', 'true');
    fermerModalPwaInstall();
    mettreAJourEtatBoutonInstall();
    showToast('✓ Application Achats-Salma installée avec succès !');
    declencherRetourHaptiqueEtSonore('solde');
    if ('Notification' in window && Notification.permission === 'default') {
      setTimeout(() => {
        activerNotificationsDirectement();
      }, 1000);
    }
  });

  mettreAJourEtatBoutonInstall();

  // Déclenchement automatique de l'invite sur le domaine Cloudflare si non encore installée
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isDismissed = sessionStorage.getItem('pwa_prompt_dismissed');
  if (!isStandalone && !isDismissed && location.protocol === 'https:') {
    setTimeout(() => {
      ouvrirModalPwaInstall();
    }, 2000);
  }
}

function ouvrirModalPwaInstall() {
  const overlay = document.getElementById('pwaInstallModalOverlay');
  if (overlay) {
    overlay.style.display = 'flex';
    overlay.classList.add('active');
  }
}

function fermerModalPwaInstall() {
  const overlay = document.getElementById('pwaInstallModalOverlay');
  if (overlay) {
    overlay.style.display = 'none';
    overlay.classList.remove('active');
  }
  sessionStorage.setItem('pwa_prompt_dismissed', 'true');
}

async function declencherInstallationPwa() {
  declencherRetourHaptiqueEtSonore('tap');
  if (deferredPwaPrompt) {
    deferredPwaPrompt.prompt();
    const choiceResult = await deferredPwaPrompt.userChoice;
    if (choiceResult && choiceResult.outcome === 'accepted') {
      showToast('✓ Installation acceptée !');
    }
    deferredPwaPrompt = null;
    fermerModalPwaInstall();
  } else {
    fermerModalPwaInstall();
    showToast('💡 Pour installer : ouvrez le menu de votre navigateur (⋮) puis "Ajouter à l\'écran d\'accueil"');
  }

  // Couplage avec autorisation push pour alertes dans le tiroir Android
  if ('Notification' in window && Notification.permission !== 'granted') {
    setTimeout(() => {
      activerNotificationsDirectement();
    }, 800);
  }
}

const APP_CACHE_VERSION = 'salma-achats-v10';
let miseAJourDisponible = false;

function estPwaInstallee() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function mettreAJourVisibiliteBarresActions() {
  const installerMasque = estPwaInstallee();
  const majMasquee = !miseAJourDisponible;

  ['btnInstallAppDirect', 'btnInstallAppPin'].forEach((id) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.style.display = installerMasque ? 'none' : 'inline-flex';
  });

  ['btnUpdateAppDirect', 'btnUpdateAppPin'].forEach((id) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.style.display = majMasquee ? 'none' : 'inline-flex';
  });

  const toutMasque = installerMasque && majMasquee;
  ['appQuickActionsBar', 'pinQuickActionsBar'].forEach((barId) => {
    const bar = document.getElementById(barId);
    if (bar) {
      bar.style.display = toutMasque ? 'none' : 'flex';
    }
  });
}

function mettreAJourEtatBoutonInstall() {
  mettreAJourVisibiliteBarresActions();
}

async function verifierMiseAJourDisponible() {
  try {
    let nouvelleVersionDetectee = false;

    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        if (reg.waiting) {
          nouvelleVersionDetectee = true;
        }
        reg.addEventListener('updatefound', () => {
          miseAJourDisponible = true;
          mettreAJourVisibiliteBarresActions();
        });
      }
    }

    const res = await fetch('/sw.js?t=' + Date.now(), { cache: 'no-store' });
    if (res.ok) {
      const text = await res.text();
      const match = text.match(/CACHE_NAME\s*=\s*['"]([^'"]+)['"]/);
      if (match && match[1] && match[1] !== APP_CACHE_VERSION) {
        nouvelleVersionDetectee = true;
      }
    }

    miseAJourDisponible = nouvelleVersionDetectee;
    mettreAJourVisibiliteBarresActions();
  } catch (e) {}
}

if (!window._salmaUpdateCheckInit) {
  window._salmaUpdateCheckInit = true;
  document.addEventListener('DOMContentLoaded', () => {
    mettreAJourVisibiliteBarresActions();
    verifierMiseAJourDisponible();
    setInterval(verifierMiseAJourDisponible, 60000);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      mettreAJourVisibiliteBarresActions();
      verifierMiseAJourDisponible();
    }
  });
}

async function installerAppDepuisAccueil() {
  declencherRetourHaptiqueEtSonore('tap');
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (isStandalone) {
    showToast('✓ Achats-Salma est déjà installée sur votre téléphone !');
    return;
  }
  if (deferredPwaPrompt) {
    await declencherInstallationPwa();
  } else {
    ouvrirModalPwaInstall();
  }
}

async function forcerMiseAJourApp() {
  declencherRetourHaptiqueEtSonore('tap');
  ['btnUpdateAppDirect', 'btnUpdateAppPin'].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '<span>⏳ Mise à jour...</span>';
    }
  });
  showToast('🔄 Mise à jour de l\'application en cours...');

  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const reg of regs) {
        await reg.update().catch(() => {});
      }
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    }
  } catch (e) {}

  setTimeout(() => {
    window.location.reload();
  }, 450);
}

// -----------------------------------------------------------------
// 13. GESTION DU COMPTE ACHAT CRÉDITÉ / PRÉPAYÉ
// -----------------------------------------------------------------
let compteAchatActuel = { solde: 0, demandes: [], mouvements: [] };

async function chargerCompteAchat() {
  try {
    const res = await fetch('/api/compte-achat');
    const data = await res.json();
    if (data.succes) {
      compteAchatActuel = {
        solde: Number(data.solde || 0),
        demandes: Array.isArray(data.demandes) ? data.demandes : [],
        mouvements: Array.isArray(data.mouvements) ? data.mouvements : []
      };
      mettreAJourAffichageCompteAchat();
    }
  } catch (err) {
    console.error('Erreur chargement compte achat:', err);
  }
}

function toggleCompteAchatAccordion(forceState) {
  declencherRetourHaptiqueEtSonore('tap');
  const body = document.getElementById('compteAchatAccordionBody');
  const icon = document.getElementById('compteAchatAccordionIcon');
  if (!body) return;
  const isActuellementOuvert = body.classList.contains('open');
  const ouvrir = (forceState !== undefined) ? forceState : !isActuellementOuvert;
  if (ouvrir) {
    body.classList.add('open');
    if (icon) icon.textContent = '▲';
  } else {
    body.classList.remove('open');
    if (icon) icon.textContent = '▼';
  }
}

function mettreAJourAffichageCompteAchat() {
  const isSalma = (currentUser === 'Salma');
  const solde = Number(compteAchatActuel.solde || 0);

  // Valeur du solde
  const soldeEl = document.getElementById('compteAchatVal');
  if (soldeEl) soldeEl.textContent = formatNombre(solde);

  // Badge d'état
  const badge = document.getElementById('compteAchatBadge');
  const badgeText = document.getElementById('compteAchatBadgeText');
  if (badge && badgeText) {
    if (solde > 0) {
      badge.className = 'compte-achat-badge-ok';
      badgeText.textContent = 'Actif';
    } else {
      badge.className = 'compte-achat-badge-danger';
      badgeText.textContent = 'Épuisé (0 FCFA)';
    }
  }

  // Bannière d'alerte solde 0 FCFA
  const bannerEpuise = document.getElementById('compteEpuiseAlertBanner');
  const noticeText = document.getElementById('compteEpuiseNoticeText');
  if (bannerEpuise) {
    if (solde <= 0) {
      bannerEpuise.style.display = 'flex';
      if (noticeText) {
        noticeText.textContent = isSalma 
          ? 'Vos commandes sont suspendues. Rechargez votre compte pour continuer.'
          : 'Le solde de Salma est à 0 FCFA. Validez sa demande de crédit pour la débloquer.';
      }
    } else {
      bannerEpuise.style.display = 'none';
    }
  }

  // Boutons selon le rôle
  const btnRecharger = document.getElementById('btnRechargerCompte');
  const btnKhadyDemandes = document.getElementById('btnKhadyDemandesCredit');
  const badgeNbDemandes = document.getElementById('nbDemandesCreditBadge');

  const demandesEnAttente = (compteAchatActuel.demandes || []).filter(d => d.statut === 'en_attente');

  if (isSalma) {
    if (btnRecharger) btnRecharger.style.display = 'inline-flex';
    if (btnKhadyDemandes) btnKhadyDemandes.style.display = 'none';
  } else {
    // Profil Khady / Shopkeeper
    if (btnRecharger) btnRecharger.style.display = 'none';
    if (btnKhadyDemandes) {
      btnKhadyDemandes.style.display = 'inline-flex';
      if (badgeNbDemandes) badgeNbDemandes.textContent = demandesEnAttente.length;
      if (demandesEnAttente.length > 0) {
        btnKhadyDemandes.style.background = '#dc2626';
        btnKhadyDemandes.style.color = '#ffffff';
        btnKhadyDemandes.style.borderColor = '#b91c1c';
      } else {
        btnKhadyDemandes.style.background = '#ffffff';
        btnKhadyDemandes.style.color = '#1e293b';
        btnKhadyDemandes.style.borderColor = '#e2e8f0';
      }
    }
  }
}

// Modale Rechargement (Salma)
function ouvrirModalRechargeCompte() {
  declencherRetourHaptiqueEtSonore('tap');
  const input = document.getElementById('inputRechargeMontant');
  if (input && (!input.value || Number(input.value) <= 0)) {
    input.value = '10000';
  }
  const overlay = document.getElementById('rechargeModalOverlay');
  if (overlay) {
    overlay.style.display = 'flex';
    overlay.classList.add('active');
  }
}

function fermerModalRechargeCompte() {
  const overlay = document.getElementById('rechargeModalOverlay');
  if (overlay) {
    overlay.style.display = 'none';
    overlay.classList.remove('active');
  }
}

function selectionnerMontantRecharge(montant) {
  declencherRetourHaptiqueEtSonore('tap');
  const input = document.getElementById('inputRechargeMontant');
  if (input) input.value = montant;
}

async function soumettreDemandeRecharge() {
  declencherRetourHaptiqueEtSonore('tap');
  const input = document.getElementById('inputRechargeMontant');
  const montant = Number(input ? input.value : 0);

  if (!montant || montant <= 0) {
    showToast('⚠️ Veuillez saisir un montant supérieur à 0 FCFA');
    return;
  }

  const radioMoyen = document.querySelector('input[name="rechargeMoyen"]:checked');
  const moyenPaiement = radioMoyen ? radioMoyen.value : 'Wave';

  const btn = document.getElementById('btnEnvoyerDemandeCredit');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Envoi en cours...';
  }

  try {
    const res = await fetch('/api/compte-achat/demande', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-role': currentUser.toLowerCase()
      },
      body: JSON.stringify({
        montant,
        moyenPaiement,
        demandePar: currentUser
      })
    });

    const data = await res.json();
    if (data.succes) {
      declencherRetourHaptiqueEtSonore('solde');
      fermerModalRechargeCompte();
      showToast(`✓ Demande de crédit de ${formatFCFA(montant)} transmise à Khady !`);
      await chargerCompteAchat();
    } else {
      showToast('❌ ' + (data.message || 'Erreur lors de la demande'));
    }
  } catch (err) {
    showToast('❌ Erreur de communication avec le serveur');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '🚀 Envoyer la demande à Khady';
    }
  }
}

// Modale Validation des demandes de crédit (Khady)
function ouvrirModalValidationCreditKhady() {
  declencherRetourHaptiqueEtSonore('tap');
  afficherDemandesCreditKhady();
  const overlay = document.getElementById('khadyCreditModalOverlay');
  if (overlay) {
    overlay.style.display = 'flex';
    overlay.classList.add('active');
  }
}

function fermerModalValidationCreditKhady() {
  const overlay = document.getElementById('khadyCreditModalOverlay');
  if (overlay) {
    overlay.style.display = 'none';
    overlay.classList.remove('active');
  }
}

function afficherDemandesCreditKhady() {
  const container = document.getElementById('listeDemandesCreditKhadyContainer');
  if (!container) return;

  const enAttente = (compteAchatActuel.demandes || []).filter(d => d.statut === 'en_attente');

  if (enAttente.length === 0) {
    container.innerHTML = `
      <div style="text-align:center; padding:24px 12px; color:#64748b; background:#f8fafc; border-radius:12px; border:1px dashed #cbd5e1;">
        <span style="font-size:32px; display:block; margin-bottom:8px;">✓</span>
        <div style="font-size:13px; font-weight:800; color:#334155;">Aucune demande de crédit en attente</div>
        <div style="font-size:11px; margin-top:4px;">Toutes les demandes ont été traitées.</div>
      </div>
    `;
    return;
  }

  container.innerHTML = enAttente.map(d => {
    const dateStr = d.dateDemande ? new Date(d.dateDemande).toLocaleString('fr-FR', {
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
    }) : '';
    const iconMoyen = d.moyenPaiement === 'Wave' ? '🌊' : '💵';

    return `
      <div style="background:#ffffff; border:1.5px solid #e2e8f0; border-radius:14px; padding:14px; box-shadow:0 2px 6px rgba(0,0,0,0.03);">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:10px;">
          <div>
            <div style="font-size:11px; font-weight:700; color:#64748b;">Demandé par <strong>${escapeHtml(d.demandePar || 'Salma')}</strong> • ${dateStr}</div>
            <div style="font-size:19px; font-weight:900; color:#0f172a; margin-top:2px;">
              ${formatFCFA(d.montant)}
            </div>
          </div>
          <span style="background:#f1f5f9; color:#334155; font-size:11px; font-weight:800; padding:3px 8px; border-radius:6px;">
            ${iconMoyen} ${d.moyenPaiement || 'Wave'}
          </span>
        </div>
        <div style="display:flex; gap:8px;">
          <button type="button" class="btn-confirm-next" style="flex:1; justify-content:center; padding:10px; font-size:12px; background:#16a34a; border-color:#15803d;" onclick="validerDemandeCreditKhady('${d.id}')">
            ✓ Valider le crédit
          </button>
          <button type="button" class="btn-confirm-cancel" style="padding:10px 14px; font-size:12px; color:#dc2626; border-color:#fecaca;" onclick="refuserDemandeCreditKhady('${d.id}')">
            ✕ Refuser
          </button>
        </div>
      </div>
    `;
  }).join('');
}

async function validerDemandeCreditKhady(demandeId) {
  declencherRetourHaptiqueEtSonore('tap');
  try {
    const res = await fetch('/api/compte-achat/valider', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-role': currentUser.toLowerCase()
      },
      body: JSON.stringify({
        demandeId,
        valideePar: currentUser
      })
    });

    const data = await res.json();
    if (data.succes) {
      declencherRetourHaptiqueEtSonore('solde');
      showToast(`✓ Crédit de ${formatFCFA(data.montantCredite)} validé avec succès !`);
      await chargerCompteAchat();
      afficherDemandesCreditKhady();
      const restantes = (compteAchatActuel.demandes || []).filter(d => d.statut === 'en_attente');
      if (restantes.length === 0) {
        fermerModalValidationCreditKhady();
      }
    } else {
      showToast('❌ ' + (data.message || 'Impossible de valider'));
    }
  } catch (err) {
    showToast('❌ Erreur réseau lors de la validation');
  }
}

async function refuserDemandeCreditKhady(demandeId) {
  declencherRetourHaptiqueEtSonore('tap');
  try {
    const res = await fetch('/api/compte-achat/refuser', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-role': currentUser.toLowerCase()
      },
      body: JSON.stringify({
        demandeId,
        valideePar: currentUser
      })
    });

    const data = await res.json();
    if (data.succes) {
      showToast('Demande refusée');
      await chargerCompteAchat();
      afficherDemandesCreditKhady();
    } else {
      showToast('❌ ' + (data.message || 'Impossible de refuser'));
    }
  } catch (err) {
    showToast('❌ Erreur réseau');
  }
}

// Modal Critique Solde 0 FCFA
function ouvrirModalCompteEpuiseCritical(customMessage) {
  declencherRetourHaptiqueEtSonore('notification');
  const overlay = document.getElementById('compteEpuiseCriticalModalOverlay');
  const msgEl = document.getElementById('compteEpuiseCriticalMessage');
  if (msgEl && customMessage) {
    msgEl.innerHTML = customMessage;
  }
  if (overlay) {
    overlay.style.display = 'flex';
    overlay.classList.add('active');
  }
}

function fermerModalCompteEpuiseCritical() {
  const overlay = document.getElementById('compteEpuiseCriticalModalOverlay');
  if (overlay) {
    overlay.style.display = 'none';
    overlay.classList.remove('active');
  }
}

function actionApresPopupEpuise() {
  fermerModalCompteEpuiseCritical();
  if (currentUser === 'Salma') {
    ouvrirModalRechargeCompte();
  } else {
    ouvrirModalValidationCreditKhady();
  }
}
