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
  const b = Math.max(0, Number(bookings || 0));

  const netProfit = r - s;
  const roas = s > 0 ? r / s : 0;
  const roiPct = s > 0 ? ((r - s) / s) * 100 : 0;
  const cpl = l > 0 ? s / l : 0;
  const cac = b > 0 ? s / b : 0;
  const convRate = l > 0 ? (b / l) * 100 : 0;

  return { spend: s, revenue: r, leads: l, bookings: b, netProfit, roas, roiPct, cpl, cac, convRate };
}

// =========================================================
// 1. PENJEJAK SUMBER KLIEN (FIRESTORE + FALLBACK LOCAL)
// =========================================================
function inferClientSource(sale) {
  const explicit = String(sale?.source || '').trim();
  if (explicit) {
    const matched = SOURCE_CATEGORIES.find((cat) => cat.toLowerCase() === explicit.toLowerCase());
    return matched || explicit;
  }

  const hint = `${sale?.notes || ''} ${sale?.customer || ''}`.toLowerCase();
  if (hint.includes('ig') || hint.includes('insta')) return 'Instagram';
  if (hint.includes('tiktok') || hint.includes('tt')) return 'TikTok';
  if (hint.includes('google') || hint.includes('maps')) return 'Google Maps';
  if (hint.includes('fb') || hint.includes('facebook') || hint.includes('ads')) return 'Facebook Ads';
  if (hint.includes('wa') || hint.includes('whatsapp') || hint.includes('rujuk') || hint.includes('kawan')) {
    return 'WhatsApp / Rujukan';
  }
  return 'Lain-lain / Walk-in';
}

function readLocalAppStateFallback() {
  if (typeof callbacks.getLocalState === 'function') {
    const st = callbacks.getLocalState();
    if (st && typeof st === 'object') return st;
  }
  try {
    const raw = localStorage.getItem(LOCAL_APP_STATE_KEY);
    return raw ? JSON.parse(raw) : { sales: [], clients: [] };
  } catch (_err) {
    return { sales: [], clients: [] };
  }
}

export async function fetchSalesFromFirestore() {
  const localSt = readLocalAppStateFallback();
  marketingState.sales = Array.isArray(localSt.sales) ? localSt.sales : [];
  marketingState.clients = Array.isArray(localSt.clients) ? localSt.clients : [];

  if (!db) return marketingState.sales;

  try {
    const coreRef = doc(db, 'artifacts', fbAppId, 'public', 'data', 'niagatrack_modules', 'core');
    const snap = await getDoc(coreRef);
    if (snap.exists()) {
      const data = snap.data();
      if (Array.isArray(data.sales) && data.sales.length) {
        marketingState.sales = data.sales;
      }
      if (Array.isArray(data.clients) && data.clients.length) {
        marketingState.clients = data.clients;
      }
    }
  } catch (err) {
    console.warn('[Marketing] Menggunakan data jualan tempatan (Firestore tidak dicapai):', err);
  }
  return marketingState.sales;
}

export function computeClientSourceStats(salesList = [], period = 'ALL') {
  const now = new Date();
  const filtered = (salesList || []).filter((s) => {
    if (period === 'ALL') return true;
    const d = new Date(s.date || '');
    if (isNaN(d.getTime())) return false;
    const diffDays = Math.floor((now - d) / 86400000);
    if (period === '30D') return diffDays <= 30;
    if (period === '90D') return diffDays <= 90;
    return true;
  });

  const bucket = new Map();
  SOURCE_CATEGORIES.forEach((cat) => {
    bucket.set(cat, { source: cat, sessions: 0, revenue: 0, clients: new Set() });
  });

  let totalRevenue = 0;
  filtered.forEach((s) => {
    const src = inferClientSource(s);
    if (!bucket.has(src)) {
      bucket.set(src, { source: src, sessions: 0, revenue: 0, clients: new Set() });
    }
    const entry = bucket.get(src);
    const amt = Number(s.amount || 0);
    entry.sessions += 1;
    entry.revenue += amt;
    if (s.customer) entry.clients.add(String(s.customer).trim().toLowerCase());
    totalRevenue += amt;
  });

  const rows = Array.from(bucket.values())
    .map((item) => ({
      source: item.source,
      sessions: item.sessions,
      uniqueClients: item.clients.size,
      revenue: item.revenue,
      sharePct: totalRevenue > 0 ? (item.revenue / totalRevenue) * 100 : 0
    }))
    .sort((a, b) => b.revenue - a.revenue || b.sessions - a.sessions);

  return { totalSessions: filtered.length, totalRevenue, rows };
}

// =========================================================
// 2. TEMPLAT WHATSAPP PROMOSI & FOLLOW-UP
// =========================================================
export function compileWhatsAppTemplate(templateBody, vars = {}) {
  return String(templateBody || '')
    .replace(/\{nama\}/gi, vars.nama || 'Pelanggan')
    .replace(/\{rawatan\}/gi, vars.rawatan || 'Urutan Tradisional 90 Minit')
    .replace(/\{diskaun\}/gi, vars.diskaun || 'RM20')
    .replace(/\{tarikh\}/gi, vars.tarikh || 'minggu ini');
}

// =========================================================
// 3. REKOD KEMPEN & ROI IKLAN (KOLEKSI marketing_campaigns)
// =========================================================
function loadLocalCampaigns() {
  try {
    const raw = localStorage.getItem(LOCAL_CAMPAIGNS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (_err) {
    return [];
  }
}

function saveLocalCampaigns(list) {
  try {
    localStorage.setItem(LOCAL_CAMPAIGNS_KEY, JSON.stringify(list || []));
  } catch (_err) {}
}

function getCampaignsCollectionRef() {
  if (!db) return null;
  return collection(db, 'artifacts', fbAppId, 'public', 'data', 'marketing_campaigns');
}

export async function fetchCampaignsFromFirestore() {
  marketingState.campaigns = loadLocalCampaigns();
  const colRef = getCampaignsCollectionRef();
  if (!colRef) return marketingState.campaigns;

  try {
    const snap = await getDocs(colRef);
    const list = [];
    snap.forEach((d) => {
      const data = d.data();
      if (data && data.id) list.push(data);
    });
    if (list.length) {
      list.sort((a, b) => String(b.date || b.createdAt || '').localeCompare(String(a.date || a.createdAt || '')));
      marketingState.campaigns = list;
      saveLocalCampaigns(list);
    }
  } catch (err) {
    console.warn('[Marketing] Gagal baca marketing_campaigns daripada Firestore:', err);
  }
  return marketingState.campaigns;
}

function attachCampaignsListener() {
  if (typeof unsubCampaigns === 'function') {
    unsubCampaigns();
    unsubCampaigns = null;
  }
  const colRef = getCampaignsCollectionRef();
  if (!colRef) return;

  try {
    unsubCampaigns = onSnapshot(
      colRef,
      (snap) => {
        const list = [];
        snap.forEach((d) => {
          const data = d.data();
          if (data && data.id) list.push(data);
        });
        list.sort((a, b) => String(b.date || b.createdAt || '').localeCompare(String(a.date || a.createdAt || '')));
        marketingState.campaigns = list;
        saveLocalCampaigns(list);
        renderCampaignsSection();
      },
      (err) => console.warn('[Marketing] Listener marketing_campaigns terhenti:', err)
    );
  } catch (_err) {}
}

export async function saveMarketingCampaign(payload) {
  const metrics = calculateAdMetrics(payload.spend, payload.revenue, payload.leads, payload.bookings);
  const record = {
    id: payload.id || `cmp_${Date.now()}`,
    date: payload.date || new Date().toISOString().split('T')[0],
    name: String(payload.name || '').trim() || 'Kempen Tanpa Nama',
    platform: payload.platform || 'Instagram',
    spend: metrics.spend,
    revenue: metrics.revenue,
    leads: metrics.leads,
    bookings: metrics.bookings,
    roas: Number(metrics.roas.toFixed(2)),
    roiPct: Number(metrics.roiPct.toFixed(1)),
    netProfit: Number(metrics.netProfit.toFixed(2)),
    notes: String(payload.notes || '').trim(),
    createdAt: payload.createdAt || new Date().toISOString()
  };

  marketingState.campaigns = [record, ...marketingState.campaigns.filter((c) => c.id !== record.id)];
  saveLocalCampaigns(marketingState.campaigns);

  if (db) {
    try {
      const ref = doc(db, 'artifacts', fbAppId, 'public', 'data', 'marketing_campaigns', record.id);
      await setDoc(ref, record);
    } catch (err) {
      console.warn('[Marketing] Disimpan setempat sahaja (Firestore ralat):', err);
    }
  }
  return record;
}

export async function deleteMarketingCampaign(id) {
  marketingState.campaigns = marketingState.campaigns.filter((c) => String(c.id) !== String(id));
  saveLocalCampaigns(marketingState.campaigns);

  if (db) {
    try {
      const ref = doc(db, 'artifacts', fbAppId, 'public', 'data', 'marketing_campaigns', String(id));
      await deleteDoc(ref);
    } catch (err) {
      console.warn('[Marketing] Gagal padam di Firestore:', err);
    }
  }
}

// =========================================================
// 4. PAPARAN UI MODUL PEMASARAN (SAND & ESPRESSO)
// =========================================================
function renderMarketingShell(container) {
  const today = new Date().toISOString().split('T')[0];

  container.innerHTML = `
    <!-- Ringkasan KPI Pemasaran -->
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      <div class="bg-alabaster p-5 rounded-2xl border border-sandBorder shadow-sm space-y-1.5">
        <span class="text-xs font-semibold text-espresso-muted">Saluran Utama Klien</span>
        <div id="mktTopSource" class="text-xl font-serif font-bold text-espresso">-</div>
        <p id="mktTopSourceSub" class="text-[11px] text-espresso-muted">0 sesi direkodkan</p>
      </div>
      <div class="bg-alabaster p-5 rounded-2xl border border-sandBorder shadow-sm space-y-1.5">
        <span class="text-xs font-semibold text-espresso-muted">Jumlah Kos Iklan</span>
        <div id="mktTotalSpend" class="text-2xl font-bold text-clay">RM 0.00</div>
        <p id="mktCampaignCountSub" class="text-[11px] text-espresso-muted">0 kempen direkodkan</p>
      </div>
      <div class="bg-alabaster p-5 rounded-2xl border border-sandBorder shadow-sm space-y-1.5">
        <span class="text-xs font-semibold text-espresso-muted">Purata ROAS Iklan</span>
        <div id="mktAvgRoas" class="text-2xl font-bold text-terracotta">0.00x</div>
        <p class="text-[11px] text-espresso-muted">Pulangan setiap RM1 dibelanjakan</p>
      </div>
      <div class="bg-alabaster p-5 rounded-2xl border border-sandBorder shadow-sm space-y-1.5">
        <span class="text-xs font-semibold text-espresso-muted">Purata ROI Bersih</span>
        <div id="mktAvgRoi" class="text-2xl font-bold text-sage">0.0%</div>
        <p id="mktTotalAdRevSub" class="text-[11px] text-espresso-muted">Jualan Iklan: RM 0.00</p>
      </div>
    </div>

    <!-- Seksyen 1: Penjejak Sumber Klien -->
    <div class="bg-alabaster p-5 sm:p-6 rounded-2xl border border-sandBorder shadow-sm space-y-4">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-sandBorder pb-3">
        <div>
          <h3 class="text-lg font-serif font-semibold text-espresso">Penjejak Sumber Klien</h3>
          <p class="text-xs text-espresso-muted">Analisis saluran pemerolehan pelanggan berdasarkan rekod jualan Firestore &amp; tempatan.</p>
        </div>
        <div class="flex items-center gap-2">
          <select id="mktSourcePeriod" class="bg-linen border border-sandBorder rounded-xl px-3 py-1.5 text-xs font-semibold text-espresso outline-none">
            <option value="ALL">Semua Tempoh</option>
            <option value="30D">30 Hari Terakhir</option>
            <option value="90D">90 Hari Terakhir</option>
          </select>
          <button type="button" id="mktRefreshSourcesBtn" class="px-3 py-1.5 rounded-xl bg-sand hover:bg-sandBorder text-espresso text-xs font-semibold transition">
            Segar Semula
          </button>
        </div>
      </div>
      <div id="mktSourceBreakdown" class="space-y-3"></div>
    </div>

    <!-- Seksyen 2: Templat WhatsApp Promosi & Follow-Up -->
    <div class="bg-alabaster p-5 sm:p-6 rounded-2xl border border-sandBorder shadow-sm space-y-4">
      <div class="border-b border-sandBorder pb-3">
        <h3 class="text-lg font-serif font-semibold text-espresso">Templat WhatsApp Promosi &amp; Follow-Up</h3>
        <p class="text-xs text-espresso-muted">Pilih klien CRM dan templat mesej untuk menjana pautan terus <code>https://wa.me/60...</code>.</p>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div class="space-y-3">
          <div>
            <label class="block text-xs font-semibold text-espresso mb-1">Pilih Templat Mesej</label>
            <select id="mktWaTemplateSelect" class="w-full bg-linen/50 border border-sandBorder rounded-xl px-3 py-2 text-sm text-espresso outline-none focus:border-terracotta">
              ${DEFAULT_WA_TEMPLATES.map((t) => `<option value="${escapeHtml(t.id)}">[${escapeHtml(t.badge)}] ${escapeHtml(t.label)}</option>`).join('')}
            </select>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-semibold text-espresso mb-1">Pilih Klien CRM (Auto-Isi)</label>
              <select id="mktWaClientSelect" class="w-full bg-linen/50 border border-sandBorder rounded-xl px-3 py-2 text-sm text-espresso outline-none focus:border-terracotta">
                <option value="">-- Isi Manual --</option>
              </select>
            </div>
            <div>
              <label class="block text-xs font-semibold text-espresso mb-1">No. Telefon (601...)</label>
              <input type="tel" id="mktWaPhone" placeholder="60123456789" class="w-full bg-linen/50 border border-sandBorder rounded-xl px-3 py-2 text-sm text-espresso outline-none focus:border-terracotta" />
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="block text-xs font-semibold text-espresso mb-1">Nama Klien</label>
              <input type="text" id="mktWaName" placeholder="Contoh: Amirul" class="w-full bg-linen/50 border border-sandBorder rounded-xl px-3 py-2 text-xs text-espresso outline-none focus:border-terracotta" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-espresso mb-1">Nama Rawatan</label>
              <input type="text" id="mktWaService" value="Urutan Tradisional 90 Minit" class="w-full bg-linen/50 border border-sandBorder rounded-xl px-3 py-2 text-xs text-espresso outline-none focus:border-terracotta" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-espresso mb-1">Diskaun / Tawaran</label>
              <input type="text" id="mktWaDiscount" value="RM20" class="w-full bg-linen/50 border border-sandBorder rounded-xl px-3 py-2 text-xs text-espresso outline-none focus:border-terracotta" />
            </div>
          </div>
        </div>

        <div class="space-y-3 flex flex-col justify-between">
          <div>
            <label class="block text-xs font-semibold text-espresso mb-1">Pratonton &amp; Sunting Mesej WhatsApp</label>
            <textarea id="mktWaMessageBox" rows="5" class="w-full bg-linen/60 border border-sandBorder rounded-xl px-3.5 py-2.5 text-xs text-espresso leading-relaxed outline-none focus:border-terracotta"></textarea>
          </div>
          <div class="flex flex-wrap gap-2">
            <a id="mktWaSendBtn" href="#" target="_blank" class="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-sage hover:opacity-90 text-alabaster text-xs font-semibold transition">
              <i data-lucide="message-circle" class="w-4 h-4"></i>
              <span>Buka WhatsApp (wa.me)</span>
            </a>
            <button type="button" id="mktWaCopyBtn" class="px-4 py-2.5 rounded-xl bg-espresso hover:bg-espresso-dark text-linen text-xs font-semibold transition">
              Salin Mesej
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Seksyen 3: Pengira & Rekod ROI Iklan (marketing_campaigns) -->
    <div class="bg-alabaster p-5 sm:p-6 rounded-2xl border border-sandBorder shadow-sm space-y-5">
      <div class="border-b border-sandBorder pb-3">
        <h3 class="text-lg font-serif font-semibold text-espresso">Pengira &amp; Rekod ROI Iklan</h3>
        <p class="text-xs text-espresso-muted">Kira ROAS, ROI %, CPL &amp; CAC secara langsung dan simpan rekod ke koleksi Firestore <code>marketing_campaigns</code>.</p>
      </div>

      <form id="mktCampaignForm" class="space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div>
            <label class="block text-xs font-semibold text-espresso mb-1">Tarikh Kempen *</label>
            <input type="date" id="mcDate" value="${today}" required class="w-full bg-linen/50 border border-sandBorder rounded-xl px-3 py-2 text-sm text-espresso outline-none focus:border-terracotta" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-espresso mb-1">Nama Kempen *</label>
            <input type="text" id="mcName" required placeholder="cth: Promo Gaji IG Reels" class="w-full bg-linen/50 border border-sandBorder rounded-xl px-3 py-2 text-sm text-espresso outline-none focus:border-terracotta" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-espresso mb-1">Platform Iklan *</label>
            <select id="mcPlatform" class="w-full bg-linen/50 border border-sandBorder rounded-xl px-3 py-2 text-sm text-espresso outline-none focus:border-terracotta">
              <option value="Instagram">Instagram Ads</option>
              <option value="TikTok">TikTok Ads</option>
              <option value="Facebook Ads">Facebook Ads</option>
              <option value="Google Maps">Google Ads / Maps</option>
              <option value="WhatsApp / Rujukan">WhatsApp Broadcast</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-semibold text-espresso mb-1">Catatan Ringkas</label>
            <input type="text" id="mcNotes" placeholder="cth: Sasaran KL &amp; Selangor" class="w-full bg-linen/50 border border-sandBorder rounded-xl px-3 py-2 text-sm text-espresso outline-none focus:border-terracotta" />
          </div>
        </div>

        <div class="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div>
            <label class="block text-xs font-semibold text-clay mb-1">Kos Iklan / Spend (RM) *</label>
            <input type="number" id="mcSpend" step="0.01" min="0" required placeholder="150.00" class="w-full bg-clay-soft/30 border border-clay/30 rounded-xl px-3 py-2 text-sm font-bold text-espresso outline-none focus:border-terracotta" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-sage mb-1">Jualan Dijana (RM) *</label>
            <input type="number" id="mcRevenue" step="0.01" min="0" required placeholder="900.00" class="w-full bg-sage-soft/40 border border-sage/30 rounded-xl px-3 py-2 text-sm font-bold text-espresso outline-none focus:border-terracotta" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-espresso mb-1">Bil. Leads (WhatsApp)</label>
            <input type="number" id="mcLeads" min="0" value="0" class="w-full bg-linen/50 border border-sandBorder rounded-xl px-3 py-2 text-sm text-espresso outline-none focus:border-terracotta" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-espresso mb-1">Bil. Tempahan Berjaya</label>
            <input type="number" id="mcBookings" min="0" value="0" class="w-full bg-linen/50 border border-sandBorder rounded-xl px-3 py-2 text-sm text-espresso outline-none focus:border-terracotta" />
          </div>
        </div>

        <!-- Pratonton Kiraan ROAS & ROI -->
        <div class="grid grid-cols-2 sm:grid-cols-5 gap-2.5 p-3.5 rounded-2xl bg-linen border border-sandBorder text-xs">
          <div><span class="text-espresso-muted block">ROAS</span><strong id="mcLiveRoas" class="text-terracotta text-sm">0.00x</strong></div>
          <div><span class="text-espresso-muted block">ROI (%)</span><strong id="mcLiveRoi" class="text-sage text-sm">0.0%</strong></div>
          <div><span class="text-espresso-muted block">Untung Bersih</span><strong id="mcLiveProfit" class="text-espresso text-sm">RM 0.00</strong></div>
          <div><span class="text-espresso-muted block">Kos / Lead (CPL)</span><strong id="mcLiveCpl" class="text-espresso text-sm">RM 0.00</strong></div>
          <div><span class="text-espresso-muted block">Kos / Tempahan (CAC)</span><strong id="mcLiveCac" class="text-espresso text-sm">RM 0.00</strong></div>
        </div>

        <div class="flex justify-end">
          <button type="submit" class="px-5 py-2.5 rounded-xl bg-espresso hover:bg-espresso-dark text-linen text-xs font-semibold transition">
            Simpan Rekod Kempen Iklan
          </button>
        </div>
      </form>

      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse text-xs sm:text-sm">
          <thead>
            <tr class="border-b border-sandBorder text-[11px] uppercase tracking-wider text-espresso-muted bg-linen/50">
              <th class="py-2.5 px-3">Tarikh / Kempen</th>
              <th class="py-2.5 px-3">Platform</th>
              <th class="py-2.5 px-3 text-right">Kos (RM)</th>
              <th class="py-2.5 px-3 text-right">Jualan (RM)</th>
              <th class="py-2.5 px-3 text-center">ROAS</th>
              <th class="py-2.5 px-3 text-center">ROI %</th>
              <th class="py-2.5 px-3 text-center">Tindakan</th>
            </tr>
          </thead>
          <tbody id="mktCampaignsBody" class="divide-y divide-sandBorder/60"></tbody>
        </table>
      </div>
      <div id="mktCampaignsEmpty" class="hidden py-8 text-center text-xs text-espresso-muted">
        Tiada kempen iklan direkodkan lagi.
      </div>
    </div>
  `;
}

function renderSourceTrackerSection() {
  const stats = computeClientSourceStats(marketingState.sales, marketingState.sourcePeriod);
  const top = stats.rows.find((r) => r.sessions > 0) || null;

  const topEl = document.getElementById('mktTopSource');
  const topSubEl = document.getElementById('mktTopSourceSub');
  if (topEl) topEl.textContent = top ? top.source : 'Tiada Data';
  if (topSubEl) topSubEl.textContent = top ? `${top.sessions} sesi • ${formatRM(top.revenue)}` : '0 sesi direkodkan';

  const container = document.getElementById('mktSourceBreakdown');
  if (!container) return;

  if (!stats.totalSessions) {
    container.innerHTML = `<p class="text-xs text-espresso-muted py-4 text-center">Tiada rekod jualan untuk tempoh ini. Rekod jualan baharu bersama pilihan Sumber Klien untuk mula menjejak.</p>`;
    return;
  }

  container.innerHTML = stats.rows.map((row) => `
    <div class="space-y-1.5">
      <div class="flex items-center justify-between text-xs">
        <span class="font-semibold text-espresso">${escapeHtml(row.source)}</span>
        <span class="text-espresso-light">
          <strong>${row.sessions} sesi</strong> (${row.uniqueClients} klien) &bull;
          <strong class="text-terracotta">${formatRM(row.revenue)}</strong> (${row.sharePct.toFixed(1)}%)
        </span>
      </div>
      <div class="w-full h-2.5 rounded-full bg-linen overflow-hidden border border-sandBorder/60">
        <div class="h-full rounded-full bg-terracotta transition-all duration-300" style="width: ${Math.min(100, row.sharePct).toFixed(1)}%"></div>
      </div>
    </div>
  `).join('');
}

function renderWhatsAppClientDropdown() {
  const sel = document.getElementById('mktWaClientSelect');
  if (!sel) return;
  const clients = marketingState.clients || [];
  sel.innerHTML = `<option value="">-- Isi Manual --</option>` + clients.map((c, idx) =>
    `<option value="${idx}">${escapeHtml(c.name)}${c.phone ? ` (${escapeHtml(c.phone)})` : ''}</option>`
  ).join('');
}

function refreshWhatsAppPreview(regenerateTemplate = true) {
  const tplId = document.getElementById('mktWaTemplateSelect')?.value || DEFAULT_WA_TEMPLATES[0].id;
  const tpl = DEFAULT_WA_TEMPLATES.find((t) => t.id === tplId) || DEFAULT_WA_TEMPLATES[0];
  const msgBox = document.getElementById('mktWaMessageBox');
  const sendBtn = document.getElementById('mktWaSendBtn');
  if (!msgBox || !sendBtn) return;

  if (regenerateTemplate) {
    msgBox.value = compileWhatsAppTemplate(tpl.body, {
      nama: document.getElementById('mktWaName')?.value?.trim() || 'Pelanggan',
      rawatan: document.getElementById('mktWaService')?.value?.trim() || 'Urutan Tradisional 90 Minit',
      diskaun: document.getElementById('mktWaDiscount')?.value?.trim() || 'RM20',
      tarikh: 'minggu ini'
    });
  }

  const phone = document.getElementById('mktWaPhone')?.value?.trim() || '';
  sendBtn.href = buildWhatsAppLink(phone, msgBox.value);
}

function updateLiveCampaignPreview() {
  const m = calculateAdMetrics(
    document.getElementById('mcSpend')?.value,
    document.getElementById('mcRevenue')?.value,
    document.getElementById('mcLeads')?.value,
    document.getElementById('mcBookings')?.value
  );

  const setTxt = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };
  setTxt('mcLiveRoas', `${m.roas.toFixed(2)}x`);
  setTxt('mcLiveRoi', `${m.roiPct.toFixed(1)}%`);
  setTxt('mcLiveProfit', formatRM(m.netProfit));
  setTxt('mcLiveCpl', formatRM(m.cpl));
  setTxt('mcLiveCac', formatRM(m.cac));
}

function renderCampaignsSection() {
  const list = marketingState.campaigns || [];
  const totalSpend = list.reduce((sum, c) => sum + Number(c.spend || 0), 0);
  const totalRev = list.reduce((sum, c) => sum + Number(c.revenue || 0), 0);
  const agg = calculateAdMetrics(totalSpend, totalRev);

  const setTxt = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };
  setTxt('mktTotalSpend', formatRM(totalSpend));
  setTxt('mktCampaignCountSub', `${list.length} kempen direkodkan`);
  setTxt('mktAvgRoas', `${agg.roas.toFixed(2)}x`);
  setTxt('mktAvgRoi', `${agg.roiPct.toFixed(1)}%`);
  setTxt('mktTotalAdRevSub', `Jualan Iklan: ${formatRM(totalRev)}`);

  const tbody = document.getElementById('mktCampaignsBody');
  const empty = document.getElementById('mktCampaignsEmpty');
  if (!tbody || !empty) return;

  if (!list.length) {
    tbody.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  tbody.innerHTML = list.map((c) => {
    const roiPositive = Number(c.roiPct || 0) >= 0;
    return `
      <tr class="hover:bg-linen/50 transition">
        <td class="py-3 px-3">
          <div class="font-semibold text-espresso">${escapeHtml(c.name)}</div>
          <div class="text-[11px] text-espresso-muted">${escapeHtml(c.date)}${c.notes ? ` &bull; ${escapeHtml(c.notes)}` : ''}</div>
        </td>
        <td class="py-3 px-3"><span class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-sand text-espresso">${escapeHtml(c.platform)}</span></td>
        <td class="py-3 px-3 text-right font-semibold text-clay">${formatRM(c.spend)}</td>
        <td class="py-3 px-3 text-right font-bold text-espresso">${formatRM(c.revenue)}</td>
        <td class="py-3 px-3 text-center font-bold text-terracotta">${Number(c.roas || 0).toFixed(2)}x</td>
        <td class="py-3 px-3 text-center">
          <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold ${roiPositive ? 'bg-sage-soft text-sage' : 'bg-clay-soft text-clay'}">
            ${roiPositive ? '+' : ''}${Number(c.roiPct || 0).toFixed(1)}%
          </span>
        </td>
        <td class="py-3 px-3 text-center">
          <button type="button" data-del-cmp="${escapeHtml(c.id)}" class="btn-del-campaign text-xs font-semibold text-clay hover:underline">Padam</button>
        </td>
      </tr>
    `;
  }).join('');

  tbody.querySelectorAll('.btn-del-campaign').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-del-cmp');
      if (!id) return;
      callbacks.openConfirmModal(
        'Padam Rekod Kempen?',
        'Rekod kempen iklan ini akan dipadam daripada senarai ROI & Firestore.',
        async () => {
          await deleteMarketingCampaign(id);
          renderCampaignsSection();
          callbacks.showToast('Rekod kempen iklan dipadam.');
        }
      );
    });
  });
}

function bindMarketingEvents() {
  document.getElementById('mktSourcePeriod')?.addEventListener('change', (e) => {
    marketingState.sourcePeriod = e.target.value || 'ALL';
    renderSourceTrackerSection();
  });

  document.getElementById('mktRefreshSourcesBtn')?.addEventListener('click', async () => {
    await fetchSalesFromFirestore();
    renderSourceTrackerSection();
    renderWhatsAppClientDropdown();
    callbacks.showToast('Data sumber klien berjaya disegar semula.');
  });

  document.getElementById('mktWaClientSelect')?.addEventListener('change', (e) => {
    const idx = e.target.value;
    if (idx === '') return;
    const c = (marketingState.clients || [])[Number(idx)];
    if (!c) return;
    const nameEl = document.getElementById('mktWaName');
    const phoneEl = document.getElementById('mktWaPhone');
    if (nameEl) nameEl.value = c.name || '';
    if (phoneEl) phoneEl.value = c.phone || '';
    refreshWhatsAppPreview(true);
  });

  ['mktWaTemplateSelect', 'mktWaName', 'mktWaService', 'mktWaDiscount', 'mktWaPhone'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', () => refreshWhatsAppPreview(id !== 'mktWaPhone'));
    document.getElementById(id)?.addEventListener('change', () => refreshWhatsAppPreview(id !== 'mktWaPhone'));
  });

  document.getElementById('mktWaMessageBox')?.addEventListener('input', () => refreshWhatsAppPreview(false));

  document.getElementById('mktWaCopyBtn')?.addEventListener('click', async () => {
    const msg = document.getElementById('mktWaMessageBox')?.value || '';
    if (!msg.trim()) return;
    await callbacks.copyTextToClipboard(msg);
  });

  ['mcSpend', 'mcRevenue', 'mcLeads', 'mcBookings'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', updateLiveCampaignPreview);
  });

  document.getElementById('mktCampaignForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const record = await saveMarketingCampaign({
      date: document.getElementById('mcDate')?.value,
      name: document.getElementById('mcName')?.value,
      platform: document.getElementById('mcPlatform')?.value,
      spend: document.getElementById('mcSpend')?.value,
      revenue: document.getElementById('mcRevenue')?.value,
      leads: document.getElementById('mcLeads')?.value,
      bookings: document.getElementById('mcBookings')?.value,
      notes: document.getElementById('mcNotes')?.value
    });

    e.target.reset();
    const dateEl = document.getElementById('mcDate');
    if (dateEl) dateEl.value = new Date().toISOString().split('T')[0];
    updateLiveCampaignPreview();
    renderCampaignsSection();
    callbacks.showToast(`Kempen "${record.name}" direkodkan (ROAS ${record.roas.toFixed(2)}x | ROI ${record.roiPct.toFixed(1)}%)!`);
  });
}

// =========================================================
// EKSPORT UTAMA: initMarketingTab(options)
// =========================================================
export async function initMarketingTab(options = {}) {
  if (options.containerId) activeContainerId = options.containerId;
  if (typeof options.showToast === 'function') callbacks.showToast = options.showToast;
  if (typeof options.openConfirmModal === 'function') callbacks.openConfirmModal = options.openConfirmModal;
  if (typeof options.copyTextToClipboard === 'function') callbacks.copyTextToClipboard = options.copyTextToClipboard;
  if (typeof options.getLocalState === 'function') callbacks.getLocalState = options.getLocalState;

  const container = document.getElementById(activeContainerId);
  if (!container) return;

  if (!isInitialized || !container.children.length) {
    renderMarketingShell(container);
    bindMarketingEvents();
    isInitialized = true;
  }

  await Promise.all([fetchSalesFromFirestore(), fetchCampaignsFromFirestore()]);
  attachCampaignsListener();

  renderSourceTrackerSection();
  renderWhatsAppClientDropdown();
  refreshWhatsAppPreview(true);
  updateLiveCampaignPreview();
  renderCampaignsSection();
  refreshIcons();
}
