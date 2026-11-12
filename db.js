const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const pool = new Pool({
    connectionString: process.env.DATABASE_URL || 'postgres://postgres:Rudwan2003@127.0.0.1:5432/travel_booking_db',
});

// تهيئة قاعدة بيانات الطيران والبيانات الأولية
async function initDb() {
    try {
        const client = await pool.connect();
        console.log('✅ تم الاتصال بقاعدة بيانات رحلات الطيران PostgreSQL بنجاح.');

        // إنشاء الجداول إذا لم تكن موجودة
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

        // التحقق من وجود بيانات
        const countRes = await client.query('SELECT COUNT(*) FROM providers');
        if (parseInt(countRes.rows[0].count) === 0) {
            console.log('🌱 جاري إضافة شركات الطيران، أسطول الطائرات، والرحلات الجوية الأولية...');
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

            // 2. إضافة أسطول الطائرات (Aircrafts)
            const a1 = await client.query(`
                INSERT INTO aircrafts (provider_id, registration_code, model_name, economy_seats, business_seats)
                VALUES ($1, '5A-ONA', 'Airbus A320-200 (إيرباص)', 120, 16) RETURNING id
            `, [afriqiyahId]);

            const a2 = await client.query(`
                INSERT INTO aircrafts (provider_id, registration_code, model_name, economy_seats, business_seats)
                VALUES ($1, '5A-ONR', 'Airbus A330-200 (عريضة البدن)', 220, 30) RETURNING id
            `, [afriqiyahId]);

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

            // 4. إضافة رحلات جوية مجدولة (ذهاب فقط وذهاب وعودة)
            // رحلة 1: ذهاب فقط إلى القاهرة
            const f1 = await client.query(`
                INSERT INTO flights (
                    provider_id, aircraft_id, flight_number, trip_type,
                    origin_airport, destination_airport, departure_time, arrival_time,
                    economy_price, business_price, economy_available_seats, business_available_seats,
                    baggage_allowance, status
                ) VALUES (
                    $1, $2, '8U-204', 'one_way',
                    'مطار معيتيقة الدولي - طرابلس (MJI)', 'مطار القاهرة الدولي (CAI)',
                    NOW() + INTERVAL '1 day 4 hours', NOW() + INTERVAL '1 day 7 hours',
                    450.00, 850.00, 118, 14,
                    '30 كجم مسجل + 7 كجم حقيبة يد', 'active'
                ) RETURNING id
            `, [afriqiyahId, a1.rows[0].id]);

            // رحلة 2: ذهاب وعودة إلى إسطنبول
            await client.query(`
                INSERT INTO flights (
                    provider_id, aircraft_id, flight_number, trip_type,
                    origin_airport, destination_airport, departure_time, arrival_time,
                    return_departure_time, return_arrival_time,
                    economy_price, business_price, economy_available_seats, business_available_seats,
                    baggage_allowance, status
                ) VALUES (
                    $1, $2, '8U-410', 'round_trip',
                    'مطار معيتيقة الدولي - طرابلس (MJI)', 'مطار إسطنبول الدولي (IST)',
                    NOW() + INTERVAL '2 days 6 hours', NOW() + INTERVAL '2 days 10 hours',
                    NOW() + INTERVAL '7 days 12 hours', NOW() + INTERVAL '7 days 16 hours',
                    820.00, 1550.00, 120, 16,
                    '40 كجم مسجل + 7 كجم حقيبة يد', 'active'
                )
            `, [afriqiyahId, a1.rows[0].id]);

            // رحلة 3: رحلة داخلية إلى بنغازي (ذهاب فقط)
            await client.query(`
                INSERT INTO flights (
                    provider_id, aircraft_id, flight_number, trip_type,
                    origin_airport, destination_airport, departure_time, arrival_time,
                    economy_price, business_price, economy_available_seats, business_available_seats,
                    baggage_allowance, status
                ) VALUES (
                    $1, $2, '8U-102', 'one_way',
                    'مطار معيتيقة الدولي - طرابلس (MJI)', 'مطار بنينا الدولي - بنغازي (BEN)',
                    NOW() + INTERVAL '1 day 8 hours', NOW() + INTERVAL '1 day 9 hours 15 minutes',
                    145.00, 290.00, 120, 16,
                    '20 كجم مسجل + 5 كجم حقيبة يد', 'active'
                )
            `, [afriqiyahId, a1.rows[0].id]);

            // رحلة 4: ذهاب وعودة إلى دبي
            await client.query(`
                INSERT INTO flights (
                    provider_id, aircraft_id, flight_number, trip_type,
                    origin_airport, destination_airport, departure_time, arrival_time,
                    return_departure_time, return_arrival_time,
                    economy_price, business_price, economy_available_seats, business_available_seats,
                    baggage_allowance, status
                ) VALUES (
                    $1, $2, '8U-708', 'round_trip',
                    'مطار بنينا الدولي - بنغازي (BEN)', 'مطار دبي الدولي (DXB)',
                    NOW() + INTERVAL '3 days 10 hours', NOW() + INTERVAL '3 days 16 hours',
                    NOW() + INTERVAL '10 days 14 hours', NOW() + INTERVAL '10 days 20 hours',
                    1350.00, 2600.00, 220, 30,
                    '45 كجم مسجل + 10 كجم حقيبة يد', 'active'
                )
            `, [afriqiyahId, a2.rows[0].id]);

            // 5. إضافة حجز أولي في درجة رجال الأعمال (Business Class)
            const bookRes = await client.query(`
                INSERT INTO bookings (
                    booking_reference, flight_id, client_id, trip_type, ticket_class, seats_count, unit_price, total_price, status
                ) VALUES (
                    'PNR-77821', $1, $2, 'one_way', 'business', 2, 850.00, 1700.00, 'confirmed'
                ) RETURNING id
            `, [f1.rows[0].id, clientId]);

            // 6. إضافة ركاب التذكرة في جدول passengers مع أرقام مقاعد الطائرة
            await client.query(`
                INSERT INTO passengers (booking_id, flight_id, seat_number, ticket_class, full_name, passport_number, phone)
                VALUES 
                ($1, $2, '2A', 'business', 'سارة المنصوري', 'LBA1092834', '0912345678'),
                ($1, $2, '2B', 'business', 'مريم المنصوري', 'LBA1092835', '0912345679')
            `, [bookRes.rows[0].id, f1.rows[0].id]);

            console.log('✅ تم إدراج بيانات الطيران والرحلات الأولية بنجاح.');
        }

        client.release();
    } catch (err) {
        console.error('❌ خطأ أثناء تهيئة قاعدة بيانات الطيران:', err.message);
    }
}

module.exports = {
    query: (text, params) => pool.query(text, params),
    initDb,
    pool
};
