// منصة رؤيا لحجز تذاكر السفر - Roya Booking
// سكريبتات تفاعلية مساعدة

document.addEventListener('DOMContentLoaded', () => {
    // تأكيد إلغاء الحجز
    const cancelForms = document.querySelectorAll('.cancel-booking-form');
    cancelForms.forEach(form => {
        form.addEventListener('submit', (e) => {
            if (!confirm('هل أنت متأكد من رغبتك في إلغاء هذا الحجز؟')) {
                e.preventDefault();
            }
        });
    });

    // تأكيد تغيير حالة الرحلة
    const toggleForms = document.querySelectorAll('.toggle-trip-form');
    toggleForms.forEach(form => {
        form.addEventListener('submit', (e) => {
            if (!confirm('هل أنت متأكد من تغيير حالة توفر هذه الرحلة؟')) {
                e.preventDefault();
            }
        });
    });

    // حساب إجمالي السعر تلقائياً عند تغيير عدد المقاعد في صفحة الحجز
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

