/**
 * js/firebase.js
 * =========================================================
 * Modul teras Firebase v11.6.1 untuk NiagaTrack SaaS.
 * Mengurus konfigurasi (firebaseConfig), inisialisasi app,
 * Firebase Auth, dan Cloud Firestore sebagai modul ES.
 * =========================================================
 */

import {
  initializeApp,
  getApps,
  deleteApp
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js';
import {
  getFirestore,
  initializeFirestore
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js';

// Kunci simpanan tempatan & tetapan statik (pilihan untuk GitHub Pages)
export const FIREBASE_CFG_KEY = 'niagatrack_firebase_cfg_v1';
export const STATIC_WORKSPACE_ID = 'sentuhan-jelira';

/**
 * Pilihan GitHub Pages Static HTML:
 * Tampal objek firebaseConfig anda di sini jika mahu pautan pelanggan
 * (?consent=cs_...) bersambung terus ke Firestore secara automatik.
 * Biarkan null jika konfigurasi dimasukkan melalui modal Cloud Sync.
 */
export const STATIC_FIREBASE_CONFIG = null;

// Storan konfigurasi yang diselaraskan dengan localStorage
export let fbConfigStore = {
  firebaseConfig: null,
  workspaceId: STATIC_WORKSPACE_ID,
  autoSync: true,
  lastSynced: ''
};

// Eksport live-bindings untuk digunakan oleh modul lain (auth.js, db.js, dll.)
export let firebaseConfig = null;
export let app = null;
export let auth = null;
export let db = null;
export let fbAppId = STATIC_WORKSPACE_ID;

/**
 * Menyemak sama ada dua konfigurasi Firebase merujuk kepada projek yang sama
 * supaya instance [DEFAULT] tidak dipadam dan dicipta semula tanpa keperluan.
 * @param {object|null} a
 * @param {object|null} b
 * @returns {boolean}
 */
function isSameFirebaseConfig(a, b) {
  if (!a || !b) return false;
  return (
    String(a.apiKey || '') === String(b.apiKey || '') &&
    String(a.projectId || '') === String(b.projectId || '') &&
    String(a.appId || '') === String(b.appId || '')
  );
}

/**
 * Memulakan Firestore dengan auto-detect long polling bagi mengelakkan ralat
 * Chrome QUIC (ERR_QUIC_PROTOCOL_ERROR) dan WebChannel 400 Bad Request.
 * @param {object} firebaseApp
 * @returns {object}
 */
function createFirestoreInstance(firebaseApp) {
  try {
    return initializeFirestore(firebaseApp, {
      experimentalAutoDetectLongPolling: true,
      useFetchStreams: false
    });
  } catch (_err) {
    return getFirestore(firebaseApp);
  }
}

/**
 * Menghuraikan input firebaseConfig sama ada dalam format JSON ketat
 * atau objek JavaScript yang disalin terus daripada Firebase Console.
 * @param {string} rawText
 * @returns {object|null}
 */
export function parseFirebaseConfigInput(rawText) {
  const txt = String(rawText || '').trim();
  if (!txt) return null;

  const match = txt.match(/\{[\s\S]*\}/);
  const body = match ? match[0] : txt;

  try {
    return JSON.parse(body);
  } catch (_err) {
    try {
      const normalized = body
        .replace(/\/\/.*$/gm, '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/'/g, '"')
        .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
        .replace(/,\s*([}\]])/g, '$1');
      return JSON.parse(normalized);
    } catch (_err2) {
      return null;
    }
  }
}

/**
 * Membersihkan workspaceId supaya selamat digunakan sebagai segmen laluan Firestore.
 * @param {string} rawId
 * @returns {string}
 */
export function sanitizeWorkspaceId(rawId) {
  return String(rawId || STATIC_WORKSPACE_ID).replace(/[^a-zA-Z0-9_-]/g, '_');
}

/**
 * Memuatkan konfigurasi Firebase daripada localStorage, persekitaran global,
 * atau pemalar STATIC_FIREBASE_CONFIG.
 * @returns {object} fbConfigStore
 */
export function loadFirebaseConfigStore() {
  try {
    const raw = localStorage.getItem(FIREBASE_CFG_KEY);
    if (raw) {
      fbConfigStore = { ...fbConfigStore, ...JSON.parse(raw) };
    }
  } catch (err) {
    console.warn('[Firebase] Gagal membaca konfigurasi tempatan:', err);
  }

  // Sokongan pemboleh ubah persekitaran sekiranya wujud
  if (typeof globalThis.__firebase_config !== 'undefined' && globalThis.__firebase_config) {
    try {
      const envCfg = typeof globalThis.__firebase_config === 'string'
        ? JSON.parse(globalThis.__firebase_config)
        : globalThis.__firebase_config;
      if (envCfg && envCfg.apiKey) {
        fbConfigStore.firebaseConfig = envCfg;
        fbConfigStore.workspaceId = typeof globalThis.__app_id !== 'undefined'
          ? globalThis.__app_id
          : (fbConfigStore.workspaceId || STATIC_WORKSPACE_ID);
      }
    } catch (err) {
      console.warn('[Firebase] Konfigurasi persekitaran tidak sah:', err);
    }
  } else if (STATIC_FIREBASE_CONFIG && STATIC_FIREBASE_CONFIG.apiKey && !fbConfigStore.firebaseConfig) {
    fbConfigStore.firebaseConfig = STATIC_FIREBASE_CONFIG;
    fbConfigStore.workspaceId = STATIC_WORKSPACE_ID;
  }

  firebaseConfig = fbConfigStore.firebaseConfig || null;
  fbAppId = (typeof globalThis.__app_id !== 'undefined' && globalThis.__app_id)
    ? globalThis.__app_id
    : sanitizeWorkspaceId(fbConfigStore.workspaceId);

  return fbConfigStore;
}

/**
 * Menyimpan konfigurasi semasa ke localStorage.
 */
export function saveFirebaseConfigStore() {
  try {
    localStorage.setItem(FIREBASE_CFG_KEY, JSON.stringify(fbConfigStore));
  } catch (err) {
    console.warn('[Firebase] Gagal menyimpan konfigurasi ke localStorage:', err);
  }
}

/**
 * Memulakan atau memulakan semula instance Firebase (app, auth, db).
 * @param {object|null} overrideConfig - Konfigurasi baharu (pilihan)
 * @param {string|null} overrideWorkspaceId - ID ruang kerja baharu (pilihan)
 * @returns {Promise<{app: object|null, auth: object|null, db: object|null, fbAppId: string}>}
 */
export async function initFirebaseCore(overrideConfig = null, overrideWorkspaceId = null) {
  if (overrideConfig) {
    fbConfigStore.firebaseConfig = overrideConfig;
  }
  if (overrideWorkspaceId) {
    fbConfigStore.workspaceId = overrideWorkspaceId;
  }

  loadFirebaseConfigStore();
  const cfg = fbConfigStore.firebaseConfig;

  if (!cfg || !cfg.apiKey || !cfg.projectId) {
    app = null;
    auth = null;
    db = null;
    firebaseConfig = null;
    return { app, auth, db, fbAppId };
  }

  // Jika instance [DEFAULT] dengan konfigurasi sama sudah aktif, guna semula terus
  // (mengelakkan ralat app/app-deleted & memutuskan sambungan Listen stream sedia ada)
  if (app && auth && db && getApps().length > 0 && isSameFirebaseConfig(firebaseConfig, cfg)) {
    fbAppId = (typeof globalThis.__app_id !== 'undefined' && globalThis.__app_id)
      ? globalThis.__app_id
      : sanitizeWorkspaceId(fbConfigStore.workspaceId);
    return { app, auth, db, fbAppId };
  }

  try {
    // Padam aplikasi Firebase sedia ada hanya apabila konfigurasi benar-benar berubah
    const existingApps = getApps();
    for (const existing of existingApps) {
      await deleteApp(existing);
    }

    firebaseConfig = cfg;
    app = initializeApp(cfg);
    auth = getAuth(app);
    db = createFirestoreInstance(app);
    fbAppId = (typeof globalThis.__app_id !== 'undefined' && globalThis.__app_id)
      ? globalThis.__app_id
      : sanitizeWorkspaceId(fbConfigStore.workspaceId);

    return { app, auth, db, fbAppId };
  } catch (err) {
    console.error('[Firebase] Ralat inisialisasi teras:', err);
    app = null;
    auth = null;
    db = null;
    throw err;
  }
}

/**
 * Memutuskan dan membersihkan semua instance Firebase serta storan konfigurasi.
 */
export async function resetFirebaseInstances() {
  try {
    const existingApps = getApps();
    for (const existing of existingApps) {
      await deleteApp(existing);
    }
  } catch (err) {
    console.warn('[Firebase] Ralat memadam instance aplikasi:', err);
  }

  app = null;
  auth = null;
  db = null;
  firebaseConfig = null;
  fbAppId = STATIC_WORKSPACE_ID;
  fbConfigStore = {
    firebaseConfig: null,
    workspaceId: STATIC_WORKSPACE_ID,
    autoSync: true,
    lastSynced: ''
  };

  try {
    localStorage.removeItem(FIREBASE_CFG_KEY);
  } catch (_err) {}
}

/**
 * Inisialisasi pantas sewaktu modul dimuatkan sekiranya firebaseConfig
 * sudah tersedia (supaya eksport app, auth, db terus sedia dipakai).
 */
loadFirebaseConfigStore();
if (firebaseConfig && firebaseConfig.apiKey && firebaseConfig.projectId) {
  try {
    const existingApps = getApps();
    app = existingApps.length ? existingApps[0] : initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = createFirestoreInstance(app);
  } catch (err) {
    console.warn('[Firebase] Auto-inisialisasi awal ditangguhkan:', err);
  }
}
