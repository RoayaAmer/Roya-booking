// seed-bulk.js
// سكريبت توليد بيانات ضخمة وواقعية لجميع مكونات منظومة رؤيا لحجوزات الطيران
// يغطي كافة شركات الطيران (6) وكافة المطارات (17) يومياً لمدة 32 يوماً قادمة (حتى الشهر القادم)
// مع تضمين مسارات مباشرة ومسارات ترانزيت متنوعة لاختبار الفلترة والخريطة وحارس التأشيرات

const fs = require('fs');
const path = require('path');
const db = require('./db');
const bcrypt = require('bcryptjs');

async function seedBulkData() {
    // التأكد من تطبيق ترحيل المطارات وقواعد التأشيرات أولاً
    const migrationSql = fs.readFileSync(
        path.join(__dirname, 'db', 'migrations', '002_visa_guard_and_map.sql'),
        'utf8'
    );
    await db.query(migrationSql);

    // 1. تفريغ الجداول التشغيلية مع إعادة ضبط الترقيم التلقائي
    await db.query(`
        TRUNCATE TABLE disputes, passengers, bookings, flights, aircrafts, users, providers RESTART IDENTITY CASCADE;
    `);

    const defaultPassword = await bcrypt.hash('password123', 10);

    // ==========================================
    // 2. شركات الطيران الليبية المعتمدة (6 شركات)
    // ==========================================
    const provRes = await db.query(`
        INSERT INTO providers (company_name, iata_code, license_number, city, address, phone, email, status)
        VALUES 
        ('الخطوط الجوية الإفريقية (Afriqiyah Airways)', '8U', 'AOC-LY-001', 'طرابلس', 'طريق الشط - مجمع الخطوط الإفريقية', '0213601234', 'afriqiyah@roya.com', 'active'),
        ('الخطوط الجوية الليبية (Libyan Airlines)', 'LN', 'AOC-LY-002', 'بنغازي', 'شارع جمال عبد الناصر - برج الخطوط', '0612234567', 'libyan@roya.com', 'active'),
        ('برنيق للطيران (Berniq Airways)', 'NB', 'AOC-LY-003', 'بنغازي', 'مطار بنينا الدولي - الصالة الرئيسية', '0613344556', 'berniq@roya.com', 'active'),
        ('طيران البراق (Buraq Air)', 'UZ', 'AOC-LY-004', 'طرابلس', 'مطار معيتيقة الدولي - مبنى الإدارة', '0213509988', 'buraq@roya.com', 'active'),
        ('الأجنحة الليبية (Libyan Wings)', 'YL', 'AOC-LY-005', 'طرابلس', 'حي الأندلس - شارع الغربي', '0214778899', 'wings@roya.com', 'active'),
        ('طيران العالمية (Global Air Transport)', '5S', 'AOC-LY-006', 'مصراتة', 'المنطقة الحرة - ميناء مصراتة', '0512613322', 'global@roya.com', 'active')
        RETURNING id, company_name, iata_code;
    `);

    const p = {};
    provRes.rows.forEach(row => {
        p[row.iata_code] = row.id;
    });

    // ==========================================
    // 3. أسطول الطائرات المسجلة (16 طائرة نفاثة)
    // ==========================================
    const airRes = await db.query(`
        INSERT INTO aircrafts (provider_id, registration_code, model_name, economy_seats, business_seats)
        VALUES 
        ($1, '5A-ONA', 'Airbus A320-200 (نيرفانا)', 120, 16),
        ($1, '5A-ONB', 'Airbus A320-200 (صبراتة)', 126, 12),
        ($1, '5A-ONR', 'Airbus A330-200 (عريضة البدن - المتوسط)', 220, 30),
        ($1, '5A-ONE', 'Airbus A321neo (طبرق الحديثة)', 156, 16),

        ($2, '5A-LAA', 'Airbus A320-200 (الفتح)', 120, 16),
        ($2, '5A-LAB', 'Airbus A320-200 (أوجلة)', 120, 16),
        ($2, '5A-LAR', 'Airbus A330-200 (عروس البحر)', 210, 24),
        ($2, '5A-CRJ', 'Bombardier CRJ-900 (غدامس)', 74, 6),

        ($3, '5A-BRA', 'Airbus A320-200 (بنغازي الحبيبة)', 132, 12),
        ($3, '5A-BRB', 'Airbus A320-200 (الجبل الأخضر)', 132, 12),
        ($3, '5A-BRC', 'Airbus A321-200 (طلميثة)', 160, 16),

        ($4, '5A-BQA', 'Boeing 737-800 (الصحراء الليبية)', 144, 16),
        ($4, '5A-BQB', 'Boeing 737-800 (الشروق)', 144, 16),

        ($5, '5A-WLA', 'Airbus A319-100 (المعمار)', 112, 8),
        ($5, '5A-WLB', 'Airbus A319-100 (الواحة)', 112, 8),

        ($6, '5A-GLA', 'Airbus A320-200 (ذات العماد)', 126, 12)
        RETURNING id, registration_code;
    `, [p['8U'], p['LN'], p['NB'], p['UZ'], p['YL'], p['5S']]);

    const ac = {};
    airRes.rows.forEach(row => {
        ac[row.registration_code] = row.id;
    });

    // ==========================================
    // 4. المستخدمون (مدير نظام، مسؤولو الشركات، مسافرون)
    // ==========================================
    await db.query(`
        INSERT INTO users (name, email, password, phone, role, passport_country) 
        VALUES ('أحمد الفرجاني (المشرف العام للملاحة)', 'admin@roya.com', $1, '0919988776', 'admin', 'LY')
    `, [defaultPassword]);

    await db.query(`
        INSERT INTO users (provider_id, name, email, password, phone, role, passport_country) 
        VALUES 
        ($1, 'كابتن طارق الزوي (عمليات الإفريقية)', 'provider@roya.com', $7, '0922334455', 'provider', 'LY'),
        ($2, 'كابتن عصام التاجوري (عمليات الليبية)', 'libyan_ops@roya.com', $7, '0913344556', 'provider', 'LY'),
        ($3, 'م. مفتاح الورفلي (عمليات برنيق)', 'berniq_ops@roya.com', $7, '0925566778', 'provider', 'LY'),
        ($4, 'كابتن سالم الشريف (عمليات البراق)', 'buraq_ops@roya.com', $7, '0917788990', 'provider', 'LY'),
        ($5, 'م. أسامة المقريف (عمليات الأجنحة)', 'wings_ops@roya.com', $7, '0928899001', 'provider', 'LY'),
        ($6, 'كابتن يونس الدوكالي (عمليات العالمية)', 'global_ops@roya.com', $7, '0914455667', 'provider', 'LY')
    `, [p['8U'], p['LN'], p['NB'], p['UZ'], p['YL'], p['5S'], defaultPassword]);

    const clientRes = await db.query(`
        INSERT INTO users (name, email, password, phone, passport_number, role, passport_country, passport_expiry) 
        VALUES 
        ('سارة المنصوري', 'client@roya.com', $1, '0912345678', 'LBA1092834', 'client', 'LY', CURRENT_DATE + INTERVAL '3 years'),
        ('محمد عبد الله الورفلي', 'mohammed.w@gmail.com', $1, '0925123456', 'LBA2049182', 'client', 'LY', CURRENT_DATE + INTERVAL '2 years'),
        ('فاطمة الزهراء المقرحي', 'fatima.m@yahoo.com', $1, '0914892301', 'LBA3109283', 'client', 'LY', CURRENT_DATE + INTERVAL '4 years'),
        ('عمر المهدي السويحلي', 'omar.swehli@outlook.com', $1, '0926712390', 'LBA4918203', 'client', 'LY', CURRENT_DATE + INTERVAL '1 year'),
        ('خديجة نوري بن عثمان', 'khadija.o@gmail.com', $1, '0913984512', 'LBA5019284', 'client', 'LY', CURRENT_DATE + INTERVAL '3 years'),
        ('مصطفى كمال الترهوني', 'mustafa.t@gmail.com', $1, '0927819203', 'LBA6192840', 'client', 'LY', CURRENT_DATE + INTERVAL '2 years'),
        ('هدى إبراهيم الزنتاني', 'huda.z@yahoo.com', $1, '0918823901', 'LBA7203941', 'client', 'LY', CURRENT_DATE + INTERVAL '5 years'),
        ('طارق محمود الفيتوري', 'tariq.f@gmail.com', $1, '0929910293', 'LBA8392019', 'client', 'LY', CURRENT_DATE + INTERVAL '2 years'),
        ('أسماء سالم القذافي', 'asma.s@outlook.com', $1, '0915678129', 'LBA9401928', 'client', 'LY', CURRENT_DATE + INTERVAL '3 years'),
        ('وليد بشير الكاتب', 'waleed.k@gmail.com', $1, '0924401928', 'LBA1592034', 'client', 'LY', CURRENT_DATE + INTERVAL '4 years'),
        ('مروة مصباح البرعصي', 'marwa.b@gmail.com', $1, '0917719283', 'LBA2601948', 'client', 'LY', CURRENT_DATE + INTERVAL '2 years'),
        ('أيمن جابر الشريف', 'ayman.j@yahoo.com', $1, '0923301928', 'LBA3719204', 'client', 'LY', CURRENT_DATE + INTERVAL '3 years')
        RETURNING id, name;
    `, [defaultPassword]);

    const clients = clientRes.rows;

    // جلب بيانات المطارات من قاعدة البيانات لبناء الأسماء الكاملة تلقائياً
    const airportsRes = await db.query('SELECT * FROM airports');
    const aptMap = {};
    airportsRes.rows.forEach(a => {
        aptMap[a.iata_code] = a;
    });

    function airportFullLabel(code) {
        const a = aptMap[code];
        return a ? `${a.airport_name} - ${a.city_name} (${a.iata_code})` : code;
    }

    // ==========================================
    // 5. مصفوفة مسارات شاملة لكل الشركات ولكل الـ 17 مطاراً (مباشر + ترانزيت)
    // تُكرر يومياً لمدة 32 يوماً قادمة (حتى الشهر القادم)
    // ==========================================
    const providerAircrafts = {
        '8U': ['5A-ONA', '5A-ONB', '5A-ONR', '5A-ONE'],
        'LN': ['5A-LAA', '5A-LAB', '5A-LAR', '5A-CRJ'],
        'NB': ['5A-BRA', '5A-BRB', '5A-BRC'],
        'UZ': ['5A-BQA', '5A-BQB'],
        'YL': ['5A-WLA', '5A-WLB'],
        '5S': ['5A-GLA']
    };

    const routeCatalog = [
        // --- مسارات داخلية ليبية ---
        { orig: 'MJI', dest: 'BEN', trans: null, lay: 0, self: false, dur: 1.5, eco: 175, biz: 360, provs: ['8U', 'LN', 'NB', 'UZ'], time: '07:30' },
        { orig: 'BEN', dest: 'MJI', trans: null, lay: 0, self: false, dur: 1.5, eco: 175, biz: 360, provs: ['NB', 'LN', '8U', 'UZ'], time: '11:00' },
        { orig: 'MJI', dest: 'SEB', trans: null, lay: 0, self: false, dur: 1.5, eco: 150, biz: 310, provs: ['LN', '8U', 'UZ'], time: '08:15' },
        { orig: 'SEB', dest: 'MJI', trans: null, lay: 0, self: false, dur: 1.5, eco: 150, biz: 310, provs: ['8U', 'LN'], time: '11:30' },
        { orig: 'MJI', dest: 'MRA', trans: null, lay: 0, self: false, dur: 1, eco: 130, biz: 280, provs: ['5S', 'YL'], time: '09:00' },
        { orig: 'MRA', dest: 'BEN', trans: null, lay: 0, self: false, dur: 1.5, eco: 165, biz: 340, provs: ['5S', 'NB'], time: '13:00' },
        { orig: 'BEN', dest: 'SEB', trans: 'MJI', lay: 2.0, self: false, dur: 4.5, eco: 280, biz: 560, provs: ['LN', '8U'], time: '10:00' },

        // --- مسارات مغاربية ومصرية ---
        { orig: 'MJI', dest: 'TUN', trans: null, lay: 0, self: false, dur: 1.2, eco: 260, biz: 520, provs: ['YL', '8U', 'LN', 'UZ'], time: '09:30' },
        { orig: 'TUN', dest: 'MJI', trans: null, lay: 0, self: false, dur: 1.2, eco: 260, biz: 520, provs: ['8U', 'YL', 'LN'], time: '14:00' },
        { orig: 'BEN', dest: 'TUN', trans: null, lay: 0, self: false, dur: 2, eco: 330, biz: 640, provs: ['NB', 'LN'], time: '10:30' },
        { orig: 'MRA', dest: 'TUN', trans: null, lay: 0, self: false, dur: 1.3, eco: 255, biz: 500, provs: ['5S', 'YL'], time: '15:00' },

        { orig: 'MJI', dest: 'CAI', trans: null, lay: 0, self: false, dur: 3, eco: 390, biz: 780, provs: ['8U', 'LN', 'YL', 'NB'], time: '08:00' },
        { orig: 'CAI', dest: 'MJI', trans: null, lay: 0, self: false, dur: 3, eco: 390, biz: 780, provs: ['LN', '8U', 'YL'], time: '13:30' },
        { orig: 'BEN', dest: 'CAI', trans: null, lay: 0, self: false, dur: 2.2, eco: 360, biz: 740, provs: ['NB', 'LN', '8U'], time: '10:00' },
        { orig: 'CAI', dest: 'BEN', trans: null, lay: 0, self: false, dur: 2.2, eco: 360, biz: 740, provs: ['LN', 'NB'], time: '15:00' },
        { orig: 'MRA', dest: 'CAI', trans: null, lay: 0, self: false, dur: 2.8, eco: 400, biz: 800, provs: ['5S', '8U'], time: '12:00' },
        { orig: 'MJI', dest: 'HBE', trans: null, lay: 0, self: false, dur: 2.5, eco: 370, biz: 740, provs: ['8U', 'NB', 'UZ'], time: '11:15' },
        { orig: 'HBE', dest: 'MJI', trans: null, lay: 0, self: false, dur: 2.5, eco: 370, biz: 740, provs: ['NB', '8U'], time: '15:45' },

        // --- مسارات تركيا والشرق الأوسط ---
        { orig: 'MJI', dest: 'IST', trans: null, lay: 0, self: false, dur: 3.5, eco: 620, biz: 1280, provs: ['8U', 'LN', 'NB', '5S', 'YL', 'UZ'], time: '10:00' },
        { orig: 'IST', dest: 'MJI', trans: null, lay: 0, self: false, dur: 3.5, eco: 620, biz: 1280, provs: ['NB', '8U', 'LN', '5S'], time: '16:30' },
        { orig: 'BEN', dest: 'IST', trans: null, lay: 0, self: false, dur: 3, eco: 590, biz: 1220, provs: ['NB', 'LN'], time: '09:45' },
        { orig: 'MRA', dest: 'IST', trans: null, lay: 0, self: false, dur: 3.5, eco: 610, biz: 1250, provs: ['5S', '8U'], time: '11:00' },

        { orig: 'MJI', dest: 'DXB', trans: null, lay: 0, self: false, dur: 5.5, eco: 710, biz: 1450, provs: ['8U', 'LN'], time: '07:00' },
        { orig: 'DXB', dest: 'MJI', trans: null, lay: 0, self: false, dur: 5.5, eco: 710, biz: 1450, provs: ['8U', 'LN'], time: '15:30' },
        { orig: 'BEN', dest: 'DXB', trans: 'CAI', lay: 2.5, self: false, dur: 8.5, eco: 780, biz: 1580, provs: ['NB', 'LN'], time: '09:00' },

        { orig: 'MJI', dest: 'AMM', trans: null, lay: 0, self: false, dur: 3.2, eco: 570, biz: 1150, provs: ['8U', 'LN', 'UZ'], time: '10:15' },
        { orig: 'AMM', dest: 'MJI', trans: null, lay: 0, self: false, dur: 3.2, eco: 570, biz: 1150, provs: ['LN', '8U'], time: '15:30' },
        { orig: 'MJI', dest: 'JED', trans: null, lay: 0, self: false, dur: 4, eco: 830, biz: 1700, provs: ['8U', 'LN', 'NB', '5S'], time: '06:30' },
        { orig: 'JED', dest: 'MJI', trans: null, lay: 0, self: false, dur: 4, eco: 830, biz: 1700, provs: ['8U', 'LN'], time: '14:00' },

        // --- مسارات أوروبا وأمريكا الشمالية (مباشر + ترانزيت لتغطية كل حالات التأشيرات) ---
        { orig: 'MJI', dest: 'FCO', trans: null, lay: 0, self: false, dur: 2, eco: 1380, biz: 2400, provs: ['YL', '8U'], time: '12:00' },
        { orig: 'FCO', dest: 'MJI', trans: null, lay: 0, self: false, dur: 2, eco: 1380, biz: 2400, provs: ['YL', '8U'], time: '16:00' },

        { orig: 'MJI', dest: 'FRA', trans: null, lay: 0, self: false, dur: 3.5, eco: 1490, biz: 2650, provs: ['8U', 'LN'], time: '08:30' },
        { orig: 'FRA', dest: 'MJI', trans: null, lay: 0, self: false, dur: 3.5, eco: 1490, biz: 2650, provs: ['8U', 'LN'], time: '14:30' },

        { orig: 'MJI', dest: 'CDG', trans: 'TUN', lay: 2.5, self: false, dur: 6.5, eco: 1420, biz: 2550, provs: ['YL', '8U'], time: '09:00' },
        { orig: 'CDG', dest: 'MJI', trans: 'TUN', lay: 2.5, self: false, dur: 6.5, eco: 1420, biz: 2550, provs: ['YL', '8U'], time: '17:00' },

        // MJI -> LHR بـ 3 سيناريوهات متنافسة (ATV ألمانيا / عبور آمن إسطنبول / ترانزيت ذاتي روما)
        { orig: 'MJI', dest: 'LHR', trans: 'FRA', lay: 3.5, self: false, dur: 8, eco: 950, biz: 1850, provs: ['8U', 'LN'], time: '08:00' },
        { orig: 'MJI', dest: 'LHR', trans: 'IST', lay: 4.0, self: false, dur: 9, eco: 1180, biz: 2150, provs: ['LN', 'NB'], time: '10:00' },
        { orig: 'MJI', dest: 'LHR', trans: 'FCO', lay: 5.0, self: true, dur: 9, eco: 880, biz: 1650, provs: ['YL', '5S'], time: '09:15' },
        { orig: 'LHR', dest: 'MJI', trans: 'IST', lay: 3.0, self: false, dur: 8.5, eco: 1160, biz: 2100, provs: ['LN', '8U'], time: '13:00' },
        { orig: 'BEN', dest: 'LHR', trans: 'IST', lay: 3.5, self: false, dur: 8.5, eco: 1210, biz: 2200, provs: ['NB', 'LN'], time: '11:00' },

        // نيويورك JFK وتورونتو YYZ
        { orig: 'MJI', dest: 'JFK', trans: 'CDG', lay: 4.0, self: false, dur: 15, eco: 2800, biz: 5200, provs: ['8U'], time: '06:00' },
        { orig: 'MJI', dest: 'JFK', trans: 'IST', lay: 4.5, self: false, dur: 16, eco: 2650, biz: 4900, provs: ['LN', 'NB'], time: '09:30' },
        { orig: 'JFK', dest: 'MJI', trans: 'IST', lay: 4.0, self: false, dur: 15.5, eco: 2650, biz: 4900, provs: ['8U', 'LN'], time: '18:00' },
        { orig: 'MJI', dest: 'YYZ', trans: 'IST', lay: 27.0, self: false, dur: 38, eco: 2450, biz: 4300, provs: ['8U', 'LN'], time: '07:00' },
        { orig: 'YYZ', dest: 'MJI', trans: 'IST', lay: 5.0, self: false, dur: 16, eco: 2480, biz: 4350, provs: ['8U', 'LN'], time: '17:30' }
    ];

    const insertedFlights = [];
    const DAYS_AHEAD = 32; // تغطية كل يوم لمدة 32 يوماً (حتى الشهر القادم)

    for (let day = 0; day <= DAYS_AHEAD; day++) {
        for (let rIdx = 0; rIdx < routeCatalog.length; rIdx++) {
            const route = routeCatalog[rIdx];

            // اختيار شركة طيران بالتناوب لكل يوم حتى تغطي كل الشركات جميع الوجهات
            const provCode = route.provs[(day + rIdx) % route.provs.length];
            const providerId = p[provCode];
            const acList = providerAircrafts[provCode];
            const aircraftId = ac[acList[(day + rIdx) % acList.length]];

            // لليوم الأول (day = 0)، نجدول بعد ساعة من الآن أو في أوقات متأخرة لتفادي مرور الوقت في اليوم نفسه
            const flightNumber = `${provCode}-${String(day + 10).padStart(2, '0')}${String(rIdx + 1).padStart(2, '0')}`;

            // تنويع بسيط في الأسعار عبر الأيام (±5% إلى ±12%) لكي تعمل مصفوفة الـ 7 أيام وتُظهر أياماً أرخص بوضوح
            const dayPriceFactor = 1 + (((day + rIdx) % 5) - 2) * 0.04;
            const ecoPrice = parseFloat((route.eco * dayPriceFactor).toFixed(2));
            const bizPrice = parseFloat((route.biz * dayPriceFactor).toFixed(2));

            const base = parseFloat((ecoPrice * 0.70).toFixed(2));
            const tax = parseFloat((ecoPrice * 0.15).toFixed(2));
            const baggage = parseFloat((ecoPrice * 0.10).toFixed(2));
            const service = parseFloat((ecoPrice * 0.05).toFixed(2));

            // إذا كان day === 0 نضيف +1 ساعة على NOW() إذا كان وقت الإقلاع القياسي قد مضى، وإلا نبني من CURRENT_DATE + day
            const depExpr = day === 0
                ? `GREATEST(NOW() + INTERVAL '${(rIdx % 6) + 1} hours', CURRENT_DATE + TIME '${route.time}')`
                : `(CURRENT_DATE + INTERVAL '${day} days' + TIME '${route.time}')`;
            const durMinutes = Math.round(route.dur * 60);

            const res = await db.query(`
                INSERT INTO flights (
                    provider_id, aircraft_id, flight_number, trip_type,
                    origin_airport, destination_airport, origin_iata, destination_iata,
                    transit_iata, layover_hours, is_self_transfer,
                    departure_time, arrival_time,
                    economy_price, business_price, base_fare, taxes, baggage_fee, service_fee,
                    economy_available_seats, business_available_seats, baggage_allowance, status
                ) VALUES (
                    $1, $2, $3, 'one_way',
                    $4, $5, $6, $7,
                    $8, $9, $10,
                    ${depExpr},
                    ${depExpr} + INTERVAL '${durMinutes} minutes',
                    $11, $12, $13, $14, $15, $16,
                    120, 16, '30 كجم مسجل + 7 كجم حقيبة يد', 'active'
                ) RETURNING id, flight_number, economy_price;
            `, [
                providerId,
                aircraftId,
                flightNumber,
                airportFullLabel(route.orig),
                airportFullLabel(route.dest),
                route.orig,
                route.dest,
                route.trans,
                route.lay,
                route.self,
                ecoPrice,
                bizPrice,
                base,
                tax,
                baggage,
                service
            ]);

            if (day <= 5) {
                insertedFlights.push(res.rows[0]);
            }
        }
    }

    // ==========================================
    // 6. الحجوزات والتذاكر الواقعية (25 حجزاً مع كشوفات الركاب والنزاعات)
    // ==========================================
    const statuses = ['confirmed', 'confirmed', 'confirmed', 'confirmed', 'cancelled', 'disputed', 'resolved'];
    const pnrList = [
        'PNR-10928', 'PNR-29184', 'PNR-38192', 'PNR-49102', 'PNR-58190',
        'PNR-67182', 'PNR-76193', 'PNR-85194', 'PNR-94105', 'PNR-11203',
        'PNR-22304', 'PNR-33405', 'PNR-44506', 'PNR-55607', 'PNR-66708',
        'PNR-77809', 'PNR-88910', 'PNR-99011', 'PNR-12345', 'PNR-23456',
        'PNR-34567', 'PNR-45678', 'PNR-56789', 'PNR-67890', 'PNR-78901'
    ];

    for (let i = 0; i < pnrList.length; i++) {
        const pnr = pnrList[i];
        const client = clients[i % clients.length];
        const flight = insertedFlights[i % insertedFlights.length];
        const status = statuses[i % statuses.length];
        const seats = (i % 3) + 1;
        const unitPrice = parseFloat(flight.economy_price);
        const totalPrice = (unitPrice * seats).toFixed(2);

        const bRes = await db.query(`
            INSERT INTO bookings (
                booking_reference, flight_id, client_id, trip_type, ticket_class,
                seats_count, unit_price, total_price, status, booking_date
            ) VALUES ($1, $2, $3, 'one_way', 'economy', $4, $5, $6, $7, NOW() - INTERVAL '${i * 8} hours')
            RETURNING id;
        `, [pnr, flight.id, client.id, seats, unitPrice, totalPrice, status]);

        const bookingId = bRes.rows[0].id;

        if (status === 'confirmed') {
            await db.query(`
                UPDATE flights SET economy_available_seats = economy_available_seats - $1 WHERE id = $2
            `, [seats, flight.id]);
        }

        for (let s = 0; s < seats; s++) {
            const seatNum = `E${Math.floor(1 + Math.random() * 25)}${String.fromCharCode(65 + s)}`;
            const pName = s === 0 ? client.name : `${client.name} (مرافق ${s + 1})`;
            const pPass = `LBA${Math.floor(1000000 + Math.random() * 9000000)}`;

            await db.query(`
                INSERT INTO passengers (booking_id, flight_id, seat_number, ticket_class, full_name, passport_number, phone)
                VALUES ($1, $2, $3, 'economy', $4, $5, '0912345678')
            `, [bookingId, flight.id, seatNum, pName, pPass]);
        }

        if (status === 'disputed') {
            await db.query(`
                INSERT INTO disputes (booking_id, client_id, reason, admin_notes, status)
                VALUES ($1, $2, 'طلب استرجاع قيمة التذكرة بسبب تعديل موعد الرحلة من شركة الطيران', 'قيد المراجعة مع العمليات الجوية', 'pending')
            `, [bookingId, client.id]);
        } else if (status === 'resolved') {
            await db.query(`
                INSERT INTO disputes (booking_id, client_id, reason, admin_notes, status)
                VALUES ($1, $2, 'تغيير اسم المسافر بسبب خطأ إملائي في الحروف الإنجليزية', 'تم التعديل وإعادة إصدار التذكرة بنجاح', 'resolved')
            `, [bookingId, client.id]);
        }
    }

    const totalFlightsRes = await db.query('SELECT COUNT(*) FROM flights');
    console.log(`Bulk seed completed: 6 airlines, 16 aircraft, 19 users, ${totalFlightsRes.rows[0].count} daily flights (33 days), ${pnrList.length} bookings.`);
}

if (require.main === module) {
    seedBulkData()
        .then(() => {
            process.exit(0);
        })
        .catch(err => {
            console.error('Seed error:', err);
            process.exit(1);
        });
}

module.exports = seedBulkData;
