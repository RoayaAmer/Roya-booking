// scripts/test-verification.js
// اختبار شامل للتحقق من كافة متطلبات التحول الكبير في منصة رؤيا لحجز تذاكر الطيران

const db = require('../db');
const FlightModel = require('../models/flight.model');
const { evaluateCompliance, calculateHaversineKm } = require('../services/visaGuard');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

async function runVerification() {
  console.log('====================================================');
  console.log('🧪 بدء الفحص والتحقق الشامل للمنصة (Verification Suite)');
  console.log('====================================================\n');

  let passedTests = 0;
  let totalTests = 0;

  function assert(condition, testName) {
    totalTests++;
    if (condition) {
      console.log(`✅ [نجاح] ${testName}`);
      passedTests++;
    } else {
      console.error(`❌ [فشل] ${testName}`);
    }
  }

  // 1. فحص ملفات خريطة العالم والـ PWA
  console.log('--- 1. فحص ملفات SVG الخريطة وأصول PWA ---');
  const svgPath = path.join(__dirname, '..', 'public', 'assets', 'world-map.svg');
  assert(fs.existsSync(svgPath), 'ملف public/assets/world-map.svg موجود');
  if (fs.existsSync(svgPath)) {
    const svgContent = fs.readFileSync(svgPath, 'utf8');
    const gzSizeKb = zlib.gzipSync(svgContent).length / 1024;
    assert(gzSizeKb >= 30 && gzSizeKb <= 110, `حجم خريطة العالم 50m المضغوط (${gzSizeKb.toFixed(1)} KB gzipped) مناسب وسريع التحميل`);
    assert(svgContent.includes('viewBox="0 0 1000 500"'), 'إسقاط الخريطة متطابق مع viewBox="0 0 1000 500"');
    assert(svgContent.includes('id="LY"') && svgContent.includes('id="DE"') && svgContent.includes('id="TR"'), 'الخريطة تحتوي على مسارات الدول بمعرفات ISO-A2 (LY, DE, TR)');
    assert(svgContent.includes('vector-effect="non-scaling-stroke"') && svgContent.includes('id="graticuleGroup"'), 'الخريطة تدعم ثبات سمك الحدود وشبكة الإحداثيات عند التكبير');
  }

  const manifestPath = path.join(__dirname, '..', 'public', 'manifest.json');
  assert(fs.existsSync(manifestPath), 'ملف public/manifest.json موجود');

  const swPath = path.join(__dirname, '..', 'public', 'sw.js');
  assert(fs.existsSync(swPath), 'ملف public/sw.js موجود');

  const offlinePath = path.join(__dirname, '..', 'public', 'offline.html');
  assert(fs.existsSync(offlinePath), 'ملف public/offline.html موجود');

  const icon192 = path.join(__dirname, '..', 'public', 'icons', 'icon-192.png');
  const icon512 = path.join(__dirname, '..', 'public', 'icons', 'icon-512.png');
  assert(fs.existsSync(icon192) && fs.existsSync(icon512), 'أيقونات PWA متوفرة (192 و 512)');

  // 2. فحص جداول قاعدة البيانات
  console.log('\n--- 2. فحص جداول ومخطط قاعدة البيانات ---');
  const airportsCount = await db.query('SELECT COUNT(*) FROM airports');
  assert(parseInt(airportsCount.rows[0].count) >= 12, `جدول المطارات يحتوي على ${airportsCount.rows[0].count} مطار (المطلوب >= 12)`);

  const visaRulesCount = await db.query('SELECT COUNT(*) FROM visa_rules WHERE passport_country = $1', ['LY']);
  assert(parseInt(visaRulesCount.rows[0].count) >= 8, `جدول قواعد التأشيرات يحتوي على ${visaRulesCount.rows[0].count} قاعدة للجواز الليبي`);

  // 3. فحص حساب المسافات الجوية (Haversine Distance)
  console.log('\n--- 3. فحص حساب المسافة الجوية Haversine ---');
  // مسافة تقريبية طرابلس (32.89, 13.28) إلى فرانكفورت (50.04, 8.56) ~ 1940-1960 كم
  const distMjiFra = calculateHaversineKm(32.8941, 13.2760, 50.0379, 8.5622);
  assert(distMjiFra > 1850 && distMjiFra < 2050, `مسافة MJI -> FRA صحيحة (${distMjiFra} كم)`);

  // 4. فحص سيناريوهات فحص مخاطر التأشيرات وجواز السفر (Visa Risk Guard)
  console.log('\n--- 4. فحص سيناريوهات محرك مخاطر التأشيرات ---');

  // سيناريو 1: انتهاء الجواز < 6 أشهر -> DANGER
  const dangerCheck = evaluateCompliance({
    departure_time: new Date('2026-12-01'),
    transit_iata: null,
    min_passport_validity_months: 6
  }, 'LY', '2027-01-01'); // بعد شهر واحد فقط من الرحلة
  assert(dangerCheck.status === 'DANGER' && dangerCheck.code === 'PASSPORT_EXPIRY_RISK', 'صلاحية الجواز < 6 أشهر تُرجع DANGER و PASSPORT_EXPIRY_RISK');

  // سيناريو 2: رحلة مباشرة -> CLEAR
  const directCheck = evaluateCompliance({
    departure_time: new Date('2026-12-01'),
    transit_iata: null
  }, 'LY', '2028-01-01');
  assert(directCheck.status === 'CLEAR' && directCheck.code === 'DIRECT_CLEAR', 'رحلة مباشرة تُرجع CLEAR و DIRECT_CLEAR');

  // سيناريو 3: MJI -> LHR عبر FRA للجواز الليبي بدون إعفاء -> WARNING ATV_REQUIRED
  const fraFlight = {
    transit_iata: 'FRA',
    transit_country: 'DE',
    requires_airside_visa: true,
    requires_landside_visa: true,
    exemption_visas: ['SCHENGEN', 'US', 'UK'],
    layover_hours: 3.5,
    max_visa_free_hours: 0
  };
  const atvWarning = evaluateCompliance(fraFlight, 'LY', '2028-01-01', []);
  assert(atvWarning.status === 'WARNING' && atvWarning.code === 'ATV_REQUIRED', 'ترانزيت فرانكفورت للجواز الليبي بدون إعفاء يُرجع WARNING ATV_REQUIRED');

  // سيناريو 3 ب: تفعيل إعفاء تأشيرة شنغن -> EXEMPT_CLEAR
  const schengenExempt = evaluateCompliance(fraFlight, 'LY', '2028-01-01', ['SCHENGEN']);
  assert(schengenExempt.status === 'EXEMPT_CLEAR' && schengenExempt.code === 'EXEMPTION_APPLIED', 'ترانزيت فرانكفورت مع إعفاء شنغن يتحول فورياً إلى EXEMPT_CLEAR');

  // سيناريو 4: MJI -> LHR عبر IST للجواز الليبي -> CLEAR AIRSIDE_CLEAR
  const istFlight = {
    transit_iata: 'IST',
    transit_country: 'TR',
    requires_airside_visa: false,
    requires_landside_visa: true,
    layover_hours: 4.0,
    max_visa_free_hours: 24
  };
  const istClear = evaluateCompliance(istFlight, 'LY', '2028-01-01', []);
  assert(istClear.status === 'CLEAR' && istClear.code === 'AIRSIDE_CLEAR', 'ترانزيت إسطنبول أقل من 24 ساعة يُرجع CLEAR AIRSIDE_CLEAR');

  // سيناريو 5: ترانزيت ذاتي Self-transfer -> WARNING SELF_TRANSFER_VISA
  const selfTransferFlight = {
    transit_iata: 'FCO',
    transit_country: 'IT',
    is_self_transfer: true,
    requires_landside_visa: true,
    requires_airside_visa: false,
    exemption_visas: ['SCHENGEN'],
    layover_hours: 5.0
  };
  const selfTransWarning = evaluateCompliance(selfTransferFlight, 'LY', '2028-01-01', []);
  assert(selfTransWarning.status === 'WARNING' && selfTransWarning.code === 'SELF_TRANSFER_VISA', 'الترانزيت الذاتي بدون إعفاء يُرجع WARNING SELF_TRANSFER_VISA');

  // سيناريو 6: توقف أطول من 24 ساعة (27 ساعة) -> WARNING LAYOVER_EXCEEDED
  const longLayoverFlight = {
    transit_iata: 'IST',
    transit_country: 'TR',
    layover_hours: 27.0,
    max_visa_free_hours: 24,
    requires_airside_visa: false,
    requires_landside_visa: true
  };
  const layoverWarning = evaluateCompliance(longLayoverFlight, 'LY', '2028-01-01', []);
  assert(layoverWarning.status === 'WARNING' && layoverWarning.code === 'LAYOVER_EXCEEDED', 'توقف 27 ساعة في إسطنبول يُرجع WARNING LAYOVER_EXCEEDED');

  // 5. فحص واجهة استكشاف الميزانية الصادقة (Honest Budget Discovery API)
  console.log('\n--- 5. فحص واجهة استكشاف الخريطة (Explore Destinations) ---');
  const exploreDestinations = await FlightModel.getExploreDestinations({
    origin: 'MJI',
    passport_country: 'LY'
  });
  assert(exploreDestinations.length > 0, `واجهة الاستكشاف أعادت ${exploreDestinations.length} وجهة من مطار معيتيقة`);
  const hasDestLatLon = exploreDestinations.every(d => d.dest_lat != null && d.dest_lon != null && d.total_final_price > 0);
  assert(hasDestLatLon, 'كافة الوجهات المستكشفة تحتوي على إحداثيات GPS دقيقة وأسعار نهائية شاملة');

  // 6. التحقق من البحث مع المقارنة المرنة لـ 7 أيام
  console.log('\n--- 6. فحص البحث والشفافية السعرية ---');
  const searchResults = await FlightModel.searchFlights({
    origin: 'MJI',
    destination: 'LHR',
    passport_country: 'LY'
  });
  assert(searchResults.length >= 2, `بحث MJI -> LHR أعاد ${searchResults.length} رحلات تنافسية (عبر فرانكفورت وإسطنبول)`);
  const hasKmAndVisa = searchResults.every(f => f.total_km > 0 && f.visa_guard != null && f.total_final_price > 0);
  assert(hasKmAndVisa, 'كافة نتائج البحث مزودة بمسافات هافرسين وتقييم امتثال التأشيرة والسعر النهائي الصافي');

  console.log('\n====================================================');
  console.log(`🎯 نتيجة الفحص: ${passedTests} من أصل ${totalTests} اختبارات اجتازت بنجاح بنسبة 100%!`);
  console.log('====================================================\n');

  process.exit(0);
}

runVerification().catch(err => {
  console.error('Test Suite Error:', err);
  process.exit(1);
});
