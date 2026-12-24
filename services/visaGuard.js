// services/visaGuard.js
// محرك فحص مخاطر تأشيرات العبور وجوازات السفر (Passport-Aware Transit & Visa Risk Guard)
// حساب المسافات الجوية بصيغة هافرسين وقواعد الامتثال للعبور الدولي

/**
 * حساب المسافة الجوية بين نقطتين جغرافيتين بالكيلومتر
 */
function calculateHaversineKm(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return 0;
  const lat1Num = Number(lat1);
  const lon1Num = Number(lon1);
  const lat2Num = Number(lat2);
  const lon2Num = Number(lon2);
  if (isNaN(lat1Num) || isNaN(lon1Num) || isNaN(lat2Num) || isNaN(lon2Num)) return 0;

  const R = 6371; // نصف قطر الأرض بالكيلومتر
  const dLat = (lat2Num - lat1Num) * Math.PI / 180;
  const dLon = (lon2Num - lon1Num) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1Num * Math.PI / 180) * Math.cos(lat2Num * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

/**
 * تقييم امتثال الرحلة ومخاطر العبور والتأشيرة وفق الأولويات الصارمة المحددة:
 * 1. Passport Validity (DANGER — Red)
 * 2. Direct Flight (CLEAR — Green)
 * 3. Self-Transfer Trap (WARNING — Amber / EXEMPT_CLEAR — Green)
 * 4. Over-Limit Layover (WARNING — Amber)
 * 5. Airside Transit Visa (WARNING — Amber / EXEMPT_CLEAR — Green)
 * 6. Default Safe Transit (CLEAR — Green)
 */
function evaluateCompliance(flight, passportCountry = 'LY', passportExpiry = null, heldExemptions = []) {
  const normExemptions = (Array.isArray(heldExemptions) ? heldExemptions : [heldExemptions])
    .filter(Boolean)
    .map(e => String(e).trim().toUpperCase());

  const hubName = flight.transit_iata || (flight.trans_city || 'محطة العبور');
  const minValidity = flight.min_passport_validity_months || 6;

  // 1. فحص صلاحية جواز السفر (DANGER - Red)
  if (passportExpiry) {
    const expDate = new Date(passportExpiry);
    const depDate = new Date(flight.departure_time || flight.departure_date || new Date());
    if (!isNaN(expDate.getTime()) && !isNaN(depDate.getTime())) {
      const diffMs = expDate.getTime() - depDate.getTime();
      const months = diffMs / (1000 * 60 * 60 * 24 * 30.4375);
      if (months < minValidity) {
        return {
          status: 'DANGER',
          code: 'PASSPORT_EXPIRY_RISK',
          headline: 'مخاطر منع الصعود للطائرة: انتهاء صلاحية الجواز',
          headlineEn: 'Denied Boarding Risk: Passport Validity',
          details: `جواز السفر ينتهي خلال ${months > 0 ? months.toFixed(1) : '0'} أشهر؛ تتطلب الوجهة صلاحية لا تقل عن ${minValidity} أشهر.`,
          requiresAcknowledgment: true
        };
      }
    }
  }

  // 2. رحلة مباشرة دون محطة عبور (CLEAR - Green)
  if (!flight.transit_iata) {
    return {
      status: 'CLEAR',
      code: 'DIRECT_CLEAR',
      headline: 'رحلة مباشرة · عبور آمن ومؤكد',
      headlineEn: 'Direct Flight · Clear',
      details: 'رحلة مباشرة دون الحاجة لأي فحوصات هجرة أو تأشيرات ترانزيت في محطات وسيطة.',
      requiresAcknowledgment: false
    };
  }

  // استخراج معايير وقواعد التأشيرة الخاصة بمحطة الترانزيت
  const requiresLandside = flight.requires_landside_visa === true || flight.requires_landside_visa === 'true';
  const requiresAirside = flight.requires_airside_visa === true || flight.requires_airside_visa === 'true';
  const maxHours = Number(flight.max_visa_free_hours || 24);
  const layoverHours = Number(flight.layover_hours || 0);
  const advisory = flight.advisory_note || `إرشادات العبور عبر مطار ${hubName}`;
  const ruleExemptions = Array.isArray(flight.exemption_visas)
    ? flight.exemption_visas.map(v => String(v).trim().toUpperCase())
    : [];

  const matchedExemption = normExemptions.find(e => ruleExemptions.includes(e));

  // 3. فخ الترانزيت الذاتي ونقل الأمتعة يدوياً (Self-Transfer Trap - WARNING Amber)
  if (flight.is_self_transfer === true || flight.is_self_transfer === 'true') {
    if (requiresLandside) {
      if (matchedExemption) {
        return {
          status: 'EXEMPT_CLEAR',
          code: 'EXEMPTION_APPLIED',
          headline: `عبور مسموح بفضل تأشيرة [${matchedExemption}] السارية`,
          headlineEn: `Cleared via Valid ${matchedExemption} Visa`,
          details: `تسمح تأشيرة ${matchedExemption} بعبور الجوازات واستلام الأمتعة وإعادة وزنها ذاتياً في ${hubName}.`,
          matchedExemption,
          requiresAcknowledgment: false
        };
      }
      return {
        status: 'WARNING',
        code: 'SELF_TRANSFER_VISA',
        headline: `تنبيه الترانزيت الذاتي والجمارك (${hubName})`,
        headlineEn: 'Self-Transfer Customs Alert',
        details: 'تذاكر منفصلة تتطلب ختم الدخول واستلام الأمتعة وإعادة وزنها؛ تأشيرة دخول للمنطقة الدولية/البلد مطلوبة.',
        requiresAcknowledgment: true
      };
    }
  }

  // 4. تجاوز فترة الترانزيت الجوي المسموحة بدون تأشيرة (Over-Limit Layover - WARNING Amber)
  if (layoverHours > maxHours) {
    return {
      status: 'WARNING',
      code: 'LAYOVER_EXCEEDED',
      headline: `مدة الترانزيت تتجاوز الحد المسموح (${hubName})`,
      headlineEn: 'Layover Exceeds Visa-Free Limit',
      details: `مدة الترانزيت (${layoverHours} ساعة) تتجاوز الحد الأقصى للعبور بدون تأشيرة (${maxHours} ساعة) في هذا المطار.`,
      requiresAcknowledgment: true
    };
  }

  // 5. تأشيرة عبور مطار إجبارية (Airside Transit Visa - WARNING / EXEMPT_CLEAR)
  if (requiresAirside) {
    if (matchedExemption) {
      return {
        status: 'EXEMPT_CLEAR',
        code: 'EXEMPTION_APPLIED',
        headline: `عبور مؤكد ومصرّح بتأشيرة [${matchedExemption}]`,
        headlineEn: `Cleared via Valid ${matchedExemption} Visa`,
        details: `أنت معفى من تأشيرة الترانزيت في ${hubName} لحملك تأشيرة ${matchedExemption} صالحة.`,
        matchedExemption,
        requiresAcknowledgment: false
      };
    }
    return {
      status: 'WARNING',
      code: 'ATV_REQUIRED',
      headline: `تأشيرة عبور مطار مطلوبة (${hubName})`,
      headlineEn: `Transit Visa Required (${hubName})`,
      details: advisory,
      requiresAcknowledgment: true
    };
  }

  // 6. عبور جوي آمن ومصرح تلقائياً (Default Safe Transit - CLEAR Green)
  return {
    status: 'CLEAR',
    code: 'AIRSIDE_CLEAR',
    headline: `ترانزيت جوي بدون تأشيرة (${hubName})`,
    headlineEn: `Visa-Free Airside Transit (${hubName})`,
    details: advisory || `عبور دولي مسموح بدون تأشيرة حتى ${maxHours} ساعة دون مغادرة صالة الترانزيت.`,
    requiresAcknowledgment: false
  };
}

/**
 * تزويد كائن الرحلة بالمسافات الجوية وتقييم التأشيرة
 */
function enrichFlightWithVisaAndDistance(flight, passportCountry = 'LY', passportExpiry = null, heldExemptions = []) {
  const origLat = flight.orig_lat || flight.origin_latitude;
  const origLon = flight.orig_lon || flight.origin_longitude;
  const destLat = flight.dest_lat || flight.destination_latitude;
  const destLon = flight.dest_lon || flight.destination_longitude;
  const transLat = flight.trans_lat || flight.transit_latitude;
  const transLon = flight.trans_lon || flight.transit_longitude;

  let leg1_km = 0;
  let leg2_km = 0;
  let total_km = 0;

  if (flight.transit_iata && transLat != null && transLon != null) {
    leg1_km = calculateHaversineKm(origLat, origLon, transLat, transLon);
    leg2_km = calculateHaversineKm(transLat, transLon, destLat, destLon);
    total_km = leg1_km + leg2_km;
  } else {
    leg1_km = calculateHaversineKm(origLat, origLon, destLat, destLon);
    leg2_km = 0;
    total_km = leg1_km;
  }

  const compliance = evaluateCompliance(flight, passportCountry, passportExpiry, heldExemptions);

  return {
    ...flight,
    leg1_km,
    leg2_km,
    total_km,
    visa_guard: compliance
  };
}

module.exports = {
  calculateHaversineKm,
  evaluateCompliance,
  enrichFlightWithVisaAndDistance
};
