// services/notification.service.js
// خدمة إرسال إشعارات تأكيد الحجز عبر البريد الإلكتروني والرسائل القصيرة (US-07 / Step 8)
// تقوم بمحاكاة وتوليد رسائل التأكيد الرسمية للمسافر وتوثيق عملية الإرسال الفوري

const NotificationService = {
  /**
   * إرسال إشعار تأكيد حجز تذكرة الطيران للمسافر فور نجاح العملية
   */
  async sendBookingConfirmation({
    bookingReference,
    clientName,
    clientEmail,
    clientPhone,
    flight,
    returnFlight,
    tripType,
    ticketClass,
    seats,
    totalPrice
  }) {
    const sentAt = new Date().toLocaleString('ar-LY', {
      dateStyle: 'full',
      timeStyle: 'medium'
    });

    const routeText = returnFlight
      ? `${flight.origin_airport} ⇋ ${flight.destination_airport}`
      : `${flight.origin_airport} ➔ ${flight.destination_airport}`;

    const outboundDate = new Date(flight.departure_time).toLocaleDateString('ar-LY', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });

    // 1. نص رسالة الـ SMS الفورية
    const smsText = `رؤيا للطيران: مرحباً ${clientName}، تم تأكيد حجزك رقم (${bookingReference}) للرحلة ${flight.flight_number} المتجهة إلى ${flight.destination_airport} بتاريخ ${outboundDate}. إجمالي المدفوع: ${totalPrice} د.ل. نتمنى لك رحلة ممتعة وآمنة.`;

    // 2. محتوى رسالة البريد الإلكتروني الرسمية (E-Ticket Itinerary)
    const emailSubject = `تأكيد حجز تذكرتك الجوية وتفاصيل الرحلة [${bookingReference}] - رؤيا للطيران`;
    
    const emailHtml = `
      <div style="font-family: Arial, sans-serif; direction: rtl; text-align: right; color: #1e293b; max-width: 600px; margin: auto; border: 1px solid #e2e8f0; border-radius: 8px; padding: 20px;">
        <h2 style="color: #1e40af; border-bottom: 2px solid #3b82f6; padding-bottom: 10px;">✈️ تأكيد حجز تذكرة طيران - منصة رؤيا</h2>
        <p>عزيزي المسافر <strong>${clientName}</strong>،</p>
        <p>يسعدنا إبلاغك بأنه قد تم تأكيد حجزك بنجاح، وإليك ملخص التذكرة الإلكترونية:</p>
        
        <table style="width: 100%; border-collapse: collapse; margin: 15px 0;">
          <tr style="background: #f1f5f9;"><td style="padding: 8px; font-weight: bold;">رقم الحجز المرجعي (PNR):</td><td style="padding: 8px; color: #1e40af; font-family: monospace; font-size: 1.1rem;">${bookingReference}</td></tr>
          <tr><td style="padding: 8px; font-weight: bold;">مسار الطيران:</td><td style="padding: 8px;">${routeText}</td></tr>
          <tr style="background: #f1f5f9;"><td style="padding: 8px; font-weight: bold;">رقم الرحلة والناقل:</td><td style="padding: 8px;">${flight.flight_number} (${flight.company_name})</td></tr>
          <tr><td style="padding: 8px; font-weight: bold;">موعد الإقلاع:</td><td style="padding: 8px;">${outboundDate}</td></tr>
          <tr style="background: #f1f5f9;"><td style="padding: 8px; font-weight: bold;">درجة السفر والمقاعد:</td><td style="padding: 8px;">${ticketClass === 'business' ? 'رجال أعمال' : 'سياحية'} (${seats} مقاعد)</td></tr>
          <tr><td style="padding: 8px; font-weight: bold;">المبلغ الإجمالي الشفاف:</td><td style="padding: 8px; color: #15803d; font-weight: bold;">${totalPrice} د.ل</td></tr>
        </table>
        
        <p style="font-size: 0.85rem; color: #64748b; margin-top: 15px;">يرجى التواجد في المطار قبل موعد الإقلاع بساعتين على الأقل مع إبراز جواز السفر ساري المفعول.</p>
      </div>
    `;

    // تسجيل العملية في مخرجات النظام (Server Logs) كإثبات تشغيلي
    console.log('\n======================================================');
    console.log(`📨 [NOTIFICATION DISPATCH - US-07] Sent at ${sentAt}`);
    console.log(`📧 EMAIL -> To: ${clientEmail} | Subject: ${emailSubject}`);
    console.log(`📱 SMS   -> To: ${clientPhone} | Message: ${smsText}`);
    console.log('======================================================\n');

    return {
      success: true,
      sentAt,
      email: {
        to: clientEmail,
        subject: emailSubject,
        bodyHtml: emailHtml
      },
      sms: {
        to: clientPhone,
        text: smsText
      }
    };
  }
};

module.exports = NotificationService;
