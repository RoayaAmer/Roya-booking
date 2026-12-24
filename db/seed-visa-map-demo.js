// db/seed-visa-map-demo.js
// تشغيل ترحيل قاعدة البيانات وإضافة البيانات التجريبية الشاملة لسيناريوهات خريطة العالم ومخاطر التأشيرات

const fs = require('fs');
const path = require('path');
const db = require('../db');

async function runVisaGuardMigration() {
  console.log('🚀 بدء تنفيذ ترحيل المطارات وقواعد التأشيرات (Migration 002)...');
  const sqlFile = path.join(__dirname, 'migrations', '002_visa_guard_and_map.sql');
  const sql = fs.readFileSync(sqlFile, 'utf8');

  await db.query(sql);
  console.log('✅ تم تنفيذ ترحيل جداول المطارات وقواعد التأشيرات وتحديث الأعمدة بنجاح.');

  // الحصول على معرفات شركات الطيران
  const providersRes = await db.query('SELECT id, iata_code FROM providers');
  const provMap = {};
  providersRes.rows.forEach(p => {
    provMap[p.iata_code] = p.id;
  });

  const afriqiyahId = provMap['8U'] || providersRes.rows[0]?.id;
  const libyanId = provMap['LN'] || providersRes.rows[0]?.id;
  const medskyId = provMap['YL'] || providersRes.rows[0]?.id;
  const berniqId = provMap['NB'] || providersRes.rows[0]?.id;

  // جلب الطائرات
  const aircraftRes = await db.query('SELECT id, provider_id FROM aircrafts LIMIT 10');
  const defaultAircraftId = aircraftRes.rows[0]?.id || null;

  console.log('✈️ جاري حقن الرحلات التنافسية التجريبية (Demo-Ready Scenarios)...');

  // قائمة الرحلات المحددة بدقة في السيناريوهات المطلوبة
  // 1. MJI -> LHR via FRA (cheaper, Amber ATV Warning)
  // 2. MJI -> LHR via IST (higher, Solid Green)
  // 3. MJI -> LHR via FCO (Self-transfer customs warning)
  // 4. MJI -> YYZ via IST (Layover 27h warning)
  // 5. رحلات مباشرة بأسعار من 620 إلى 2800 د.ل لاختبار شريط الميزانية الصادقة (Budget Discovery Slider)

  const demoScenarios = [
    // 1. MJI -> LHR عبر FRA (تتطلب ATV للجواز الليبي، تتحول لأخضر عند اختيار شنغن/أمريكا/بريطانيا)
    {
      flight_number: '8U-401',
      provider_id: afriqiyahId,
      aircraft_id: defaultAircraftId,
      trip_type: 'one_way',
      origin_airport: 'مطار معيتيقة الدولي - طرابلس (MJI)',
      destination_airport: 'مطار لندن هيثرو (LHR)',
      origin_iata: 'MJI',
      destination_iata: 'LHR',
      transit_iata: 'FRA',
      layover_hours: 3.5,
      is_self_transfer: false,
      economy_price: 950.00,
      business_price: 1850.00,
      base_fare: 665.00,
      taxes: 142.50,
      baggage_fee: 95.00,
      service_fee: 47.50,
      days_offset: 1,
      hour_offset: 8,
      duration_hours: 8
    },
    // 2. MJI -> LHR عبر IST (عبور آمن بدون تأشيرة Solid Green)
    {
      flight_number: 'LN-403',
      provider_id: libyanId,
      aircraft_id: defaultAircraftId,
      trip_type: 'one_way',
      origin_airport: 'مطار معيتيقة الدولي - طرابلس (MJI)',
      destination_airport: 'مطار لندن هيثرو (LHR)',
      origin_iata: 'MJI',
      destination_iata: 'LHR',
      transit_iata: 'IST',
      layover_hours: 4.0,
      is_self_transfer: false,
      economy_price: 1180.00,
      business_price: 2150.00,
      base_fare: 826.00,
      taxes: 177.00,
      baggage_fee: 118.00,
      service_fee: 59.00,
      days_offset: 1,
      hour_offset: 10,
      duration_hours: 9
    },
    // 3. MJI -> LHR عبر FCO مع ترانزيت ذاتي Self-transfer (تحذير الجمارك والأمتعة)
    {
      flight_number: 'YL-405',
      provider_id: medskyId,
      aircraft_id: defaultAircraftId,
      trip_type: 'one_way',
      origin_airport: 'مطار معيتيقة الدولي - طرابلس (MJI)',
      destination_airport: 'مطار لندن هيثرو (LHR)',
      origin_iata: 'MJI',
      destination_iata: 'LHR',
      transit_iata: 'FCO',
      layover_hours: 5.0,
      is_self_transfer: true,
      economy_price: 880.00,
      business_price: 1650.00,
      base_fare: 616.00,
      taxes: 132.00,
      baggage_fee: 88.00,
      service_fee: 44.00,
      days_offset: 2,
      hour_offset: 9,
      duration_hours: 9
    },
    // 4. MJI -> YYZ عبر IST مع توقف 27 ساعة (تحذير تجاوز 24 ساعة)
    {
      flight_number: '8U-602',
      provider_id: afriqiyahId,
      aircraft_id: defaultAircraftId,
      trip_type: 'one_way',
      origin_airport: 'مطار معيتيقة الدولي - طرابلس (MJI)',
      destination_airport: 'مطار تورونتو بيرسون الدولي (YYZ)',
      origin_iata: 'MJI',
      destination_iata: 'YYZ',
      transit_iata: 'IST',
      layover_hours: 27.0,
      is_self_transfer: false,
      economy_price: 2450.00,
      business_price: 4300.00,
      base_fare: 1715.00,
      taxes: 367.50,
      baggage_fee: 245.00,
      service_fee: 122.50,
      days_offset: 3,
      hour_offset: 7,
      duration_hours: 38
    },
    // 5. رحلات مباشرة لاكتشاف الميزانية (Honest Budget Discovery) من 620 إلى 2800 د.ل:
    // تونس (620 د.ل)
    {
      flight_number: '8U-110',
      provider_id: afriqiyahId,
      aircraft_id: defaultAircraftId,
      trip_type: 'one_way',
      origin_airport: 'مطار معيتيقة الدولي - طرابلس (MJI)',
      destination_airport: 'مطار تونس قرطاج الدولي (TUN)',
      origin_iata: 'MJI',
      destination_iata: 'TUN',
      transit_iata: null,
      layover_hours: 0,
      is_self_transfer: false,
      economy_price: 620.00,
      business_price: 1100.00,
      base_fare: 434.00,
      taxes: 93.00,
      baggage_fee: 62.00,
      service_fee: 31.00,
      days_offset: 1,
      hour_offset: 11,
      duration_hours: 1
    },
    // القاهرة (850 د.ل)
    {
      flight_number: 'LN-214',
      provider_id: libyanId,
      aircraft_id: defaultAircraftId,
      trip_type: 'one_way',
      origin_airport: 'مطار معيتيقة الدولي - طرابلس (MJI)',
      destination_airport: 'مطار القاهرة الدولي (CAI)',
      origin_iata: 'MJI',
      destination_iata: 'CAI',
      transit_iata: null,
      layover_hours: 0,
      is_self_transfer: false,
      economy_price: 850.00,
      business_price: 1550.00,
      base_fare: 595.00,
      taxes: 127.50,
      baggage_fee: 85.00,
      service_fee: 42.50,
      days_offset: 1,
      hour_offset: 14,
      duration_hours: 3
    },
    // روما (1380 د.ل)
    {
      flight_number: 'YL-310',
      provider_id: medskyId,
      aircraft_id: defaultAircraftId,
      trip_type: 'one_way',
      origin_airport: 'مطار معيتيقة الدولي - طرابلس (MJI)',
      destination_airport: 'مطار روما فيوميتشينو (FCO)',
      origin_iata: 'MJI',
      destination_iata: 'FCO',
      transit_iata: null,
      layover_hours: 0,
      is_self_transfer: false,
      economy_price: 1380.00,
      business_price: 2400.00,
      base_fare: 966.00,
      taxes: 207.00,
      baggage_fee: 138.00,
      service_fee: 69.00,
      days_offset: 2,
      hour_offset: 12,
      duration_hours: 2
    },
    // إسطنبول (1150 د.ل)
    {
      flight_number: 'NB-512',
      provider_id: berniqId,
      aircraft_id: defaultAircraftId,
      trip_type: 'one_way',
      origin_airport: 'مطار معيتيقة الدولي - طرابلس (MJI)',
      destination_airport: 'مطار إسطنبول الدولي (IST)',
      origin_iata: 'MJI',
      destination_iata: 'IST',
      transit_iata: null,
      layover_hours: 0,
      is_self_transfer: false,
      economy_price: 1150.00,
      business_price: 2100.00,
      base_fare: 805.00,
      taxes: 172.50,
      baggage_fee: 115.00,
      service_fee: 57.50,
      days_offset: 2,
      hour_offset: 16,
      duration_hours: 3.5
    },
    // دبي (1680 د.ل)
    {
      flight_number: '8U-716',
      provider_id: afriqiyahId,
      aircraft_id: defaultAircraftId,
      trip_type: 'one_way',
      origin_airport: 'مطار معيتيقة الدولي - طرابلس (MJI)',
      destination_airport: 'مطار دبي الدولي (DXB)',
      origin_iata: 'MJI',
      destination_iata: 'DXB',
      transit_iata: null,
      layover_hours: 0,
      is_self_transfer: false,
      economy_price: 1680.00,
      business_price: 2900.00,
      base_fare: 1176.00,
      taxes: 252.00,
      baggage_fee: 168.00,
      service_fee: 84.00,
      days_offset: 3,
      hour_offset: 18,
      duration_hours: 5.5
    },
    // نيويورك عبر باريس (2800 د.ل)
    {
      flight_number: '8U-902',
      provider_id: afriqiyahId,
      aircraft_id: defaultAircraftId,
      trip_type: 'one_way',
      origin_airport: 'مطار معيتيقة الدولي - طرابلس (MJI)',
      destination_airport: 'مطار جون إف كينيدي الدولي (JFK)',
      origin_iata: 'MJI',
      destination_iata: 'JFK',
      transit_iata: 'CDG',
      layover_hours: 4.0,
      is_self_transfer: false,
      economy_price: 2800.00,
      business_price: 5200.00,
      base_fare: 1960.00,
      taxes: 420.00,
      baggage_fee: 280.00,
      service_fee: 140.00,
      days_offset: 4,
      hour_offset: 6,
      duration_hours: 15
    }
  ];

  for (const s of demoScenarios) {
    await db.query(
      `
      INSERT INTO flights (
        provider_id, aircraft_id, flight_number, trip_type,
        origin_airport, destination_airport, origin_iata, destination_iata,
        transit_iata, layover_hours, is_self_transfer,
        departure_time, arrival_time,
        economy_price, business_price, base_fare, taxes, baggage_fee, service_fee,
        economy_available_seats, business_available_seats, baggage_allowance, status
      ) VALUES (
        $1, $2, $3, $4,
        $5, $6, $7, $8,
        $9, $10, $11,
        CURRENT_DATE + ($12 || ' days')::INTERVAL + ($13 || ' hours')::INTERVAL,
        CURRENT_DATE + ($12 || ' days')::INTERVAL + ($13 || ' hours')::INTERVAL + ($14 || ' hours')::INTERVAL,
        $15, $16, $17, $18, $19, $20,
        120, 16, '30 كجم مسجل + 7 كجم حقيبة يد', 'active'
      )
      ON CONFLICT (flight_number) DO UPDATE SET
        origin_iata = EXCLUDED.origin_iata,
        destination_iata = EXCLUDED.destination_iata,
        transit_iata = EXCLUDED.transit_iata,
        layover_hours = EXCLUDED.layover_hours,
        is_self_transfer = EXCLUDED.is_self_transfer,
        economy_price = EXCLUDED.economy_price,
        business_price = EXCLUDED.business_price,
        base_fare = EXCLUDED.base_fare,
        taxes = EXCLUDED.taxes,
        baggage_fee = EXCLUDED.baggage_fee,
        service_fee = EXCLUDED.service_fee,
        departure_time = EXCLUDED.departure_time,
        arrival_time = EXCLUDED.arrival_time;
      `,
      [
        s.provider_id, s.aircraft_id, s.flight_number, s.trip_type,
        s.origin_airport, s.destination_airport, s.origin_iata, s.destination_iata,
        s.transit_iata, s.layover_hours, s.is_self_transfer,
        s.days_offset, s.hour_offset, s.duration_hours,
        s.economy_price, s.business_price, s.base_fare, s.taxes, s.baggage_fee, s.service_fee
      ]
    );
  }

  // تحديث المستخدمين بقيم افتراضية لجواز السفر
  await db.query(`
    UPDATE users SET passport_country = 'LY' WHERE passport_country IS NULL;
    UPDATE users SET passport_expiry = CURRENT_DATE + INTERVAL '3 years' WHERE email = 'client@roya.com' AND passport_expiry IS NULL;
  `);

  console.log('🎉 اكتمل حقن سيناريوهات التأشيرات والخريطة التجريبية بنجاح.');
}

if (require.main === module) {
  runVisaGuardMigration()
    .then(() => process.exit(0))
    .catch(err => {
      console.error('Migration error:', err);
      process.exit(1);
    });
}

module.exports = runVisaGuardMigration;
