/**
 * js/marketing.js
 * =========================================================
 * Modul Pemasaran & Pertumbuhan untuk NiagaTrack SaaS
 * (Sentuhan Jelira Edition — Sand & Espresso Theme)
 *
 * Merangkumi 3 teras utama:
 * 1. Penjejak Sumber Klien (berdasarkan data jualan Firestore)
 * 2. Templat WhatsApp Promosi & Follow-Up (https://wa.me/60... + encodeURIComponent)
 * 3. Pengira & Rekod ROI Iklan (koleksi Firestore `marketing_campaigns`, ROAS & ROI %)
 *
 * Eksport utama: initMarketingTab(options)
 * =========================================================
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  onSnapshot
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js';

import { db, fbAppId } from './firebase.js';

// =========================================================
// PEMALAR & STATUS MODUL PEMASARAN
// =========================================================
const LOCAL_CAMPAIGNS_KEY = 'niagatrack_marketing_campaigns_v1';
const LOCAL_APP_STATE_KEY = 'niagatrack_sentuhan_jelira_v2';

const SOURCE_CATEGORIES = [
  'Instagram',
  'TikTok',
  'WhatsApp / Rujukan',
  'Google Maps',
  'Facebook Ads',
  'Lain-lain / Walk-in'
];

const DEFAULT_WA_TEMPLATES = [
  {
    id: 'followup_post',
    label: 'Follow-Up Selepas Rawatan (24 Jam)',
    badge: 'Susulan',
    body:
      'Salam {nama}, terima kasih kerana memilih Sentuhan Jelira (Badr) untuk sesi {rawatan} baru-baru ini. ' +
      'Bagaimana keadaan badan anda hari ini? Pastikan minum air secukupnya untuk membantu proses pemulihan otot. ' +
      'Jika ada sebarang maklum balas, boleh kongsikan di sini ya.'
  },
  {
    id: 'reminder_30d',
    label: 'Peringatan Sesi Ulangan (30 Hari)',
    badge: 'Retensi',
    body:
      'Salam {nama}, sudah hampir sebulan sejak sesi terakhir anda bersama Sentuhan Jelira. ' +
      'Rawatan berkala membantu melegakan ketegangan otot & memperbaiki kualiti tidur. ' +
      'Ingin saya semakkan slot kosong minggu ini untuk anda?'
  },
  {
    id: 'promo_special',
    label: 'Promosi Pakej & Diskaun Eksklusif',
    badge: 'Promosi',
    body:
      'Salam {nama}, berita baik khas untuk klien Sentuhan Jelira! ' +
      'Minggu ini kami menawarkan potongan {diskaun} untuk pakej {rawatan} (Incall & House Call). ' +
      'Slot adalah terhad — balas mesej ini untuk kunci tarikh {tarikh} atau masa pilihan anda.'
  },
  {
    id: 'review_google',
    label: 'Minta Ulasan Google Maps',
    badge: 'Reputasi',
    body:
      'Salam {nama}, terima kasih atas kepercayaan anda terhadap Sentuhan Jelira. ' +
      'Sekiranya anda berpuas hati dengan sesi {rawatan}, kami amat menghargai jika anda sudi meluangkan 30 saat ' +
      'untuk meninggalkan ulasan ringkas di Google Maps kami. Sokongan anda amat bermakna buat kami!'
  },
  {
    id: 'winback_inactive',
    label: 'Tawaran Kembali (Klien Lama >60 Hari)',
    badge: 'Win-Back',
    body:
      'Salam {nama}, lama tidak bersua! Badr dari Sentuhan Jelira di sini. ' +
      'Sebagai tanda penghargaan kepada pelanggan tetap, kami ingin menghadiahkan baucar {diskaun} ' +
      'untuk sesi {rawatan} anda yang seterusnya. Boleh maklumkan jika ingin menempah slot minggu ini.'
  }
];

let marketingState = {
  sales: [],
  clients: [],
  campaigns: [],
  sourcePeriod: 'ALL',
  selectedTemplateId: DEFAULT_WA_TEMPLATES[0].id
};

let unsubCampaigns = null;
let isInitialized = false;
let activeContainerId = 'view-marketing';

// Callback pilihan untuk integrasi dengan app.js
const callbacks = {
  showToast: (msg, _type = 'success') => console.log('[Marketing]', msg),
  openConfirmModal: (_title, _msg, onConfirm) => {
    if (typeof onConfirm === 'function') onConfirm();
  },
  copyTextToClipboard: async (text) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(String(text || ''));
        return true;
      }
    } catch (_err) {}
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
      return true;
    } catch (_err2) {
      return false;
    }
  },
  getLocalState: null
};

// =========================================================
// UTILITI PEMBANTU
// =========================================================
function formatRM(val) {
  const num = Number(val || 0);
  return `RM ${num.toFixed(2)}`;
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

/**
 * Menormalkan nombor telefon Malaysia kepada format 601XXXXXXXX.
 * @param {string} raw
 * @returns {string}
 */
export function normalizePhoneMY(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) digits = '60' + digits.slice(1);
  else if (!digits.startsWith('60') && digits.length <= 10) digits = '60' + digits;
  return digits;
}

/**
 * Membina pautan WhatsApp rasmi https://wa.me/60... dengan encodeURIComponent.
 * @param {string} phone
 * @param {string} message
 * @returns {string}
 */
export function buildWhatsAppLink(phone, message) {
  const normalized = normalizePhoneMY(phone);
  const encodedMsg = encodeURIComponent(String(message || '').trim());
  if (!normalized) {
    return `https://wa.me/?text=${encodedMsg}`;
  }
  return `https://wa.me/${normalized}?text=${encodedMsg}`;
}

/**
 * Mengira metrik ROI, ROAS, CPL, CAC dan Untung Bersih untuk kempen iklan.
 * @param {number} spend - Kos iklan (RM)
 * @param {number} revenue - Jualan dijana (RM)
 * @param {number} leads - Bilangan prospek / WhatsApp masuk
 * @param {number} bookings - Bilangan tempahan berjaya
 */
export function calculateAdMetrics(spend, revenue, leads = 0, bookings = 0) {
  const s = Math.max(0, Number(spend || 0));
  const r = Math.max(0, Number(revenue || 0));
  const l = Math.max(0, Number(leads || 0));
  const b = Math.max(0, Number
