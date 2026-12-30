/**
 * js/auth.js
 * =========================================================
 * Modul Pengesahan & Keselamatan untuk NiagaTrack SaaS:
 * 1. Pengesanan Mod Pelanggan (isClientOnlyMode)
 * 2. Enjin Kriptografi Argon2id (hash-wasm) + SHA-256 + AES-256-GCM
 * 3. Kunci Akses Admin Tempatan (PIN / Kata Laluan Argon2id)
 * 4. Log Masuk Admin Firebase (Email/Password + Native MFA TOTP)
 * 5. Pendaftaran QR Code Authenticator TOTP (Sekali Sahaja)
 * =========================================================
 */

import {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  multiFactor,
  TotpMultiFactorGenerator,
  getMultiFactorResolver,
  sendEmailVerification,
  reload
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js';

import {
  auth,
  fbConfigStore
} from './firebase.js';

// =========================================================
// PEMALAR KESELAMATAN & STATUS MODUL
// =========================================================
export const SECURITY_KEY = 'niagatrack_sha256_security_v1';

/**
 * Pilihan GitHub Pages Static HTML:
 * Tampal hash Argon2id ($argon2id$...) atau SHA-256 (64 aksara hex)
 * untuk mengunci paparan Admin secara kekal pada pelayar awam.
 */
export const STATIC_GITHUB_PIN_HASH = '';

// Status Mod Pelanggan (?consent=cs_...)
export let isClientOnlyMode = false;

// Status Sesi Admin & MFA Firebase
export let fbUser = null;
let fbUnsubAuth = null;
let pendingMfaResolver = null;
let pendingMfaHint = null;
let pendingTotpSecret = null;

// Callback UI/Aplikasi yang boleh disuntik oleh modul utama (app.js / main.js)
const callbacks = {
  showToast: (msg, _type = 'success') => console.log('[Toast]', msg),
  openConfirmModal: (_title, _msg, onConfirm) => { if (typeof onConfirm === 'function') onConfirm(); },
  copyTextToClipboard: async (text) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(String(text || ''));
      }
    } catch (_err) {}
  },
  openCloudSyncModal: () => {},
  onAdminSignedIn: (_user) => {},
  onAdminSignedOut: () => {},
  onCloudStatusUpdate: (_state) => {},
  getAppState: () => ({}),
  applyDecryptedState: (_decoded) => {},
  saveEmergencySnapshot: (_st) => {}
};

/**
 * Menyambungkan fungsi callback daripada modul utama (UI, Firestore Sync, State).
 * @param {object} customCallbacks
 */
export function configureAuthCallbacks(customCallbacks = {}) {
  Object.assign(callbacks, customCallbacks);
}

// =========================================================
// 1. PENGESAHAN MOD PELANGGAN (isClientOnlyMode)
// =========================================================

/**
 * Mengambil token E-Consent daripada parameter URL (?consent=cs_...).
 * @returns {string|null}
 */
export function getConsentTokenFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('consent');
  } catch (_err) {
    return null;
  }
}

/**
 * Mengesan sama ada aplikasi sedang dibuka dalam Mod Pelanggan (E-Consent).
 * Pautan pelanggan tidak meminta PIN Argon2id atau log masuk Admin/MFA.
 * @returns {boolean}
 */
export function detectClientOnlyMode() {
  isClientOnlyMode = Boolean(getConsentTokenFromUrl());
  return isClientOnlyMode;
}

/**
 * Mengemas kini status isClientOnlyMode secara manual (cth: keluar pratonton admin).
 * @param {boolean} flag
 */
export function setClientOnlyMode(flag) {
  isClientOnlyMode = Boolean(flag);
}

// =========================================================
// 2. ENJIN KRIPTOGRAFI: SHA-256, ARGON2ID (hash-wasm) & AES-GCM
// =========================================================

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

/**
 * Pure-JS RFC 6234 SHA-256 fallback (memastikan SHA-256 sentiasa aktif walau tanpa HTTPS).
 * @param {string} str
 * @returns {string}
 */
export function sha256PureJS(str) {
  const bytes = new TextEncoder().encode(String(str));
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  let H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const rotr = (n, x) => (x >>> n) | (x << (32 - n));
  const W = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(7, W[i - 15]) ^ rotr(18, W[i - 15]) ^ (W[i - 15] >>> 3);
      const s1 = rotr(17, W[i - 2]) ^ rotr(19, W[i - 2]) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ ((~e) & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H = [
      (H[0] + a) >>> 0, (H[1] + b) >>> 0, (H[2] + c) >>> 0, (H[3] + d) >>> 0,
      (H[4] + e) >>> 0, (H[5] + f) >>> 0, (H[6] + g) >>> 0, (H[7] + h) >>> 0
    ];
  }
  return H.map(x => x.toString(16).padStart(8, '0')).join('');
}

export async function computeSha256Hex(text) {
  try {
    if (window.crypto && window.crypto.subtle) {
      const buf = new TextEncoder().encode(String(text));
      const hashBuf = await crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
  } catch (_err) {}
  return sha256PureJS(String(text));
}

export async function computeSha256Short(text) {
  const fullHex = await computeSha256Hex(text);
  return fullHex.slice(0, 16);
}

export function getRandomBytes(len = 16) {
  const buf = new Uint8Array(len);
  if (window.crypto && window.crypto.getRandomValues) {
    window.crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < len; i++) buf[i] = Math.floor(Math.random() * 256);
  }
  return buf;
}

export function bytesToHex(bytes) {
  return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex) {
  const clean = String(hex || '').replace(/[^a-f0-9]/gi, '');
  const arr = new Uint8Array(clean.length / 2);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return arr;
}

export function constantTimeEqual(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return diff === 0;
}

/**
 * Menyemak sama ada pustaka Argon2id (hash-wasm UMD) tersedia pada window.
 * @returns {boolean}
 */
export function isArgon2Available() {
  return Boolean(window.hashwasm && typeof window.hashwasm.argon2id === 'function');
}

/**
 * Menjana hash Argon2id dalam format PHC ($argon2id$...) dengan fallback PBKDF2-SHA256 / SHA-256.
 * @param {string} password
 * @returns {Promise<string>}
 */
export async function computeArgon2idEncoded(password) {
  const salt = getRandomBytes(16);
  if (isArgon2Available()) {
    return await window.hashwasm.argon2id({
      password: String(password),
      salt,
      parallelism: 1,
      iterations: 3,
      memorySize: 16384, // 16 MiB (seimbang untuk telefon & desktop)
      hashLength: 32,
      outputType: 'encoded'
    });
  }

  // Fallback selamat PBKDF2-SHA256 jika CDN hash-wasm luar talian
  if (window.crypto && window.crypto.subtle) {
    const keyMat = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(String(password)),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations: 120000, hash: 'SHA-256' },
      keyMat,
      256
    );
    return `$pbkdf2-sha256$i=120000$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
  }

  return await computeSha256Hex(String(password));
}

/**
 * Mengesahkan kata laluan / PIN terhadap hash tersimpan (Argon2id, PBKDF2, atau SHA-256 legasi).
 * @param {string} password
 * @param {string} storedHash
 * @returns {Promise<boolean>}
 */
export async function verifyPinAgainstHash(password, storedHash) {
  const hashStr = String(storedHash || '').trim();
  if (!hashStr) return false;

  if (hashStr.startsWith('$argon2id$')) {
    if (!isArgon2Available() || typeof window.hashwasm.argon2Verify !== 'function') {
      throw new Error('Modul Argon2id (hash-wasm) gagal dimuatkan. Sila sambung ke internet dan muat semula halaman.');
    }
    return await window.hashwasm.argon2Verify({ password: String(password), hash: hashStr });
  }

  if (hashStr.startsWith('$pbkdf2-sha256$')) {
    const parts = hashStr.split('$');
    const iter = parseInt((parts[2] || '').replace('i=', ''), 10) || 120000;
    const salt = hexToBytes(parts[3]);
    const expectedHex = parts[4];
    const keyMat = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(String(password)),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' },
      keyMat,
      256
    );
    return constantTimeEqual(bytesToHex(new Uint8Array(bits)), expectedHex);
  }

  // Sokongan legasi 64-aksara SHA-256 hex
  const sha = await computeSha256Hex(String(password));
  return constantTimeEqual(sha.toLowerCase(), hashStr.toLowerCase());
}

/**
 * Menerbitkan kekunci AES-256-GCM daripada frasa laluan menggunakan Argon2id (atau PBKDF2).
 * @param {string} password
 * @param {Uint8Array} saltBytes
 * @returns {Promise<CryptoKey>}
 */
export async function deriveAesKeyFromPassword(password, saltBytes) {
  if (!window.crypto || !window.crypto.subtle) {
    throw new Error('Web Crypto AES-GCM memerlukan konteks HTTPS / localhost.');
  }
  let rawKeyBytes;
  if (isArgon2Available()) {
    rawKeyBytes = await window.hashwasm.argon2id({
      password: String(password),
      salt: saltBytes,
      parallelism: 1,
      iterations: 3,
      memorySize: 16384,
      hashLength: 32,
      outputType: 'binary'
    });
  } else {
    const keyMat = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(String(password)),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    rawKeyBytes = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt: saltBytes, iterations: 120000, hash: 'SHA-256' },
        keyMat,
        256
      )
    );
  }
  return await crypto.subtle.importKey('raw', rawKeyBytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/**
 * Mengeksport fail backup aplikasi yang disulitkan (Argon2id + AES-256-GCM).
 */
export async function exportEncryptedBackup() {
  const passEl = document.getElementById('secVaultPass');
  const pass = passEl ? passEl.value : '';
  if (!pass || pass.length < 6) {
    return callbacks.showToast('Masukkan frasa laluan sekurang-kurangnya 6 aksara untuk menyulitkan backup.', 'warning');
  }

  try {
    const salt = getRandomBytes(16);
    const iv = getRandomBytes(12);
    const aesKey = await deriveAesKeyFromPassword(pass, salt);
    const currentState = callbacks.getAppState();
    const plaintext = new TextEncoder().encode(JSON.stringify(currentState));
    const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plaintext);

    const envelope = {
      format: 'NIAGATRACK_ENCRYPTED_V1',
      kdf: isArgon2Available() ? 'argon2id' : 'pbkdf2-sha256',
      cipher: 'AES-256-GCM',
      exportedAt: new Date().toISOString(),
      salt: bytesToHex(salt),
      iv: bytesToHex(iv),
      ciphertext: bytesToHex(new Uint8Array(cipherBuf))
    };

    const todayStr = new Date().toISOString().split('T')[0];
    const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `NiagaTrack_Encrypted_${todayStr}.enc.json`;
    a.click();

    if (passEl) passEl.value = '';
    callbacks.showToast(`Backup disulitkan (${envelope.kdf.toUpperCase()} + AES-256-GCM) dimuat turun!`);
  } catch (err) {
    console.error('[Auth] Ralat backup disulitkan:', err);
    callbacks.showToast(err.message || 'Gagal menyulitkan backup.', 'error');
  }
}

/**
 * Mengimport dan menyahsulit fail backup (.enc.json) menggunakan Argon2id + AES-256-GCM.
 * @param {Event} event
 */
export function importEncryptedBackup(event) {
  const file = event?.target?.files?.[0];
  if (event?.target) event.target.value = '';
  if (!file) return;

  const passEl = document.getElementById('secVaultPass');
  const pass = passEl ? passEl.value : '';
  if (!pass || pass.length < 6) {
    return callbacks.showToast('Masukkan frasa laluan penyulitan dalam kotak di sebelah dahulu sebelum memilih fail .enc.', 'warning');
  }

  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const env = JSON.parse(e.target.result);
      if (!env || env.format !== 'NIAGATRACK_ENCRYPTED_V1' || !env.salt || !env.iv || !env.ciphertext) {
        return callbacks.showToast('Fail backup disulitkan tidak sah.', 'error');
      }
      const aesKey = await deriveAesKeyFromPassword(pass, hexToBytes(env.salt));
      const plainBuf = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: hexToBytes(env.iv) },
        aesKey,
        hexToBytes(env.ciphertext)
      );
      const decoded = JSON.parse(new TextDecoder().decode(plainBuf));

      callbacks.saveEmergencySnapshot(callbacks.getAppState());
      callbacks.applyDecryptedState(decoded);

      if (passEl) passEl.value = '';
      closeSecurityModal();
      callbacks.showToast('Data berjaya dinyahsulit dan dipulihkan (Argon2id + AES-256-GCM)!');
    } catch (_err) {
      callbacks.showToast('Frasa laluan salah atau fail telah rosak.', 'error');
    }
  };
  reader.readAsText(file);
}

// =========================================================
// 3. KUNCI AKSES ADMIN TEMPATAN (ARGON2ID / SHA-256)
// =========================================================

export function isValidPinHash(h) {
  const s = String(h || '').trim();
  return Boolean(s && (s.startsWith('$argon2id$') || s.startsWith('$pbkdf2-sha256$') || /^[a-f0-9]{64}$/i.test(s)));
}

export function getActivePinHash() {
  if (isValidPinHash(STATIC_GITHUB_PIN_HASH)) {
    return STATIC_GITHUB_PIN_HASH.trim();
  }
  try {
    const raw = localStorage.getItem(SECURITY_KEY);
    if (raw) {
      const cfg = JSON.parse(raw);
      if (cfg && isValidPinHash(cfg.pinHash)) return cfg.pinHash.trim();
    }
  } catch (_err) {}
  return '';
}

export function updateSecurityStatusUI() {
  const hasArgon2 = isArgon2Available();
  const hasNativeCrypto = Boolean(window.crypto && window.crypto.subtle);
  const isHttps = window.location.protocol === 'https:' ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1';
  const activeHash = getActivePinHash();
  const isStaticLocked = isValidPinHash(STATIC_GITHUB_PIN_HASH);
  const hasMfa = Boolean(fbUser && (multiFactor(fbUser).enrolledFactors || []).length > 0);

  updateAdminAuthUI();

  const sLabel = document.getElementById('sidebarSecLabel');
  const sDot = document.getElementById('sidebarSecDot');
  if (sLabel && sDot) {
    if (hasMfa && activeHash) {
      sLabel.textContent = 'Argon2id + MFA TOTP Aktif';
      sDot.className = 'w-2 h-2 rounded-full bg-sage';
    } else if (hasMfa) {
      sLabel.textContent = 'MFA TOTP Aktif (Argon2id)';
      sDot.className = 'w-2 h-2 rounded-full bg-sage';
    } else if (activeHash) {
      sLabel.textContent = 'Kunci Argon2id Aktif';
      sDot.className = 'w-2 h-2 rounded-full bg-terracotta';
    } else {
      sLabel.textContent = 'Argon2id & MFA TOTP';
      sDot.className = 'w-2 h-2 rounded-full bg-sage';
    }
  }

  const detailEl = document.getElementById('secEngineDetail');
  const ctxEl = document.getElementById('secContextDetail');
  if (detailEl) {
    detailEl.textContent = hasArgon2
      ? 'Argon2id (hash-wasm WebAssembly, m=16MiB, t=3, p=1) aktif untuk kunci PIN & penyulitan + SHA-256 untuk cap dokumen E-Consent.'
      : (hasNativeCrypto
        ? 'Fallback PBKDF2-SHA256 (Web Crypto API) aktif + SHA-256 untuk E-Consent (Argon2id CDN luar talian).'
        : 'Mod luar talian: Pure-JS RFC 6234 SHA-256 aktif.');
  }
  if (ctxEl) {
    ctxEl.textContent = isHttps
      ? `Konteks Selamat (${window.location.protocol}) — Sedia penuh untuk GitHub Pages & Identity Platform MFA.`
      : `Protokol semasa: ${window.location.protocol} — Disyorkan jalankan di HTTPS (GitHub Pages) untuk AES-GCM & MFA.`;
  }

  const lockNowBtn = document.getElementById('secLockNowBtn');
  const disableBtn = document.getElementById('secDisableLockBtn');
  if (lockNowBtn) lockNowBtn.classList.toggle('hidden', !activeHash);
  if (disableBtn) disableBtn.classList.toggle('hidden', !activeHash || isStaticLocked);
}

export function initSecurityLock() {
  updateSecurityStatusUI();
  if (isClientOnlyMode) return; // Pautan pelanggan tidak dikunci

  const activeHash = getActivePinHash();
  const unlockedThisSession = sessionStorage.getItem('niagatrack_unlocked') === activeHash;
  if (activeHash && !unlockedThisSession) {
    const overlay = document.getElementById('adminLockOverlay');
    if (overlay) {
      overlay.classList.remove('hidden');
      overlay.classList.add('flex');
      refreshIcons();
    }
  }
}

export function openSecurityModal() {
  updateSecurityStatusUI();
  const newPinEl = document.getElementById('secNewPin');
  const confirmPinEl = document.getElementById('secConfirmPin');
  const hashOutEl = document.getElementById('secStaticHashOutput');
  if (newPinEl) newPinEl.value = '';
  if (confirmPinEl) confirmPinEl.value = '';
  if (hashOutEl) hashOutEl.value = getActivePinHash() || '';

  const modal = document.getElementById('securityModal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    refreshIcons();
  }
}

export function closeSecurityModal() {
  const modal = document.getElementById('securityModal');
  if (modal) {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }
}

export function lockAdminNow() {
  if (!getActivePinHash()) {
    return callbacks.showToast('Sila tetapkan PIN dahulu.', 'warning');
  }
  sessionStorage.removeItem('niagatrack_unlocked');
  closeSecurityModal();

  const pinInput = document.getElementById('unlockPinInput');
  const errEl = document.getElementById('unlockErrorMsg');
  if (pinInput) pinInput.value = '';
  if (errEl) errEl.classList.add('hidden');

  const overlay = document.getElementById('adminLockOverlay');
  if (overlay) {
    overlay.classList.remove('hidden');
    overlay.classList.add('flex');
    refreshIcons();
  }
}

export function disableAdminLock() {
  localStorage.removeItem(SECURITY_KEY);
  sessionStorage.removeItem('niagatrack_unlocked');
  updateSecurityStatusUI();
  const hashOutEl = document.getElementById('secStaticHashOutput');
  if (hashOutEl) hashOutEl.value = '';
  callbacks.showToast('Kunci PIN tempatan telah dimatikan.');
}

export async function generateStaticPinHash() {
  const pin = document.getElementById('secNewPin')?.value || '';
  if (!pin || pin.length < 4) {
    return callbacks.showToast('Masukkan sekurang-kurangnya 4 aksara dalam kotak PIN di atas dahulu.', 'warning');
  }
  const hash = await computeArgon2idEncoded(pin);
  const hashOutEl = document.getElementById('secStaticHashOutput');
  if (hashOutEl) hashOutEl.value = hash;
  callbacks.showToast(hash.startsWith('$argon2id$') ? 'Hash Argon2id (PHC) berjaya dijana!' : 'Hash keselamatan berjaya dijana!');
}

export function copyStaticPinHash() {
  const val = document.getElementById('secStaticHashOutput')?.value?.trim() || '';
  if (!val) return callbacks.showToast('Tiada hash untuk disalin.', 'warning');
  callbacks.copyTextToClipboard(val);
}

// =========================================================
// 4. FIREBASE ADMIN AUTH (EMAIL/PASSWORD + NATIVE MFA TOTP)
// =========================================================

/**
 * Menghentikan listener status pengesahan Firebase sedia ada.
 */
export function stopAuthStateListener() {
  if (typeof fbUnsubAuth === 'function') {
    fbUnsubAuth();
    fbUnsubAuth = null;
  }
}

/**
 * Memulakan pemantauan sesi Admin Firebase (Email/Password + Identity Platform MFA).
 * Dalam Mod Pelanggan (isClientOnlyMode), log masuk admin tidak diperlukan.
 * @returns {Promise<boolean>}
 */
export async function initAuthStateListener() {
  stopAuthStateListener();

  if (isClientOnlyMode) {
    fbUser = null;
    callbacks.onCloudStatusUpdate('idle');
    return true;
  }

  if (!auth) {
    fbUser = null;
    updateSecurityStatusUI();
    callbacks.onCloudStatusUpdate('idle');
    return false;
  }

  return await new Promise((resolve) => {
    let settled = false;
    fbUnsubAuth = onAuthStateChanged(auth, (user) => {
      if (user && !user.isAnonymous) {
        fbUser = user;
        updateSecurityStatusUI();
        callbacks.onCloudStatusUpdate('idle');
        callbacks.onAdminSignedIn(user);
      } else {
        fbUser = null;
        updateSecurityStatusUI();
        callbacks.onCloudStatusUpdate('idle');
        callbacks.onAdminSignedOut();
      }
      if (!settled) {
        settled = true;
        resolve(true);
      }
    });
  });
}

export function getEnrolledMfaFactors() {
  if (!fbUser) return [];
  try {
    return multiFactor(fbUser).enrolledFactors || [];
  } catch (_err) {
    return [];
  }
}

export function updateAdminAuthUI() {
  const hAuthText = document.getElementById('headerAuthText');
  const secMfaBadge = document.getElementById('secMfaStatusBadge');
  const secEmailText = document.getElementById('secAdminEmailText');
  const secFactorsEl = document.getElementById('secEnrolledFactorsList');
  const secLoginBtn = document.getElementById('secLoginAdminBtn');
  const secEnrollBtn = document.getElementById('secEnrollTotpBtn');
  const secSignOutBtn = document.getElementById('secSignOutAdminBtn');

  const signedIn = Boolean(fbUser);
  const enrolled = getEnrolledMfaFactors();
  const hasMfa = enrolled.length > 0;

  if (hAuthText) {
    if (!signedIn) hAuthText.textContent = 'Log Masuk Admin';
    else hAuthText.textContent = hasMfa ? 'Admin (MFA Aktif)' : 'Admin (Daftar MFA)';
  }

  if (secMfaBadge) {
    if (!signedIn) {
      secMfaBadge.textContent = 'Belum Log Masuk';
      secMfaBadge.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-sand text-espresso';
    } else if (hasMfa) {
      secMfaBadge.textContent = 'MFA TOTP Aktif';
      secMfaBadge.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-sage text-alabaster';
    } else {
      secMfaBadge.textContent = 'MFA Belum Daftar';
      secMfaBadge.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amberSpa text-alabaster';
    }
  }

  if (secEmailText) {
    if (!signedIn) {
      secEmailText.textContent = 'Log masuk dengan Emel & Kata Laluan Admin untuk penyelarasan Firestore & pengesahan MFA TOTP.';
    } else {
      secEmailText.innerHTML = `Log masuk sebagai <strong>${escapeHtml(fbUser.email || fbUser.uid)}</strong> &bull; Emel: <strong>${fbUser.emailVerified ? 'Disahkan' : 'Belum Disahkan'}</strong>`;
    }
  }

  if (secFactorsEl) {
    if (enrolled.length) {
      secFactorsEl.classList.remove('hidden');
      secFactorsEl.innerHTML = enrolled.map(f => `
        <div class="flex items-center justify-between px-3 py-2 rounded-xl bg-alabaster border border-sandBorder text-[11px]">
          <div>
            <span class="font-bold text-espresso">${escapeHtml(f.displayName || 'Authenticator TOTP')}</span>
            <span class="text-espresso-muted block">ID: ${escapeHtml(f.factorId)}</span>
          </div>
          <button type="button" data-unenroll-uid="${escapeHtml(f.uid)}" class="btn-unenroll-mfa text-clay font-semibold hover:underline">Nyahaktif</button>
        </div>
      `).join('');

      secFactorsEl.querySelectorAll('.btn-unenroll-mfa').forEach(btn => {
        btn.addEventListener('click', () => {
          const uid = btn.getAttribute('data-unenroll-uid');
          if (uid) confirmUnenrollMfa(uid);
        });
      });
    } else {
      secFactorsEl.classList.add('hidden');
      secFactorsEl.innerHTML = '';
    }
  }

  if (secLoginBtn) secLoginBtn.classList.toggle('hidden', signedIn);
  if (secEnrollBtn) secEnrollBtn.classList.toggle('hidden', !signedIn);
  if (secSignOutBtn) secSignOutBtn.classList.toggle('hidden', !signedIn);
}

export function openAdminAuthOrSecurity() {
  if (fbUser) openSecurityModal();
  else openAdminAuthModal();
}

export function showAdminAuthError(msg) {
  const el = document.getElementById('adminAuthError');
  if (!el) return;
  if (!msg) {
    el.textContent = '';
    el.classList.add('hidden');
  } else {
    el.textContent = msg;
    el.classList.remove('hidden');
  }
}

export function resetAdminAuthModalStep() {
  pendingMfaResolver = null;
  pendingMfaHint = null;
  showAdminAuthError('');

  const hasCfg = Boolean(fbConfigStore.firebaseConfig && auth);
  document.getElementById('adminAuthNoCfgBox')?.classList.toggle('hidden', hasCfg);
  document.getElementById('adminLoginForm')?.classList.toggle('hidden', !hasCfg);
  document.getElementById('adminMfaForm')?.classList.add('hidden');

  const mfaCodeEl = document.getElementById('adminMfaCode');
  if (mfaCodeEl) mfaCodeEl.value = '';
}

export function openAdminAuthModal() {
  resetAdminAuthModalStep();
  const modal = document.getElementById('adminAuthModal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    refreshIcons();
  }
}

export function closeAdminAuthModal() {
  pendingMfaResolver = null;
  pendingMfaHint = null;
  const modal = document.getElementById('adminAuthModal');
  if (modal) {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }
}

export function mapFirebaseAuthError(err) {
  const code = err?.code || '';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Emel atau kata laluan tidak sah. Sila semak semula.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Terlalu banyak percubaan log masuk. Sila cuba sebentar lagi.';
  }
  if (code === 'auth/invalid-verification-code' || code === 'auth/code-expired') {
    return 'Kod 6-digit TOTP tidak sah atau telah tamat tempoh.';
  }
  if (code === 'auth/requires-recent-login') {
    return 'Sesi lama dikesan. Sila log keluar dan log masuk semula sebelum mengubah MFA.';
  }
  if (code === 'auth/unverified-email') {
    return 'Emel admin belum disahkan. Sila sahkan pautan dalam peti masuk emel anda dahulu.';
  }
  return err?.message || 'Ralat pengesahan Firebase berlaku.';
}

export async function adminSignOut() {
  if (!auth) return;
  try {
    callbacks.onAdminSignedOut();
    await signOut(auth);
    fbUser = null;
    callbacks.onCloudStatusUpdate('idle');
    updateSecurityStatusUI();
    callbacks.showToast('Anda telah log keluar daripada sesi Admin Firebase.');
  } catch (_err) {
    callbacks.showToast('Gagal log keluar.', 'error');
  }
}

// =========================================================
// 5. PENDAFTARAN QR CODE TOTP AUTHENTICATOR (SEKALI SAHAJA)
// =========================================================

export function showTotpEnrollError(msg) {
  const el = document.getElementById('totpEnrollError');
  if (!el) return;
  if (!msg) {
    el.textContent = '';
    el.classList.add('hidden');
  } else {
    el.textContent = msg;
    el.classList.remove('hidden');
  }
}

export async function openTotpEnrollModal() {
  if (!fbUser || !auth) {
    callbacks.showToast('Sila log masuk sebagai Admin dahulu sebelum mendaftar MFA TOTP.', 'warning');
    return openAdminAuthModal();
  }

  showTotpEnrollError('');
  pendingTotpSecret = null;

  const codeEl = document.getElementById('totpEnrollCode');
  if (codeEl) codeEl.value = '';
  document.getElementById('totpVerifyEmailBox')?.classList.add('hidden');
  document.getElementById('totpEnrollForm')?.classList.add('hidden');

  const modal = document.getElementById('totpEnrollModal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    refreshIcons();
  }

  await refreshTotpEnrollEligibility();
}

export function closeTotpEnrollModal() {
  pendingTotpSecret = null;
  const modal = document.getElementById('totpEnrollModal');
  if (modal) {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }
}

export async function sendAdminEmailVerification() {
  if (!fbUser) return;
  try {
    await sendEmailVerification(fbUser);
    callbacks.showToast(`Emel pengesahan telah dihantar ke ${fbUser.email}. Semak peti masuk atau folder spam.`);
  } catch (err) {
    showTotpEnrollError(mapFirebaseAuthError(err));
  }
}

export async function refreshTotpEnrollEligibility() {
  if (!fbUser) return;
  showTotpEnrollError('');

  try {
    await reload(fbUser);
    if (!fbUser.emailVerified) {
      document.getElementById('totpVerifyEmailBox')?.classList.remove('hidden');
      document.getElementById('totpEnrollForm')?.classList.add('hidden');
      return;
    }

    document.getElementById('totpVerifyEmailBox')?.classList.add('hidden');
    document.getElementById('totpEnrollForm')?.classList.remove('hidden');

    const qrContainer = document.getElementById('totpQrContainer');
    const secretTextEl = document.getElementById('totpSecretKeyText');
    if (qrContainer) qrContainer.innerHTML = `<span class="text-xs text-espresso-muted">Menjana QR Code...</span>`;
    if (secretTextEl) secretTextEl.textContent = '...';

    const session = await multiFactor(fbUser).getSession();
    pendingTotpSecret = await TotpMultiFactorGenerator.generateSecret(session);
    const qrUri = pendingTotpSecret.generateQrCodeUrl(
      fbUser.email || 'admin@sentuhanjelira',
      'NiagaTrack Sentuhan Jelira'
    );

    if (secretTextEl) secretTextEl.textContent = pendingTotpSecret.secretKey || '-';
    if (qrContainer) {
      qrContainer.innerHTML = '';
      if (typeof window.QRCode === 'function') {
        new window.QRCode(qrContainer, {
          text: qrUri,
          width: 172,
          height: 172,
          colorDark: '#3B2F2F',
          colorLight: '#FFFDF9',
          correctLevel: window.QRCode.CorrectLevel ? window.QRCode.CorrectLevel.M : undefined
        });
      } else {
        qrContainer.innerHTML = `<p class="text-[11px] text-espresso-muted px-2">Pustaka QR luar talian. Sila salin Kekunci Rahsia Manual di bawah ke dalam aplikasi Authenticator anda.</p>`;
      }
    }
  } catch (err) {
    console.error('[Auth] Ralat menjana rahsia TOTP:', err);
    showTotpEnrollError(mapFirebaseAuthError(err));
  }
}

export function copyTotpSecretKey() {
  const key = document.getElementById('totpSecretKeyText')?.textContent?.trim() || '';
  if (!key || key === '-' || key === '...') return;
  callbacks.copyTextToClipboard(key);
}

export function confirmUnenrollMfa(factorUid) {
  callbacks.openConfirmModal(
    'Nyahaktif Faktor MFA (TOTP)?',
    'Akaun admin tidak lagi memerlukan kod 6-digit daripada peranti Authenticator ini selepas dinyahaktifkan. Teruskan?',
    async () => {
      if (!fbUser) return;
      try {
        await multiFactor(fbUser).unenroll(factorUid);
        await reload(fbUser);
        callbacks.onCloudStatusUpdate('idle');
        updateSecurityStatusUI();
        callbacks.showToast('Faktor MFA TOTP telah dinyahaktifkan.');
      } catch (err) {
        callbacks.showToast(mapFirebaseAuthError(err), 'error');
      }
    }
  );
}

// =========================================================
// 6. PENGIKATAN EVENT LISTENER BORANG AUTH & KESELAMATAN
// =========================================================

/**
 * Mengikat semua event listener borang untuk log masuk Admin, MFA TOTP,
 * pendaftaran QR Code TOTP, serta kunci PIN Argon2id.
 * Panggil sekali semasa aplikasi dimulakan (DOMContentLoaded / window.onload).
 */
export function bindAuthEventListeners() {
  // Borang 1: Log Masuk Admin (Email & Kata Laluan)
  const loginForm = document.getElementById('adminLoginForm');
  if (loginForm && !loginForm.dataset.bound) {
    loginForm.dataset.bound = '1';
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!auth) {
        return showAdminAuthError('Firebase belum disambungkan.');
      }
      const email = document.getElementById('adminLoginEmail')?.value?.trim() || '';
      const password = document.getElementById('adminLoginPassword')?.value || '';
      const btn = document.getElementById('adminLoginSubmitBtn');

      showAdminAuthError('');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Mengesahkan...';
      }

      try {
        const cred = await signInWithEmailAndPassword(auth, email, password);
        fbUser = cred.user;
        const passInput = document.getElementById('adminLoginPassword');
        if (passInput) passInput.value = '';
        closeAdminAuthModal();
        callbacks.onCloudStatusUpdate('idle');
        updateSecurityStatusUI();

        const factors = getEnrolledMfaFactors();
        callbacks.showToast(factors.length
          ? 'Log masuk Admin berjaya!'
          : 'Log masuk berjaya! Disyorkan daftar QR Code MFA (TOTP) di Tetapan Keselamatan.');
      } catch (err) {
        if (err && err.code === 'auth/multi-factor-auth-required') {
          try {
            pendingMfaResolver = getMultiFactorResolver(auth, err);
            const totpId = TotpMultiFactorGenerator.FACTOR_ID;
            pendingMfaHint = pendingMfaResolver.hints.find(h => h.factorId === totpId) || pendingMfaResolver.hints[0];

            if (!pendingMfaHint) {
              showAdminAuthError('Tiada faktor TOTP ditemui pada akaun ini.');
            } else {
              document.getElementById('adminLoginForm')?.classList.add('hidden');
              document.getElementById('adminMfaForm')?.classList.remove('hidden');
              const hintEl = document.getElementById('adminMfaHintText');
              if (hintEl) {
                hintEl.textContent = `Masukkan kod 6-digit daripada "${pendingMfaHint.displayName || 'Authenticator'}" untuk akaun ${email}.`;
              }
              const codeEl = document.getElementById('adminMfaCode');
              if (codeEl) {
                codeEl.value = '';
                codeEl.focus();
              }
              refreshIcons();
            }
          } catch (mfaErr) {
            showAdminAuthError(mapFirebaseAuthError(mfaErr));
          }
        } else {
          showAdminAuthError(mapFirebaseAuthError(err));
        }
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Log Masuk';
        }
      }
    });
  }

  // Borang 2: Pengesahan Kod 6-Digit MFA TOTP
  const mfaForm = document.getElementById('adminMfaForm');
  if (mfaForm && !mfaForm.dataset.bound) {
    mfaForm.dataset.bound = '1';
    mfaForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!pendingMfaResolver || !pendingMfaHint) {
        return showAdminAuthError('Sesi MFA tamat. Sila log masuk semula.');
      }
      const code = (document.getElementById('adminMfaCode')?.value || '').replace(/\D/g, '');
      if (code.length !== 6) {
        return showAdminAuthError('Sila masukkan tepat 6 digit kod TOTP.');
      }
      const btn = document.getElementById('adminMfaSubmitBtn');
      showAdminAuthError('');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Menyemak Kod...';
      }

      try {
        const assertion = TotpMultiFactorGenerator.assertionForSignIn(pendingMfaHint.uid, code);
        const cred = await pendingMfaResolver.resolveSignIn(assertion);
        fbUser = cred.user;
        const passInput = document.getElementById('adminLoginPassword');
        if (passInput) passInput.value = '';
        closeAdminAuthModal();
        callbacks.onCloudStatusUpdate('idle');
        updateSecurityStatusUI();
        callbacks.showToast('Pengesahan MFA (TOTP) berjaya! Real-Time Cloud Sync aktif.');
      } catch (err) {
        showAdminAuthError(mapFirebaseAuthError(err));
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Sahkan Kod MFA';
        }
      }
    });
  }

  // Borang 3: Pendaftaran QR Code TOTP Authenticator
  const totpEnrollForm = document.getElementById('totpEnrollForm');
  if (totpEnrollForm && !totpEnrollForm.dataset.bound) {
    totpEnrollForm.dataset.bound = '1';
    totpEnrollForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!fbUser || !pendingTotpSecret) {
        return showTotpEnrollError('Sesi penjanaan TOTP tidak aktif. Sila tutup dan buka semula.');
      }
      const code = (document.getElementById('totpEnrollCode')?.value || '').replace(/\D/g, '');
      const label = document.getElementById('totpDeviceLabel')?.value?.trim() || 'Authenticator Admin';
      if (code.length !== 6) {
        return showTotpEnrollError('Sila masukkan tepat 6 digit kod daripada aplikasi Authenticator.');
      }

      const btn = document.getElementById('totpEnrollSubmitBtn');
      showTotpEnrollError('');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Mengesahkan...';
      }

      try {
        const assertion = TotpMultiFactorGenerator.assertionForEnrollment(pendingTotpSecret, code);
        await multiFactor(fbUser).enroll(assertion, label);
        await reload(fbUser);
        closeTotpEnrollModal();
        callbacks.onCloudStatusUpdate('idle');
        updateSecurityStatusUI();
        callbacks.showToast('MFA TOTP Authenticator berjaya didaftarkan pada akaun Admin!');
      } catch (err) {
        showTotpEnrollError(mapFirebaseAuthError(err));
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Sahkan & Aktifkan MFA';
        }
      }
    });
  }

  // Borang 4: Tetapan PIN Kunci Admin Tempatan (Argon2id)
  const securityPinForm = document.getElementById('securityPinForm');
  if (securityPinForm && !securityPinForm.dataset.bound) {
    securityPinForm.dataset.bound = '1';
    securityPinForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const pin = document.getElementById('secNewPin')?.value || '';
      const confirmPin = document.getElementById('secConfirmPin')?.value || '';
      if (pin !== confirmPin) {
        return callbacks.showToast('PIN pengesahan tidak sepadan.', 'error');
      }

      const btn = document.getElementById('secSavePinBtn');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Menjana Argon2id...';
      }

      try {
        const hash = await computeArgon2idEncoded(pin);
        localStorage.setItem(SECURITY_KEY, JSON.stringify({
          pinHash: hash,
          algo: hash.startsWith('$argon2id$') ? 'argon2id' : 'fallback',
          updatedAt: new Date().toISOString()
        }));
        sessionStorage.setItem('niagatrack_unlocked', hash);
        const hashOutEl = document.getElementById('secStaticHashOutput');
        if (hashOutEl) hashOutEl.value = hash;
        updateSecurityStatusUI();
        callbacks.showToast('Kunci Akses Admin Argon2id berjaya diaktifkan!');
      } catch (_err) {
        callbacks.showToast('Gagal menjana hash Argon2id.', 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Aktifkan Kunci Argon2id';
        }
      }
    });
  }

  // Borang 5: Skrin Buka Kunci Admin (Argon2id / SHA-256)
  const adminUnlockForm = document.getElementById('adminUnlockForm');
  if (adminUnlockForm && !adminUnlockForm.dataset.bound) {
    adminUnlockForm.dataset.bound = '1';
    adminUnlockForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const pinInput = document.getElementById('unlockPinInput');
      const pin = pinInput ? pinInput.value : '';
      const activeHash = getActivePinHash();
      const errEl = document.getElementById('unlockErrorMsg');
      const btn = document.getElementById('unlockSubmitBtn');

      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Mengesahkan (Argon2id)...';
      }
      if (errEl) errEl.classList.add('hidden');

      try {
        const valid = await verifyPinAgainstHash(pin, activeHash);
        if (valid) {
          sessionStorage.setItem('niagatrack_unlocked', activeHash);
          if (pinInput) pinInput.value = '';
          const overlay = document.getElementById('adminLockOverlay');
          if (overlay) {
            overlay.classList.add('hidden');
            overlay.classList.remove('flex');
          }
          callbacks.showToast('Akses disahkan (Argon2id).');
        } else if (errEl) {
          errEl.textContent = 'PIN atau kata laluan tidak sah. Sila cuba lagi.';
          errEl.classList.remove('hidden');
        }
      } catch (err) {
        if (errEl) {
          errEl.textContent = err.message || 'Gagal mengesahkan PIN.';
          errEl.classList.remove('hidden');
        }
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Buka Kunci';
        }
      }
    });
  }
}
