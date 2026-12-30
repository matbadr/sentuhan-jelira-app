// ... existing code ...
  state.sales = state.sales.map((s) => ({
    ...s,
    source: s.sourceChannel || s.source || '',
    sourceChannel: s.sourceChannel || s.source || '',
    conversionEffort: s.conversionEffort || '',
    outcallFee: Number(s.outcallFee || 0),
    tips: Number(s.tips || 0),
// ... existing code ...
function openSaleEditModal(id) {
  const sale = state.sales.find((s) => String(s.id) === String(id));
  if (!sale) return;

  populateFormulaDropdowns();
  const setVal = (elId, val) => {
    const el = document.getElementById(elId);
    if (el) el.value = val;
  };
  const badgeEl = document.getElementById('seReceiptBadge');
  if (badgeEl) badgeEl.textContent = sale.receiptNo || '';

  setVal('seId', sale.id);
  setVal('seDate', sale.date || todayStr);
  setVal('seCustomer', sale.customer || '');
  setVal('sePhone', sale.phone || '');
  setVal('seEmail', sale.email || '');
  setVal('seSessionType', sale.sessionType || 'Incall');
  setVal('sePayment', sale.paymentMethod || 'DuitNow QR');
  setVal('seSource', sale.sourceChannel || sale.source || '');
  setVal('seConversionEffort', sale.conversionEffort || '');
  setVal('seFormula', sale.formulaId || '');
  setVal('seAmount', Number(sale.amount || 0).toFixed(2));
  setVal('seNotes', sale.notes || '');

  const skipEl = document.getElementById('seSkipStockDeduct');
  if (skipEl) skipEl.checked = Boolean(sale.skipStockDeduct);

  renderAddonCheckboxes('seAddonsContainer', 'seAddonChk', sale.addonIds || [], 'recalcEditSaleAmount');

  const fee = Number(sale.outcallFee || 0);
  setVal('seOutcallFee', fee.toFixed(2));
  document.getElementById('seOutcallFeeWrap')?.classList.toggle('hidden', (sale.sessionType || 'Incall') !== 'House Call');
  lastAppliedEditOutcallFee = sale.sessionType === 'House Call' ? fee : 0;
  lastAppliedEditAddonsTotal = getSelectedAddonFormulas('seAddonChk').reduce((sum, a) => sum + Number(a.price || 0), 0);

  const editTipsVal = Number(sale.tips || 0);
  setVal('seTips', editTipsVal.toFixed(2));
  lastAppliedEditTips = editTipsVal;

  const dType = sale.discountType || 'RM';
  const dVal = Number(sale.discountValue || 0);
  const dAmt = Number(sale.discountAmount || 0);
  setVal('seDiscountType', dType);
  setVal('seDiscountValue', dVal);
  lastAppliedEditDiscountAmt = dAmt;
  updateDiscountPreviewEl('seDiscountPreview', dAmt, dType, dVal);

  const modal = document.getElementById('saleEditModal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }
  refreshIcons();
}
// ... existing code ...
  empty.classList.add('hidden');
  tbody.innerHTML = filtered.map((s) => {
    const channelLabel = s.sourceChannel || s.source || '';
    const effortLabel = s.conversionEffort || '';
    return `
    <tr class="hover:bg-linen/50 transition">
      <td class="py-3 px-3 whitespace-nowrap">
        <div class="font-semibold text-espresso text-xs">${escapeHtml(s.date)}</div>
        <div class="font-mono text-[11px] text-espresso-muted">${escapeHtml(s.receiptNo)}</div>
        ${channelLabel ? `<span class="inline-block mt-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-sand text-espresso">${escapeHtml(channelLabel)}</span>` : ''}
        ${effortLabel ? `<span class="inline-block mt-1 ml-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-terracotta-soft text-terracotta">${escapeHtml(effortLabel)}</span>` : ''}
        ${s.skipStockDeduct ? `<span class="inline-block mt-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-amberSpa-soft text-amberSpa border border-amberSpa/25">Tanpa Tolak Stok</span>` : ''}
      </td>
      <td class="py-3 px-3">
        <div class="font-semibold text-espresso">${escapeHtml(s.customer)}</div>
        ${s.phone ? `<div class="text-[11px] text-espresso-muted">${escapeHtml(s.phone)}</div>` : ''}
        ${s.notes ? `<div class="text-[11px] text-espresso-light italic mt-0.5">${escapeHtml(s.notes)}</div>` : ''}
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
// ... existing code ...
  tbody.innerHTML = filtered.map((p) => {
    const waMsg = encodeURIComponent(`Salam ${p.name}, sudah ${p.daysSince || 30} hari sejak sesi rawatan terakhir anda bersama Badr (Sentuhan Jelira). Ingin tempah slot ulangan minggu ini?`);
    const waUrl = p.phone ? `https://wa.me/${normalizePhoneMY(p.phone)}?text=${waMsg}` : '';
    const safeNameAttr = escapeHtml(p.name).replace(/'/g, "\\'");

    return `
      <tr class="hover:bg-linen/50 transition">
        <td class="py-3 px-3">
          <button type="button" onclick="openClientModal('${safeNameAttr}', 'profile')" class="font-semibold text-espresso hover:text-terracotta hover:underline text-left transition">
            ${escapeHtml(p.name)}
          </button>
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
          <button type="button" onclick="openClientModal('${safeNameAttr}', 'profile')" class="px-2.5 py-1 rounded-lg bg-espresso hover:bg-espresso-dark text-linen text-[11px] font-semibold">360°</button>
          <button type="button" onclick="openClientModal('${safeNameAttr}', 'edit')" class="px-2.5 py-1 rounded-lg bg-sand hover:bg-sandBorder text-espresso text-[11px] font-semibold">Sunting</button>
          ${waUrl && p.marketingConsent ? `<a href="${waUrl}" target="_blank" class="inline-block px-2.5 py-1 rounded-lg bg-sage text-alabaster text-[11px] font-semibold">WA</a>` : ''}
          <button type="button" onclick="exportClientDataPDPA('${safeNameAttr}')" class="px-2 py-1 rounded-lg bg-linen border border-sandBorder text-espresso text-[11px] font-semibold">Export</button>
          <button type="button" onclick="anonymizeClientPDPA('${safeNameAttr}')" class="px-2 py-1 rounded-lg bg-clay-soft text-clay text-[11px] font-semibold">Anonim</button>
        </td>
      </tr>
    `;
  }).join('');
}

// =========================================================
// PENGIKATAN EVENT LISTENER BORANG OPERASI
// =========================================================
function bindAppFormListeners() {
  // Penukar Tab Modal Client 360° (selamat tanpa inline onclick)
  const c360TabProfileBtn = document.getElementById('c360TabProfileBtn');
  if (c360TabProfileBtn) {
    c360TabProfileBtn.addEventListener('click', () => switchClientModalTab('profile'));
  }
  const c360TabEditBtn = document.getElementById('c360TabEditBtn');
  if (c360TabEditBtn) {
    c360TabEditBtn.addEventListener('click', () => switchClientModalTab('edit'));
  }

  // Cloud Sync Form
  document.getElementById('cloudSyncForm')?.addEventListener('submit', async (e) => {
  });
}

function switchClientModalTab(mode = 'profile') {
  const profileSec = document.getElementById('client360Section');
  const editForm = document.getElementById('clientEditForm');
  const profileBtn = document.getElementById('c360TabProfileBtn');
  const editBtn = document.getElementById('c360TabEditBtn');

  const showProfile = mode === 'profile';
  if (profileSec) profileSec.classList.toggle('hidden', !showProfile);
  if (editForm) editForm.classList.toggle('hidden', showProfile);

  if (profileBtn && editBtn) {
    const activeCls = 'flex-1 py-2 px-3 rounded-xl text-xs font-semibold bg-espresso text-linen shadow-sm transition flex items-center justify-center gap-1.5';
    const idleCls = 'flex-1 py-2 px-3 rounded-xl text-xs font-semibold text-espresso hover:bg-sand/60 transition flex items-center justify-center gap-1.5';
    profileBtn.className = showProfile ? activeCls : idleCls;
    editBtn.className = showProfile ? idleCls : activeCls;
  }
  refreshIcons();
}

function renderClient360Profile(clientName) {
  const key = String(clientName || '').trim().toLowerCase();
  const clientRec = key ? findClientByName(clientName) : null;

  // Kumpul semua rekod jualan klien daripada memori/Firestore
  const clientSales = (state.sales || [])
    .filter((s) => String(s.customer || '').trim().toLowerCase() === key)
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || Number(b.id || 0) - Number(a.id || 0));

  const salesAsc = [...clientSales].reverse();
  const sessionCount = clientSales.length;
  const totalLtv = clientSales.reduce((sum, s) => sum + Number(s.amount || 0), 0);

  // Telefon & Emel
  const clientPhone = normalizePhoneMY(clientRec?.phone || clientSales.find((s) => s.phone)?.phone || '');
  const clientEmail = clientRec?.email || clientSales.find((s) => s.email)?.email || '';

  const headerContactEl = document.getElementById('c360HeaderContact');
  if (headerContactEl) {
    const parts = [];
    parts.push(clientPhone ? `WhatsApp: ${clientPhone}` : 'Telefon: Tidak direkod');
    if (clientEmail) parts.push(`Emel: ${clientEmail}`);
    if (clientRec?.address) parts.push(clientRec.address);
    headerContactEl.textContent = parts.join(' • ');
  }

  // 1. Kad Ringkasan Atas: LTV
  const ltvEl = document.getElementById('c360LtvAmount');
  const ltvSubEl = document.getElementById('c360LtvSessions');
  if (ltvEl) ltvEl.textContent = formatRM(totalLtv);
  if (ltvSubEl) ltvSubEl.textContent = `${sessionCount} sesi direkodkan`;

  // 1b. Purata Kitaran (lalai 30 hari jika <= 1 sesi)
  let avgCycle = 30;
  let cycleSubText = sessionCount === 1 ? 'Lalai 30 hari (1 sesi)' : 'Lalai 30 hari (belum ada sesi)';
  if (salesAsc.length >= 2) {
    let totalGap = 0;
    let gapCount = 0;
    for (let i = 1; i < salesAsc.length; i++) {
      const prevDate = salesAsc[i - 1]?.date;
      const curDate = salesAsc[i]?.date;
      if (prevDate && curDate) {
        totalGap += daysBetween(prevDate, curDate);
        gapCount += 1;
      }
    }
    if (gapCount > 0) {
      avgCycle = Math.max(1, Math.round(totalGap / gapCount));
      cycleSubText = `Purata daripada ${gapCount} jurang sesi`;
    }
  }

  const avgCycleEl = document.getElementById('c360AvgCycle');
  const avgCycleSubEl = document.getElementById('c360AvgCycleSub');
  if (avgCycleEl) avgCycleEl.textContent = `${avgCycle} hari`;
  if (avgCycleSubEl) avgCycleSubEl.textContent = cycleSubText;

  // 1c & 2. Status Retensi & Tarikh Jangkaan
  const lastSale = clientSales[0] || null;
  const lastVisitEl = document.getElementById('c360LastVisitLabel');
  const nextExpEl = document.getElementById('c360NextExpectedDate');
  const followUpEl = document.getElementById('c360FollowUpStartDate');
  const retBadgeEl = document.getElementById('c360RetentionBadge');
  const retSubEl = document.getElementById('c360RetentionSub');

  if (lastSale && lastSale.date) {
    const nextExpectedObj = addDaysToDateStr(lastSale.date, avgCycle);
    const followUpObj = nextExpectedObj ? new Date(nextExpectedObj.getTime() - 5 * 86400000) : null;
    const todayObj = new Date(`${todayStr}T00:00:00`);
    const daysUntilExpected = nextExpectedObj ? Math.round((nextExpectedObj - todayObj) / 86400000) : 0;

    if (lastVisitEl) lastVisitEl.textContent = `Sesi Terakhir: ${lastSale.date}`;
    if (nextExpEl) nextExpEl.textContent = formatDateMY(nextExpectedObj);
    if (followUpEl) followUpEl.textContent = formatDateMY(followUpObj);

    if (retBadgeEl && retSubEl) {
      if (daysUntilExpected < -14) {
        retBadgeEl.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-clay-soft text-clay';
        retBadgeEl.textContent = '🔴 Overdue / Berisiko';
        retSubEl.textContent = `Lewat ${Math.abs(daysUntilExpected)} hari daripada jangkaan`;
      } else if (daysUntilExpected <= 7) {
        retBadgeEl.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amberSpa-soft text-amberSpa';
        retBadgeEl.textContent = '🟡 Sedia Follow-Up';
        retSubEl.textContent = daysUntilExpected >= 0
          ? `${daysUntilExpected} hari lagi ke tarikh jangkaan`
          : `Melepasi jangkaan ${Math.abs(daysUntilExpected)} hari`;
      } else {
        retBadgeEl.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-sage-soft text-sage';
        retBadgeEl.textContent = '🟢 Aktif';
        retSubEl.textContent = `Masih dalam kitaran (${daysUntilExpected} hari lagi)`;
      }
    }
  } else {
    if (lastVisitEl) lastVisitEl.textContent = 'Sesi Terakhir: Tiada rekod';
    if (nextExpEl) nextExpEl.textContent = '-';
    if (followUpEl) followUpEl.textContent = '-';
    if (retBadgeEl && retSubEl) {
      retBadgeEl.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-sand text-espresso';
      retBadgeEl.textContent = '⚪ Belum Ada Sesi';
      retSubEl.textContent = 'Tiada transaksi jualan direkodkan lagi';
    }
  }

  // Butang Follow-Up WhatsApp (https://wa.me/60... dengan encodeURIComponent)
  const waBtn = document.getElementById('c360WaBtn');
  const waHint = document.getElementById('c360WaHint');
  const lastTreatment = lastSale?.serviceName || 'sesi rawatan terapi';
  const waText = `Salam ${clientName || 'Pelanggan'}, apa khabar? Ini Badr dari Sentuhan Jelira. Sudah hampir tiba masanya untuk sesi ulangan selepas rawatan terakhir anda (${lastTreatment}). Ingin saya semakkan slot kosong minggu ini untuk anda?`;

  if (waBtn) {
    if (clientPhone) {
      waBtn.href = `https://wa.me/${clientPhone}?text=${encodeURIComponent(waText)}`;
      waBtn.classList.remove('opacity-50', 'pointer-events-none');
      if (waHint) waHint.textContent = `Mesej siap diisi nama "${clientName}" & rawatan terakhir "${lastTreatment}".`;
    } else {
      waBtn.href = '#';
      waBtn.classList.add('opacity-50', 'pointer-events-none');
      if (waHint) waHint.textContent = 'No. telefon belum direkod. Klik tab "Sunting Profil & PDPA" untuk menambah nombor WhatsApp.';
    }
  }

  // 3a. Atribusi Pemasaran (Saluran Asal & Usaha Convert)
  const firstSale = salesAsc[0] || null;
  const originalChannel = firstSale ? (firstSale.sourceChannel || firstSale.source || 'Tidak direkod') : 'Tidak direkod';
  const origChannelEl = document.getElementById('c360OriginalChannel');
  if (origChannelEl) origChannelEl.textContent = originalChannel;

  const effortCounts = {};
  clientSales.forEach((s) => {
    const ef = String(s.conversionEffort || '').trim();
    if (ef) effortCounts[ef] = (effortCounts[ef] || 0) + 1;
  });
  const effortsEl = document.getElementById('c360ConversionEfforts');
  if (effortsEl) {
    const effortEntries = Object.entries(effortCounts).sort((a, b) => b[1] - a[1]);
    effortsEl.innerHTML = effortEntries.length
      ? effortEntries.map(([label, cnt]) => `<span class="px-2.5 py-1 rounded-lg bg-alabaster border border-sandBorder font-semibold text-espresso">${escapeHtml(label)} <span class="text-terracotta">(${cnt}x)</span></span>`).join('')
      : `<span class="px-2.5 py-1 rounded-lg bg-alabaster border border-sandBorder text-espresso-muted">Tidak direkod</span>`;
  }

  // 3b. Trend Lawatan (Incall vs Outcall, Rawatan Paling Kerap, Hari/Waktu Lazim)
  const incallCount = clientSales.filter((s) => (s.sessionType || 'Incall') === 'Incall').length;
  const outcallCount = clientSales.filter((s) => s.sessionType === 'House Call').length;
  const incallPct = sessionCount > 0 ? Math.round((incallCount / sessionCount) * 100) : 0;
  const outcallPct = sessionCount > 0 ? 100 - incallPct : 0;

  const ratioEl = document.getElementById('c360ModeRatioText');
  const incallBar = document.getElementById('c360IncallBar');
  const outcallBar = document.getElementById('c360OutcallBar');
  if (ratioEl) ratioEl.textContent = sessionCount > 0 ? `Incall ${incallPct}% (${incallCount}) • Outcall ${outcallPct}% (${outcallCount})` : 'Tiada rekod';
  if (incallBar) incallBar.style.width = `${sessionCount > 0 ? incallPct : 50}%`;
  if (outcallBar) outcallBar.style.width = `${sessionCount > 0 ? outcallPct : 50}%`;

  const treatmentCounts = {};
  const dayCounts = {};
  const timeSlotCounts = {};
  const dayNamesMY = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu'];

  clientSales.forEach((s) => {
    const svc = s.serviceName || 'Rawatan Tersuai';
    treatmentCounts[svc] = (treatmentCounts[svc] || 0) + 1;

    if (s.date) {
      const dt = new Date(`${s.date}T00:00:00`);
      if (!isNaN(dt.getTime())) {
        const dayName = dayNamesMY[dt.getDay()];
        dayCounts[dayName] = (dayCounts[dayName] || 0) + 1;
      }
    }
    const rawTime = s.time || s.sessionTime || '';
    if (rawTime) {
      timeSlotCounts[rawTime] = (timeSlotCounts[rawTime] || 0) + 1;
    }
  });

  const topTreatmentEntry = Object.entries(treatmentCounts).sort((a, b) => b[1] - a[1])[0];
  const topTreatEl = document.getElementById('c360TopTreatment');
  if (topTreatEl) {
    topTreatEl.textContent = topTreatmentEntry ? `${topTreatmentEntry[0]} (${topTreatmentEntry[1]}x)` : 'Tiada rekod';
  }

  const topDayEntry = Object.entries(dayCounts).sort((a, b) => b[1] - a[1])[0];
  const topTimeEntry = Object.entries(timeSlotCounts).sort((a, b) => b[1] - a[1])[0];
  const usualDayTimeEl = document.getElementById('c360UsualDayTime');
  if (usualDayTimeEl) {
    if (topDayEntry && topTimeEntry) usualDayTimeEl.textContent = `${topDayEntry[0]}, ${topTimeEntry[0]}`;
    else if (topDayEntry) usualDayTimeEl.textContent = `${topDayEntry[0]} (${topDayEntry[1]}x)`;
    else usualDayTimeEl.textContent = 'Tidak direkod';
  }

  // 4. Garis Masa Sesi Rawatan (Treatment Timeline) & Petunjuk E-Consent
  const clientConsents = (state.consentRecords || [])
    .filter((r) => String(r.customerName || '').trim().toLowerCase() === key)
    .sort((a, b) => String(b.signedAt || b.createdAt || '').localeCompare(String(a.signedAt || a.createdAt || '')));
  const signedConsent = clientConsents.find((r) => r.status === 'SIGNED');
  const pendingConsent = clientConsents.find((r) => r.status === 'PENDING');

  const headerConsentBadge = document.getElementById('c360HeaderConsentBadge');
  const consentQuickBox = document.getElementById('c360ConsentQuickBox');

  if (signedConsent) {
    if (headerConsentBadge) {
      headerConsentBadge.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-sage-soft text-sage';
      headerConsentBadge.textContent = '✓ E-Consent Sah';
    }
    if (consentQuickBox) {
      consentQuickBox.innerHTML = `
        <span class="px-2 py-0.5 rounded-full bg-sage-soft text-sage font-bold">✓ E-Consent Direkod</span>
        <button type="button" onclick="closeClientModal(); openConsentPdfModal('${escapeHtml(signedConsent.token)}')" class="px-2.5 py-1 rounded-lg bg-espresso hover:bg-espresso-dark text-linen font-semibold transition">
          Lihat PDF
        </button>
      `;
    }
  } else if (pendingConsent) {
    if (headerConsentBadge) {
      headerConsentBadge.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amberSpa-soft text-amberSpa';
      headerConsentBadge.textContent = '⏳ E-Consent Menunggu';
    }
    if (consentQuickBox) {
      consentQuickBox.innerHTML = `
        <span class="px-2 py-0.5 rounded-full bg-amberSpa-soft text-amberSpa font-bold">⏳ Menunggu Tandatangan</span>
        <button type="button" onclick="closeClientModal(); openClientSigningMode('${escapeHtml(pendingConsent.token)}', true)" class="px-2.5 py-1 rounded-lg bg-terracotta text-alabaster font-semibold transition">
          Buka Borang
        </button>
      `;
    }
  } else {
    if (headerConsentBadge) headerConsentBadge.classList.add('hidden');
    if (consentQuickBox) {
      consentQuickBox.innerHTML = `<span class="px-2 py-0.5 rounded-full bg-linen border border-sandBorder text-espresso-muted font-medium">Tiada rekod E-Consent</span>`;
    }
  }

  const timelineList = document.getElementById('c360TimelineList');
  const timelineEmpty = document.getElementById('c360TimelineEmpty');
  if (timelineList && timelineEmpty) {
    if (!clientSales.length) {
      timelineList.innerHTML = '';
      timelineEmpty.classList.remove('hidden');
    } else {
      timelineEmpty.classList.add('hidden');
      timelineList.innerHTML = clientSales.map((s) => {
        const srcText = s.sourceChannel || s.source || 'Tidak direkod';
        const efText = s.conversionEffort || 'Tidak direkod';
        const addonsHtml = Array.isArray(s.addons) && s.addons.length
          ? `<div class="flex flex-wrap gap-1 mt-1">${s.addons.map((a) => `<span class="px-1.5 py-0.5 rounded bg-terracotta-soft text-terracotta text-[10px] font-semibold">+ ${escapeHtml(a.name)}</span>`).join('')}</div>`
          : '';
        return `
          <div class="p-3 rounded-xl bg-linen/70 border border-sandBorder flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div class="space-y-0.5">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="font-bold text-espresso">${escapeHtml(s.date || '-')}</span>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${s.sessionType === 'House Call' ? 'bg-terracotta-soft text-terracotta' : 'bg-sand text-espresso'}">
                  ${escapeHtml(s.sessionType || 'Incall')}
                </span>
                <span class="font-mono text-[10px] text-espresso-muted">${escapeHtml(s.receiptNo || '')}</span>
              </div>
              <div class="font-semibold text-espresso">${escapeHtml(s.serviceName || 'Rawatan Tersuai')}</div>
              ${addonsHtml}
              <div class="text-[11px] text-espresso-muted">
                Sumber: <strong class="text-espresso-light">${escapeHtml(srcText)}</strong> &bull;
                Convert: <strong class="text-espresso-light">${escapeHtml(efText)}</strong>
              </div>
            </div>
            <div class="text-left sm:text-right shrink-0">
              <div class="font-bold text-espresso text-sm">${formatRM(s.amount)}</div>
              <div class="text-[10px] text-espresso-muted">${escapeHtml(s.paymentMethod || '')}</div>
            </div>
          </div>
        `;
      }).join('');
    }
  }
}

function openClientModal(clientName = '', initialTab = 'profile') {
  const isNewClient = !String(clientName || '').trim();
  const c = !isNewClient ? findClientByName(clientName) : null;
  const fallbackSale = !isNewClient
    ? state.sales.find((s) => (s.customer || '').trim().toLowerCase() === clientName.trim().toLowerCase())
    : null;

  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  };
  const setChk = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.checked = Boolean(val);
  };

  const titleEl = document.getElementById('clientModalTitle');
  if (titleEl) titleEl.textContent = isNewClient ? 'Tambah Pelanggan Baharu' : clientName;

  setVal('ceId', c ? c.id : '');
  setVal('ceOriginalName', clientName || '');
  setVal('ceName', c ? c.name : (clientName || ''));
  setVal('cePhone', c ? (c.phone || '') : (fallbackSale?.phone || ''));
  setVal('ceEmail', c ? (c.email || '') : (fallbackSale?.email || ''));
  setVal('ceAddress', c ? (c.address || '') : '');
  setVal('ceNotes', c ? (c.notes || '') : '');
  setChk('cePdpaConsent', c ? Boolean(c.pdpaConsent) : true);
  setChk('ceMarketingConsent', c ? (c.marketingConsent !== false) : true);
  document.getElementById('ceSyncNameWrap')?.classList.toggle('hidden', isNewClient);

  const modeTabsEl = document.getElementById('c360ModeTabs');
  if (modeTabsEl) modeTabsEl.classList.toggle('hidden', isNewClient);

  if (isNewClient) {
    const headerContactEl = document.getElementById('c360HeaderContact');
    if (headerContactEl) headerContactEl.textContent = 'Daftar profil pelanggan baharu & persetujuan PDPA 2010.';
    document.getElementById('c360HeaderConsentBadge')?.classList.add('hidden');
    switchClientModalTab('edit');
  } else {
    renderClient360Profile(clientName);
    switchClientModalTab(initialTab === 'edit' ? 'edit' : 'profile');
  }

  const modal = document.getElementById('clientModal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }
  refreshIcons();
}

function closeClientModal() {
  const modal = document.getElementById('clientModal');
  if (modal) {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }
}
// ... existing code ...
  state.sales = [
    { id: 101, receiptNo: 'INV-202612-003', date: dStr(2), customer: 'Muhamad Luqman Hakim Bin Hafizul Azly', phone: '601110521832', email: 'luqman.hakim@emel.my', source: 'Instagram', sourceChannel: 'Instagram', conversionEffort: 'Organik / Terus', sessionType: 'Incall', formulaId: 'frm_1', serviceName: 'Urutan Tradisional 90 Minit', addonIds: ['frm_addon_1'], addons: [{ id: 'frm_addon_1', name: 'Scrub Badan', price: 50 }], paymentMethod: 'DuitNow QR', outcallFee: 0, tips: 20, discountType: 'RM', discountValue: 0, discountAmount: 0, amount: 220, notes: 'Fokus bahu & pinggang', deducted: [] },
    { id: 102, receiptNo: 'INV-202612-002', date: dStr(5), customer: 'Amirul Hakim', phone: '60192233445', email: 'amirul.h@emel.my', source: 'Repeat Client', sourceChannel: 'Repeat Client', conversionEffort: 'Promosi Pakej Bundle', sessionType: 'House Call', formulaId: 'frm_3', serviceName: 'Pakej Relaksasi 2 Jam', addonIds: ['frm_addon_2', 'frm_addon_3'], addons: [{ id: 'frm_addon_2', name: 'Manscaping', price: 60 }, { id: 'frm_addon_3', name: 'Rawatan Manhood', price: 80 }], paymentMethod: 'Bank Transfer', outcallFee: 30, tips: 0, discountType: 'RM', discountValue: 0, discountAmount: 0, amount: 390, notes: 'Outcall Setiawangsa', deducted: [] },
    { id: 103, receiptNo: 'INV-202611-004', date: dStr(27), customer: 'Syafiq Roslan', phone: '60178899001', email: '', source: 'Referral', sourceChannel: 'Referral', conversionEffort: 'Follow-up WhatsApp', sessionType: 'Incall', formulaId: 'frm_2', serviceName: 'Urutan Saraf 60 Minit', addonIds: [], addons: [], paymentMethod: 'Tunai', outcallFee: 0, tips: 10, discountType: 'RM', discountValue: 0, discountAmount: 0, amount: 130, notes: 'Hampir sebulan (< 30 hari)', deducted: [] },
    { id: 104, receiptNo: 'INV-202611-002', date: dStr(42), customer: 'Farhan Aziz', phone: '', email: '', source: 'Google Maps', sourceChannel: 'Google Maps', conversionEffort: 'Organik / Terus', sessionType: 'House Call', formulaId: 'frm_1', serviceName: 'Urutan Tradisional 90 Minit', addonIds: [], addons: [], paymentMethod: 'DuitNow QR', outcallFee: 20, tips: 0, discountType: 'RM', discountValue: 0, discountAmount: 0, amount: 170, notes: '2 bulan (< 60 hari)', deducted: [] },
    { id: 105, receiptNo: 'INV-202610-001', date: dStr(75), customer: 'Danial Iskandar', phone: '60126677889', email: '', source: 'TikTok', sourceChannel: 'TikTok', conversionEffort: 'Kempen Iklan', sessionType: 'Incall', formulaId: 'frm_2', serviceName: 'Urutan Saraf 60 Minit', addonIds: [], addons: [], paymentMethod: 'Kad Kredit/Debit', outcallFee: 0, tips: 0, discountType: 'RM', discountValue: 0, discountAmount: 0, amount: 120, notes: '3 bulan (< 90 hari)', deducted: [] },
    { id: 106, receiptNo: 'INV-202609-001', date: dStr(105), customer: 'Hafizuddin Razak', phone: '60189900112', email: 'hafiz.razak@emel.my', source: 'Instagram', sourceChannel: 'Instagram', conversionEffort: 'Kempen Iklan', sessionType: 'House Call', formulaId: 'frm_3', serviceName: 'Pakej Relaksasi 2 Jam', addonIds: [], addons: [], paymentMethod: 'Bank Transfer', outcallFee: 30, tips: 0, discountType: 'RM', discountValue: 0, discountAmount: 0, amount: 250, notes: 'Kritikal (>= 90 hari)', deducted: [] },
    { id: 107, receiptNo: `INV-${prevYear}11-001`, date: `${prevYear}-11-18`, customer: 'Amirul Hakim', phone: '60192233445', email: 'amirul.h@emel.my', source: 'TikTok', sourceChannel: 'TikTok', conversionEffort: 'Organik / Terus', sessionType: 'Incall', formulaId: 'frm_1', serviceName: 'Urutan Tradisional 90 Minit', addonIds: [], addons: [], paymentMethod: 'DuitNow QR', outcallFee: 0, tips: 0, discountType: 'RM', discountValue: 0, discountAmount: 0, amount: 150, notes: `Rekod Tahun ${prevYear}`, deducted: [] }
  ];
// ... existing code ...
  // Sales Form
  document.getElementById('salesForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const dateVal = document.getElementById('sDate')?.value || todayStr;
    const custName = document.getElementById('sCustomer')?.value?.trim() || '';
    const custPhone = normalizePhoneMY(document.getElementById('sPhone')?.value?.trim() || '');
    const custEmail = document.getElementById('sEmail')?.value?.trim() || '';
    const sourceVal = document.getElementById('sSource')?.value || '';
    const conversionVal = document.getElementById('sConversionEffort')?.value || '';
    const fId = document.getElementById('sFormula')?.value || '';
    const formula = state.formulas.find((f) => String(f.id) === String(fId));
    const selectedAddons = getSelectedAddonFormulas('sAddonChk');
    const receiptNo = generateReceiptNo(dateVal);
    const skipStockDeduct = Boolean(document.getElementById('sSkipStockDeduct')?.checked);

    const allUsedFormulas = [...(formula ? [formula] : []), ...selectedAddons];
    const deducted = skipStockDeduct ? [] : deductInventoryForFormulas(allUsedFormulas, dateVal, receiptNo);

    const sessionType = document.getElementById('sSessionType')?.value || 'Incall';
    const outcallFee = sessionType === 'House Call' ? (parseFloat(document.getElementById('sOutcallFee')?.value) || 0) : 0;
    const saleTips = Math.max(0, parseFloat(document.getElementById('sTips')?.value) || 0);
    const discountType = document.getElementById('sDiscountType')?.value || 'RM';
    const discountValue = Math.max(0, parseFloat(document.getElementById('sDiscountValue')?.value) || 0);
    const finalAmount = parseFloat(document.getElementById('sAmount')?.value) || 0;
    const addonsTotal = selectedAddons.reduce((sum, a) => sum + Number(a.price || 0), 0);
    const treatmentSubtotal = formula
      ? (Number(formula.price || 0) + addonsTotal)
      : Math.max(0, finalAmount - outcallFee - saleTips + lastAppliedDiscountAmt);
    const discountAmount = computeDiscountAmount(treatmentSubtotal, discountType, discountValue);

    state.sales.unshift({
      id: Date.now(), receiptNo, date: dateVal, customer: custName, phone: custPhone, email: custEmail,
      source: sourceVal, sourceChannel: sourceVal, conversionEffort: conversionVal,
      sessionType, formulaId: fId || '', serviceName: formula ? formula.name : 'Rawatan Tersuai',
      addonIds: selectedAddons.map((a) => a.id),
      addons: selectedAddons.map((a) => ({ id: a.id, name: a.name, price: Number(a.price || 0) })),
      paymentMethod: document.getElementById('sPayment')?.value || 'DuitNow QR',
      outcallFee, tips: saleTips, discountType, discountValue, discountAmount, amount: finalAmount,
      notes: document.getElementById('sNotes')?.value?.trim() || '', deducted, skipStockDeduct
    });

    syncClientFromRecord(custName, custPhone, custEmail, false);
    saveState();
    e.target.reset();
    const sDateEl = document.getElementById('sDate'); if (sDateEl) sDateEl.value = todayStr;
    const sOutEl = document.getElementById('sOutcallFee'); if (sOutEl) sOutEl.value = '0.00';
    document.getElementById('sOutcallFeeWrap')?.classList.add('hidden');
    const sTipsEl = document.getElementById('sTips'); if (sTipsEl) sTipsEl.value = '0.00';
    const sDiscTypeEl = document.getElementById('sDiscountType'); if (sDiscTypeEl) sDiscTypeEl.value = 'RM';
    const sDiscValEl = document.getElementById('sDiscountValue'); if (sDiscValEl) sDiscValEl.value = '0';
    const sSkipEl = document.getElementById('sSkipStockDeduct'); if (sSkipEl) sSkipEl.checked = false;
    updateDiscountPreviewEl('sDiscountPreview', 0, 'RM', 0);
    lastAppliedOutcallFee = 0; lastAppliedTips = 0; lastAppliedAddonsTotal = 0; lastAppliedDiscountAmt = 0;
    document.getElementById('saleFormulaPreview')?.classList.add('hidden');
    renderAddonCheckboxes('sAddonsContainer', 'sAddonChk', [], 'onSaleAddonChange');
    renderAll();
    showToast(skipStockDeduct ? `Transaksi ${receiptNo} direkodkan (Tanpa tolak stok)!` : `Transaksi ${receiptNo} berjaya direkodkan!`);
  });

  // Sale Edit Form
  document.getElementById('saleEditForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const seIdEl = document.getElementById('seId');
    const sale = seIdEl ? state.sales.find((s) => String(s.id) === String(seIdEl.value)) : null;
    if (!sale) return;

    const newDate = document.getElementById('seDate')?.value || todayStr;
    const newFormulaId = document.getElementById('seFormula')?.value || '';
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

    const sessionType = document.getElementById('seSessionType')?.value || 'Incall';
    const outcallFee = sessionType === 'House Call' ? (parseFloat(document.getElementById('seOutcallFee')?.value) || 0) : 0;
    const editTips = Math.max(0, parseFloat(document.getElementById('seTips')?.value) || 0);
    const editDiscType = document.getElementById('seDiscountType')?.value || 'RM';
    const editDiscVal = Math.max(0, parseFloat(document.getElementById('seDiscountValue')?.value) || 0);
    const editFinalAmt = parseFloat(document.getElementById('seAmount')?.value) || 0;
    const editAddonsTotal = newAddons.reduce((sum, a) => sum + Number(a.price || 0), 0);
    const editTreatmentSubtotal = newFormula
      ? (Number(newFormula.price || 0) + editAddonsTotal)
      : Math.max(0, editFinalAmt - outcallFee - editTips + lastAppliedEditDiscountAmt);
    const editSourceVal = document.getElementById('seSource')?.value || '';
    const editEffortVal = document.getElementById('seConversionEffort')?.value || '';

    Object.assign(sale, {
      skipStockDeduct: newSkipStock, formulaId: newFormulaId,
      serviceName: newFormula ? newFormula.name : 'Rawatan Tersuai',
      addonIds: newAddonIds, addons: newAddons.map((a) => ({ id: a.id, name: a.name, price: Number(a.price || 0) })),
      date: newDate, customer: document.getElementById('seCustomer')?.value?.trim() || '',
      phone: normalizePhoneMY(document.getElementById('sePhone')?.value?.trim() || ''),
      email: document.getElementById('seEmail')?.value?.trim() || '',
      source: editSourceVal, sourceChannel: editSourceVal, conversionEffort: editEffortVal,
      sessionType, paymentMethod: document.getElementById('sePayment')?.value || 'DuitNow QR',
      outcallFee, tips: editTips, discountType: editDiscType, discountValue: editDiscVal,
      discountAmount: computeDiscountAmount(editTreatmentSubtotal, editDiscType, editDiscVal),
      amount: editFinalAmt, notes: document.getElementById('seNotes')?.value?.trim() || ''
    });

    syncClientFromRecord(sale.customer, sale.phone, sale.email, false);
    saveState();
    closeSaleEditModal();
    renderAll();
    showToast(`Transaksi ${sale.receiptNo} dikemas kini!`);
  });
// ... existing code ...
  setCrmFilter, renderCRM, openClientModal, closeClientModal, switchClientModalTab, exportClientDataPDPA, anonymizeClientPDPA,
// ... existing code ...
