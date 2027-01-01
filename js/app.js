/**
 * js/app.js
 * =========================================================
 * Modul Utama NiagaTrack SaaS (Sentuhan Jelira Edition)
 * Menggabungkan baki 8 modul operasi:
 * 1. Dashboard Utama (KPI & Chart.js)
 * 2. Jualan & Sesi (Auto-Tolak Stok, Add-on, Diskaun, Outcall, Tips)
 * 3. CRM & Alert Klien (3 Peringkat + PDPA 2010)
 * 4. E-Borang Consent (SHA-256 + HTML5 Signature Pad + PDF)
 * 5. Treatment Formulas (COGS, Margin & Kapasiti Stok)
 * 6. Inventori & Ramalan Order (Weighted Average Cost / WAC)
 * 7. Perbelanjaan Perniagaan
 * 8. Laporan LHDN (Borang B, CSV, JSON Backup & Snapshot)
 *
 * Meng-import modul ES: firebase.js, auth.js, marketing.js
 * =========================================================
 */

import {
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  collection,
  getDocs
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js';

import {
  STATIC_WORKSPACE_ID,
  fbConfigStore,
  auth,
  db,
  fbAppId,
  parseFirebaseConfigInput,
  loadFirebaseConfigStore,
  saveFirebaseConfigStore,
  initFirebaseCore,
  resetFirebaseInstances
} from './firebase.js';

import {
  isClientOnlyMode,
  fbUser,
  configureAuthCallbacks,
  getConsentTokenFromUrl,
  detectClientOnlyMode,
  setClientOnlyMode,
  computeSha256Short,
  exportEncryptedBackup,
  importEncryptedBackup,
  updateSecurityStatusUI,
  initSecurityLock,
  openSecurityModal,
  closeSecurityModal,
  lockAdminNow,
  disableAdminLock,
  generateStaticPinHash,
  copyStaticPinHash,
  stopAuthStateListener,
  initAuthStateListener,
  getEnrolledMfaFactors,
  openAdminAuthOrSecurity,
  resetAdminAuthModalStep,
  openAdminAuthModal,
  closeAdminAuthModal,
  adminSignOut,
  openTotpEnrollModal,
  closeTotpEnrollModal,
  sendAdminEmailVerification,
  refreshTotpEnrollEligibility,
  copyTotpSecretKey,
  confirmUnenrollMfa,
  bindAuthEventListeners
} from './auth.js';

import { initMarketingTab, normalizePhoneMY } from './marketing.js';

// =========================================================
// PEMALAR & STRUKTUR STATE GLOBAL
// =========================================================
const STORAGE_KEY = 'niagatrack_sentuhan_jelira_v2';
const SNAPSHOT_KEY = 'niagatrack_emergency_snapshot_v1';
const todayStr = new Date().toISOString().split('T')[0];
const CLIENT_SESSION_ID = 'sess_' + Math.random().toString(36).slice(2, 10);

const DEFAULT_CONSENT_TEMPLATE = {
  id: 'default_template',
  name: 'Borang Persetujuan Rawatan',
  version: 1,
  intro: 'Sila lengkapkan borang ini sebelum rawatan anda. Maklumat ini membantu kami memberi rawatan yang selamat untuk anda. / Please complete this form before your treatment. This helps us keep your treatment safe.',
  questions: [
    'Adakah anda sedang hamil? / Are you pregnant?',
    'Tekanan darah tinggi? / High blood pressure?',
    'Masalah jantung? / Heart condition?',
    'Diabetes / kencing manis?',
    'Alahan kepada produk atau ubat? / Allergies to products or medication?',
    'Pembedahan atau kecederaan baru-baru ini? / Recent surgery or injury?',
    'Sedang mengambil sebarang ubat? / Currently taking any medication?',
    'Masalah kulit (eczema, luka terbuka, ruam)? / Skin conditions (eczema, open wounds, rashes)?'
  ],
  risks: 'Saya faham rawatan ini mungkin melibatkan tekanan, minyak atau produk, haba, dan pergerakan badan, dan terdapat kemungkinan risiko seperti lebam ringan, ketidakselesaan otot, atau tindak balas kulit. Saya telah memaklumkan keadaan kesihatan saya dengan jujur. Saya faham rawatan ini bukan pengganti nasihat atau rawatan perubatan profesional. / I understand this treatment may involve pressure, oils or products, heat, and body movement, with possible risks such as mild bruising, muscle discomfort, or skin reaction. I have honestly disclosed my health conditions. I understand this treatment is not a substitute for professional medical advice or care.',
  acknowledgements: [
    'Saya telah membaca dan memahami penerangan rawatan dan risikonya. / I have read and understood the treatment description and its risks.',
    'Maklumat kesihatan yang saya berikan adalah benar. / The health information I provided is true and accurate.',
    'Saya bersetuju untuk menerima rawatan ini. / I consent to receive this treatment.',
    'Saya bersetuju maklumat saya disimpan untuk rekod rawatan (PDPA 2010). / I consent to my information being stored for treatment records (PDPA 2010).'
  ]
};

let state = {
  clients: [],
  sales: [],
  expenses: [],
  inventory: [],
  stockLogs: [],
  formulas: [],
  consentRecords: [],
  consentTemplate: JSON.parse(JSON.stringify(DEFAULT_CONSENT_TEMPLATE)),
  consentSettings: { customDomain: '', webhookUrl: '' }
};

// Status Firestore Listeners & UI
let fbUnsubCore = null;
let fbUnsubConsents = null;
let fbSyncTimer = null;
let fbIsApplyingRemote = false;

let currentCrmFilter = 'ALL';
let cashflowChartInst = null;
let serviceTypeChartInst = null;
let lastGeneratedConsentMsg = '';
let lastAppliedOutcallFee = 0;
let lastAppliedEditOutcallFee = 0;
let lastAppliedAddonsTotal = 0;
let lastAppliedEditAddonsTotal = 0;
let lastAppliedDiscountAmt = 0;
let lastAppliedEditDiscountAmt = 0;
let lastAppliedTips = 0;
let lastAppliedEditTips = 0;

// Signature Pad State
let sigCanvas = null;
let sigCtx = null;
let isDrawing = false;
let hasSigned = false;
let pendingConfirmAction = null;

// =========================================================
// UTILITI ASAS, TOAST & CONFIRM MODAL
// =========================================================
function formatRM(val) {
  return `RM ${Number(val || 0).toFixed(2)}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

function daysBetween(dateStrA, dateStrB) {
  const a = new Date(dateStrA);
  const b = new Date(dateStrB);
  if (isNaN(a.getTime()) || isNaN(b.getTime())) return 0;
  return Math.max(0, Math.floor((b - a) / 86400000));
}

function formatConsentTimestamp(d) {
  const pad = (n) => String(n).padStart(2, '0');
  const dd = pad(d.getDate());
  const mm = pad(d.getMonth() + 1);
  const yyyy = d.getFullYear();
  let hh = d.getHours();
  const ampm = hh >= 12 ? 'pm' : 'am';
  hh = hh % 12 || 12;
  return `${dd}/${mm}/${yyyy}, ${hh}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${ampm}`;
}

function formatReadableDateTime(isoStr) {
  if (!isoStr) return '-';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return isoStr;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
}

function showToast(message, type = 'success') {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const colors = {
    success: 'bg-espresso text-linen border-terracotta/50',
    error: 'bg-clay text-alabaster border-clay',
    warning: 'bg-amberSpa text-alabaster border-amberSpa'
  };
  const el = document.createElement('div');
  el.className = `pointer-events-auto px-4 py-3 rounded-2xl shadow-lg border text-xs font-semibold flex items-center justify-between gap-3 transition-all duration-300 ${colors[type] || colors.success}`;
  el.innerHTML = `<span>${escapeHtml(message)}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    setTimeout(() => el.remove(), 300);
  }, 3200);
}

function copyTextToClipboard(text) {
  try {
    const ta = document.createElement('textarea');
    ta.value = String(text || '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast('Teks berjaya disalin ke papan keratan!');
  } catch (_err) {
    showToast('Gagal menyalin teks.', 'error');
  }
}

function openConfirmModal(title, message, onConfirm) {
  document.getElementById('confirmTitle').textContent = title || 'Sahkan Tindakan';
  document.getElementById('confirmMessage').textContent = message || '';
  pendingConfirmAction = typeof onConfirm === 'function' ? onConfirm : null;
  const btn = document.getElementById('confirmActionBtn');
  btn.onclick = () => {
    const fn = pendingConfirmAction;
    closeConfirmModal();
    if (fn) fn();
  };
  const modal = document.getElementById('confirmModal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  refreshIcons();
}

function closeConfirmModal() {
  pendingConfirmAction = null;
  const modal = document.getElementById('confirmModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

// =========================================================
// SNAPSHOT KECEMASAN & STORAN TEMPATAN
// =========================================================
function isStateEmpty(st) {
  if (!st || typeof st !== 'object') return true;
  return !(
    (st.sales && st.sales.length) ||
    (st.expenses && st.expenses.length) ||
    (st.inventory && st.inventory.length) ||
    (st.formulas && st.formulas.length) ||
    (st.clients && st.clients.length) ||
    (st.consentRecords && st.consentRecords.length)
  );
}

function saveEmergencySnapshot(st) {
  if (isStateEmpty(st)) return;
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ savedAt: new Date().toISOString(), data: st }));
    updateSnapshotUI();
  } catch (_err) {}
}

function getEmergencySnapshot() {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.data ? parsed : null;
  } catch (_err) {
    return null;
  }
}

function updateSnapshotUI() {
  const infoEl = document.getElementById('ssSnapshotInfo');
  if (!infoEl) return;
  const snap = getEmergencySnapshot();
  if (snap && snap.savedAt) {
    const sCount = (snap.data.sales || []).length;
    const cCount = (snap.data.clients || []).length;
    infoEl.textContent = `${formatReadableDateTime(snap.savedAt)} (${sCount} jualan, ${cCount} klien)`;
  } else {
    infoEl.textContent = 'Belum ada snapshot';
  }
}

function restoreEmergencySnapshot() {
  const snap = getEmergencySnapshot();
  if (!snap || !snap.data) {
    return showToast('Tiada snapshot kecemasan ditemui dalam pelayar ini.', 'warning');
  }
  openConfirmModal(
    'Pulihkan Snapshot Kecemasan?',
    `Pulihkan salinan terakhir pada ${formatReadableDateTime(snap.savedAt)}? Data semasa dalam pelayar akan digantikan.`,
    () => {
      state = { ...state, ...snap.data };
      normalizeLoadedState();
      saveState(true);
      renderAll();
      closeCloudSyncModal();
      showToast('Snapshot kecemasan berjaya dipulihkan!');
    }
  );
}

function normalizeLoadedState() {
  if (!Array.isArray(state.clients)) state.clients = [];
  if (!Array.isArray(state.sales)) state.sales = [];
  if (!Array.isArray(state.expenses)) state.expenses = [];
  if (!Array.isArray(state.inventory)) state.inventory = [];
  if (!Array.isArray(state.stockLogs)) state.stockLogs = [];
  if (!Array.isArray(state.formulas)) state.formulas = [];
  if (!Array.isArray(state.consentRecords)) state.consentRecords = [];
  if (!state.consentTemplate) state.consentTemplate = JSON.parse(JSON.stringify(DEFAULT_CONSENT_TEMPLATE));
  if (!state.consentSettings) state.consentSettings = { customDomain: '', webhookUrl: '' };

  state.sales = state.sales.map((s) => ({
    ...s,
    source: s.source || '',
    outcallFee: Number(s.outcallFee || 0),
    tips: Number(s.tips || 0),
    discountType: s.discountType || 'RM',
    discountValue: Number(s.discountValue || 0),
    discountAmount: Number(s.discountAmount || 0),
    addonIds: Array.isArray(s.addonIds) ? s.addonIds : [],
    addons: Array.isArray(s.addons) ? s.addons : [],
    deducted: Array.isArray(s.deducted) ? s.deducted : [],
    skipStockDeduct: Boolean(s.skipStockDeduct)
  }));

  state.formulas = state.formulas.map((f) => ({
    ...f,
    type: f.type || 'main',
    ingredients: Array.isArray(f.ingredients) ? f.ingredients : []
  }));
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) state = { ...state, ...JSON.parse(raw) };
  } catch (_err) {}
  normalizeLoadedState();
}

function saveState(skipCloudSync = false) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (!isStateEmpty(state) && !isClientOnlyMode) saveEmergencySnapshot(state);
  } catch (_err) {}
  if (!skipCloudSync && !isClientOnlyMode) scheduleCloudSync();
}

function confirmClearAllData() {
  openConfirmModal(
    'Reset Semua Data?',
    'Semua rekod jualan, perbelanjaan, inventori, formula, CRM, dan E-Consent dalam pelayar ini akan dipadam. Salinan Snapshot Kecemasan akan disimpan dan data awan Firebase TIDAK akan ditimpa secara automatik.',
    () => {
      saveEmergencySnapshot(state);
      state = {
        clients: [],
        sales: [],
        expenses: [],
        inventory: [],
        stockLogs: [],
        formulas: [],
        consentRecords: [],
        consentTemplate: JSON.parse(JSON.stringify(DEFAULT_CONSENT_TEMPLATE)),
        consentSettings: { customDomain: '', webhookUrl: '' }
      };
      saveState(true);
      renderAll();
      showToast('Semua data pelayar direset. Snapshot kecemasan disimpan.');
    }
  );
}

// =========================================================
// FIREBASE FIRESTORE REAL-TIME CLOUD SYNC
// =========================================================
function updateCloudStatusUI(syncState = 'idle') {
  const sDot = document.getElementById('sidebarCloudDot');
  const sLabel = document.getElementById('sidebarCloudLabel');
  const hDot = document.getElementById('headerCloudDot');
  const hText = document.getElementById('headerCloudText');
  const lastEl = document.getElementById('fbLastSyncText');
  const projEl = document.getElementById('fbProjectUserText');
  const loginBtn = document.getElementById('fbOpenLoginBtn');
  const enrollBtn = document.getElementById('fbEnrollMfaBtn');
  const signOutBtn = document.getElementById('fbSignOutBtn');

  const hasCfg = Boolean(fbConfigStore.firebaseConfig);
  const connected = Boolean(db && fbUser);
  const hasMfa = connected && getEnrolledMfaFactors().length > 0;

  if (projEl) {
    if (!hasCfg) projEl.textContent = '-';
    else if (connected) projEl.textContent = `${fbUser.email || fbUser.uid.slice(0, 8)} (${hasMfa ? 'MFA TOTP Aktif' : 'MFA Belum Daftar'})`;
    else projEl.textContent = 'Belum Log Masuk (Emel & MFA)';
  }

  if (loginBtn) loginBtn.classList.toggle('hidden', connected);
  if (enrollBtn) enrollBtn.classList.toggle('hidden', !connected || hasMfa);
  if (signOutBtn) signOutBtn.classList.toggle('hidden', !connected);

  if (!hasCfg) {
    if (sDot) sDot.className = 'w-2 h-2 rounded-full bg-espresso-muted';
    if (sLabel) sLabel.textContent = 'Cloud Sync: Belum Sambung';
    if (hDot) hDot.className = 'w-2 h-2 rounded-full bg-espresso-muted';
    if (hText) hText.textContent = 'Firebase Cloud Sync';
    if (lastEl) lastEl.textContent = 'Belum disambungkan';
    return;
  }

  if (syncState === 'syncing') {
    if (sDot) sDot.className = 'w-2 h-2 rounded-full bg-amberSpa animate-pulse';
    if (sLabel) sLabel.textContent = 'Cloud Sync: Menyelaras...';
    if (hDot) hDot.className = 'w-2 h-2 rounded-full bg-amberSpa animate-pulse';
    if (hText) hText.textContent = 'Menyelaras...';
    if (lastEl) lastEl.textContent = 'Menyelaras dengan Firestore...';
  } else if (syncState === 'error') {
    if (sDot) sDot.className = 'w-2 h-2 rounded-full bg-clay';
    if (sLabel) sLabel.textContent = 'Cloud Sync: Ralat Sambungan';
    if (hDot) hDot.className = 'w-2 h-2 rounded-full bg-clay';
    if (hText) hText.textContent = 'Ralat Cloud Sync';
    if (lastEl) lastEl.textContent = 'Gagal berhubung (semak Config & Rules)';
  } else if (connected) {
    if (sDot) sDot.className = 'w-2 h-2 rounded-full bg-sage';
    if (sLabel) sLabel.textContent = hasMfa ? 'Cloud Sync: Aktif (MFA)' : 'Cloud Sync: Aktif';
    if (hDot) hDot.className = 'w-2 h-2 rounded-full bg-sage';
    if (hText) hText.textContent = 'Cloud Aktif';
    if (lastEl) lastEl.textContent = fbConfigStore.lastSynced ? `Diselaras: ${fbConfigStore.lastSynced}` : 'Disambung (Real-Time)';
  } else {
    if (sDot) sDot.className = 'w-2 h-2 rounded-full bg-amberSpa';
    if (sLabel) sLabel.textContent = 'Cloud Sync: Perlu Log Masuk';
    if (hDot) hDot.className = 'w-2 h-2 rounded-full bg-amberSpa';
    if (hText) hText.textContent = 'Perlu Log Masuk';
    if (lastEl) lastEl.textContent = 'Menunggu log masuk Admin (Emel + MFA)';
  }
}

function stopFirestoreListeners() {
  if (typeof fbUnsubCore === 'function') { fbUnsubCore(); fbUnsubCore = null; }
  if (typeof fbUnsubConsents === 'function') { fbUnsubConsents(); fbUnsubConsents = null; }
}

function attachFirestoreListeners() {
  if (!db || !fbUser || isClientOnlyMode) return;
  stopFirestoreListeners();

  const coreDocRef = doc(db, 'artifacts', fbAppId, 'public', 'data', 'niagatrack_modules', 'core');
  fbUnsubCore = onSnapshot(
    coreDocRef,
    (snap) => {
      if (!snap.exists()) return;
      const remote = snap.data();
      if (!remote || remote.updatedBySession === CLIENT_SESSION_ID) return;

      fbIsApplyingRemote = true;
      try {
        state = {
          ...state,
          clients: remote.clients || [],
          sales: remote.sales || [],
          expenses: remote.expenses || [],
          inventory: remote.inventory || [],
          stockLogs: remote.stockLogs || [],
          formulas: remote.formulas || [],
          consentTemplate: remote.consentTemplate || state.consentTemplate,
          consentSettings: remote.consentSettings || state.consentSettings
        };
        normalizeLoadedState();
        saveState(true);
        fbConfigStore.lastSynced = new Date().toLocaleTimeString('ms-MY', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        saveFirebaseConfigStore();
        updateCloudStatusUI('idle');
        renderAll();
      } finally {
        fbIsApplyingRemote = false;
      }
    },
    (err) => {
      console.error('[Firestore] Core listener error:', err);
      updateCloudStatusUI('error');
    }
  );

  const consentsColRef = collection(db, 'artifacts', fbAppId, 'public', 'data', 'consent_records');
  fbUnsubConsents = onSnapshot(
    consentsColRef,
    (snap) => {
      const remoteConsents = [];
      snap.forEach((d) => {
        const item = d.data();
        if (item && item.token) remoteConsents.push(item);
      });
      remoteConsents.sort((a, b) => String(b.signedAt || b.createdAt || '').localeCompare(String(a.signedAt || a.createdAt || '')));

      fbIsApplyingRemote = true;
      try {
        if (remoteConsents.length || !state.consentRecords.length) {
          state.consentRecords = remoteConsents;
          saveState(true);
          renderConsent();
          renderCRM();
        }
      } finally {
        fbIsApplyingRemote = false;
      }
    },
    (err) => {
      console.error('[Firestore] Consents listener error:', err);
      updateCloudStatusUI('error');
    }
  );
}

async function initFirebaseCloud(showSuccessToast = false) {
  loadFirebaseConfigStore();
  updateSnapshotUI();
  const cfg = fbConfigStore.firebaseConfig;
  if (!cfg || !cfg.apiKey || !cfg.projectId) {
    updateCloudStatusUI('idle');
    return false;
  }

  try {
    stopFirestoreListeners();
    stopAuthStateListener();
    updateCloudStatusUI('syncing');

    await initFirebaseCore(cfg, fbConfigStore.workspaceId || STATIC_WORKSPACE_ID);
    await initAuthStateListener();

    if (showSuccessToast) {
      showToast(
        fbUser
          ? 'Berjaya disambungkan ke Firebase Firestore (Admin Disahkan)!'
          : 'Konfigurasi Firebase disimpan! Sila log masuk dengan Emel & Kata Laluan Admin.'
      );
    }
    return true;
  } catch (err) {
    console.error('[App] Firebase init error:', err);
    updateCloudStatusUI('error');
    if (showSuccessToast) showToast('Gagal memulakan Firebase. Semak firebaseConfig anda.', 'error');
    return false;
  }
}

function scheduleCloudSync() {
  if (fbIsApplyingRemote || isClientOnlyMode) return;
  if (!db || !fbUser || !fbConfigStore.autoSync) return;
  if (isStateEmpty(state)) return;
  clearTimeout(fbSyncTimer);
  fbSyncTimer = setTimeout(() => pushStateToFirestore(false), 650);
}

async function pushStateToFirestore(notifyUser = false) {
  if (!db || !fbUser) {
    if (notifyUser) showToast('Firebase belum disambungkan.', 'warning');
    return;
  }
  if (isStateEmpty(state)) {
    if (!notifyUser) return;
    openConfirmModal(
      'Amaran: Data Pelayar Kosong!',
      'Anda cuba menghantar data KOSONG ke Firebase Firestore. Ini akan memadam rekod awan anda. Teruskan?',
      () => executeFirestorePush(true)
    );
    return;
  }
  await executeFirestorePush(notifyUser);
}

async function executeFirestorePush(notifyUser = false) {
  if (!db || !fbUser) return;
  updateCloudStatusUI('syncing');
  try {
    const coreDocRef = doc(db, 'artifacts', fbAppId, 'public', 'data', 'niagatrack_modules', 'core');
    await setDoc(coreDocRef, {
      clients: state.clients,
      sales: state.sales,
      expenses: state.expenses,
      inventory: state.inventory,
      stockLogs: state.stockLogs,
      formulas: state.formulas,
      consentTemplate: state.consentTemplate,
      consentSettings: state.consentSettings,
      updatedAt: new Date().toISOString(),
      updatedBySession: CLIENT_SESSION_ID
    });

    for (const rec of state.consentRecords || []) {
      if (rec && rec.token) {
        const cRef = doc(db, 'artifacts', fbAppId, 'public', 'data', 'consent_records', rec.token);
        await setDoc(cRef, rec);
      }
    }

    fbConfigStore.lastSynced = new Date().toLocaleTimeString('ms-MY', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    saveFirebaseConfigStore();
    updateCloudStatusUI('idle');
    if (notifyUser) showToast('Semua data berjaya diselaras ke Firebase Firestore!');
  } catch (err) {
    console.error('[Firestore] Push error:', err);
    updateCloudStatusUI('error');
    if (notifyUser) showToast('Gagal menghantar data ke Firestore. Semak Firestore Rules.', 'error');
  }
}

async function pullStateFromFirestore(notifyUser = false) {
  if (!db || !fbUser) {
    const ok = await initFirebaseCloud(false);
    if (!ok || !db || !fbUser) {
      if (notifyUser) showToast('Sila log masuk Admin & sambungkan Firebase dahulu.', 'warning');
      return;
    }
  }
  updateCloudStatusUI('syncing');
  try {
    const coreDocRef = doc(db, 'artifacts', fbAppId, 'public', 'data', 'niagatrack_modules', 'core');
    const consentsColRef = collection(db, 'artifacts', fbAppId, 'public', 'data', 'consent_records');
    const [coreSnap, consentSnap] = await Promise.all([getDoc(coreDocRef), getDocs(consentsColRef)]);

    const hasCore = coreSnap.exists();
    const remoteConsents = [];
    consentSnap.forEach((d) => { if (d.data()?.token) remoteConsents.push(d.data()); });
    remoteConsents.sort((a, b) => String(b.signedAt || b.createdAt || '').localeCompare(String(a.signedAt || a.createdAt || '')));

    if (!hasCore && !remoteConsents.length) {
      updateCloudStatusUI('idle');
      if (notifyUser) showToast('Firestore masih kosong. Klik "Simpan & Sambung" untuk memuat naik data semasa.', 'warning');
      return;
    }

    saveEmergencySnapshot(state);
    if (hasCore) {
      const remote = coreSnap.data();
      state = {
        ...state,
        clients: remote.clients || [],
        sales: remote.sales || [],
        expenses: remote.expenses || [],
        inventory: remote.inventory || [],
        stockLogs: remote.stockLogs || [],
        formulas: remote.formulas || [],
        consentTemplate: remote.consentTemplate || state.consentTemplate,
        consentSettings: remote.consentSettings || state.consentSettings
      };
    }
    if (remoteConsents.length) state.consentRecords = remoteConsents;

    normalizeLoadedState();
    saveState(true);
    fbConfigStore.lastSynced = new Date().toLocaleTimeString('ms-MY', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    saveFirebaseConfigStore();
    updateCloudStatusUI('idle');
    renderAll();
    closeCloudSyncModal();
    if (notifyUser) showToast('Data berjaya ditarik daripada Firebase Firestore!');
  } catch (err) {
    console.error('[Firestore] Pull error:', err);
    updateCloudStatusUI('error');
    if (notifyUser) showToast('Gagal menarik data daripada Firestore.', 'error');
  }
}

async function saveConsentRecordToFirestore(rec) {
  if (!db || !rec || !rec.token) return false;
  try {
    const cRef = doc(db, 'artifacts', fbAppId, 'public', 'data', 'consent_records', rec.token);
    await setDoc(cRef, rec);
    return true;
  } catch (err) {
    console.error('[Firestore] Save consent failed:', err);
    return false;
  }
}

async function fetchConsentRecordFromFirestore(token) {
  if (!db || !token) return null;
  try {
    const cRef = doc(db, 'artifacts', fbAppId, 'public', 'data', 'consent_records', token);
    const snap = await getDoc(cRef);
    return snap.exists() ? snap.data() : null;
  } catch (err) {
    console.error('[Firestore] Fetch consent failed:', err);
    return null;
  }
}

function openCloudSyncModal() {
  document.getElementById('fbConfigInput').value = fbConfigStore.firebaseConfig
    ? JSON.stringify(fbConfigStore.firebaseConfig, null, 2)
    : '';
  document.getElementById('fbWorkspaceInput').value = fbConfigStore.workspaceId || STATIC_WORKSPACE_ID;
  document.getElementById('fbAutoSyncCheck').checked = fbConfigStore.autoSync !== false;
  updateCloudStatusUI('idle');
  updateSnapshotUI();
  const modal = document.getElementById('cloudSyncModal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  refreshIcons();
}

function closeCloudSyncModal() {
  const modal = document.getElementById('cloudSyncModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

async function disconnectFirebaseCloud() {
  stopFirestoreListeners();
  stopAuthStateListener();
  if (auth && fbUser) {
    await adminSignOut();
  }
  await resetFirebaseInstances();
  document.getElementById('fbConfigInput').value = '';
  updateCloudStatusUI('idle');
  updateSecurityStatusUI();
  showToast('Sambungan Firebase Firestore diputuskan.');
}

// =========================================================
// NAVIGASI & SUSUN ATUR
// =========================================================
const TAB_TITLES = {
  dashboard: 'Dashboard Utama',
  sales: 'Jualan & Sesi',
  crm: 'CRM & Alert Klien',
  marketing: 'Pemasaran, WhatsApp & ROI Iklan',
  consent: 'E-Borang Persetujuan Rawatan',
  formulas: 'Treatment Formulas',
  inventory: 'Inventori & Ramalan Order',
  expenses: 'Perbelanjaan Perniagaan',
  lhdn: 'Laporan LHDN (Borang B)'
};

function toggleSidebar() {
  document.getElementById('sidebar')?.classList.toggle('-translate-x-full');
  document.getElementById('sidebarOverlay')?.classList.toggle('hidden');
}

function switchTab(tab) {
  document.querySelectorAll('main > section').forEach((s) => s.classList.add('hidden'));
  document.getElementById(`view-${tab}`)?.classList.remove('hidden');

  document.querySelectorAll('.nav-item').forEach((btn) => btn.classList.remove('active'));
  document.getElementById(`nav-${tab}`)?.classList.add('active');

  const titleEl = document.getElementById('pageTitle');
  if (titleEl) titleEl.textContent = TAB_TITLES[tab] || 'NiagaTrack SaaS';

  const sb = document.getElementById('sidebar');
  const ov = document.getElementById('sidebarOverlay');
  if (window.innerWidth < 1024 && sb && !sb.classList.contains('-translate-x-full')) {
    sb.classList.add('-translate-x-full');
    ov?.classList.add('hidden');
  }

  if (tab === 'dashboard') renderDashboard();
  else if (tab === 'sales') renderSales();
  else if (tab === 'expenses') renderExpenses();
  else if (tab === 'inventory') renderInventory();
  else if (tab === 'formulas') renderFormulas();
  else if (tab === 'crm') renderCRM();
  else if (tab === 'lhdn') renderLHDN();
  else if (tab === 'consent') renderConsent();
  else if (tab === 'marketing') {
    initMarketingTab({
      containerId: 'view-marketing',
      showToast,
      openConfirmModal,
      copyTextToClipboard,
      getLocalState: () => state
    });
  }

  refreshIcons();
}

// =========================================================
// PEMBANTU DIREKTORI KLIEN (CRM SYNC)
// =========================================================
function findClientByName(name) {
  const key = String(name || '').trim().toLowerCase();
  if (!key) return null;
  return state.clients.find((c) => String(c.name || '').trim().toLowerCase() === key) || null;
}

function syncClientFromRecord(name, phone, email, pdpaConsent = false) {
  const cleanName = String(name || '').trim();
  if (!cleanName || cleanName.startsWith('Pelanggan Dipadam')) return;
  const cleanPhone = normalizePhoneMY(phone || '');
  const cleanEmail = String(email || '').trim();

  const existing = findClientByName(cleanName);
  if (existing) {
    if (cleanPhone && !existing.phone) existing.phone = cleanPhone;
    if (cleanEmail && !existing.email) existing.email = cleanEmail;
    if (pdpaConsent) existing.pdpaConsent = true;
  } else {
    state.clients.push({
      id: 'cli_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      name: cleanName,
      phone: cleanPhone,
      email: cleanEmail,
      address: '',
      notes: '',
      pdpaConsent: Boolean(pdpaConsent),
      marketingConsent: true,
      createdAt: new Date().toISOString()
    });
  }
}

function refreshCustomerDatalist() {
  const dl = document.getElementById('customerDatalist');
  if (!dl) return;
  const names = new Set();
  state.clients.forEach((c) => { if (c.name) names.add(c.name); });
  state.sales.forEach((s) => { if (s.customer && !s.customer.startsWith('Pelanggan Dipadam')) names.add(s.customer); });
  dl.innerHTML = Array.from(names).sort().map((n) => `<option value="${escapeHtml(n)}"></option>`).join('');
}

function autoFillSalePhone() {
  const name = document.getElementById('sCustomer')?.value?.trim() || '';
  const c = findClientByName(name);
  if (c) {
    if (c.phone && !document.getElementById('sPhone').value) document.getElementById('sPhone').value = c.phone;
    if (c.email && !document.getElementById('sEmail').value) document.getElementById('sEmail').value = c.email;
  }
}

function autoFillConsentPhone() {
  const name = document.getElementById('gcName')?.value?.trim() || '';
  const c = findClientByName(name);
  if (c && c.phone && !document.getElementById('gcPhone').value) {
    document.getElementById('gcPhone').value = c.phone;
  }
}

// =========================================================
// PEMBANTU DISKAUN & ADD-ON
// =========================================================
function computeDiscountAmount(subtotal, type, value) {
  const sub = Math.max(0, Number(subtotal || 0));
  const val = Math.max(0, Number(value || 0));
  if (val <= 0 || sub <= 0) return 0;
  return type === 'PCT' ? Math.min(sub, (sub * Math.min(100, val)) / 100) : Math.min(sub, val);
}

function updateDiscountPreviewEl(elId, discountAmt, discType, discVal) {
  const el = document.getElementById(elId);
  if (!el) return;
  if (discountAmt > 0) {
    el.textContent = `-${formatRM(discountAmt)}${discType === 'PCT' ? ` (${discVal}%)` : ''}`;
    el.classList.remove('hidden');
  } else {
    el.textContent = '';
    el.classList.add('hidden');
  }
}

function getSelectedAddonFormulas(chkClass) {
  const ids = Array.from(document.querySelectorAll(`.${chkClass}:checked`)).map((cb) => cb.value);
  return state.formulas.filter((f) => f.type === 'addon' && ids.includes(String(f.id)));
}

function renderAddonCheckboxes(containerId, chkClass, selectedIds = [], onChangeFnName = 'onSaleAddonChange') {
  const container = document.getElementById(containerId);
  if (!container) return;
  const addons = state.formulas.filter((f) => f.type === 'addon');
  if (!addons.length) {
    container.innerHTML = `<span class="text-xs text-espresso-muted">Tiada add-on dicipta lagi. Tambah di tab Treatment Formulas.</span>`;
    return;
  }
  const selectedSet = new Set((selectedIds || []).map(String));
  container.innerHTML = addons.map((a) => `
    <label class="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-sandBorder bg-alabaster hover:border-terracotta cursor-pointer text-xs transition select-none">
      <input type="checkbox" value="${escapeHtml(a.id)}" class="${chkClass} accent-terracotta w-3.5 h-3.5" ${selectedSet.has(String(a.id)) ? 'checked' : ''} onchange="${onChangeFnName}()" />
      <span class="font-semibold text-espresso">${escapeHtml(a.name)}</span>
      <span class="text-[11px] font-bold text-terracotta">+${formatRM(a.price)}</span>
    </label>
  `).join('');
}

function populateFormulaDropdowns() {
  const mainFormulas = state.formulas.filter((f) => (f.type || 'main') === 'main');
  const opts = `<option value="">-- Rawatan Tersuai (Tiada Auto-Tolak) --</option>` +
    mainFormulas.map((f) => `<option value="${escapeHtml(f.id)}">${escapeHtml(f.name)} (${formatRM(f.price)})</option>`).join('');

  ['sFormula', 'seFormula'].forEach((id) => {
    const sel = document.getElementById(id);
    if (sel) {
      const cur = sel.value;
      sel.innerHTML = opts;
      if (cur) sel.value = cur;
    }
  });
  renderAddonCheckboxes('sAddonsContainer', 'sAddonChk', [], 'onSaleAddonChange');
}

// =========================================================
// MODUL 1: DASHBOARD UTAMA
// =========================================================
function renderDashboard() {
  const totalSales = state.sales.reduce((sum, s) => sum + Number(s.amount || 0), 0);
  const totalExpenses = state.expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const netProfit = totalSales - totalExpenses;
  const margin = totalSales > 0 ? ((netProfit / totalSales) * 100).toFixed(1) : '0.0';

  const incallList = state.sales.filter((s) => s.sessionType === 'Incall');
  const hcList = state.sales.filter((s) => s.sessionType === 'House Call');

  document.getElementById('kpiSales').textContent = formatRM(totalSales);
  document.getElementById('kpiSalesSub').textContent = `${state.sales.length} transaksi direkodkan`;
  document.getElementById('kpiExpenses').textContent = formatRM(totalExpenses);
  document.getElementById('kpiExpensesSub').textContent = `${state.expenses.length} rekod perbelanjaan`;
  document.getElementById('kpiNetProfit').textContent = formatRM(netProfit);
  document.getElementById('kpiMarginSub').textContent = `Margin Untung: ${margin}%`;
  document.getElementById('kpiSessions').textContent = `${state.sales.length} Sesi`;
  document.getElementById('kpiSessionsSub').textContent = `Incall: ${incallList.length} • House Call: ${hcList.length}`;

  renderCashflowChart();
  renderServiceTypeChart(incallList, hcList);
  renderDashQuickAlerts();
}

function renderCashflowChart() {
  const ctx = document.getElementById('cashflowChart');
  if (!ctx || typeof window.Chart === 'undefined') return;

  const months = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('ms-MY', { month: 'short', year: '2-digit' });
    months.push({ ym, label });
  }

  const salesData = months.map((m) => state.sales.filter((s) => (s.date || '').startsWith(m.ym)).reduce((sum, s) => sum + Number(s.amount || 0), 0));
  const expData = months.map((m) => state.expenses.filter((e) => (e.date || '').startsWith(m.ym)).reduce((sum, e) => sum + Number(e.amount || 0), 0));

  if (cashflowChartInst) cashflowChartInst.destroy();
  cashflowChartInst = new window.Chart(ctx, {
    type: 'bar',
    data: {
      labels: months.map((m) => m.label),
      datasets: [
        { label: 'Jualan (RM)', data: salesData, backgroundColor: '#6B7B65', borderRadius: 8 },
        { label: 'Perbelanjaan (RM)', data: expData, backgroundColor: '#B86B4B', borderRadius: 8 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { color: '#3B2F2F', font: { size: 11 } } } },
      scales: {
        y: { beginAtZero: true, grid: { color: '#E6DDD3' }, ticks: { color: '#8C7A6B', font: { size: 11 } } },
        x: { grid: { display: false }, ticks: { color: '#5A4A4A', font: { size: 11 } } }
      }
    }
  });
}

function renderServiceTypeChart(incallList, hcList) {
  const ctx = document.getElementById('serviceTypeChart');
  if (!ctx || typeof window.Chart === 'undefined') return;
  const incallRM = incallList.reduce((sum, s) => sum + Number(s.amount || 0), 0);
  const hcRM = hcList.reduce((sum, s) => sum + Number(s.amount || 0), 0);

  if (serviceTypeChartInst) serviceTypeChartInst.destroy();
  serviceTypeChartInst = new window.Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: ['Incall', 'House Call'],
      datasets: [{ data: [incallList.length, hcList.length], backgroundColor: ['#3B2F2F', '#B86B4B'], borderWidth: 0 }]
    },
    options: { responsive: true, maintainAspectRatio: false, cutout: '66%', plugins: { legend: { display: false } } }
  });

  document.getElementById('serviceTypeLegend').innerHTML = `
    <div class="bg-linen p-2.5 rounded-xl border border-sandBorder">
      <div class="flex items-center gap-1.5 font-semibold text-espresso">
        <span class="w-2.5 h-2.5 rounded-full bg-espresso"></span> Incall (${incallList.length})
      </div>
      <div class="text-espresso-muted mt-0.5 font-bold">${formatRM(incallRM)}</div>
    </div>
    <div class="bg-linen p-2.5 rounded-xl border border-sandBorder">
      <div class="flex items-center gap-1.5 font-semibold text-espresso">
        <span class="w-2.5 h-2.5 rounded-full bg-terracotta"></span> House Call (${hcList.length})
      </div>
      <div class="text-espresso-muted mt-0.5 font-bold">${formatRM(hcRM)}</div>
    </div>
  `;
}

function renderDashQuickAlerts() {
  const profiles = buildCrmProfiles();
  const urgentClients = profiles.filter((p) => ['CRIT', 'M3', 'M2', 'M1'].includes(p.tier)).slice(0, 4);
  const crmEl = document.getElementById('dashCrmAlerts');
  crmEl.innerHTML = urgentClients.length
    ? urgentClients.map((p) => `
      <div class="flex items-center justify-between p-3 rounded-xl bg-linen border border-sandBorder">
        <div>
          <p class="font-semibold text-espresso text-xs">${escapeHtml(p.name)}</p>
          <p class="text-[11px] text-espresso-muted">Terakhir: ${p.lastDate} (${p.daysSince} hari lalu)</p>
        </div>
        <span class="px-2.5 py-1 rounded-full text-[10px] font-bold ${p.badgeCls}">${p.tierLabel}</span>
      </div>
    `).join('')
    : `<p class="text-xs text-espresso-muted py-4 text-center">Tiada alert susulan pelanggan buat masa ini.</p>`;

  const lowStock = state.inventory.map((item) => ({ item, fc: computeInventoryForecast(item) })).filter((x) => x.fc.status !== 'OK').slice(0, 4);
  const invEl = document.getElementById('dashStockAlerts');
  invEl.innerHTML = lowStock.length
    ? lowStock.map(({ item, fc }) => `
      <div class="flex items-center justify-between p-3 rounded-xl bg-linen border border-sandBorder">
        <div>
          <p class="font-semibold text-espresso text-xs">${escapeHtml(item.name)}</p>
          <p class="text-[11px] text-espresso-muted">Baki: ${Number(item.stock).toFixed(1)} ${escapeHtml(item.unit)} (Min: ${item.minStock})</p>
        </div>
        <span class="px-2.5 py-1 rounded-full text-[10px] font-bold ${fc.badgeCls}">${fc.label}</span>
      </div>
    `).join('')
    : `<p class="text-xs text-espresso-muted py-4 text-center">Semua stok inventori berada pada paras selamat.</p>`;
}

// =========================================================
// MODUL 2: JUALAN & SESI
// =========================================================
function onSessionTypeChange() {
  const type = document.getElementById('sSessionType').value;
  const wrap = document.getElementById('sOutcallFeeWrap');
  const feeInput = document.getElementById('sOutcallFee');
  if (type === 'House Call') wrap.classList.remove('hidden');
  else {
    wrap.classList.add('hidden');
    feeInput.value = '0.00';
  }
  recalcSaleAmount();
}

function onSaleFormulaChange() {
  recalcSaleAmount();
  updateSaleDeductionPreview();
}

function onSaleAddonChange() {
  recalcSaleAmount();
  updateSaleDeductionPreview();
}

function recalcSaleAmount() {
  const fId = document.getElementById('sFormula').value;
  const type = document.getElementById('sSessionType').value;
  const feeVal = type === 'House Call' ? (parseFloat(document.getElementById('sOutcallFee').value) || 0) : 0;
  const tipsVal = Math.max(0, parseFloat(document.getElementById('sTips').value) || 0);
  const addonsTotal = getSelectedAddonFormulas('sAddonChk').reduce((sum, a) => sum + Number(a.price || 0), 0);
  const discType = document.getElementById('sDiscountType').value || 'RM';
  const discVal = Math.max(0, parseFloat(document.getElementById('sDiscountValue').value) || 0);
  const amountInput = document.getElementById('sAmount');

  let discountAmt = 0;
  if (fId) {
    const formula = state.formulas.find((f) => String(f.id) === String(fId));
    if (formula) {
      const treatmentSubtotal = Number(formula.price || 0) + addonsTotal;
      discountAmt = computeDiscountAmount(treatmentSubtotal, discType, discVal);
      amountInput.value = (Math.max(0, treatmentSubtotal - discountAmt) + feeVal + tipsVal).toFixed(2);
    }
  } else {
    const currentAmt = parseFloat(amountInput.value) || 0;
    const impliedSubtotal = Math.max(0, currentAmt - lastAppliedOutcallFee - lastAppliedTips + lastAppliedDiscountAmt + (addonsTotal - lastAppliedAddonsTotal));
    discountAmt = computeDiscountAmount(impliedSubtotal, discType, discVal);
    const delta = (feeVal - lastAppliedOutcallFee) + (tipsVal - lastAppliedTips) + (addonsTotal - lastAppliedAddonsTotal) - (discountAmt - lastAppliedDiscountAmt);
    if (delta !== 0) {
      const nextAmt = Math.max(0, currentAmt + delta);
      amountInput.value = nextAmt > 0 ? nextAmt.toFixed(2) : '';
    }
  }

  updateDiscountPreviewEl('sDiscountPreview', discountAmt, discType, discVal);
  lastAppliedOutcallFee = feeVal;
  lastAppliedTips = tipsVal;
  lastAppliedAddonsTotal = addonsTotal;
  lastAppliedDiscountAmt = discountAmt;
}

function updateSaleDeductionPreview() {
  const box = document.getElementById('saleFormulaPreview');
  if (document.getElementById('sSkipStockDeduct')?.checked) {
    box.classList.add('hidden');
    return;
  }

  const fId = document.getElementById('sFormula').value;
  const mainFormula = state.formulas.find((f) => String(f.id) === String(fId));
  const selectedAddons = getSelectedAddonFormulas('sAddonChk');
  const allFormulas = [...(mainFormula ? [mainFormula] : []), ...selectedAddons];

  if (!allFormulas.length) {
    box.classList.add('hidden');
    return;
  }

  const agg = {};
  allFormulas.forEach((fm) => {
    (fm.ingredients || []).forEach((ing) => {
      const id = String(ing.itemId);
      agg[id] = (agg[id] || 0) + Number(ing.qty || 0);
    });
  });

  const entries = Object.entries(agg);
  if (!entries.length) {
    box.classList.add('hidden');
    return;
  }

  let totalCogs = 0;
  const pills = entries.map(([itemId, qty]) => {
    const inv = state.inventory.find((i) => String(i.id) === itemId);
    if (!inv) return '';
    totalCogs += qty * Number(inv.costPerUnit || 0);
    const low = Number(inv.stock) < qty;
    return `<span class="px-2.5 py-1 rounded-xl border ${low ? 'bg-clay-soft border-clay/40 text-clay' : 'bg-alabaster border-sandBorder text-espresso'} font-medium">
      ${escapeHtml(inv.name)}: <strong>-${qty} ${escapeHtml(inv.unit)}</strong>
    </span>`;
  }).join('');

  document.getElementById('salePreviewCogs').textContent = `Anggaran COGS: ${formatRM(totalCogs)}`;
  document.getElementById('salePreviewItems').innerHTML = pills;
  box.classList.remove('hidden');
}

function generateReceiptNo(dateStr) {
  const ym = (dateStr || todayStr).slice(0, 7).replace('-', '');
  const prefix = `INV-${ym}-`;
  let maxSeq = 0;
  state.sales.forEach((s) => {
    if (s.receiptNo && s.receiptNo.startsWith(prefix)) {
      const seq = parseInt(s.receiptNo.slice(prefix.length), 10);
      if (!isNaN(seq) && seq > maxSeq) maxSeq = seq;
    }
  });
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

function deductInventoryForFormulas(formulasList, dateVal, refLabel) {
  const deducted = [];
  formulasList.forEach((fm) => {
    (fm.ingredients || []).forEach((ing) => {
      const inv = state.inventory.find((i) => String(i.id) === String(ing.itemId));
      const qty = Number(ing.qty || 0);
      if (inv && qty > 0) {
        inv.stock = Math.max(0, Number(inv.stock || 0) - qty);
        deducted.push({ itemId: inv.id, name: inv.name, qty, unit: inv.unit });
        state.stockLogs.unshift({
          id: Date.now() + Math.random(),
          date: dateVal,
          itemId: inv.id,
          itemName: inv.name,
          type: 'OUT',
          qty,
          unit: inv.unit,
          ref: `${refLabel} (${fm.name})`
        });
      }
    });
  });
  return deducted;
}

function restockDeductedItems(deductedList, dateVal, refLabel) {
  (deductedList || []).forEach((d) => {
    const inv = state.inventory.find((i) => String(i.id) === String(d.itemId));
    if (inv && Number(d.qty || 0) > 0) {
      inv.stock = Number(inv.stock || 0) + Number(d.qty);
      state.stockLogs.unshift({
        id: Date.now() + Math.random(),
        date: dateVal || todayStr,
        itemId: inv.id,
        itemName: inv.name,
        type: 'IN',
        qty: Number(d.qty),
        unit: inv.unit,
        ref: refLabel
      });
    }
  });
}

function openSaleEditModal(id) {
  const sale = state.sales.find((s) => String(s.id) === String(id));
  if (!sale) return;

  populateFormulaDropdowns();
  document.getElementById('seId').value = sale.id;
  document.getElementById('seReceiptBadge').textContent = sale.receiptNo || '';
  document.getElementById('seDate').value = sale.date || todayStr;
  document.getElementById('seCustomer').value = sale.customer || '';
  document.getElementById('sePhone').value = sale.phone || '';
  document.getElementById('seEmail').value = sale.email || '';
  document.getElementById('seSessionType').value = sale.sessionType || 'Incall';
  document.getElementById('sePayment').value = sale.paymentMethod || 'DuitNow QR';
  if (document.getElementById('seSource')) document.getElementById('seSource').value = sale.source || '';
  document.getElementById('seFormula').value = sale.formulaId || '';
  document.getElementById('seAmount').value = Number(sale.amount || 0).toFixed(2);
  document.getElementById('seNotes').value = sale.notes || '';
  document.getElementById('seSkipStockDeduct').checked = Boolean(sale.skipStockDeduct);

  renderAddonCheckboxes('seAddonsContainer', 'seAddonChk', sale.addonIds || [], 'recalcEditSaleAmount');

  const fee = Number(sale.outcallFee || 0);
  document.getElementById('seOutcallFee').value = fee.toFixed(2);
  document.getElementById('seOutcallFeeWrap').classList.toggle('hidden', (sale.sessionType || 'Incall') !== 'House Call');
  lastAppliedEditOutcallFee = sale.sessionType === 'House Call' ? fee : 0;
  lastAppliedEditAddonsTotal = getSelectedAddonFormulas('seAddonChk').reduce((sum, a) => sum + Number(a.price || 0), 0);

  const editTipsVal = Number(sale.tips || 0);
  document.getElementById('seTips').value = editTipsVal.toFixed(2);
  lastAppliedEditTips = editTipsVal;

  const dType = sale.discountType || 'RM';
  const dVal = Number(sale.discountValue || 0);
  const dAmt = Number(sale.discountAmount || 0);
  document.getElementById('seDiscountType').value = dType;
  document.getElementById('seDiscountValue').value = dVal;
  lastAppliedEditDiscountAmt = dAmt;
  updateDiscountPreviewEl('seDiscountPreview', dAmt, dType, dVal);

  const modal = document.getElementById('saleEditModal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  refreshIcons();
}

function closeSaleEditModal() {
  const modal = document.getElementById('saleEditModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function onEditSaleSessionTypeChange() {
  const type = document.getElementById('seSessionType').value;
  const wrap = document.getElementById('seOutcallFeeWrap');
  const feeInput = document.getElementById('seOutcallFee');
  if (type === 'House Call') wrap.classList.remove('hidden');
  else {
    wrap.classList.add('hidden');
    feeInput.value = '0.00';
  }
  recalcEditSaleAmount();
}

function onEditSaleFormulaChange() {
  recalcEditSaleAmount();
}

function recalcEditSaleAmount() {
  const fId = document.getElementById('seFormula').value;
  const type = document.getElementById('seSessionType').value;
  const feeVal = type === 'House Call' ? (parseFloat(document.getElementById('seOutcallFee').value) || 0) : 0;
  const tipsVal = Math.max(0, parseFloat(document.getElementById('seTips').value) || 0);
  const addonsTotal = getSelectedAddonFormulas('seAddonChk').reduce((sum, a) => sum + Number(a.price || 0), 0);
  const discType = document.getElementById('seDiscountType').value || 'RM';
  const discVal = Math.max(0, parseFloat(document.getElementById('seDiscountValue').value) || 0);
  const amountInput = document.getElementById('seAmount');

  let discountAmt = 0;
  if (fId) {
    const formula = state.formulas.find((f) => String(f.id) === String(fId));
    if (formula) {
      const treatmentSubtotal = Number(formula.price || 0) + addonsTotal;
      discountAmt = computeDiscountAmount(treatmentSubtotal, discType, discVal);
      amountInput.value = (Math.max(0, treatmentSubtotal - discountAmt) + feeVal + tipsVal).toFixed(2);
    }
  } else {
    const currentAmt = parseFloat(amountInput.value) || 0;
    const impliedSubtotal = Math.max(0, currentAmt - lastAppliedEditOutcallFee - lastAppliedEditTips + lastAppliedEditDiscountAmt + (addonsTotal - lastAppliedEditAddonsTotal));
    discountAmt = computeDiscountAmount(impliedSubtotal, discType, discVal);
    const delta = (feeVal - lastAppliedEditOutcallFee) + (tipsVal - lastAppliedEditTips) + (addonsTotal - lastAppliedEditAddonsTotal) - (discountAmt - lastAppliedEditDiscountAmt);
    if (delta !== 0) amountInput.value = Math.max(0, currentAmt + delta).toFixed(2);
  }

  updateDiscountPreviewEl('seDiscountPreview', discountAmt, discType, discVal);
  lastAppliedEditOutcallFee = feeVal;
  lastAppliedEditTips = tipsVal;
  lastAppliedEditAddonsTotal = addonsTotal;
  lastAppliedEditDiscountAmt = discountAmt;
}

function deleteSale(id) {
  const sale = state.sales.find((s) => String(s.id) === String(id));
  if (!sale) return;
  openConfirmModal(
    'Padam Transaksi?',
    sale.skipStockDeduct
      ? `Padam rekod ${sale.receiptNo} (${sale.customer})? Rekod ini bertanda Tanpa Tolak Stok jadi baki inventori tidak akan diubah.`
      : `Padam rekod ${sale.receiptNo} (${sale.customer})? Sebarang stok bahan yang telah ditolak akan dipulangkan semula ke inventori.`,
    () => {
      if (!sale.skipStockDeduct && sale.deducted && sale.deducted.length) {
        restockDeductedItems(sale.deducted, todayStr, `Auto-Restock (Padam ${sale.receiptNo})`);
      }
      state.sales = state.sales.filter((s) => String(s.id) !== String(id));
      saveState();
      renderAll();
      showToast(`Transaksi ${sale.receiptNo} dipadam.`);
    }
  );
}

function hasConsentForCustomer(customerName) {
  const customerKey = String(customerName || '').trim().toLowerCase();
  return Boolean(customerKey && state.consentRecords.some(
    (record) => String(record.customerName || '').trim().toLowerCase() === customerKey
  ));
}

function renderSales() {
  const typeFilter = document.getElementById('filterSaleType').value;
  const query = document.getElementById('filterSaleSearch').value.trim().toLowerCase();

  const filtered = state.sales.filter((s) => {
    const matchType = typeFilter === 'ALL' || s.sessionType === typeFilter;
    const matchQ = !query ||
      (s.customer || '').toLowerCase().includes(query) ||
      (s.receiptNo || '').toLowerCase().includes(query) ||
      (s.serviceName || '').toLowerCase().includes(query);
    return matchType && matchQ;
  });

  const tbody = document.getElementById('salesTableBody');
  const empty = document.getElementById('salesEmptyState');

  if (!filtered.length) {
    tbody.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  tbody.innerHTML = filtered.map((s) => {
    const hasConsent = hasConsentForCustomer(s.customer);

    return `
    <tr class="hover:bg-linen/50 transition">
      <td class="py-3 px-3 whitespace-nowrap">
        <div class="font-semibold text-espresso text-xs">${escapeHtml(s.date)}</div>
        <div class="font-mono text-[11px] text-espresso-muted">${escapeHtml(s.receiptNo)}</div>
        ${s.source ? `<span class="inline-block mt-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-sand text-espresso">${escapeHtml(s.source)}</span>` : ''}
        ${s.skipStockDeduct ? `<span class="inline-block mt-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-amberSpa-soft text-amberSpa border border-amberSpa/25">Tanpa Tolak Stok</span>` : ''}
      </td>
      <td class="py-3 px-3">
        <div class="font-semibold text-espresso">${escapeHtml(s.customer)}</div>
        ${s.phone ? `<div class="text-[11px] text-espresso-muted">${escapeHtml(s.phone)}</div>` : ''}
        ${s.notes ? `<div class="text-[11px] text-espresso-light italic mt-0.5">${escapeHtml(s.notes)}</div>` : ''}
      </td>
      <td class="py-3 px-3 text-center whitespace-nowrap">
        <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${hasConsent ? 'bg-sage-soft text-sage' : 'bg-amberSpa-soft text-amberSpa'}">
          ${hasConsent ? '✅ E-Consent' : '⚠️ Belum Ada'}
        </span>
      </td>
      <td class="py-3 px-3">
        <div class="font-medium text-espresso">${escapeHtml(s.serviceName || 'Rawatan Tersuai')}</div>
        ${Array.isArray(s.addons) && s.addons.length ? `
          <div class="flex flex-wrap gap-1 mt-1">
            ${s.addons.map((a) => `<span class="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-terracotta-soft text-terracotta">+ ${escapeHtml(a.name)}</span>`).join('')}
          </div>
        ` : ''}
        <span class="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${s.sessionType === 'House Call' ? 'bg-terracotta-soft text-terracotta' : 'bg-sand text-espresso'}">
          ${escapeHtml(s.sessionType || 'Incall')}
        </span>
      </td>
      <td class="py-3 px-3">
        <span class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${s.paymentMethod === 'Tunai' ? 'bg-amberSpa-soft text-amberSpa' : 'bg-sage-soft text-sage'}">
          ${escapeHtml(s.paymentMethod)}
        </span>
      </td>
      <td class="py-3 px-3 text-right">
        <div class="font-bold text-espresso">${formatRM(s.amount)}</div>
        ${Number(s.discountAmount || 0) > 0 ? `<div class="text-[11px] font-medium text-sage mt-0.5">Diskaun -${formatRM(s.discountAmount)}${s.discountType === 'PCT' ? ` (${s.discountValue}%)` : ''}</div>` : ''}
        ${Number(s.outcallFee || 0) > 0 ? `<div class="text-[11px] font-medium text-terracotta mt-0.5">(Termasuk Outcall ${formatRM(s.outcallFee)})</div>` : ''}
        ${Number(s.tips || 0) > 0 ? `<div class="text-[11px] font-medium text-amberSpa mt-0.5">(Termasuk Tips ${formatRM(s.tips)})</div>` : ''}
      </td>
      <td class="py-3 px-3 text-center whitespace-nowrap space-x-2">
        <button onclick="openSaleEditModal('${escapeHtml(s.id)}')" class="text-xs font-semibold text-terracotta hover:underline">Sunting</button>
        <button onclick="deleteSale('${escapeHtml(s.id)}')" class="text-xs font-semibold text-clay hover:underline">Padam</button>
      </td>
    </tr>
  `;
  }).join('');
}

// =========================================================
// MODUL 3: PERBELANJAAN
// =========================================================
function deleteExpense(id) {
  openConfirmModal('Padam Perbelanjaan?', 'Rekod perbelanjaan ini akan dipadam daripada laporan LHDN.', () => {
    state.expenses = state.expenses.filter((e) => String(e.id) !== String(id));
    saveState();
    renderAll();
    showToast('Perbelanjaan dipadam.');
  });
}

function renderExpenses() {
  const total = state.expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  document.getElementById('expenseTotalBadge').textContent = `Jumlah: ${formatRM(total)}`;

  const tbody = document.getElementById('expensesTableBody');
  const empty = document.getElementById('expensesEmptyState');

  if (!state.expenses.length) {
    tbody.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  tbody.innerHTML = state.expenses.map((e) => `
    <tr class="hover:bg-linen/50 transition">
      <td class="py-3 px-3 whitespace-nowrap font-medium text-xs">${escapeHtml(e.date)}</td>
      <td class="py-3 px-3"><span class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-sand text-espresso">${escapeHtml(e.category)}</span></td>
      <td class="py-3 px-3 text-espresso-light">${escapeHtml(e.notes)}</td>
      <td class="py-3 px-3 text-right font-bold text-clay">${formatRM(e.amount)}</td>
      <td class="py-3 px-3 text-center"><button onclick="deleteExpense('${escapeHtml(e.id)}')" class="text-xs font-semibold text-clay hover:underline">Padam</button></td>
    </tr>
  `).join('');
}

// =========================================================
// MODUL 4: INVENTORI & RAMALAN ORDER (WAC)
// =========================================================
function computeInventoryForecast(item) {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 30);
  const out30 = state.stockLogs
    .filter((l) => String(l.itemId) === String(item.id) && l.type === 'OUT' && new Date(l.date) >= cutoff)
    .reduce((sum, l) => sum + Number(l.qty || 0), 0);

  const avgDaily = out30 / 30;
  const stock = Number(item.stock || 0);
  const minStock = Number(item.minStock || 0);
  const lead = Number(item.leadTime || 5);
  const daysLeft = avgDaily > 0 ? Math.floor(stock / avgDaily) : null;

  let estDate = '-';
  if (daysLeft !== null) {
    const d = new Date();
    d.setDate(d.getDate() + daysLeft);
    estDate = d.toISOString().split('T')[0];
  }

  let status = 'OK';
  let label = 'Stok Selamat';
  let badgeCls = 'bg-sage-soft text-sage';

  if (stock <= minStock || (daysLeft !== null && daysLeft <= lead)) {
    status = 'ORDER_NOW';
    label = 'Order Sekarang!';
    badgeCls = 'bg-clay-soft text-clay';
  } else if (stock <= minStock * 1.35 || (daysLeft !== null && daysLeft <= lead + 7)) {
    status = 'SOON';
    label = 'Sedia Order';
    badgeCls = 'bg-amberSpa-soft text-amberSpa';
  }

  return { avgDaily, daysLeft, estDate, status, label, badgeCls };
}

function openRestockModal(id) {
  const item = state.inventory.find((i) => String(i.id) === String(id));
  if (!item) return;
  document.getElementById('restockItemId').value = item.id;
  document.getElementById('restockItemName').textContent = `${item.name} (Baki: ${Number(item.stock || 0).toFixed(1)} ${item.unit})`;
  document.getElementById('restockUnitLabel').textContent = item.unit || 'unit';
  document.getElementById('restockQty').value = '';
  document.getElementById('restockTotalCost').value = '';
  document.getElementById('restockNote').value = '';
  document.getElementById('restockRecordExpense').checked = true;
  updateRestockWacPreview();
  const modal = document.getElementById('restockModal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  refreshIcons();
}

function closeRestockModal() {
  const modal = document.getElementById('restockModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function updateRestockWacPreview() {
  const id = document.getElementById('restockItemId').value;
  const item = state.inventory.find((i) => String(i.id) === String(id));
  if (!item) return;

  const currentStock = Math.max(0, Number(item.stock || 0));
  const oldCost = Math.max(0, Number(item.costPerUnit || 0));
  const addQty = Math.max(0, parseFloat(document.getElementById('restockQty').value) || 0);
  const rawPaid = document.getElementById('restockTotalCost').value;
  const totalPaid = rawPaid === '' ? null : Math.max(0, parseFloat(rawPaid) || 0);

  const newStock = currentStock + addQty;
  let newCost = oldCost;
  if (addQty > 0 && totalPaid !== null && newStock > 0) {
    newCost = Number((((currentStock * oldCost) + totalPaid) / newStock).toFixed(4));
  }

  document.getElementById('rwOldCost').textContent = `RM ${oldCost.toFixed(4)} / ${item.unit}`;
  document.getElementById('rwNewCost').textContent = `RM ${newCost.toFixed(4)} / ${item.unit}`;
  document.getElementById('rwNewStock').textContent = `Stok Baharu: ${newStock.toFixed(1)} ${item.unit}`;
}

function openInventoryEditModal(id) {
  const item = state.inventory.find((i) => String(i.id) === String(id));
  if (!item) return;
  document.getElementById('ieId').value = item.id;
  document.getElementById('ieName').value = item.name || '';
  document.getElementById('ieCost').value = Number(item.costPerUnit || 0);
  document.getElementById('ieUnit').value = item.unit || 'ml';
  document.getElementById('ieStock').value = Number(item.stock || 0);
  document.getElementById('ieMin').value = Number(item.minStock || 0);
  document.getElementById('ieLead').value = Number(item.leadTime || 5);
  const modal = document.getElementById('inventoryEditModal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  refreshIcons();
}

function closeInventoryEditModal() {
  const modal = document.getElementById('inventoryEditModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function deleteInventoryItem(id) {
  const item = state.inventory.find((i) => String(i.id) === String(id));
  if (!item) return;
  openConfirmModal('Padam Bahan?', `Padam "${item.name}" daripada senarai inventori?`, () => {
    state.inventory = state.inventory.filter((i) => String(i.id) !== String(id));
    saveState();
    renderAll();
    showToast('Item inventori dipadam.');
  });
}

function renderInventory() {
  const tbody = document.getElementById('inventoryTableBody');
  const empty = document.getElementById('inventoryEmptyState');

  let lowCount = 0;
  if (!state.inventory.length) {
    tbody.innerHTML = '';
    empty.classList.remove('hidden');
  } else {
    empty.classList.add('hidden');
    tbody.innerHTML = state.inventory.map((item) => {
      const fc = computeInventoryForecast(item);
      if (fc.status !== 'OK') lowCount++;
      return `
        <tr class="hover:bg-linen/50 transition">
          <td class="py-3 px-3">
            <div class="font-semibold text-espresso">${escapeHtml(item.name)}</div>
            <div class="text-[11px] text-espresso-muted">Kos: RM ${Number(item.costPerUnit || 0).toFixed(4)} / ${escapeHtml(item.unit)} &bull; Min: ${item.minStock}</div>
          </td>
          <td class="py-3 px-3 text-right font-bold text-espresso">${Number(item.stock || 0).toFixed(1)} <span class="text-xs font-normal text-espresso-muted">${escapeHtml(item.unit)}</span></td>
          <td class="py-3 px-3 text-right text-xs text-espresso-light">${fc.avgDaily.toFixed(1)} ${escapeHtml(item.unit)}/hari</td>
          <td class="py-3 px-3 text-center text-xs">
            <div class="font-semibold text-espresso">${fc.daysLeft !== null ? `${fc.daysLeft} hari` : 'Stabil'}</div>
            <div class="text-[10px] text-espresso-muted">${fc.estDate !== '-' ? `Habis ~${fc.estDate}` : 'Tiada guna 30h'}</div>
          </td>
          <td class="py-3 px-3 text-center"><span class="px-2.5 py-1 rounded-full text-[11px] font-bold ${fc.badgeCls}">${fc.label}</span></td>
          <td class="py-3 px-3 text-center whitespace-nowrap space-x-2">
            <button onclick="openRestockModal('${escapeHtml(item.id)}')" class="text-xs font-semibold text-sage hover:underline">+Restock</button>
            <button onclick="openInventoryEditModal('${escapeHtml(item.id)}')" class="text-xs font-semibold text-terracotta hover:underline">Sunting</button>
            <button onclick="deleteInventoryItem('${escapeHtml(item.id)}')" class="text-xs font-semibold text-clay hover:underline">Padam</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  const invBadge = document.getElementById('sidebarInvBadge');
  if (lowCount > 0) {
    invBadge.textContent = lowCount;
    invBadge.classList.remove('hidden');
  } else {
    invBadge.classList.add('hidden');
  }

  const logBody = document.getElementById('stockLogsTableBody');
  logBody.innerHTML = state.stockLogs.slice(0, 40).map((l) => `
    <tr>
      <td class="py-2 px-3 whitespace-nowrap">${escapeHtml(l.date)}</td>
      <td class="py-2 px-3 font-medium text-espresso">${escapeHtml(l.itemName)}</td>
      <td class="py-2 px-3"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${l.type === 'IN' ? 'bg-sage-soft text-sage' : 'bg-clay-soft text-clay'}">${l.type}</span></td>
      <td class="py-2 px-3 text-right font-semibold">${l.type === 'IN' ? '+' : '-'}${Number(l.qty).toFixed(1)} ${escapeHtml(l.unit)}</td>
      <td class="py-2 px-3 text-espresso-muted">${escapeHtml(l.ref)}</td>
    </tr>
  `).join('') || `<tr><td colspan="5" class="py-4 text-center text-espresso-muted">Tiada log pergerakan stok.</td></tr>`;
}

// =========================================================
// MODUL 5: TREATMENT FORMULAS
// =========================================================
function buildIngredientRowHTML(selectedItemId = '', qty = '', onChangeAttr = '') {
  const options = state.inventory.map((i) =>
    `<option value="${escapeHtml(i.id)}" ${String(i.id) === String(selectedItemId) ? 'selected' : ''}>${escapeHtml(i.name)} (${escapeHtml(i.unit)})</option>`
  ).join('');
  return `
    <div class="formula-ing-row flex items-center gap-2">
      <select class="ing-item flex-1 bg-linen/50 border border-sandBorder rounded-xl px-3 py-2 text-xs outline-none focus:border-terracotta" ${onChangeAttr}>
        <option value="">-- Pilih Bahan --</option>
        ${options}
      </select>
      <input type="number" step="0.01" min="0.01" value="${escapeHtml(qty)}" placeholder="Kuantiti" class="ing-qty w-28 bg-linen/50 border border-sandBorder rounded-xl px-3 py-2 text-xs outline-none focus:border-terracotta" ${onChangeAttr} />
      <button type="button" onclick="this.parentElement.remove(); ${onChangeAttr ? 'updateEditFormulaLiveSummary();' : ''}" class="p-2 rounded-xl text-clay hover:bg-clay-soft transition">
        <i data-lucide="x" class="w-4 h-4"></i>
      </button>
    </div>
  `;
}

function addFormulaIngredientRow(itemId = '', qty = '') {
  const container = document.getElementById('formulaIngredientsContainer');
  if (!container) return;
  container.insertAdjacentHTML('beforeend', buildIngredientRowHTML(itemId, qty, ''));
  refreshIcons();
}

function addEditFormulaIngredientRow(itemId = '', qty = '') {
  const container = document.getElementById('feIngredientsContainer');
  if (!container) return;
  container.insertAdjacentHTML('beforeend', buildIngredientRowHTML(itemId, qty, 'onchange="updateEditFormulaLiveSummary()" oninput="updateEditFormulaLiveSummary()"'));
  refreshIcons();
  updateEditFormulaLiveSummary();
}

function readIngredientRows(containerId) {
  const list = [];
  document.querySelectorAll(`#${containerId} .formula-ing-row`).forEach((r) => {
    const itemId = r.querySelector('.ing-item').value;
    const qty = parseFloat(r.querySelector('.ing-qty').value) || 0;
    if (itemId && qty > 0) list.push({ itemId, qty });
  });
  return list;
}

function computeFormulaMetrics(formula) {
  let cogs = 0;
  let maxSessions = Infinity;
  (formula.ingredients || []).forEach((ing) => {
    const inv = state.inventory.find((i) => String(i.id) === String(ing.itemId));
    if (inv) {
      cogs += Number(ing.qty || 0) * Number(inv.costPerUnit || 0);
      if (Number(ing.qty) > 0) maxSessions = Math.min(maxSessions, Math.floor(Number(inv.stock || 0) / Number(ing.qty)));
    }
  });
  const price = Number(formula.price || 0);
  const profit = price - cogs;
  const margin = price > 0 ? ((profit / price) * 100).toFixed(1) : '0.0';
  return { cogs, profit, margin, maxSessions: maxSessions === Infinity ? null : maxSessions };
}

function openFormulaEditModal(id) {
  const fm = state.formulas.find((f) => String(f.id) === String(id));
  if (!fm) return;
  document.getElementById('feId').value = fm.id;
  document.getElementById('feName').value = fm.name || '';
  document.getElementById('feType').value = fm.type || 'main';
  document.getElementById('fePrice').value = Number(fm.price || 0);

  const container = document.getElementById('feIngredientsContainer');
  container.innerHTML = '';
  if (fm.ingredients && fm.ingredients.length) fm.ingredients.forEach((ing) => addEditFormulaIngredientRow(ing.itemId, ing.qty));
  else addEditFormulaIngredientRow();
  updateEditFormulaLiveSummary();

  const modal = document.getElementById('formulaEditModal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  refreshIcons();
}

function closeFormulaEditModal() {
  const modal = document.getElementById('formulaEditModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function updateEditFormulaLiveSummary() {
  const price = parseFloat(document.getElementById('fePrice').value) || 0;
  const ingredients = readIngredientRows('feIngredientsContainer');
  const m = computeFormulaMetrics({ price, ingredients });
  document.getElementById('feLiveCogs').textContent = formatRM(m.cogs);
  document.getElementById('feLiveProfit').textContent = `${formatRM(m.profit)} (${m.margin}%)`;
  document.getElementById('feLiveCap').textContent = m.maxSessions !== null ? `${m.maxSessions} Sesi` : '∞ Sesi';
}

function duplicateFormula(id) {
  const orig = state.formulas.find((f) => String(f.id) === String(id));
  if (!orig) return;
  const copy = {
    id: 'frm_' + Date.now(),
    name: `${orig.name} (Salinan)`,
    type: orig.type || 'main',
    price: Number(orig.price || 0),
    ingredients: JSON.parse(JSON.stringify(orig.ingredients || []))
  };
  state.formulas.push(copy);
  saveState();
  renderAll();
  openFormulaEditModal(copy.id);
  showToast('Formula disalin! Sila sunting butiran baharu.');
}

function deleteFormula(id) {
  const fm = state.formulas.find((f) => String(f.id) === String(id));
  if (!fm) return;
  openConfirmModal('Padam Formula?', `Padam formula "${fm.name}"? Rekod jualan lama tidak akan terjejas.`, () => {
    state.formulas = state.formulas.filter((f) => String(f.id) !== String(id));
    saveState();
    renderAll();
    showToast('Formula dipadam.');
  });
}

function renderFormulas() {
  const grid = document.getElementById('formulasGrid');
  if (!state.formulas.length) {
    grid.innerHTML = `<div class="col-span-full text-center text-espresso-muted text-sm py-10 bg-alabaster rounded-2xl border border-sandBorder">Tiada Treatment Formula dicipta lagi.</div>`;
    return;
  }

  grid.innerHTML = state.formulas.map((fm) => {
    const m = computeFormulaMetrics(fm);
    const isAddon = fm.type === 'addon';
    const ingListHtml = (fm.ingredients || []).map((ing) => {
      const inv = state.inventory.find((i) => String(i.id) === String(ing.itemId));
      return `<li class="flex justify-between text-xs text-espresso-light">
        <span>${inv ? escapeHtml(inv.name) : 'Bahan dipadam'}</span>
        <span class="font-semibold text-espresso">${ing.qty} ${inv ? escapeHtml(inv.unit) : ''}</span>
      </li>`;
    }).join('') || `<li class="text-xs text-espresso-muted italic">Tiada bahan dipadankan</li>`;

    return `
      <div class="bg-alabaster p-5 rounded-2xl border border-sandBorder shadow-sm flex flex-col justify-between space-y-4">
        <div class="space-y-3">
          <div class="flex items-start justify-between gap-2">
            <div>
              <span class="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${isAddon ? 'bg-terracotta-soft text-terracotta' : 'bg-sand text-espresso'}">
                ${isAddon ? 'Add-on / Tambahan' : 'Rawatan Utama'}
              </span>
              <h4 class="text-base font-serif font-semibold text-espresso mt-1">${escapeHtml(fm.name)}</h4>
            </div>
            <span class="text-base font-extrabold text-terracotta whitespace-nowrap">${formatRM(fm.price)}</span>
          </div>
          <ul class="space-y-1.5 bg-linen/70 p-3 rounded-xl border border-sandBorder">${ingListHtml}</ul>
          <div class="grid grid-cols-3 gap-2 text-[11px] bg-linen p-2.5 rounded-xl border border-sandBorder">
            <div><span class="text-espresso-muted block">COGS/Sesi</span><span class="font-bold text-espresso">${formatRM(m.cogs)}</span></div>
            <div><span class="text-espresso-muted block">Untung</span><span class="font-bold text-sage">${m.margin}%</span></div>
            <div class="text-right"><span class="text-espresso-muted block">Kapasiti</span><span class="font-bold text-terracotta">${m.maxSessions !== null ? `${m.maxSessions} Sesi` : '∞'}</span></div>
          </div>
        </div>
        <div class="flex items-center justify-between pt-2 border-t border-sandBorder text-xs font-semibold">
          <div class="flex gap-3">
            <button onclick="openFormulaEditModal('${escapeHtml(fm.id)}')" class="text-terracotta hover:underline">Sunting Formula</button>
            <button onclick="duplicateFormula('${escapeHtml(fm.id)}')" class="text-espresso hover:underline">Salin</button>
          </div>
          <button onclick="deleteFormula('${escapeHtml(fm.id)}')" class="text-clay hover:underline">Padam</button>
        </div>
      </div>
    `;
  }).join('');
}

// =========================================================
// MODUL 6: CRM, ALERT 3 PERINGKAT & PDPA
// =========================================================
function buildCrmProfiles() {
  const map = new Map();
  state.clients.forEach((c) => {
    const key = String(c.name || '').trim().toLowerCase();
    if (!key) return;
    map.set(key, {
      id: c.id, name: c.name, phone: c.phone || '', email: c.email || '',
      address: c.address || '', notes: c.notes || '',
      pdpaConsent: Boolean(c.pdpaConsent), marketingConsent: c.marketingConsent !== false,
      sessions: 0, totalSpend: 0, lastDate: ''
    });
  });

  state.sales.forEach((s) => {
    if (!s.customer || s.customer.startsWith('Pelanggan Dipadam')) return;
    const key = s.customer.trim().toLowerCase();
    if (!map.has(key)) {
      map.set(key, {
        id: '', name: s.customer.trim(), phone: s.phone || '', email: s.email || '',
        address: '', notes: '', pdpaConsent: false, marketingConsent: true,
        sessions: 0, totalSpend: 0, lastDate: ''
      });
    }
    const p = map.get(key);
    p.sessions += 1;
    p.totalSpend += Number(s.amount || 0);
    if (!p.phone && s.phone) p.phone = s.phone;
    if (!p.email && s.email) p.email = s.email;
    if (s.date && (!p.lastDate || s.date > p.lastDate)) p.lastDate = s.date;
  });

  return Array.from(map.values()).map((p) => {
    const daysSince = p.lastDate ? daysBetween(p.lastDate, todayStr) : null;
    let tier = 'OK';
    let tierLabel = 'Aktif';
    let badgeCls = 'bg-sage-soft text-sage';

    if (daysSince === null) { tier = 'NEW'; tierLabel = 'Belum Sesi'; badgeCls = 'bg-sand text-espresso'; }
    else if (daysSince >= 90) { tier = 'CRIT'; tierLabel = `≥90h (${daysSince}h)`; badgeCls = 'bg-clay text-alabaster'; }
    else if (daysSince >= 60) { tier = 'M3'; tierLabel = `3 Bulan (${daysSince}h)`; badgeCls = 'bg-clay-soft text-clay'; }
    else if (daysSince >= 30) { tier = 'M2'; tierLabel = `2 Bulan (${daysSince}h)`; badgeCls = 'bg-amberSpa-soft text-amberSpa'; }
    else if (daysSince >= 21) { tier = 'M1'; tierLabel = `Hampir Sebulan (${daysSince}h)`; badgeCls = 'bg-terracotta-soft text-terracotta'; }

    return { ...p, daysSince, tier, tierLabel, badgeCls, incomplete: !p.phone || !p.email };
  }).sort((a, b) => (b.daysSince ?? -1) - (a.daysSince ?? -1));
}

function setCrmFilter(filter) {
  currentCrmFilter = filter;
  document.querySelectorAll('.crm-tab').forEach((b) => b.classList.remove('active'));
  document.getElementById(`crmTab-${filter}`)?.classList.add('active');
  renderCRM();
}

function renderCRM() {
  const profiles = buildCrmProfiles();
  const cCrit = profiles.filter((p) => p.tier === 'CRIT').length;
  const cM3 = profiles.filter((p) => p.tier === 'M3').length;
  const cM2 = profiles.filter((p) => p.tier === 'M2').length;
  const cM1 = profiles.filter((p) => p.tier === 'M1').length;
  const cInc = profiles.filter((p) => p.incomplete).length;

  document.getElementById('crmCountAll').textContent = profiles.length;
  document.getElementById('crmCountCrit').textContent = cCrit;
  document.getElementById('crmCountM3').textContent = cM3;
  document.getElementById('crmCountM2').textContent = cM2;
  document.getElementById('crmCountM1').textContent = cM1;
  document.getElementById('crmCountIncomplete').textContent = cInc;

  const totalAlerts = cCrit + cM3 + cM2 + cM1;
  const crmBadge = document.getElementById('sidebarCrmBadge');
  if (totalAlerts > 0) { crmBadge.textContent = totalAlerts; crmBadge.classList.remove('hidden'); }
  else crmBadge.classList.add('hidden');

  const query = document.getElementById('crmSearch').value.trim().toLowerCase();
  const filtered = profiles.filter((p) => {
    const matchTab = currentCrmFilter === 'ALL' || (currentCrmFilter === 'INCOMPLETE' ? p.incomplete : p.tier === currentCrmFilter);
    const matchQ = !query || p.name.toLowerCase().includes(query) || (p.phone || '').toLowerCase().includes(query) || (p.email || '').toLowerCase().includes(query);
    return matchTab && matchQ;
  });

  const tbody = document.getElementById('crmTableBody');
  const empty = document.getElementById('crmEmptyState');

  if (!filtered.length) {
    tbody.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  tbody.innerHTML = filtered.map((p) => {
    const waMsg = encodeURIComponent(`Salam ${p.name}, sudah ${p.daysSince || 30} hari sejak sesi rawatan terakhir anda bersama Badr (Sentuhan Jelira). Ingin tempah slot ulangan minggu ini?`);
    const waUrl = p.phone ? `https://wa.me/${normalizePhoneMY(p.phone)}?text=${waMsg}` : '';
    const safeNameAttr = escapeHtml(p.name).replace(/'/g, "\\'");

    return `
      <tr class="hover:bg-linen/50 transition">
        <td class="py-3 px-3">
          <div class="font-semibold text-espresso">${escapeHtml(p.name)}</div>
          <div class="text-[11px] text-espresso-muted space-x-2">
            <span>${p.phone ? escapeHtml(p.phone) : '<span class="px-1.5 py-0.5 rounded bg-clay-soft text-clay font-semibold">Tiada Telefon</span>'}</span>
            <span>${p.email ? escapeHtml(p.email) : '<span class="px-1.5 py-0.5 rounded bg-amberSpa-soft text-amberSpa font-semibold">Tiada Emel</span>'}</span>
          </div>
          ${p.address ? `<div class="text-[11px] text-espresso-light mt-0.5">${escapeHtml(p.address)}</div>` : ''}
        </td>
        <td class="py-3 px-3 whitespace-nowrap text-xs">
          <div class="font-semibold text-espresso">${p.lastDate || '-'}</div>
          <div class="text-[11px] text-espresso-muted">${p.daysSince !== null ? `${p.daysSince} hari lalu` : 'Tiada rekod'}</div>
        </td>
        <td class="py-3 px-3 text-center"><span class="px-2.5 py-1 rounded-full text-[11px] font-bold ${p.badgeCls}">${p.tierLabel}</span></td>
        <td class="py-3 px-3 text-center font-bold text-espresso">${p.sessions}x</td>
        <td class="py-3 px-3 text-right font-bold text-espresso">${formatRM(p.totalSpend)}</td>
        <td class="py-3 px-3 text-center whitespace-nowrap space-x-1.5">
          <button onclick="openClientModal('${safeNameAttr}')" class="px-2.5 py-1 rounded-lg bg-sand hover:bg-sandBorder text-espresso text-[11px] font-semibold">Sunting</button>
          ${waUrl && p.marketingConsent ? `<a href="${waUrl}" target="_blank" class="inline-block px-2.5 py-1 rounded-lg bg-sage text-alabaster text-[11px] font-semibold">WA</a>` : ''}
          <button onclick="exportClientDataPDPA('${safeNameAttr}')" class="px-2 py-1 rounded-lg bg-linen border border-sandBorder text-espresso text-[11px] font-semibold">Export</button>
          <button onclick="anonymizeClientPDPA('${safeNameAttr}')" class="px-2 py-1 rounded-lg bg-clay-soft text-clay text-[11px] font-semibold">Anonim</button>
        </td>
      </tr>
    `;
  }).join('');
}

function openClientModal(clientName = '') {
  const c = clientName ? findClientByName(clientName) : null;
  const fallbackSale = clientName ? state.sales.find((s) => (s.customer || '').trim().toLowerCase() === clientName.trim().toLowerCase()) : null;

  document.getElementById('clientModalTitle').textContent = clientName ? 'Sunting Profil Pelanggan' : 'Tambah Pelanggan Baharu';
  document.getElementById('ceId').value = c ? c.id : '';
  document.getElementById('ceOriginalName').value = clientName || '';
  document.getElementById('ceName').value = c ? c.name : (clientName || '');
  document.getElementById('cePhone').value = c ? (c.phone || '') : (fallbackSale?.phone || '');
  document.getElementById('ceEmail').value = c ? (c.email || '') : (fallbackSale?.email || '');
  document.getElementById('ceAddress').value = c ? (c.address || '') : '';
  document.getElementById('ceNotes').value = c ? (c.notes || '') : '';
  document.getElementById('cePdpaConsent').checked = c ? Boolean(c.pdpaConsent) : true;
  document.getElementById('ceMarketingConsent').checked = c ? (c.marketingConsent !== false) : true;
  document.getElementById('ceSyncNameWrap').classList.toggle('hidden', !clientName);
  renderClient360Timeline(clientName);

  const modal = document.getElementById('clientModal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  refreshIcons();
}

function renderClient360Timeline(clientName) {
  const timeline = document.getElementById('c360TimelineList');
  const empty = document.getElementById('c360TimelineEmpty');
  if (!timeline || !empty) return;

  const customerKey = String(clientName || '').trim().toLowerCase();
  const sessions = customerKey
    ? state.sales
      .filter((sale) => String(sale.customer || '').trim().toLowerCase() === customerKey)
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
    : [];

  timeline.innerHTML = sessions.map((sale) => {
    const hasConsent = hasConsentForCustomer(sale.customer);
    return `
      <article class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-linen border border-sandBorder">
        <div class="min-w-0">
          <div class="font-semibold text-espresso text-xs">${escapeHtml(sale.date || '-')} · ${escapeHtml(sale.receiptNo || '')}</div>
          <div class="text-[11px] text-espresso-muted">${escapeHtml(sale.serviceName || 'Rawatan Tersuai')}</div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${hasConsent ? 'bg-sage-soft text-sage' : 'bg-amberSpa-soft text-amberSpa'}">
            ${hasConsent ? '✅ E-Consent' : '⚠️ Belum Ada'}
          </span>
          <span class="text-xs font-bold text-espresso">${formatRM(sale.amount)}</span>
        </div>
      </article>
    `;
  }).join('');

  empty.classList.toggle('hidden', sessions.length > 0);
}

function closeClientModal() {
  const modal = document.getElementById('clientModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function exportClientDataPDPA(name) {
  const key = name.trim().toLowerCase();
  const payload = {
    exportedAt: new Date().toISOString(),
    compliance: 'PDPA 2010 & Amendment 2024 (Data Portability)',
    profile: state.clients.find((c) => (c.name || '').trim().toLowerCase() === key) || { name },
    transactions: state.sales.filter((s) => (s.customer || '').trim().toLowerCase() === key),
    consentForms: state.consentRecords.filter((r) => (r.customerName || '').trim().toLowerCase() === key)
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `PDPA_Data_${name.replace(/\s+/g, '_')}.json`;
  a.click();
  showToast(`Data individu ${name} dieksport (PDPA).`);
}

function anonymizeClientPDPA(name) {
  openConfirmModal(
    'Anonimkan Pelanggan (PDPA)?',
    `Nama, telefon, emel, dan nota "${name}" akan dipadam secara kekal dan diganti dengan kod anonim. Angka jualan (RM) & resit kekal untuk audit 7 tahun LHDN.`,
    () => {
      const key = name.trim().toLowerCase();
      const anonLabel = `Pelanggan Dipadam #${String(Date.now()).slice(-4)}`;
      state.clients = state.clients.filter((c) => (c.name || '').trim().toLowerCase() !== key);
      state.sales.forEach((s) => {
        if ((s.customer || '').trim().toLowerCase() === key) {
          s.customer = anonLabel; s.phone = ''; s.email = ''; s.notes = '[Dianonimkan - PDPA]';
        }
      });
      state.consentRecords.forEach((r) => {
        if ((r.customerName || '').trim().toLowerCase() === key) {
          r.customerName = anonLabel; r.phone = ''; r.otherHealth = '[Dipadam - PDPA]';
        }
      });
      saveState();
      renderAll();
      showToast(`Pelanggan dianonimkan sebagai ${anonLabel}.`);
    }
  );
}

// =========================================================
// MODUL 7: LAPORAN LHDN (BORANG B)
// =========================================================
function populateLhdnYearDropdown() {
  const sel = document.getElementById('lhdnYearFilter');
  if (!sel) return;
  const curYear = String(new Date().getFullYear());
  const prevYear = String(new Date().getFullYear() - 1);
  const years = new Set([curYear, prevYear]);
  state.sales.forEach((s) => { if (s.date && s.date.length >= 4) years.add(s.date.slice(0, 4)); });
  state.expenses.forEach((e) => { if (e.date && e.date.length >= 4) years.add(e.date.slice(0, 4)); });

  const prevSelected = sel.value || curYear;
  const sorted = Array.from(years).sort((a, b) => b.localeCompare(a));
  sel.innerHTML = sorted.map((y) => `<option value="${y}">${y}${y === curYear ? ' (Semasa)' : (y === prevYear ? ' (Tahun Sudah)' : '')}</option>`).join('') +
    `<option value="ALL">Semua Tahun</option>`;
  sel.value = (prevSelected === 'ALL' || sorted.includes(prevSelected)) ? prevSelected : curYear;
}

function renderLHDN() {
  populateLhdnYearDropdown();
  const selectedYear = document.getElementById('lhdnYearFilter').value || 'ALL';
  document.getElementById('lhdnYearBadge').textContent = selectedYear === 'ALL' ? 'Semua Tahun' : `Tahun Taksiran ${selectedYear}`;

  const filteredSales = selectedYear === 'ALL' ? state.sales : state.sales.filter((s) => (s.date || '').startsWith(selectedYear));
  const filteredExp = selectedYear === 'ALL' ? state.expenses : state.expenses.filter((e) => (e.date || '').startsWith(selectedYear));

  const incallRM = filteredSales.filter((s) => s.sessionType === 'Incall').reduce((a, b) => a + Number(b.amount || 0), 0);
  const hcRM = filteredSales.filter((s) => s.sessionType === 'House Call').reduce((a, b) => a + Number(b.amount || 0), 0);
  const totalOutcallFee = filteredSales.reduce((a, b) => a + Number(b.outcallFee || 0), 0);
  const totalTips = filteredSales.reduce((a, b) => a + Number(b.tips || 0), 0);
  const cashRM = filteredSales.filter((s) => s.paymentMethod === 'Tunai').reduce((a, b) => a + Number(b.amount || 0), 0);
  const nonCashRM = filteredSales.filter((s) => s.paymentMethod !== 'Tunai').reduce((a, b) => a + Number(b.amount || 0), 0);
  const totalRev = incallRM + hcRM;

  document.getElementById('lhdnRevenueBreakdown').innerHTML = `
    <div class="flex justify-between"><span>Pendapatan Incall</span><span class="font-semibold">${formatRM(incallRM)}</span></div>
    <div class="flex justify-between">
      <span>Pendapatan House Call ${totalOutcallFee > 0 ? `<span class="text-[11px] text-espresso-muted">(Termasuk Outcall ${formatRM(totalOutcallFee)})</span>` : ''}</span>
      <span class="font-semibold">${formatRM(hcRM)}</span>
    </div>
    ${totalTips > 0 ? `<div class="flex justify-between text-xs text-amberSpa font-medium"><span>Termasuk Tips Pelanggan</span><span>${formatRM(totalTips)}</span></div>` : ''}
    <div class="border-t border-sandBorder pt-2 flex justify-between text-xs text-espresso-muted"><span>Pecahan Bank / QR / Kad</span><span>${formatRM(nonCashRM)}</span></div>
    <div class="flex justify-between text-xs text-espresso-muted"><span>Pecahan Tunai (Cash)</span><span>${formatRM(cashRM)}</span></div>
    <div class="border-t border-sandBorder pt-2.5 flex justify-between font-bold text-espresso text-base"><span>Jumlah Pendapatan Kasar</span><span>${formatRM(totalRev)}</span></div>
  `;

  const expByCat = {};
  filteredExp.forEach((e) => { expByCat[e.category] = (expByCat[e.category] || 0) + Number(e.amount || 0); });
  const totalExp = filteredExp.reduce((a, b) => a + Number(b.amount || 0), 0);

  const catRows = Object.entries(expByCat).map(([cat, amt]) =>
    `<div class="flex justify-between"><span>${escapeHtml(cat)}</span><span class="font-semibold">${formatRM(amt)}</span></div>`
  ).join('') || `<p class="text-xs text-espresso-muted">Tiada perbelanjaan direkodkan.</p>`;

  document.getElementById('lhdnExpenseBreakdown').innerHTML = `
    ${catRows}
    <div class="border-t border-sandBorder pt-2.5 flex justify-between font-bold text-clay text-base"><span>Jumlah Perbelanjaan</span><span>${formatRM(totalExp)}</span></div>
  `;

  document.getElementById('lhdnNetProfit').textContent = formatRM(totalRev - totalExp);
}

function exportLhdnCSV() {
  const selectedYear = document.getElementById('lhdnYearFilter').value || 'ALL';
  const filteredSales = selectedYear === 'ALL' ? state.sales : state.sales.filter((s) => (s.date || '').startsWith(selectedYear));
  if (!filteredSales.length) return showToast(`Tiada rekod jualan untuk tahun ${selectedYear === 'ALL' ? 'ini' : selectedYear}.`, 'error');

  const headers = ['Tarikh', 'No Resit', 'Pelanggan', 'Sumber', 'Jenis Sesi', 'Rawatan', 'Kaedah Bayaran', 'Diskaun (RM)', 'Caj Outcall (RM)', 'Tips (RM)', 'Jumlah (RM)', 'Catatan'];
  const rows = filteredSales.map((s) => {
    const addonText = Array.isArray(s.addons) && s.addons.length ? ' + ' + s.addons.map((a) => a.name).join(', ') : '';
    return [
      s.date, s.receiptNo, `"${(s.customer || '').replace(/"/g, '""')}"`, `"${(s.source || '').replace(/"/g, '""')}"`,
      s.sessionType, `"${((s.serviceName || '') + addonText).replace(/"/g, '""')}"`, s.paymentMethod,
      Number(s.discountAmount || 0).toFixed(2), Number(s.outcallFee || 0).toFixed(2),
      Number(s.tips || 0).toFixed(2), Number(s.amount || 0).toFixed(2),
      `"${(s.notes || '').replace(/"/g, '""')}"`
    ];
  });

  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Laporan_Jualan_LHDN_${selectedYear}.csv`;
  a.click();
  showToast('Fail CSV LHDN dimuat turun!');
}

function backupJSON() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `NiagaTrack_Backup_${todayStr}.json`;
  a.click();
  showToast('Fail Backup JSON dimuat turun!');
}

function restoreJSON(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      if (parsed && typeof parsed === 'object') {
        state = { ...state, ...parsed };
        normalizeLoadedState();
        saveState();
        renderAll();
        showToast('Data berjaya dipulihkan daripada Backup JSON!');
      }
    } catch (_err) {
      showToast('Fail JSON tidak sah.', 'error');
    }
  };
  reader.readAsText(file);
  event.target.value = '';
}

// =========================================================
// MODUL 8: E-BORANG CONSENT & SIGNATURE PAD
// =========================================================
function buildConsentSignUrl(token) {
  const custom = (state.consentSettings?.customDomain || '').trim();
  if (custom) return custom.endsWith('/') ? `${custom}${token}` : `${custom}/${token}`;
  const base = window.location.href.split('?')[0].split('#')[0];
  return `${base}?consent=${token}`;
}

function buildConsentInviteMsg(name, templateName, url) {
  return `Salam ${name}, sila lengkapkan borang persetujuan rawatan (${templateName}) sebelum sesi anda di pautan ini:\n${url}`;
}

function buildConsentConfirmMsg(name, timestampStr, templateName) {
  return `Terima kasih ${name}. Borang persetujuan rawatan anda telah direkodkan pada ${timestampStr}. — ${templateName}`;
}

function renderConsent() {
  const tpl = state.consentTemplate || DEFAULT_CONSENT_TEMPLATE;
  const signedCount = state.consentRecords.filter((r) => r.status === 'SIGNED').length;
  const pendingCount = state.consentRecords.filter((r) => r.status === 'PENDING').length;

  document.getElementById('consentStatSigned').textContent = signedCount;
  document.getElementById('consentStatPending').textContent = pendingCount;
  document.getElementById('consentActiveTemplateName').textContent = `${tpl.name} v${tpl.version}`;

  const badge = document.getElementById('sidebarConsentBadge');
  if (pendingCount > 0) { badge.textContent = pendingCount; badge.classList.remove('hidden'); }
  else badge.classList.add('hidden');

  document.getElementById('gcTemplate').innerHTML = `<option value="${tpl.id}">${escapeHtml(tpl.name)} v${tpl.version}</option>`;

  const statusF = document.getElementById('filterConsentStatus').value;
  const query = document.getElementById('filterConsentSearch').value.trim().toLowerCase();
  const filtered = state.consentRecords.filter((r) => {
    const matchS = statusF === 'ALL' || r.status === statusF;
    const matchQ = !query || (r.customerName || '').toLowerCase().includes(query) || (r.documentHash || '').toLowerCase().includes(query) || (r.token || '').toLowerCase().includes(query);
    return matchS && matchQ;
  });

  const tbody = document.getElementById('consentTableBody');
  const empty = document.getElementById('consentEmptyState');

  if (!filtered.length) {
    tbody.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  tbody.innerHTML = filtered.map((r) => {
    const signUrl = buildConsentSignUrl(r.token);
    const inviteMsg = buildConsentInviteMsg(r.customerName, r.templateName || tpl.name, signUrl);
    const waConfirm = r.status === 'SIGNED' && r.phone
      ? `https://wa.me/${normalizePhoneMY(r.phone)}?text=${encodeURIComponent(buildConsentConfirmMsg(r.customerName, r.signedTimestampDisplay || formatConsentTimestamp(new Date(r.signedAt)), r.templateName || tpl.name))}`
      : '';
    const waInvite = r.phone ? `https://wa.me/${normalizePhoneMY(r.phone)}?text=${encodeURIComponent(inviteMsg)}` : '';

    return `
      <tr class="hover:bg-linen/50 transition">
        <td class="py-3 px-3 text-xs whitespace-nowrap">${r.status === 'SIGNED' ? formatReadableDateTime(r.signedAt) : formatReadableDateTime(r.createdAt)}</td>
        <td class="py-3 px-3">
          <div class="font-semibold text-espresso">${escapeHtml(r.customerName)}</div>
          <div class="text-[11px] text-espresso-muted">${escapeHtml(r.phone || '-')}</div>
        </td>
        <td class="py-3 px-3 text-xs">${escapeHtml(r.templateName || tpl.name)} v${r.templateVersion || 1}</td>
        <td class="py-3 px-3">
          <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold ${r.status === 'SIGNED' ? 'bg-sage-soft text-sage' : 'bg-amberSpa-soft text-amberSpa'}">
            ${r.status === 'SIGNED' ? 'Ditandatangani' : 'Menunggu'}
          </span>
        </td>
        <td class="py-3 px-3 font-mono text-[11px] text-espresso-muted">${escapeHtml(r.documentHash || r.token.slice(0, 14))}</td>
        <td class="py-3 px-3 text-center whitespace-nowrap space-x-1.5">
          ${r.status === 'SIGNED'
            ? `<button onclick="openConsentPdfModal('${escapeHtml(r.token)}')" class="px-2.5 py-1 rounded-lg bg-espresso text-linen text-[11px] font-semibold">Lihat &amp; PDF</button>
               ${waConfirm ? `<a href="${waConfirm}" target="_blank" class="inline-block px-2.5 py-1 rounded-lg bg-sage text-alabaster text-[11px] font-semibold">WA Sah</a>` : ''}`
            : `<button onclick="openClientSigningMode('${escapeHtml(r.token)}', true)" class="px-2.5 py-1 rounded-lg bg-terracotta text-alabaster text-[11px] font-semibold">Buka Borang</button>
               ${waInvite ? `<a href="${waInvite}" target="_blank" class="inline-block px-2.5 py-1 rounded-lg bg-sage text-alabaster text-[11px] font-semibold">WA Jemput</a>` : ''}`
          }
        </td>
      </tr>
    `;
  }).join('');
}

function copyGeneratedConsentMsg() {
  if (lastGeneratedConsentMsg) copyTextToClipboard(lastGeneratedConsentMsg);
}

function openTemplateEditorModal() {
  const tpl = state.consentTemplate || DEFAULT_CONSENT_TEMPLATE;
  document.getElementById('teName').value = tpl.name;
  document.getElementById('teIntro').value = tpl.intro;
  document.getElementById('teQuestions').value = (tpl.questions || []).join('\n');
  document.getElementById('teRisks').value = tpl.risks;
  document.getElementById('teAcks').value = (tpl.acknowledgements || []).join('\n');
  const modal = document.getElementById('templateEditorModal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  refreshIcons();
}

function closeTemplateEditorModal() {
  const modal = document.getElementById('templateEditorModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function openConsentSettingsModal() {
  document.getElementById('csCustomDomain').value = state.consentSettings?.customDomain || '';
  document.getElementById('csWebhookUrl').value = state.consentSettings?.webhookUrl || '';
  const modal = document.getElementById('consentSettingsModal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  refreshIcons();
}

function closeConsentSettingsModal() {
  const modal = document.getElementById('consentSettingsModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function openConsentPdfModal(token) {
  const rec = state.consentRecords.find((r) => r.token === token);
  if (!rec) return;
  const tpl = rec.templateSnapshot || state.consentTemplate || DEFAULT_CONSENT_TEMPLATE;
  const answers = rec.answers || {};

  const qRows = (tpl.questions || []).map((q, idx) => `
    <tr class="border-b border-sandBorder/60">
      <td class="py-2 pr-3">${escapeHtml(q)}</td>
      <td class="py-2 font-semibold text-right whitespace-nowrap">${escapeHtml(answers[idx] || 'Tidak / No')}</td>
    </tr>
  `).join('');

  const ackRows = (tpl.acknowledgements || []).map((a) => `<p class="flex items-start gap-2 text-xs"><span>☑</span><span>${escapeHtml(a)}</span></p>`).join('');

  document.getElementById('printConsentArea').innerHTML = `
    <div class="border-b-2 border-terracotta pb-4">
      <p class="text-[11px] font-bold uppercase tracking-[0.2em] text-terracotta">Sentuhan Jelira &bull; Badr</p>
      <h2 class="text-xl font-serif font-bold text-espresso mt-1">${escapeHtml(rec.templateName || tpl.name)} v${rec.templateVersion || tpl.version}</h2>
      <p class="text-xs text-espresso-light mt-1">${escapeHtml(tpl.intro)}</p>
    </div>
    <div class="space-y-1.5">
      <h3 class="text-xs font-bold uppercase tracking-wider text-terracotta">Maklumat Pelanggan / Client</h3>
      <table class="w-full text-xs border-t border-b border-sandBorder">
        <tr class="border-b border-sandBorder/50"><td class="py-2 text-espresso-muted w-40">Nama / Name</td><td class="py-2 font-bold">${escapeHtml(rec.customerName)}</td></tr>
        <tr><td class="py-2 text-espresso-muted">No. Telefon / Phone</td><td class="py-2 font-semibold">${escapeHtml(rec.phone || '-')}</td></tr>
      </table>
    </div>
    <div class="space-y-1.5">
      <h3 class="text-xs font-bold uppercase tracking-wider text-terracotta">Sejarah Kesihatan / Health History</h3>
      <table class="w-full text-xs">${qRows}</table>
      ${rec.otherHealth ? `<p class="text-xs pt-1"><strong>Lain-lain:</strong> ${escapeHtml(rec.otherHealth)}</p>` : ''}
    </div>
    <div class="space-y-1.5">
      <h3 class="text-xs font-bold uppercase tracking-wider text-terracotta">Risiko &amp; Persetujuan / Risks &amp; Consent</h3>
      <p class="text-xs text-espresso-light leading-relaxed bg-linen p-3 rounded-xl border border-sandBorder">${escapeHtml(tpl.risks)}</p>
    </div>
    <div class="space-y-1.5">
      <h3 class="text-xs font-bold uppercase tracking-wider text-terracotta">Pengesahan / Acknowledgements</h3>
      <div class="space-y-1">${ackRows}</div>
    </div>
    <div class="border-t border-sandBorder pt-4 space-y-2">
      <h3 class="text-xs font-bold uppercase tracking-wider text-terracotta">Tandatangan / Signature</h3>
      ${rec.signatureDataUrl ? `<img src="${rec.signatureDataUrl}" alt="Tandatangan" class="h-24 border border-sandBorder rounded-xl bg-linen p-2" />` : ''}
      <p class="text-xs font-semibold text-espresso">${escapeHtml(rec.customerName)} &bull; ${formatReadableDateTime(rec.signedAt)}</p>
      <p class="text-[11px] text-espresso-muted font-mono">Direkod: ${formatReadableDateTime(rec.signedAt)} | Jenis: drawn | Cap dokumen (SHA-256): ${escapeHtml(rec.documentHash || '-')}</p>
    </div>
  `;

  const modal = document.getElementById('viewConsentPdfModal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  refreshIcons();
}

function closeViewConsentPdfModal() {
  const modal = document.getElementById('viewConsentPdfModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function initSignaturePad() {
  sigCanvas = document.getElementById('signatureCanvas');
  if (!sigCanvas) return;
  const rect = sigCanvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  sigCanvas.width = Math.max(300, rect.width) * ratio;
  sigCanvas.height = Math.max(160, rect.height) * ratio;
  sigCtx = sigCanvas.getContext('2d');
  sigCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
  sigCtx.strokeStyle = '#3B2F2F';
  sigCtx.lineWidth = 2.4;
  sigCtx.lineCap = 'round';
  sigCtx.lineJoin = 'round';
  hasSigned = false;

  const getPos = (ev) => {
    const r = sigCanvas.getBoundingClientRect();
    const touch = ev.touches ? ev.touches[0] : ev;
    return { x: touch.clientX - r.left, y: touch.clientY - r.top };
  };

  const start = (ev) => {
    ev.preventDefault();
    isDrawing = true;
    hasSigned = true;
    const p = getPos(ev);
    sigCtx.beginPath();
    sigCtx.moveTo(p.x, p.y);
  };
  const move = (ev) => {
    if (!isDrawing) return;
    ev.preventDefault();
    const p = getPos(ev);
    sigCtx.lineTo(p.x, p.y);
    sigCtx.stroke();
  };
  const end = () => { isDrawing = false; };

  sigCanvas.onmousedown = start;
  sigCanvas.onmousemove = move;
  window.onmouseup = end;
  sigCanvas.ontouchstart = start;
  sigCanvas.ontouchmove = move;
  sigCanvas.ontouchend = end;
}

function clearSignaturePad() {
  if (!sigCanvas || !sigCtx) return;
  const ratio = window.devicePixelRatio || 1;
  sigCtx.clearRect(0, 0, sigCanvas.width / ratio, sigCanvas.height / ratio);
  hasSigned = false;
}

async function openClientSigningMode(token, fromAdmin = false) {
  let rec = state.consentRecords.find((r) => r.token === token);
  if (!rec && db) {
    const remoteRec = await fetchConsentRecordFromFirestore(token);
    if (remoteRec) {
      rec = remoteRec;
      state.consentRecords.unshift(remoteRec);
    }
  }
  const tpl = rec?.templateSnapshot || state.consentTemplate || DEFAULT_CONSENT_TEMPLATE;

  document.getElementById('adminAppLayout').classList.add('hidden');
  document.getElementById('clientSigningView').classList.remove('hidden');
  document.getElementById('clientAdminBar').classList.toggle('hidden', !fromAdmin);
  document.getElementById('cfReturnAdminBtn').classList.toggle('hidden', !fromAdmin);
  document.getElementById('clientFormCard').classList.remove('hidden');
  document.getElementById('clientSuccessCard').classList.add('hidden');

  document.getElementById('cfToken').value = token;
  document.getElementById('cfTitle').textContent = `${tpl.name} v${tpl.version}`;
  document.getElementById('cfIntro').textContent = tpl.intro;
  document.getElementById('cfName').value = rec ? rec.customerName : '';
  document.getElementById('cfPhone').value = rec ? (rec.phone || '') : '';
  document.getElementById('cfOtherHealth').value = '';
  document.getElementById('cfRisksText').textContent = tpl.risks;

  document.getElementById('cfQuestionsContainer').innerHTML = (tpl.questions || []).map((q, idx) => `
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-linen/70 border border-sandBorder">
      <span class="text-xs text-espresso font-medium">${escapeHtml(q)}</span>
      <div class="flex items-center gap-4 shrink-0 text-xs">
        <label class="flex items-center gap-1.5 cursor-pointer"><input type="radio" name="cfQ_${idx}" value="Tidak / No" checked class="accent-terracotta" /> Tidak / No</label>
        <label class="flex items-center gap-1.5 cursor-pointer"><input type="radio" name="cfQ_${idx}" value="Ya / Yes" class="accent-terracotta" /> Ya / Yes</label>
      </div>
    </div>
  `).join('');

  document.getElementById('cfAcksContainer').innerHTML = (tpl.acknowledgements || []).map((a, idx) => `
    <label class="flex items-start gap-2.5 p-3 rounded-xl bg-linen/60 border border-sandBorder cursor-pointer text-xs text-espresso">
      <input type="checkbox" id="cfAck_${idx}" required class="accent-terracotta mt-0.5 w-4 h-4 shrink-0" />
      <span>${escapeHtml(a)}</span>
    </label>
  `).join('');

  setTimeout(initSignaturePad, 60);
  refreshIcons();
}

function exitClientMode() {
  setClientOnlyMode(false);
  document.getElementById('clientSigningView').classList.add('hidden');
  document.getElementById('adminAppLayout').classList.remove('hidden');
  renderAll();
}

// =========================================================
// DATA DEMO & MASTER RENDER
// =========================================================
function loadDemoData() {
  const dStr = (daysAgo) => {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    return d.toISOString().split('T')[0];
  };
  const prevYear = new Date().getFullYear() - 1;

  state.inventory = [
    { id: 'inv_1', name: 'Minyak Kelapa Fraksinasi', stock: 1200, unit: 'ml', costPerUnit: 0.0650, minStock: 400, leadTime: 5 },
    { id: 'inv_2', name: 'Minyak Pati Lavender', stock: 85, unit: 'ml', costPerUnit: 1.4500, minStock: 60, leadTime: 7 },
    { id: 'inv_3', name: 'Kain Alas Pakai Buang', stock: 18, unit: 'helai', costPerUnit: 1.8000, minStock: 25, leadTime: 4 },
    { id: 'inv_4', name: 'Scrub Garam Bukit & Herba', stock: 650, unit: 'gram', costPerUnit: 0.0950, minStock: 200, leadTime: 5 },
    { id: 'inv_5', name: 'Bilah Cukur Pakai Buang (Steril)', stock: 14, unit: 'pcs', costPerUnit: 3.5000, minStock: 15, leadTime: 4 }
  ];

  state.formulas = [
    { id: 'frm_1', name: 'Urutan Tradisional 90 Minit', type: 'main', price: 150, ingredients: [{ itemId: 'inv_1', qty: 60 }, { itemId: 'inv_3', qty: 1 }] },
    { id: 'frm_2', name: 'Urutan Saraf 60 Minit', type: 'main', price: 120, ingredients: [{ itemId: 'inv_1', qty: 40 }, { itemId: 'inv_2', qty: 2 }, { itemId: 'inv_3', qty: 1 }] },
    { id: 'frm_3', name: 'Pakej Relaksasi 2 Jam', type: 'main', price: 220, ingredients: [{ itemId: 'inv_1', qty: 90 }, { itemId: 'inv_2', qty: 4 }, { itemId: 'inv_3', qty: 1 }] },
    { id: 'frm_addon_1', name: 'Scrub Badan', type: 'addon', price: 50, ingredients: [{ itemId: 'inv_4', qty: 80 }] },
    { id: 'frm_addon_2', name: 'Manscaping', type: 'addon', price: 60, ingredients: [{ itemId: 'inv_5', qty: 1 }] },
    { id: 'frm_addon_3', name: 'Rawatan Manhood', type: 'addon', price: 80, ingredients: [{ itemId: 'inv_1', qty: 25 }] }
  ];

  state.clients = [
    { id: 'cli_1', name: 'Muhamad Luqman Hakim Bin Hafizul Azly', phone: '601110521832', email: 'luqman.hakim@emel.my', address: 'Wangsa Maju, KL', notes: 'Suka tekanan sederhana-kuat', pdpaConsent: true, marketingConsent: true },
    { id: 'cli_2', name: 'Amirul Hakim', phone: '60192233445', email: 'amirul.h@emel.my', address: 'Setiawangsa, KL', notes: 'House Call biasa waktu malam', pdpaConsent: true, marketingConsent: true },
    { id: 'cli_3', name: 'Syafiq Roslan', phone: '60178899001', email: '', address: '', notes: 'Fokus pinggang', pdpaConsent: true, marketingConsent: true },
    { id: 'cli_4', name: 'Farhan Aziz', phone: '', email: '', address: 'Ampang', notes: 'Terlupa beri telefon & emel', pdpaConsent: false, marketingConsent: true },
    { id: 'cli_5', name: 'Danial Iskandar', phone: '60126677889', email: '', address: '', notes: '', pdpaConsent: true, marketingConsent: true },
    { id: 'cli_6', name: 'Hafizuddin Razak', phone: '60189900112', email: 'hafiz.razak@emel.my', address: 'Batu Caves', notes: '', pdpaConsent: true, marketingConsent: true },
    { id: 'cli_7', name: 'Remy', phone: '60134455667', email: '', address: '', notes: 'Menunggu E-Consent', pdpaConsent: false, marketingConsent: true }
  ];

  state.sales = [
    { id: 101, receiptNo: 'INV-202612-003', date: dStr(2), customer: 'Muhamad Luqman Hakim Bin Hafizul Azly', phone: '601110521832', email: 'luqman.hakim@emel.my', source: 'Instagram', sessionType: 'Incall', formulaId: 'frm_1', serviceName: 'Urutan Tradisional 90 Minit', addonIds: ['frm_addon_1'], addons: [{ id: 'frm_addon_1', name: 'Scrub Badan', price: 50 }], paymentMethod: 'DuitNow QR', outcallFee: 0, tips: 20, discountType: 'RM', discountValue: 0, discountAmount: 0, amount: 220, notes: 'Fokus bahu & pinggang', deducted: [] },
    { id: 102, receiptNo: 'INV-202612-002', date: dStr(5), customer: 'Amirul Hakim', phone: '60192233445', email: 'amirul.h@emel.my', source: 'TikTok', sessionType: 'House Call', formulaId: 'frm_3', serviceName: 'Pakej Relaksasi 2 Jam', addonIds: ['frm_addon_2', 'frm_addon_3'], addons: [{ id: 'frm_addon_2', name: 'Manscaping', price: 60 }, { id: 'frm_addon_3', name: 'Rawatan Manhood', price: 80 }], paymentMethod: 'Bank Transfer', outcallFee: 30, tips: 0, discountType: 'RM', discountValue: 0, discountAmount: 0, amount: 390, notes: 'Outcall Setiawangsa', deducted: [] },
    { id: 103, receiptNo: 'INV-202611-004', date: dStr(27), customer: 'Syafiq Roslan', phone: '60178899001', email: '', source: 'WhatsApp / Rujukan', sessionType: 'Incall', formulaId: 'frm_2', serviceName: 'Urutan Saraf 60 Minit', addonIds: [], addons: [], paymentMethod: 'Tunai', outcallFee: 0, tips: 10, discountType: 'RM', discountValue: 0, discountAmount: 0, amount: 130, notes: 'Hampir sebulan (< 30 hari)', deducted: [] },
    { id: 104, receiptNo: 'INV-202611-002', date: dStr(42), customer: 'Farhan Aziz', phone: '', email: '', source: 'Google Maps', sessionType: 'House Call', formulaId: 'frm_1', serviceName: 'Urutan Tradisional 90 Minit', addonIds: [], addons: [], paymentMethod: 'DuitNow QR', outcallFee: 20, tips: 0, discountType: 'RM', discountValue: 0, discountAmount: 0, amount: 170, notes: '2 bulan (< 60 hari)', deducted: [] },
    { id: 105, receiptNo: 'INV-202610-001', date: dStr(75), customer: 'Danial Iskandar', phone: '60126677889', email: '', source: 'Facebook Ads', sessionType: 'Incall', formulaId: 'frm_2', serviceName: 'Urutan Saraf 60 Minit', addonIds: [], addons: [], paymentMethod: 'Kad Kredit/Debit', outcallFee: 0, tips: 0, discountType: 'RM', discountValue: 0, discountAmount: 0, amount: 120, notes: '3 bulan (< 90 hari)', deducted: [] },
    { id: 106, receiptNo: 'INV-202609-001', date: dStr(105), customer: 'Hafizuddin Razak', phone: '60189900112', email: 'hafiz.razak@emel.my', source: 'Instagram', sessionType: 'House Call', formulaId: 'frm_3', serviceName: 'Pakej Relaksasi 2 Jam', addonIds: [], addons: [], paymentMethod: 'Bank Transfer', outcallFee: 30, tips: 0, discountType: 'RM', discountValue: 0, discountAmount: 0, amount: 250, notes: 'Kritikal (>= 90 hari)', deducted: [] },
    { id: 107, receiptNo: `INV-${prevYear}11-001`, date: `${prevYear}-11-18`, customer: 'Amirul Hakim', phone: '60192233445', email: 'amirul.h@emel.my', source: 'TikTok', sessionType: 'Incall', formulaId: 'frm_1', serviceName: 'Urutan Tradisional 90 Minit', addonIds: [], addons: [], paymentMethod: 'DuitNow QR', outcallFee: 0, tips: 0, discountType: 'RM', discountValue: 0, discountAmount: 0, amount: 150, notes: `Rekod Tahun ${prevYear}`, deducted: [] }
  ];

  state.expenses = [
    { id: 201, date: dStr(4), category: 'Bahan/Bekalan', amount: 185, notes: 'Restock Minyak Kelapa & Lavender' },
    { id: 202, date: dStr(9), category: 'Pengangkutan/Outcall', amount: 65, notes: 'Minyak & Tol Outcall Lembah Klang' },
    { id: 203, date: dStr(15), category: 'Utiliti', amount: 120, notes: 'Bil Elektrik & Internet Bilik Rawatan' },
    { id: 204, date: `${prevYear}-12-05`, category: 'Bahan/Bekalan', amount: 140, notes: `Bekalan Tahun ${prevYear}` }
  ];

  state.stockLogs = [
    { id: 301, date: dStr(2), itemId: 'inv_1', itemName: 'Minyak Kelapa Fraksinasi', type: 'OUT', qty: 60, unit: 'ml', ref: 'INV-202612-003' },
    { id: 302, date: dStr(5), itemId: 'inv_1', itemName: 'Minyak Kelapa Fraksinasi', type: 'OUT', qty: 90, unit: 'ml', ref: 'INV-202612-002' },
    { id: 303, date: dStr(5), itemId: 'inv_3', itemName: 'Kain Alas Pakai Buang', type: 'OUT', qty: 12, unit: 'helai', ref: 'Penggunaan Bulanan' },
    { id: 304, date: dStr(6), itemId: 'inv_5', itemName: 'Bilah Cukur Pakai Buang (Steril)', type: 'OUT', qty: 6, unit: 'pcs', ref: 'Sesi Manscaping' }
  ];

  state.consentRecords = [
    {
      token: 'cs_luqman_a29f08fe1a8bfc2f',
      customerName: 'Muhamad Luqman Hakim Bin Hafizul Azly',
      phone: '601110521832',
      status: 'SIGNED',
      templateName: 'Borang Persetujuan Rawatan',
      templateVersion: 1,
      templateSnapshot: JSON.parse(JSON.stringify(DEFAULT_CONSENT_TEMPLATE)),
      answers: { 0: 'Tidak / No', 1: 'Tidak / No', 2: 'Tidak / No', 3: 'Tidak / No', 4: 'Tidak / No', 5: 'Tidak / No', 6: 'Tidak / No', 7: 'Tidak / No' },
      otherHealth: '',
      signedAt: '2026-12-13T14:06:00.000Z',
      signedTimestampDisplay: '13/12/2026, 10:06:00 pm',
      documentHash: 'a29f08fe1a8bfc2f',
      createdAt: '2026-12-13T13:55:00.000Z'
    },
    {
      token: 'cs_ea28d7de57079a6cabfaa237875d5211',
      customerName: 'Remy',
      phone: '60134455667',
      status: 'PENDING',
      templateName: 'Borang Persetujuan Rawatan',
      templateVersion: 1,
      templateSnapshot: JSON.parse(JSON.stringify(DEFAULT_CONSENT_TEMPLATE)),
      createdAt: new Date().toISOString()
    }
  ];

  saveState();
  renderAll();
  showToast('Data demo berjaya dimuatkan!');
}

function renderAll() {
  refreshCustomerDatalist();
  populateFormulaDropdowns();
  renderDashboard();
  renderSales();
  renderExpenses();
  renderInventory();
  renderFormulas();
  renderCRM();
  renderLHDN();
  renderConsent();

  // Segar semula tab Pemasaran jika sedang dibuka
  const mktView = document.getElementById('view-marketing');
  if (mktView && !mktView.classList.contains('hidden')) {
    initMarketingTab({
      containerId: 'view-marketing',
      showToast,
      openConfirmModal,
      copyTextToClipboard,
      getLocalState: () => state
    });
  }

  refreshIcons();
}

// =========================================================
// PENGIKATAN EVENT LISTENER BORANG OPERASI
// =========================================================
function bindAppFormListeners() {
  // Cloud Sync Form
  document.getElementById('cloudSyncForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawCfg = document.getElementById('fbConfigInput').value.trim();
    const parsedCfg = parseFirebaseConfigInput(rawCfg);
    if (!parsedCfg || !parsedCfg.apiKey || !parsedCfg.projectId) {
      return showToast('Format firebaseConfig tidak sah. Pastikan mengandungi apiKey dan projectId.', 'error');
    }
    fbConfigStore.firebaseConfig = parsedCfg;
    fbConfigStore.workspaceId = document.getElementById('fbWorkspaceInput').value.trim() || STATIC_WORKSPACE_ID;
    fbConfigStore.autoSync = document.getElementById('fbAutoSyncCheck').checked;
    saveFirebaseConfigStore();

    const ok = await initFirebaseCloud(true);
    if (ok && fbUser && !isStateEmpty(state)) {
      await pushStateToFirestore(true);
    } else if (ok && !fbUser) {
      closeCloudSyncModal();
      openAdminAuthModal();
    }
  });

  // Sales Form
  document.getElementById('salesForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const dateVal = document.getElementById('sDate').value || todayStr;
    const custName = document.getElementById('sCustomer').value.trim();
    const custPhone = normalizePhoneMY(document.getElementById('sPhone').value.trim());
    const custEmail = document.getElementById('sEmail').value.trim();
    const sourceVal = document.getElementById('sSource')?.value || '';
    const fId = document.getElementById('sFormula').value;
    const formula = state.formulas.find((f) => String(f.id) === String(fId));
    const selectedAddons = getSelectedAddonFormulas('sAddonChk');
    const receiptNo = generateReceiptNo(dateVal);
    const skipStockDeduct = Boolean(document.getElementById('sSkipStockDeduct')?.checked);

    const allUsedFormulas = [...(formula ? [formula] : []), ...selectedAddons];
    const deducted = skipStockDeduct ? [] : deductInventoryForFormulas(allUsedFormulas, dateVal, receiptNo);

    const sessionType = document.getElementById('sSessionType').value;
    const outcallFee = sessionType === 'House Call' ? (parseFloat(document.getElementById('sOutcallFee').value) || 0) : 0;
    const saleTips = Math.max(0, parseFloat(document.getElementById('sTips').value) || 0);
    const discountType = document.getElementById('sDiscountType').value || 'RM';
    const discountValue = Math.max(0, parseFloat(document.getElementById('sDiscountValue').value) || 0);
    const finalAmount = parseFloat(document.getElementById('sAmount').value) || 0;
    const addonsTotal = selectedAddons.reduce((sum, a) => sum + Number(a.price || 0), 0);
    const treatmentSubtotal = formula
      ? (Number(formula.price || 0) + addonsTotal)
      : Math.max(0, finalAmount - outcallFee - saleTips + lastAppliedDiscountAmt);
    const discountAmount = computeDiscountAmount(treatmentSubtotal, discountType, discountValue);

    state.sales.unshift({
      id: Date.now(), receiptNo, date: dateVal, customer: custName, phone: custPhone, email: custEmail,
      source: sourceVal, sessionType, formulaId: fId || '', serviceName: formula ? formula.name : 'Rawatan Tersuai',
      addonIds: selectedAddons.map((a) => a.id),
      addons: selectedAddons.map((a) => ({ id: a.id, name: a.name, price: Number(a.price || 0) })),
      paymentMethod: document.getElementById('sPayment').value,
      outcallFee, tips: saleTips, discountType, discountValue, discountAmount, amount: finalAmount,
      notes: document.getElementById('sNotes').value.trim(), deducted, skipStockDeduct
    });

    syncClientFromRecord(custName, custPhone, custEmail, false);
    saveState();
    e.target.reset();
    document.getElementById('sDate').value = todayStr;
    document.getElementById('sOutcallFee').value = '0.00';
    document.getElementById('sOutcallFeeWrap').classList.add('hidden');
    document.getElementById('sTips').value = '0.00';
    document.getElementById('sDiscountType').value = 'RM';
    document.getElementById('sDiscountValue').value = '0';
    document.getElementById('sSkipStockDeduct').checked = false;
    updateDiscountPreviewEl('sDiscountPreview', 0, 'RM', 0);
    lastAppliedOutcallFee = 0; lastAppliedTips = 0; lastAppliedAddonsTotal = 0; lastAppliedDiscountAmt = 0;
    document.getElementById('saleFormulaPreview').classList.add('hidden');
    renderAddonCheckboxes('sAddonsContainer', 'sAddonChk', [], 'onSaleAddonChange');
    renderAll();
    showToast(skipStockDeduct ? `Transaksi ${receiptNo} direkodkan (Tanpa tolak stok)!` : `Transaksi ${receiptNo} berjaya direkodkan!`);
  });

  // Sale Edit Form
  document.getElementById('saleEditForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const sale = state.sales.find((s) => String(s.id) === String(document.getElementById('seId').value));
    if (!sale) return;

    const newDate = document.getElementById('seDate').value || todayStr;
    const newFormulaId = document.getElementById('seFormula').value || '';
    const newAddons = getSelectedAddonFormulas('seAddonChk');
    const newAddonIds = newAddons.map((a) => a.id);
    const oldSkipStock = Boolean(sale.skipStockDeduct);
    const newSkipStock = Boolean(document.getElementById('seSkipStockDeduct')?.checked);
    const formulaChanged = String(sale.formulaId || '') !== String(newFormulaId) ||
      JSON.stringify((sale.addonIds || []).map(String).sort()) !== JSON.stringify(newAddonIds.map(String).sort());

    const newFormula = state.formulas.find((f) => String(f.id) === String(newFormulaId));
    const allNewFormulas = [...(newFormula ? [newFormula] : []), ...newAddons];

    if (oldSkipStock && newSkipStock) sale.deducted = [];
    else if (!oldSkipStock && newSkipStock) {
      if (sale.deducted?.length) restockDeductedItems(sale.deducted, newDate, `Pulang Stok (Tukar Tanpa Tolak ${sale.receiptNo})`);
      sale.deducted = [];
    } else if (oldSkipStock && !newSkipStock) {
      sale.deducted = deductInventoryForFormulas(allNewFormulas, newDate, `Sunting ${sale.receiptNo}`);
    } else if (formulaChanged) {
      if (sale.deducted?.length) restockDeductedItems(sale.deducted, newDate, `Pulang Stok (Sunting ${sale.receiptNo})`);
      sale.deducted = deductInventoryForFormulas(allNewFormulas, newDate, `Sunting ${sale.receiptNo}`);
    }

    const sessionType = document.getElementById('seSessionType').value;
    const outcallFee = sessionType === 'House Call' ? (parseFloat(document.getElementById('seOutcallFee').value) || 0) : 0;
    const editTips = Math.max(0, parseFloat(document.getElementById('seTips').value) || 0);
    const editDiscType = document.getElementById('seDiscountType').value || 'RM';
    const editDiscVal = Math.max(0, parseFloat(document.getElementById('seDiscountValue').value) || 0);
    const editFinalAmt = parseFloat(document.getElementById('seAmount').value) || 0;
    const editAddonsTotal = newAddons.reduce((sum, a) => sum + Number(a.price || 0), 0);
    const editTreatmentSubtotal = newFormula
      ? (Number(newFormula.price || 0) + editAddonsTotal)
      : Math.max(0, editFinalAmt - outcallFee - editTips + lastAppliedEditDiscountAmt);

    Object.assign(sale, {
      skipStockDeduct: newSkipStock, formulaId: newFormulaId,
      serviceName: newFormula ? newFormula.name : 'Rawatan Tersuai',
      addonIds: newAddonIds, addons: newAddons.map((a) => ({ id: a.id, name: a.name, price: Number(a.price || 0) })),
      date: newDate, customer: document.getElementById('seCustomer').value.trim(),
      phone: normalizePhoneMY(document.getElementById('sePhone').value.trim()),
      email: document.getElementById('seEmail').value.trim(),
      source: document.getElementById('seSource')?.value || sale.source || '',
      sessionType, paymentMethod: document.getElementById('sePayment').value,
      outcallFee, tips: editTips, discountType: editDiscType, discountValue: editDiscVal,
      discountAmount: computeDiscountAmount(editTreatmentSubtotal, editDiscType, editDiscVal),
      amount: editFinalAmt, notes: document.getElementById('seNotes').value.trim()
    });

    syncClientFromRecord(sale.customer, sale.phone, sale.email, false);
    saveState();
    closeSaleEditModal();
    renderAll();
    showToast(`Transaksi ${sale.receiptNo} dikemas kini!`);
  });

  // Expense Form
  document.getElementById('expenseForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    state.expenses.unshift({
      id: Date.now(),
      date: document.getElementById('eDate').value || todayStr,
      category: document.getElementById('eCategory').value,
      amount: parseFloat(document.getElementById('eAmount').value) || 0,
      notes: document.getElementById('eNotes').value.trim()
    });
    saveState();
    e.target.reset();
    document.getElementById('eDate').value = todayStr;
    renderAll();
    showToast('Rekod perbelanjaan disimpan!');
  });

  // Inventory Form
  document.getElementById('inventoryForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const newItem = {
      id: 'inv_' + Date.now(),
      name: document.getElementById('iName').value.trim(),
      stock: parseFloat(document.getElementById('iStock').value) || 0,
      unit: document.getElementById('iUnit').value,
      costPerUnit: parseFloat(document.getElementById('iCost').value) || 0,
      minStock: parseFloat(document.getElementById('iMin').value) || 0,
      leadTime: parseInt(document.getElementById('iLead').value, 10) || 5
    };
    state.inventory.push(newItem);
    state.stockLogs.unshift({ id: Date.now(), date: todayStr, itemId: newItem.id, itemName: newItem.name, type: 'IN', qty: newItem.stock, unit: newItem.unit, ref: 'Stok Awal' });
    saveState();
    e.target.reset();
    document.getElementById('iMin').value = '200';
    document.getElementById('iLead').value = '5';
    renderAll();
    showToast(`Bahan "${newItem.name}" ditambah ke inventori!`);
  });

  // Restock Form (WAC)
  document.getElementById('restockForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const id = document.getElementById('restockItemId').value;
    const qty = parseFloat(document.getElementById('restockQty').value) || 0;
    const totalPaid = parseFloat(document.getElementById('restockTotalCost').value);
    const note = document.getElementById('restockNote').value.trim() || 'Restock Manual';
    const recordExpense = document.getElementById('restockRecordExpense').checked;
    const item = state.inventory.find((i) => String(i.id) === String(id));
    if (!item || qty <= 0 || isNaN(totalPaid) || totalPaid < 0) {
      return showToast('Sila masukkan kuantiti dan jumlah bayaran sebenar yang sah.', 'error');
    }

    const currentStock = Math.max(0, Number(item.stock || 0));
    const oldCost = Math.max(0, Number(item.costPerUnit || 0));
    const newStock = currentStock + qty;
    const newCostPerUnit = newStock > 0 ? Number((((currentStock * oldCost) + totalPaid) / newStock).toFixed(4)) : oldCost;

    item.stock = newStock;
    item.costPerUnit = newCostPerUnit;
    state.stockLogs.unshift({
      id: Date.now(), date: todayStr, itemId: item.id, itemName: item.name, type: 'IN', qty, unit: item.unit,
      ref: `${note} | Bayar: ${formatRM(totalPaid)} | Kos/Unit Baharu: RM ${newCostPerUnit.toFixed(4)}/${item.unit}`
    });
    if (recordExpense && totalPaid > 0) {
      state.expenses.unshift({
        id: Date.now() + 1, date: todayStr, category: 'Belian Bahan / Stok', amount: totalPaid,
        notes: `Restock ${item.name} (+${qty} ${item.unit}) — ${note}`
      });
    }
    saveState();
    closeRestockModal();
    renderAll();
    showToast(`Stok ${item.name} ditambah (+${qty} ${item.unit}) & Kos WAC RM ${newCostPerUnit.toFixed(4)}/${item.unit}!`);
  });

  // Inventory Edit Form
  document.getElementById('inventoryEditForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const item = state.inventory.find((i) => String(i.id) === String(document.getElementById('ieId').value));
    if (!item) return;
    const oldStock = Number(item.stock || 0);
    const newStock = parseFloat(document.getElementById('ieStock').value) || 0;
    item.name = document.getElementById('ieName').value.trim();
    item.costPerUnit = parseFloat(document.getElementById('ieCost').value) || 0;
    item.unit = document.getElementById('ieUnit').value;
    item.stock = newStock;
    item.minStock = parseFloat(document.getElementById('ieMin').value) || 0;
    item.leadTime = parseInt(document.getElementById('ieLead').value, 10) || 5;

    const diff = newStock - oldStock;
    if (Math.abs(diff) > 0.0001) {
      state.stockLogs.unshift({ id: Date.now(), date: todayStr, itemId: item.id, itemName: item.name, type: diff > 0 ? 'IN' : 'OUT', qty: Math.abs(diff), unit: item.unit, ref: 'Pelarasan Manual (Sunting)' });
    }
    saveState();
    closeInventoryEditModal();
    renderAll();
    showToast(`Inventori "${item.name}" dikemas kini!`);
  });

  // Formula Create & Edit Forms
  document.getElementById('formulaForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const newFormula = {
      id: 'frm_' + Date.now(),
      name: document.getElementById('fName').value.trim(),
      type: document.getElementById('fType').value || 'main',
      price: parseFloat(document.getElementById('fPrice').value) || 0,
      ingredients: readIngredientRows('formulaIngredientsContainer')
    };
    state.formulas.push(newFormula);
    saveState();
    e.target.reset();
    document.getElementById('formulaIngredientsContainer').innerHTML = '';
    addFormulaIngredientRow();
    renderAll();
    showToast(`Formula "${newFormula.name}" disimpan!`);
  });

  document.getElementById('formulaEditForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fm = state.formulas.find((f) => String(f.id) === String(document.getElementById('feId').value));
    if (!fm) return;
    fm.name = document.getElementById('feName').value.trim();
    fm.type = document.getElementById('feType').value || 'main';
    fm.price = parseFloat(document.getElementById('fePrice').value) || 0;
    fm.ingredients = readIngredientRows('feIngredientsContainer');
    saveState();
    closeFormulaEditModal();
    renderAll();
    showToast(`Formula "${fm.name}" dikemas kini!`);
  });

  // CRM Client Edit Form
  document.getElementById('clientEditForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const origName = document.getElementById('ceOriginalName').value.trim();
    const newName = document.getElementById('ceName').value.trim();
    const newPhone = normalizePhoneMY(document.getElementById('cePhone').value.trim());
    const newEmail = document.getElementById('ceEmail').value.trim();
    const newAddress = document.getElementById('ceAddress').value.trim();
    const newNotes = document.getElementById('ceNotes').value.trim();
    const pdpa = document.getElementById('cePdpaConsent').checked;
    const mkt = document.getElementById('ceMarketingConsent').checked;
    const syncName = document.getElementById('ceSyncName').checked;

    const client = findClientByName(origName || newName);
    if (client) {
      Object.assign(client, { name: newName, phone: newPhone, email: newEmail, address: newAddress, notes: newNotes, pdpaConsent: pdpa, marketingConsent: mkt });
    } else {
      state.clients.push({ id: 'cli_' + Date.now(), name: newName, phone: newPhone, email: newEmail, address: newAddress, notes: newNotes, pdpaConsent: pdpa, marketingConsent: mkt, createdAt: new Date().toISOString() });
    }

    if (origName && syncName) {
      const key = origName.toLowerCase();
      state.sales.forEach((s) => {
        if ((s.customer || '').trim().toLowerCase() === key) { s.customer = newName; if (newPhone) s.phone = newPhone; if (newEmail) s.email = newEmail; }
      });
      state.consentRecords.forEach((r) => {
        if ((r.customerName || '').trim().toLowerCase() === key) { r.customerName = newName; if (newPhone) r.phone = newPhone; }
      });
    }
    saveState();
    closeClientModal();
    renderAll();
    showToast(`Profil "${newName}" berjaya disimpan!`);
  });

  // E-Consent Generate, Template, Settings & Client Submit Forms
  document.getElementById('giveConsentForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('gcName').value.trim();
    const phone = normalizePhoneMY(document.getElementById('gcPhone').value.trim());
    const tpl = state.consentTemplate || DEFAULT_CONSENT_TEMPLATE;
    const randHex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
    const token = `cs_${randHex}`;

    const rec = {
      token, customerName: name, phone, status: 'PENDING',
      templateName: tpl.name, templateVersion: tpl.version,
      templateSnapshot: JSON.parse(JSON.stringify(tpl)),
      createdAt: new Date().toISOString()
    };

    state.consentRecords.unshift(rec);
    syncClientFromRecord(name, phone, '', false);
    saveState();
    if (db && fbUser) saveConsentRecordToFirestore(rec);

    const signUrl = buildConsentSignUrl(token);
    lastGeneratedConsentMsg = buildConsentInviteMsg(name, tpl.name, signUrl);

    document.getElementById('gcTokenBadge').textContent = token.slice(0, 18) + '...';
    document.getElementById('gcMessagePreview').textContent = lastGeneratedConsentMsg;
    document.getElementById('gcWaLink').href = `https://wa.me/${phone}?text=${encodeURIComponent(lastGeneratedConsentMsg)}`;
    document.getElementById('gcOpenClientBtn').onclick = () => openClientSigningMode(token, true);
    document.getElementById('generatedConsentBox').classList.remove('hidden');

    e.target.reset();
    renderAll();
    showToast(`Pautan E-Consent untuk ${name} berjaya dijana!`);
  });

  document.getElementById('templateEditorForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const prev = state.consentTemplate || DEFAULT_CONSENT_TEMPLATE;
    state.consentTemplate = {
      ...prev,
      name: document.getElementById('teName').value.trim(),
      version: Number(prev.version || 1) + 1,
      intro: document.getElementById('teIntro').value.trim(),
      questions: document.getElementById('teQuestions').value.split('\n').map((s) => s.trim()).filter(Boolean),
      risks: document.getElementById('teRisks').value.trim(),
      acknowledgements: document.getElementById('teAcks').value.split('\n').map((s) => s.trim()).filter(Boolean)
    };
    saveState();
    closeTemplateEditorModal();
    renderConsent();
    showToast(`Templat dikemas kini ke versi v${state.consentTemplate.version}!`);
  });

  document.getElementById('consentSettingsForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    state.consentSettings = {
      customDomain: document.getElementById('csCustomDomain').value.trim(),
      webhookUrl: document.getElementById('csWebhookUrl').value.trim()
    };
    saveState();
    closeConsentSettingsModal();
    showToast('Tetapan Domain & Webhook disimpan!');
  });

  document.getElementById('clientConsentForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!hasSigned) return showToast('Sila turunkan tandatangan anda terlebih dahulu.', 'error');

    const token = document.getElementById('cfToken').value;
    let rec = state.consentRecords.find((r) => r.token === token);
    const tpl = rec?.templateSnapshot || state.consentTemplate || DEFAULT_CONSENT_TEMPLATE;
    const name = document.getElementById('cfName').value.trim();
    const phone = normalizePhoneMY(document.getElementById('cfPhone').value.trim());
    const otherHealth = document.getElementById('cfOtherHealth').value.trim();

    const answers = {};
    (tpl.questions || []).forEach((_, idx) => {
      const checked = document.querySelector(`input[name="cfQ_${idx}"]:checked`);
      answers[idx] = checked ? checked.value : 'Tidak / No';
    });

    const now = new Date();
    const signedAt = now.toISOString();
    const tsDisplay = formatConsentTimestamp(now);
    const sigDataUrl = sigCanvas ? sigCanvas.toDataURL('image/png') : '';
    const docHash = await computeSha256Short(`${token}|${name}|${phone}|${signedAt}|${JSON.stringify(answers)}`);

    if (!rec) {
      rec = { token, templateName: tpl.name, templateVersion: tpl.version, templateSnapshot: JSON.parse(JSON.stringify(tpl)), createdAt: signedAt };
      state.consentRecords.unshift(rec);
    }

    Object.assign(rec, {
      customerName: name, phone, answers, otherHealth,
      signatureDataUrl: sigDataUrl, signedAt, signedTimestampDisplay: tsDisplay,
      documentHash: docHash, status: 'SIGNED'
    });

    syncClientFromRecord(name, phone, '', true);
    saveState(isClientOnlyMode);
    await saveConsentRecordToFirestore(rec);

    const confirmMsg = buildConsentConfirmMsg(name, tsDisplay, rec.templateName || tpl.name);
    document.getElementById('cfSuccessMsg').textContent = confirmMsg;
    document.getElementById('cfSuccessHash').textContent = docHash;
    document.getElementById('cfWaConfirmBtn').href = `https://wa.me/${phone}?text=${encodeURIComponent(confirmMsg)}`;
    document.getElementById('clientFormCard').classList.add('hidden');
    document.getElementById('clientSuccessCard').classList.remove('hidden');

    const webhookUrl = (state.consentSettings?.webhookUrl || '').trim();
    const whEl = document.getElementById('cfWebhookStatus');
    if (webhookUrl) {
      try {
        await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone, message: confirmMsg, name, signedAt: tsDisplay, documentHash: docHash })
        });
        whEl.textContent = 'Notifikasi auto-WhatsApp telah dihantar melalui Webhook.';
        whEl.classList.remove('hidden');
      } catch (_err) {
        whEl.classList.add('hidden');
      }
    } else {
      whEl.classList.add('hidden');
    }
    refreshIcons();
  });
}

// =========================================================
// DEDAHKAN FUNGSI KE WINDOW (SOKONGAN INLINE HANDLER HTML)
// =========================================================
Object.assign(window, {
  toggleSidebar, switchTab, loadDemoData, confirmClearAllData,
  openCloudSyncModal, closeCloudSyncModal, pullStateFromFirestore, disconnectFirebaseCloud,
  closeConfirmModal, restoreEmergencySnapshot,
  autoFillSalePhone, onSessionTypeChange, onSaleFormulaChange, onSaleAddonChange,
  recalcSaleAmount, updateSaleDeductionPreview, renderSales,
  openSaleEditModal, closeSaleEditModal, onEditSaleSessionTypeChange, onEditSaleFormulaChange,
  recalcEditSaleAmount, deleteSale,
  deleteExpense,
  openRestockModal, closeRestockModal, updateRestockWacPreview,
  openInventoryEditModal, closeInventoryEditModal, deleteInventoryItem,
  addFormulaIngredientRow, addEditFormulaIngredientRow,
  openFormulaEditModal, closeFormulaEditModal, updateEditFormulaLiveSummary,
  duplicateFormula, deleteFormula,
  setCrmFilter, renderCRM, openClientModal, closeClientModal, exportClientDataPDPA, anonymizeClientPDPA,
  renderLHDN, exportLhdnCSV, backupJSON, restoreJSON,
  autoFillConsentPhone, copyGeneratedConsentMsg, renderConsent,
  openTemplateEditorModal, closeTemplateEditorModal,
  openConsentSettingsModal, closeConsentSettingsModal,
  openConsentPdfModal, closeViewConsentPdfModal,
  openClientSigningMode, exitClientMode, clearSignaturePad,
  // Fungsi daripada auth.js
  openSecurityModal, closeSecurityModal, lockAdminNow, disableAdminLock,
  generateStaticPinHash, copyStaticPinHash, exportEncryptedBackup, importEncryptedBackup,
  openAdminAuthOrSecurity, openAdminAuthModal, closeAdminAuthModal, resetAdminAuthModalStep,
  adminSignOut, openTotpEnrollModal, closeTotpEnrollModal,
  sendAdminEmailVerification, refreshTotpEnrollEligibility, copyTotpSecretKey, confirmUnenrollMfa
});

// =========================================================
// INISIALISASI APLIKASI (BOOTSTRAP)
// =========================================================
async function bootstrapApp() {
  const sDateEl = document.getElementById('sDate');
  const eDateEl = document.getElementById('eDate');
  if (sDateEl) sDateEl.value = todayStr;
  if (eDateEl) eDateEl.value = todayStr;

  configureAuthCallbacks({
    showToast,
    openConfirmModal,
    copyTextToClipboard,
    openCloudSyncModal,
    onAdminSignedIn: () => attachFirestoreListeners(),
    onAdminSignedOut: () => stopFirestoreListeners(),
    onCloudStatusUpdate: (st) => updateCloudStatusUI(st),
    getAppState: () => state,
    saveEmergencySnapshot: (st) => saveEmergencySnapshot(st),
    applyDecryptedState: (decoded) => {
      state = { ...state, ...decoded };
      normalizeLoadedState();
      saveState();
      renderAll();
    }
  });

  bindAuthEventListeners();
  bindAppFormListeners();

  const consentToken = getConsentTokenFromUrl();
  detectClientOnlyMode();

  loadState();
  addFormulaIngredientRow();
  renderAll();

  await initFirebaseCloud(false);

  if (consentToken) {
    await openClientSigningMode(consentToken, false);
  } else {
    initSecurityLock();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapApp);
} else {
  bootstrapApp();
}
