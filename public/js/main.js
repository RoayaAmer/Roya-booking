// public/js/main.js
// الوظائف التفاعلية العامة لمنصة رؤيا لحجز تذاكر الطيران

// فتح وإغلاق قائمة التنقل للأجهزة المحمولة (Mobile Hamburger Drawer)
window.toggleMobileNav = function () {
  const drawer = document.getElementById('mainNavDrawer');
  const btn = document.getElementById('navToggleBtn');
  const icon = document.getElementById('navToggleIcon');
  if (!drawer || !btn) return;
  const isOpen = drawer.classList.toggle('is-open');
  btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  if (icon) {
    if (isOpen) {
      icon.classList.remove('fa-bars');
      icon.classList.add('fa-xmark');
    } else {
      icon.classList.remove('fa-xmark');
      icon.classList.add('fa-bars');
    }
  }
};

// نافذة تنبيه مخاطر التأشيرة قبل الحجز (Checkout Acknowledgment Modal)
let pendingBookingFlightId = null;

window.promptVisaWarningBeforeBooking = function (flightId, compliance) {
  pendingBookingFlightId = flightId;
  const modal = document.getElementById('visaWarningModal');
  const body = document.getElementById('visaModalBody');
  const title = document.getElementById('visaModalTitle');
  const chk = document.getElementById('chkAgreeVisaRisk');
  const btn = document.getElementById('btnConfirmVisaAndBook');

  if (!modal || !body) {
    window.location.href = `/book/${flightId}`;
    return;
  }

  const isDanger = compliance.status === 'DANGER';
  if (title) {
    title.innerHTML = isDanger
      ? '<i class="fa-solid fa-circle-xmark" style="color:#ef4444;"></i> تنبيه حرج: مخاطر رفض الصعود للطائرة'
      : '<i class="fa-solid fa-triangle-exclamation" style="color:#f59e0b;"></i> تنبيه اشتراطات تأشيرة العبور (ترانزيت)';
  }

  body.innerHTML = `
    <div style="background: ${isDanger ? '#fef2f2' : '#fffbeb'}; border: 1px solid ${isDanger ? '#f87171' : '#f59e0b'}; border-radius: 6px; padding: 14px; margin-bottom: 15px;">
      <h4 style="margin: 0 0 6px 0; color: ${isDanger ? '#991b1b' : '#92400e'}; font-size: 1rem;">
        ${compliance.headline || 'اشتراطات الوثائق والتأشيرات'}
      </h4>
      <p style="margin: 0; color: ${isDanger ? '#7f1d1d' : '#78350f'}; font-size: 0.88rem; line-height: 1.5;">
        ${compliance.details || 'تتطلب هذه الرحلة وثائق سفر وتأشيرات خاصة.'}
      </p>
    </div>
    <div style="background: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 6px; padding: 12px;">
      <label style="display: flex; align-items: flex-start; gap: 10px; cursor: pointer; font-size: 0.88rem; font-weight: bold; color: #1e293b;">
        <input type="checkbox" id="chkAgreeVisaRisk" onchange="document.getElementById('btnConfirmVisaAndBook').disabled = !this.checked" style="width: 18px; height: 18px; margin-top: 2px;">
        <span>أقر بأنني اطلعت على متطلبات التأشيرة وصلاحية جواز السفر لهذا المسار وأتحمل كامل المسؤولية عن استيفاء المستندات المطلوبة قبل موعد الرحلة.</span>
      </label>
    </div>
  `;

  if (btn) btn.disabled = true;
  modal.classList.add('active');
};

window.closeVisaWarningModalDirect = function () {
  const modal = document.getElementById('visaWarningModal');
  if (modal) modal.classList.remove('active');
  pendingBookingFlightId = null;
};

window.closeVisaWarningModal = function (e) {
  if (e.target.id === 'visaWarningModal') {
    closeVisaWarningModalDirect();
  }
};

window.submitVisaConfirmedBooking = function () {
  if (!pendingBookingFlightId) return;
  window.location.href = `/book/${pendingBookingFlightId}?visa_ack=1`;
};

document.addEventListener('DOMContentLoaded', () => {
  const cancelForms = document.querySelectorAll('.cancel-booking-form');
  cancelForms.forEach(form => {
    form.addEventListener('submit', (e) => {
      if (!confirm('هل أنت متأكد من رغبتك في إلغاء هذا الحجز؟')) {
        e.preventDefault();
      }
    });
  });

  const toggleForms = document.querySelectorAll('.toggle-trip-form');
  toggleForms.forEach(form => {
    form.addEventListener('submit', (e) => {
      if (!confirm('هل أنت متأكد من تغيير حالة توفر هذه الرحلة؟')) {
        e.preventDefault();
      }
    });
  });

  const seatsInput = document.getElementById('seats_count');
  const unitPriceEl = document.getElementById('unit_price');
  const totalPriceEl = document.getElementById('total_price_calc');

  if (seatsInput && unitPriceEl && totalPriceEl) {
    const unitPrice = parseFloat(unitPriceEl.getAttribute('data-price')) || 0;
    seatsInput.addEventListener('input', () => {
      const count = parseInt(seatsInput.value) || 1;
      const total = (count * unitPrice).toFixed(2);
      totalPriceEl.textContent = `${total} د.ل`;
    });
  }
});
