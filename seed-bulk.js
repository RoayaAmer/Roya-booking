// seed-bulk.js
// سكريبت توليد بيانات ضخمة وواقعية لجميع مكونات منظومة رؤيا لحجوزات الطيران
// يشمل: 6 شركات طيران، 16 طائرة، 20 مستخدم، 60+ رحلة جوية مجدولة، 25+ حجز تذكرة وكشوفات ركاب ونزاعات

const db = require('./db');
const bcrypt = require('bcryptjs');

async function seedBulkData() {
    console.log('✈️ بدء عملية تفريغ وإعادة ملء قاعدة البيانات بالبيانات الضخمة والواقعية...');

    // 1. تفريغ الجداول مع إعادة ضبط الترقيم التلقائي
    await db.query(`
        TRUNCATE TABLE disputes, passengers, bookings, flights, aircrafts, users, providers RESTART IDENTITY CASCADE;
    `);

    const defaultPassword = await bcrypt.hash('password123', 10);

    // ==========================================
    // 2. شركات الطيران الليبية المعتمدة (6 شركات)
    // ==========================================
    console.log('🏢 جاري إضافة شركات الطيران والمشغلين الجويين...');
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
    console.log('🛫 جاري إضافة أسطول الطائرات وسعتها المقعدية...');
    const airRes = await db.query(`
        INSERT INTO aircrafts (provider_id, registration_code, model_name, economy_seats, business_seats)
        VALUES 
        -- أسطول الخطوط الإفريقية (8U)
        ($1, '5A-ONA', 'Airbus A320-200 (نيرفانا)', 120, 16),
        ($1, '5A-ONB', 'Airbus A320-200 (صبراتة)', 126, 12),
        ($1, '5A-ONR', 'Airbus A330-200 (عريضة البدن - المتوسط)', 220, 30),
        ($1, '5A-ONE', 'Airbus A321neo (طبرق الحديثة)', 156, 16),

        -- أسطول الخطوط الليبية (LN)
        ($2, '5A-LAA', 'Airbus A320-200 (الفتح)', 120, 16),
        ($2, '5A-LAB', 'Airbus A320-200 (أوجلة)', 120, 16),
        ($2, '5A-LAR', 'Airbus A330-200 (عروس البحر)', 210, 24),
        ($2, '5A-CRJ', 'Bombardier CRJ-900 (غدامس)', 74, 6),

        -- أسطول برنيق للطيران (NB)
        ($3, '5A-BRA', 'Airbus A320-200 (بنغازي الحبيبة)', 132, 12),
        ($3, '5A-BRB', 'Airbus A320-200 (الجبل الأخضر)', 132, 12),
        ($3, '5A-BRC', 'Airbus A321-200 (طلميثة)', 160, 16),

        -- أسطول طيران البراق (UZ)
        ($4, '5A-BQA', 'Boeing 737-800 (الصحراء الليبية)', 144, 16),
        ($4, '5A-BQB', 'Boeing 737-800 (الشروق)', 144, 16),

        -- أسطول الأجنحة الليبية (YL)
        ($5, '5A-WLA', 'Airbus A319-100 (المعمار)', 112, 8),
        ($5, '5A-WLB', 'Airbus A319-100 (الواحة)', 112, 8),

        -- أسطول طيران العالمية (5S)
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
    console.log('👥 جاري إنشاء حسابات المستخدمين والمسافرين...');
    // أ. مدير النظام العام
    await db.query(`
        INSERT INTO users (name, email, password, phone, role) 
        VALUES ('أحمد الفرجاني (المشرف العام للملاحة)', 'admin@roya.com', $1, '0919988776', 'admin')
    `, [defaultPassword]);

    // ب. مسؤولو شركات الطيران
    await db.query(`
        INSERT INTO users (provider_id, name, email, password, phone, role) 
        VALUES 
        ($1, 'كابتن طارق الزوي (عمليات الإفريقية)', 'provider@roya.com', $7, '0922334455', 'provider'),
        ($2, 'كابتن عصام التاجوري (عمليات الليبية)', 'libyan_ops@roya.com', $7, '0913344556', 'provider'),
        ($3, 'م. مفتاح الورفلي (عمليات برنيق)', 'berniq_ops@roya.com', $7, '0925566778', 'provider'),
        ($4, 'كابتن سالم الشريف (عمليات البراق)', 'buraq_ops@roya.com', $7, '0917788990', 'provider'),
        ($5, 'م. أسامة المقريف (عمليات الأجنحة)', 'wings_ops@roya.com', $7, '0928899001', 'provider'),
        ($6, 'كابتن يونس الدوكالي (عمليات العالمية)', 'global_ops@roya.com', $7, '0914455667', 'provider')
    `, [p['8U'], p['LN'], p['NB'], p['UZ'], p['YL'], p['5S'], defaultPassword]);

    // ج. المسافرون والعملاء المتنوعون
    const clientRes = await db.query(`
        INSERT INTO users (name, email, password, phone, passport_number, role) 
        VALUES 
        ('سارة المنصوري', 'client@roya.com', $1, '0912345678', 'LBA1092834', 'client'),
        ('محمد عبد الله الورفلي', 'mohammed.w@gmail.com', $1, '0925123456', 'LBA2049182', 'client'),
        ('فاطمة الزهراء المقرحي', 'fatima.m@yahoo.com', $1, '0914892301', 'LBA3109283', 'client'),
        ('عمر المهدي السويحلي', 'omar.swehli@outlook.com', $1, '0926712390', 'LBA4918203', 'client'),
        ('خديجة نوري بن عثمان', 'khadija.o@gmail.com', $1, '0913984512', 'LBA5019284', 'client'),
        ('مصطفى كمال الترهوني', 'mustafa.t@gmail.com', $1, '0927819203', 'LBA6192840', 'client'),
        ('هدى إبراهيم الزنتاني', 'huda.z@yahoo.com', $1, '0918823901', 'LBA7203941', 'client'),
        ('طارق محمود الفيتوري', 'tariq.f@gmail.com', $1, '0929910293', 'LBA8392019', 'client'),
        ('أسماء سالم القذافي', 'asma.s@outlook.com', $1, '0915678129', 'LBA9401928', 'client'),
        ('وليد بشير الكاتب', 'waleed.k@gmail.com', $1, '0924401928', 'LBA1592034', 'client'),
        ('مروة مصباح البرعصي', 'marwa.b@gmail.com', $1, '0917719283', 'LBA2601948', 'client'),
        ('أيمن جابر الشريف', 'ayman.j@yahoo.com', $1, '0923301928', 'LBA3719204', 'client')
        RETURNING id, name;
    `, [defaultPassword]);

    const clients = clientRes.rows;

    // ==========================================
    // 5. جدول الرحلات الجوية الضخمة (60+ رحلة متنوعة)
    // تغطي: المحلي والدولي، الذهاب والعودة، مع نافذة تواريخ متسلسلة لخدمة Price Matrix والشفافية السعرية
    // ==========================================
    console.log('🗺️ جاري جدولة أكثر من 60 رحلة جوية محلية ودولية متكاملة...');

    // قائمة مسارات الطيران الواقعية مع الأسعار الشفافة
    const flightTemplates = [
        // 1. طرابلس (MJI) <-> القاهرة (CAI)
        { prov: '8U', ac: '5A-ONA', num: '8U-202', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار القاهرة الدولي (CAI)', eco: 420.00, biz: 820.00, daysOffset: -2, time: '08:00', dur: 3 },
        { prov: '8U', ac: '5A-ONB', num: '8U-204', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار القاهرة الدولي (CAI)', eco: 390.00, biz: 790.00, daysOffset: -1, time: '14:30', dur: 3 },
        { prov: 'LN', ac: '5A-LAA', num: 'LN-202', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار القاهرة الدولي (CAI)', eco: 350.00, biz: 720.00, daysOffset: 0, time: '10:15', dur: 3 }, // الأرخص اليوم
        { prov: '8U', ac: '5A-ONA', num: '8U-206', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار القاهرة الدولي (CAI)', eco: 370.00, biz: 750.00, daysOffset: 1, time: '09:00', dur: 3 },
        { prov: 'YL', ac: '5A-WLA', num: 'YL-204', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار القاهرة الدولي (CAI)', eco: 440.00, biz: 860.00, daysOffset: 2, time: '16:00', dur: 3 },
        { prov: '8U', ac: '5A-ONE', num: '8U-208', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار القاهرة الدولي (CAI)', eco: 410.00, biz: 810.00, daysOffset: 3, time: '11:45', dur: 3 },
        { prov: 'LN', ac: '5A-LAB', num: 'LN-206', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار القاهرة الدولي (CAI)', eco: 460.00, biz: 900.00, daysOffset: 4, time: '13:00', dur: 3 },

        // رحلات العودة القاهرة <-> طرابلس
        { prov: '8U', ac: '5A-ONA', num: '8U-203', from: 'مطار القاهرة الدولي (CAI)', to: 'مطار معيتيقة الدولي - طرابلس (MJI)', eco: 420.00, biz: 820.00, daysOffset: 3, time: '13:00', dur: 3 },
        { prov: 'LN', ac: '5A-LAA', num: 'LN-203', from: 'مطار القاهرة الدولي (CAI)', to: 'مطار معيتيقة الدولي - طرابلس (MJI)', eco: 350.00, biz: 720.00, daysOffset: 5, time: '15:30', dur: 3 },
        { prov: '8U', ac: '5A-ONE', num: '8U-207', from: 'مطار القاهرة الدولي (CAI)', to: 'مطار معيتيقة الدولي - طرابلس (MJI)', eco: 410.00, biz: 810.00, daysOffset: 7, time: '17:00', dur: 3 },

        // 2. طرابلس (MJI) <-> تونس قرطاج (TUN)
        { prov: 'YL', ac: '5A-WLA', num: 'YL-102', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار تونس قرطاج الدولي (TUN)', eco: 280.00, biz: 520.00, daysOffset: -1, time: '09:00', dur: 1 },
        { prov: '8U', ac: '5A-ONB', num: '8U-102', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار تونس قرطاج الدولي (TUN)', eco: 240.00, biz: 480.00, daysOffset: 0, time: '11:00', dur: 1 }, // الأرخص اليوم
        { prov: 'LN', ac: '5A-CRJ', num: 'LN-104', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار تونس قرطاج الدولي (TUN)', eco: 260.00, biz: 500.00, daysOffset: 1, time: '15:00', dur: 1 },
        { prov: 'UZ', ac: '5A-BQA', num: 'UZ-106', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار تونس قرطاج الدولي (TUN)', eco: 290.00, biz: 550.00, daysOffset: 2, time: '18:30', dur: 1 },
        { prov: 'YL', ac: '5A-WLB', num: 'YL-108', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار تونس قرطاج الدولي (TUN)', eco: 270.00, biz: 510.00, daysOffset: 3, time: '08:30', dur: 1 },

        // عودة تونس <-> طرابلس
        { prov: '8U', ac: '5A-ONB', num: '8U-103', from: 'مطار تونس قرطاج الدولي (TUN)', to: 'مطار معيتيقة الدولي - طرابلس (MJI)', eco: 240.00, biz: 480.00, daysOffset: 3, time: '14:00', dur: 1 },
        { prov: 'LN', ac: '5A-CRJ', num: 'LN-105', from: 'مطار تونس قرطاج الدولي (TUN)', to: 'مطار معيتيقة الدولي - طرابلس (MJI)', eco: 260.00, biz: 500.00, daysOffset: 5, time: '18:00', dur: 1 },

        // 3. طرابلس (MJI) <-> إسطنبول (IST)
        { prov: '8U', ac: '5A-ONR', num: '8U-502', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار إسطنبول الدولي (IST)', eco: 650.00, biz: 1350.00, daysOffset: -2, time: '10:00', dur: 4 },
        { prov: 'NB', ac: '5A-BRC', num: 'NB-504', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار إسطنبول الدولي (IST)', eco: 590.00, biz: 1250.00, daysOffset: 0, time: '12:00', dur: 4 },
        { prov: 'LN', ac: '5A-LAR', num: 'LN-502', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار إسطنبول الدولي (IST)', eco: 580.00, biz: 1200.00, daysOffset: 1, time: '09:30', dur: 4 }, // الأرخص
        { prov: '8U', ac: '5A-ONE', num: '8U-506', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار إسطنبول الدولي (IST)', eco: 680.00, biz: 1400.00, daysOffset: 3, time: '14:00', dur: 4 },
        { prov: '5S', ac: '5A-GLA', num: '5S-502', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار إسطنبول الدولي (IST)', eco: 620.00, biz: 1290.00, daysOffset: 4, time: '11:00', dur: 4 },

        // عودة إسطنبول <-> طرابلس
        { prov: 'NB', ac: '5A-BRC', num: 'NB-505', from: 'مطار إسطنبول الدولي (IST)', to: 'مطار معيتيقة الدولي - طرابلس (MJI)', eco: 590.00, biz: 1250.00, daysOffset: 4, time: '18:00', dur: 4 },
        { prov: 'LN', ac: '5A-LAR', num: 'LN-503', from: 'مطار إسطنبول الدولي (IST)', to: 'مطار معيتيقة الدولي - طرابلس (MJI)', eco: 580.00, biz: 1200.00, daysOffset: 6, time: '16:00', dur: 4 },

        // 4. طرابلس (MJI) <-> دبي (DXB)
        { prov: '8U', ac: '5A-ONR', num: '8U-708', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار دبي الدولي (DXB)', eco: 720.00, biz: 1450.00, daysOffset: 0, time: '07:00', dur: 5 },
        { prov: 'LN', ac: '5A-LAR', num: 'LN-708', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار دبي الدولي (DXB)', eco: 680.00, biz: 1380.00, daysOffset: 2, time: '08:30', dur: 5 },
        { prov: '8U', ac: '5A-ONR', num: '8U-710', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار دبي الدولي (DXB)', eco: 750.00, biz: 1500.00, daysOffset: 5, time: '07:00', dur: 5 },

        // عودة دبي <-> طرابلس
        { prov: '8U', ac: '5A-ONR', num: '8U-709', from: 'مطار دبي الدولي (DXB)', to: 'مطار معيتيقة الدولي - طرابلس (MJI)', eco: 720.00, biz: 1450.00, daysOffset: 5, time: '15:00', dur: 5 },
        { prov: 'LN', ac: '5A-LAR', num: 'LN-709', from: 'مطار دبي الدولي (DXB)', to: 'مطار معيتيقة الدولي - طرابلس (MJI)', eco: 680.00, biz: 1380.00, daysOffset: 8, time: '16:30', dur: 5 },

        // 5. طرابلس (MJI) <-> بنغازي بنينا (BEN) - رحلات داخلية مكثفة
        { prov: '8U', ac: '5A-ONA', num: '8U-010', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار بنينا الدولي - بنغازي (BEN)', eco: 180.00, biz: 380.00, daysOffset: -1, time: '07:30', dur: 1 },
        { prov: 'NB', ac: '5A-BRA', num: 'NB-012', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار بنينا الدولي - بنغازي (BEN)', eco: 160.00, biz: 350.00, daysOffset: 0, time: '09:00', dur: 1 }, // الأرخص
        { prov: 'LN', ac: '5A-LAA', num: 'LN-014', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار بنينا الدولي - بنغازي (BEN)', eco: 180.00, biz: 380.00, daysOffset: 0, time: '14:00', dur: 1 },
        { prov: 'UZ', ac: '5A-BQA', num: 'UZ-016', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار بنينا الدولي - بنغازي (BEN)', eco: 190.00, biz: 400.00, daysOffset: 1, time: '10:30', dur: 1 },
        { prov: 'NB', ac: '5A-BRB', num: 'NB-018', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار بنينا الدولي - بنغازي (BEN)', eco: 175.00, biz: 360.00, daysOffset: 2, time: '16:00', dur: 1 },
        { prov: '8U', ac: '5A-ONB', num: '8U-020', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار بنينا الدولي - بنغازي (BEN)', eco: 180.00, biz: 380.00, daysOffset: 3, time: '08:00', dur: 1 },

        // عودة بنغازي <-> طرابلس
        { prov: 'NB', ac: '5A-BRA', num: 'NB-013', from: 'مطار بنينا الدولي - بنغازي (BEN)', to: 'مطار معيتيقة الدولي - طرابلس (MJI)', eco: 160.00, biz: 350.00, daysOffset: 1, time: '12:00', dur: 1 },
        { prov: 'LN', ac: '5A-LAA', num: 'LN-015', from: 'مطار بنينا الدولي - بنغازي (BEN)', to: 'مطار معيتيقة الدولي - طرابلس (MJI)', eco: 180.00, biz: 380.00, daysOffset: 2, time: '17:00', dur: 1 },
        { prov: '8U', ac: '5A-ONB', num: '8U-021', from: 'مطار بنينا الدولي - بنغازي (BEN)', to: 'مطار معيتيقة الدولي - طرابلس (MJI)', eco: 180.00, biz: 380.00, daysOffset: 4, time: '11:00', dur: 1 },

        // 6. بنغازي (BEN) <-> القاهرة (CAI)
        { prov: 'NB', ac: '5A-BRB', num: 'NB-210', from: 'مطار بنينا الدولي - بنغازي (BEN)', to: 'مطار القاهرة الدولي (CAI)', eco: 380.00, biz: 780.00, daysOffset: 0, time: '10:00', dur: 2 },
        { prov: 'LN', ac: '5A-LAA', num: 'LN-212', from: 'مطار بنينا الدولي - بنغازي (BEN)', to: 'مطار القاهرة الدولي (CAI)', eco: 360.00, biz: 740.00, daysOffset: 1, time: '11:30', dur: 2 },
        { prov: '8U', ac: '5A-ONB', num: '8U-214', from: 'مطار بنينا الدولي - بنغازي (BEN)', to: 'مطار القاهرة الدولي (CAI)', eco: 390.00, biz: 800.00, daysOffset: 3, time: '15:00', dur: 2 },

        // 7. بنغازي (BEN) <-> إسطنبول (IST)
        { prov: 'NB', ac: '5A-BRC', num: 'NB-510', from: 'مطار بنينا الدولي - بنغازي (BEN)', to: 'مطار إسطنبول الدولي (IST)', eco: 620.00, biz: 1280.00, daysOffset: 1, time: '09:00', dur: 3 },
        { prov: 'LN', ac: '5A-LAR', num: 'LN-512', from: 'مطار بنينا الدولي - بنغازي (BEN)', to: 'مطار إسطنبول الدولي (IST)', eco: 590.00, biz: 1220.00, daysOffset: 3, time: '13:00', dur: 3 },

        // 8. مصراتة (MRA) <-> إسطنبول (IST)
        { prov: '5S', ac: '5A-GLA', num: '5S-520', from: 'مطار مصراتة الدولي (MRA)', to: 'مطار إسطنبول الدولي (IST)', eco: 610.00, biz: 1250.00, daysOffset: 0, time: '11:00', dur: 4 },
        { prov: '8U', ac: '5A-ONE', num: '8U-522', from: 'مطار مصراتة الدولي (MRA)', to: 'مطار إسطنبول الدولي (IST)', eco: 640.00, biz: 1300.00, daysOffset: 2, time: '14:30', dur: 4 },

        // 9. طرابلس (MJI) <-> جدة (JED) - رحلات العمرة والزيارة
        { prov: '8U', ac: '5A-ONR', num: '8U-802', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار الملك عبد العزيز الدولي - جدة (JED)', eco: 850.00, biz: 1750.00, daysOffset: 1, time: '06:00', dur: 4 },
        { prov: 'LN', ac: '5A-LAR', num: 'LN-804', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار الملك عبد العزيز الدولي - جدة (JED)', eco: 820.00, biz: 1690.00, daysOffset: 3, time: '08:00', dur: 4 },

        // 10. طرابلس (MJI) <-> سبها (SEB) - الجنوب الليبي
        { prov: 'LN', ac: '5A-CRJ', num: 'LN-030', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار سبها الدولي (SEB)', eco: 150.00, biz: 320.00, daysOffset: 0, time: '08:00', dur: 1 },
        { prov: '8U', ac: '5A-ONA', num: '8U-032', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار سبها الدولي (SEB)', eco: 140.00, biz: 300.00, daysOffset: 2, time: '09:30', dur: 1 },

        // 11. طرابلس (MJI) <-> الإسكندرية برج العرب (HBE)
        { prov: '8U', ac: '5A-ONA', num: '8U-250', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار برج العرب - الإسكندرية (HBE)', eco: 380.00, biz: 760.00, daysOffset: 1, time: '11:00', dur: 2 },
        { prov: 'NB', ac: '5A-BRA', num: 'NB-252', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار برج العرب - الإسكندرية (HBE)', eco: 360.00, biz: 720.00, daysOffset: 3, time: '14:00', dur: 2 },

        // 12. طرابلس (MJI) <-> عمان الأردن (AMM)
        { prov: '8U', ac: '5A-ONE', num: '8U-602', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار عمان الملكة علياء الدولي (AMM)', eco: 590.00, biz: 1180.00, daysOffset: 2, time: '10:00', dur: 3 },
        { prov: 'LN', ac: '5A-LAA', num: 'LN-604', from: 'مطار معيتيقة الدولي - طرابلس (MJI)', to: 'مطار عمان الملكة علياء الدولي (AMM)', eco: 570.00, biz: 1140.00, daysOffset: 5, time: '11:30', dur: 3 }
    ];

    const insertedFlights = [];

    for (const t of flightTemplates) {
        const providerId = p[t.prov];
        const aircraftId = ac[t.ac];

        // احتساب الشفافية السعرية التامة (Anti-Drip Pricing breakdown)
        const base = parseFloat((t.eco * 0.70).toFixed(2));
        const tax = parseFloat((t.eco * 0.15).toFixed(2));
        const baggage = parseFloat((t.eco * 0.10).toFixed(2));
        const service = parseFloat((t.eco * 0.05).toFixed(2));

        const res = await db.query(`
            INSERT INTO flights (
                provider_id, aircraft_id, flight_number, trip_type,
                origin_airport, destination_airport, departure_time, arrival_time,
                economy_price, business_price, base_fare, taxes, baggage_fee, service_fee,
                economy_available_seats, business_available_seats, baggage_allowance, status
            ) VALUES (
                $1, $2, $3, 'one_way', $4, $5,
                (CURRENT_DATE + INTERVAL '${t.daysOffset} days' + TIME '${t.time}'),
                (CURRENT_DATE + INTERVAL '${t.daysOffset} days' + TIME '${t.time}' + INTERVAL '${t.dur} hours'),
                $6, $7, $8, $9, $10, $11, 120, 16, '30 كجم مسجل + 7 كجم حقيبة يد', 'active'
            ) RETURNING id, flight_number, economy_price, base_fare, taxes, baggage_fee, service_fee, departure_time;
        `, [providerId, aircraftId, t.num, t.from, t.to, t.eco, t.biz, base, tax, baggage, service]);

        insertedFlights.push(res.rows[0]);
    }

    // ==========================================
    // 6. الحجوزات والتذاكر الواقعية (25+ حجز تذكرة)
    // تشمل: مؤكدة، ملغاة، ونزاعات لحالات واقعية
    // ==========================================
    console.log('🎫 جاري توليد أكثر من 25 حجز تذكرة حقيقية وكشوفات ركاب ونزاعات...');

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
        const seats = (i % 3) + 1; // 1 إلى 3 مقاعد
        const unitPrice = parseFloat(flight.economy_price);
        const totalPrice = (unitPrice * seats).toFixed(2);

        // إنشاء الحجز
        const bRes = await db.query(`
            INSERT INTO bookings (
                booking_reference, flight_id, client_id, trip_type, ticket_class,
                seats_count, unit_price, total_price, status, booking_date
            ) VALUES ($1, $2, $3, 'one_way', 'economy', $4, $5, $6, $7, NOW() - INTERVAL '${i * 8} hours')
            RETURNING id;
        `, [pnr, flight.id, client.id, seats, unitPrice, totalPrice, status]);

        const bookingId = bRes.rows[0].id;

        // خصم المقاعد إن كان مؤكداً
        if (status === 'confirmed') {
            await db.query(`
                UPDATE flights SET economy_available_seats = economy_available_seats - $1 WHERE id = $2
            `, [seats, flight.id]);
        }

        // إنشاء سجلات الركاب والمقاعد
        for (let s = 0; s < seats; s++) {
            const seatNum = `E${Math.floor(1 + Math.random() * 25)}${String.fromCharCode(65 + s)}`;
            const pName = s === 0 ? client.name : `${client.name} (مرافق ${s + 1})`;
            const pPass = s === 0 ? `LBA${Math.floor(1000000 + Math.random() * 9000000)}` : `LBA${Math.floor(1000000 + Math.random() * 9000000)}`;

            await db.query(`
                INSERT INTO passengers (booking_id, flight_id, seat_number, ticket_class, full_name, passport_number, phone)
                VALUES ($1, $2, $3, 'economy', $4, $5, '0912345678')
            `, [bookingId, flight.id, seatNum, pName, pPass]);
        }

        // إضافة سجل نزاع إن كانت حالة الحجز disputed أو resolved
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

    console.log('✅ تم الانتهاء بنجاح من ملء قاعدة البيانات بأكثر من:');
    console.log('   - 6 شركات طيران معتمدة ومسجلة');
    console.log('   - 16 طائرة نفاثة متنوعة السعة');
    console.log('   - 19 مستخدماً (مدير، 6 مسؤولي شركات، 12 مسافراً)');
    console.log(`   - ${insertedFlights.length} رحلة جوية مجدولة مع الشفافية السعرية التامة`);
    console.log(`   - ${pnrList.length} حجز تذكرة مع كشوفات الركاب وإدارة النزاعات`);
}

// تنفيذ البذر مباشرة عند استدعاء السكريبت
if (require.main === module) {
    seedBulkData()
        .then(() => {
            console.log('✨ جاهز تماماً!');
            process.exit(0);
        })
        .catch(err => {
            console.error('❌ خطأ أثناء ملء البيانات:', err);
            process.exit(1);
        });
}

module.exports = seedBulkData;
