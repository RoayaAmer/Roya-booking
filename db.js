// db.js
// إعداد الاتصال بقاعدة بيانات PostgreSQL وتهيئة الجداول والمخطط

const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const pool = new Pool({
    connectionString: process.env.DATABASE_URL || 'postgres://postgres:Rudwan2003@127.0.0.1:5432/travel_booking_db',
});

pool.on('connect', () => {
    console.log('Connected to the database');
});

pool.on('error', (err) => {
    console.error('Unexpected database error on idle client', err);
    process.exit(-1);
});

async function initDb() {
    const client = await pool.connect();
    try {
        console.log(' جاري التحقق من بنية وتحديث جداول قاعدة البيانات...');

        await client.query(`
            CREATE TABLE IF NOT EXISTS providers (
                id SERIAL PRIMARY KEY,
                company_name VARCHAR(150) NOT NULL,
                iata_code VARCHAR(10) NOT NULL,
                license_number VARCHAR(100) UNIQUE NOT NULL,
                city VARCHAR(100) NOT NULL,
                address VARCHAR(200),
                phone VARCHAR(50) NOT NULL,
                email VARCHAR(150) UNIQUE NOT NULL,
                status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS users (
                id SERIAL PRIMARY KEY,
                provider_id INT REFERENCES providers(id) ON DELETE SET NULL,
                name VARCHAR(100) NOT NULL,
                email VARCHAR(150) UNIQUE NOT NULL,
                password VARCHAR(255) NOT NULL,
                phone VARCHAR(50),
                passport_number VARCHAR(50),
                role VARCHAR(20) NOT NULL CHECK (role IN ('client', 'provider', 'admin')),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS aircrafts (
                id SERIAL PRIMARY KEY,
                provider_id INT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
                registration_code VARCHAR(50) NOT NULL,
                model_name VARCHAR(100) NOT NULL,
                economy_seats INT NOT NULL DEFAULT 120,
                business_seats INT NOT NULL DEFAULT 16,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS flights (
                id SERIAL PRIMARY KEY,
                provider_id INT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
                aircraft_id INT REFERENCES aircrafts(id) ON DELETE SET NULL,
                flight_number VARCHAR(50) UNIQUE NOT NULL,
                trip_type VARCHAR(20) DEFAULT 'one_way' CHECK (trip_type IN ('one_way', 'round_trip')),
                origin_airport VARCHAR(150) NOT NULL,
                destination_airport VARCHAR(150) NOT NULL,
                departure_time TIMESTAMP NOT NULL,
                arrival_time TIMESTAMP NOT NULL,
                return_departure_time TIMESTAMP,
                return_arrival_time TIMESTAMP,
                economy_price DECIMAL(10, 2) NOT NULL,
                business_price DECIMAL(10, 2) NOT NULL,
                base_fare DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                taxes DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                baggage_fee DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                service_fee DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                economy_available_seats INT NOT NULL,
                business_available_seats INT NOT NULL,
                baggage_allowance VARCHAR(50) DEFAULT '20 كجم + 7 كجم حقيبة يد',
                status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'blocked', 'delayed', 'departed')),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS bookings (
                id SERIAL PRIMARY KEY,
                booking_reference VARCHAR(50) UNIQUE NOT NULL,
                flight_id INT NOT NULL REFERENCES flights(id) ON DELETE CASCADE,
                return_flight_id INT REFERENCES flights(id) ON DELETE SET NULL,
                client_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                trip_type VARCHAR(20) NOT NULL DEFAULT 'one_way' CHECK (trip_type IN ('one_way', 'round_trip')),
                ticket_class VARCHAR(20) NOT NULL CHECK (ticket_class IN ('economy', 'business')),
                seats_count INT NOT NULL DEFAULT 1,
                unit_price DECIMAL(10, 2) NOT NULL,
                total_price DECIMAL(10, 2) NOT NULL,
                status VARCHAR(20) DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled', 'disputed', 'resolved')),
                booking_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS passengers (
                id SERIAL PRIMARY KEY,
                booking_id INT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
                flight_id INT NOT NULL REFERENCES flights(id) ON DELETE CASCADE,
                seat_number VARCHAR(20) NOT NULL,
                ticket_class VARCHAR(20) NOT NULL CHECK (ticket_class IN ('economy', 'business')),
                full_name VARCHAR(150) NOT NULL,
                passport_number VARCHAR(50) NOT NULL,
                phone VARCHAR(50),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS disputes (
                id SERIAL PRIMARY KEY,
                booking_id INT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
                client_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                reason TEXT NOT NULL,
                admin_notes TEXT,
                status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'rejected')),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        // ترقية المخطط تلقائياً لأعمدة الشفافية السعرية (Anti-Drip Pricing Engine)
        await client.query(`
            ALTER TABLE flights ADD COLUMN IF NOT EXISTS base_fare DECIMAL(10, 2) NOT NULL DEFAULT 0.00;
            ALTER TABLE flights ADD COLUMN IF NOT EXISTS taxes DECIMAL(10, 2) NOT NULL DEFAULT 0.00;
            ALTER TABLE flights ADD COLUMN IF NOT EXISTS baggage_fee DECIMAL(10, 2) NOT NULL DEFAULT 0.00;
            ALTER TABLE flights ADD COLUMN IF NOT EXISTS service_fee DECIMAL(10, 2) NOT NULL DEFAULT 0.00;

            UPDATE flights 
            SET 
              base_fare = ROUND(economy_price * 0.70, 2),
              taxes = ROUND(economy_price * 0.15, 2),
              baggage_fee = ROUND(economy_price * 0.10, 2),
              service_fee = ROUND(economy_price * 0.05, 2)
            WHERE base_fare = 0 OR base_fare IS NULL;
        `);

        // التحقق من وجود بيانات
        const countRes = await client.query('SELECT COUNT(*) FROM providers');
        if (parseInt(countRes.rows[0].count) === 0) {
            console.log(' جاري إضافة شركات الطيران، أسطول الطائرات، والرحلات الجوية الأولية...');
            const defaultPassword = await bcrypt.hash('password123', 10);

            // 1. إضافة شركات الطيران (Airlines)
            const provRes = await client.query(`
                INSERT INTO providers (company_name, iata_code, license_number, city, address, phone, email, status)
                VALUES 
                ('الخطوط الجوية الإفريقية (Afriqiyah Airways)', '8U', 'AOC-LY-001', 'طرابلس', 'طريق الشط - مجمع الخطوط الإفريقية', '0213601234', 'afriqiyah@roya.com', 'active'),
                ('الخطوط الجوية الليبية (Libyan Airlines)', 'LN', 'AOC-LY-002', 'بنغازي', 'شارع جمال عبد الناصر', '0612234567', 'libyan@roya.com', 'active'),
                ('برنيق للطيران (Berniq Airways)', 'NB', 'AOC-LY-003', 'بنغازي', 'مطار بنينا الدولي', '0613344556', 'berniq@roya.com', 'active')
                RETURNING id
            `);
            const afriqiyahId = provRes.rows[0].id;
            const libyanId = provRes.rows[1].id;
            const berniqId = provRes.rows[2].id;

            // 2. إضافة أسطول الطائرات (Aircrafts)
            const a1 = await client.query(`
                INSERT INTO aircrafts (provider_id, registration_code, model_name, economy_seats, business_seats)
                VALUES ($1, '5A-ONA', 'Airbus A320-200 (إيرباص)', 120, 16) RETURNING id
            `, [afriqiyahId]);

            const a2 = await client.query(`
                INSERT INTO aircrafts (provider_id, registration_code, model_name, economy_seats, business_seats)
                VALUES ($1, '5A-ONR', 'Airbus A330-200 (عريضة البدن)', 220, 30) RETURNING id
            `, [afriqiyahId]);

            const a3 = await client.query(`
                INSERT INTO aircrafts (provider_id, registration_code, model_name, economy_seats, business_seats)
                VALUES ($1, '5A-LAA', 'Airbus A320-200', 120, 16) RETURNING id
            `, [libyanId]);

            // 3. إضافة المستخدمين
            const clientUser = await client.query(`
                INSERT INTO users (name, email, password, phone, passport_number, role) 
                VALUES ('سارة المنصوري', 'client@roya.com', $1, '0912345678', 'LBA1092834', 'client') RETURNING id
            `, [defaultPassword]);
            const clientId = clientUser.rows[0].id;

            await client.query(`
                INSERT INTO users (provider_id, name, email, password, phone, role) 
                VALUES ($1, 'كابتن طارق الزوي (عمليات الإفريقية)', 'provider@roya.com', $2, '0922334455', 'provider')
            `, [afriqiyahId, defaultPassword]);

            await client.query(`
                INSERT INTO users (name, email, password, phone, role) 
                VALUES ('أحمد الفرجاني (المشرف العام للملاحة)', 'admin@roya.com', $1, '0919988776', 'admin')
            `, [defaultPassword]);

            // 4. إضافة رحلات جوية مجدولة مع تفاصيل التسعير الشفاف (Anti-Drip Pricing Data)
            // رحلات متنوعة لتغذية مصفوفة الأسعار المرنة (Price Matrix) عبر نافذة 7 أيام
            const fTrip = await client.query(`
                INSERT INTO flights (
                    provider_id, aircraft_id, flight_number, trip_type,
                    origin_airport, destination_airport, departure_time, arrival_time,
                    economy_price, business_price, base_fare, taxes, baggage_fee, service_fee,
                    economy_available_seats, business_available_seats, baggage_allowance, status
                ) VALUES (
                    $1, $2, '8U-708', 'one_way',
                    'مطار معيتيقة الدولي - طرابلس (MJI)', 'مطار دبي الدولي (DXB)',
                    NOW() + INTERVAL '2 days 6 hours', NOW() + INTERVAL '2 days 12 hours',
                    680.00, 1300.00, 476.00, 102.00, 68.00, 34.00,
                    120, 16, '30 كجم مسجل + 7 كجم حقيبة يد', 'active'
                ) RETURNING id
            `, [afriqiyahId, a1.rows[0].id]);

            const fReturn = await client.query(`
                INSERT INTO flights (
                    provider_id, aircraft_id, flight_number, trip_type,
                    origin_airport, destination_airport, departure_time, arrival_time,
                    economy_price, business_price, base_fare, taxes, baggage_fee, service_fee,
                    economy_available_seats, business_available_seats, baggage_allowance, status
                ) VALUES (
                    $1, $2, '8U-709', 'one_way',
                    'مطار دبي الدولي (DXB)', 'مطار معيتيقة الدولي - طرابلس (MJI)',
                    NOW() + INTERVAL '7 days 8 hours', NOW() + INTERVAL '7 days 14 hours',
                    680.00, 1300.00, 476.00, 102.00, 68.00, 34.00,
                    120, 16, '30 كجم مسجل + 7 كجم حقيبة يد', 'active'
                ) RETURNING id
            `, [afriqiyahId, a1.rows[0].id]);

            // رحلات القاهرة بتواريخ متقاربة لإثبات نافذة المقارنة المرنة لـ 7 أيام
            await client.query(`
                INSERT INTO flights (
                    provider_id, aircraft_id, flight_number, trip_type,
                    origin_airport, destination_airport, departure_time, arrival_time,
                    economy_price, business_price, base_fare, taxes, baggage_fee, service_fee,
                    economy_available_seats, business_available_seats, baggage_allowance, status
                ) VALUES 
                ($1, $2, '8U-201', 'one_way', 'مطار معيتيقة الدولي - طرابلس (MJI)', 'مطار القاهرة الدولي (CAI)', NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day' + INTERVAL '3 hours', 490.00, 890.00, 343.00, 73.50, 49.00, 24.50, 115, 14, '30 كجم مسجل + 7 كجم حقيبة يد', 'active'),
                ($1, $2, '8U-202', 'one_way', 'مطار معيتيقة الدولي - طرابلس (MJI)', 'مطار القاهرة الدولي (CAI)', NOW() + INTERVAL '4 hours', NOW() + INTERVAL '7 hours', 420.00, 820.00, 294.00, 63.00, 42.00, 21.00, 120, 16, '30 كجم مسجل + 7 كجم حقيبة يد', 'active'),
                ($1, $2, '8U-204', 'one_way', 'مطار معيتيقة الدولي - طرابلس (MJI)', 'مطار القاهرة الدولي (CAI)', NOW() + INTERVAL '1 day 4 hours', NOW() + INTERVAL '1 day 7 hours', 390.00, 790.00, 273.00, 58.50, 39.00, 19.50, 118, 14, '30 كجم مسجل + 7 كجم حقيبة يد', 'active'),
                ($1, $2, '8U-206', 'one_way', 'مطار معيتيقة الدولي - طرابلس (MJI)', 'مطار القاهرة الدولي (CAI)', NOW() + INTERVAL '2 days 4 hours', NOW() + INTERVAL '2 days 7 hours', 350.00, 750.00, 245.00, 52.50, 35.00, 17.50, 120, 16, '30 كجم مسجل + 7 كجم حقيبة يد', 'active'),
                ($1, $2, '8U-208', 'one_way', 'مطار معيتيقة الدولي - طرابلس (MJI)', 'مطار القاهرة الدولي (CAI)', NOW() + INTERVAL '3 days 4 hours', NOW() + INTERVAL '3 days 7 hours', 410.00, 810.00, 287.00, 61.50, 41.00, 20.50, 110, 12, '30 كجم مسجل + 7 كجم حقيبة يد', 'active'),
                ($1, $2, '8U-205', 'one_way', 'مطار القاهرة الدولي (CAI)', 'مطار معيتيقة الدولي - طرابلس (MJI)', NOW() + INTERVAL '5 days 8 hours', NOW() + INTERVAL '5 days 11 hours', 450.00, 850.00, 315.00, 67.50, 45.00, 22.50, 120, 16, '30 كجم مسجل + 7 كجم حقيبة يد', 'active')
            `, [afriqiyahId, a1.rows[0].id]);

            // 5. إضافة حجز أولي
            await client.query(`
                INSERT INTO bookings (
                    booking_reference, flight_id, return_flight_id, client_id, trip_type, ticket_class, seats_count, unit_price, total_price, status
                ) VALUES (
                    'PNR-99881', $1, $2, $3, 'round_trip', 'economy', 1, 1360.00, 1360.00, 'confirmed'
                )
            `, [fTrip.rows[0].id, fReturn.rows[0].id, clientId]);
        }

        // تشغيل ترحيل المطارات وقواعد التأشيرات وتحديث البيانات
        try {
            const runVisaMigration = require('./db/seed-visa-map-demo');
            await runVisaMigration();
        } catch (migErr) {
            console.warn('تنبيه أثناء تشغيل ترحيل التأشيرات:', migErr.message);
        }

        console.log(' تم تحديث وتجهيز بنية قاعدة البيانات بنجاح.');
    } catch (err) {
        console.error(' خطأ في تهيئة قاعدة البيانات:', err);
    } finally {
        client.release();
    }
}

module.exports = {
    query: (text, params) => pool.query(text, params),
    initDb,
    pool,
};
