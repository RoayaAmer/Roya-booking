const express = require('express');
const path = require('path');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const db = require('./db');
require('dotenv').config();

const app = express();

// إعداد محرك القوالب EJS
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// الملفات الثابتة ومعالجة بيانات النماذج
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// إعداد الجلسات المشفرة
app.use(session({
    secret: process.env.SESSION_SECRET || 'roya_booking_secret_session_2026',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 1000 * 60 * 60 * 24 } // 24 ساعة
}));

// الوسيط العام لنقل بيانات المستخدم والرسائل التنبيهية للقوالب
app.use((req, res, next) => {
    res.locals.currentUser = req.session.user || null;
    res.locals.errorMsg = req.session.errorMsg || null;
    res.locals.successMsg = req.session.successMsg || null;
    delete req.session.errorMsg;
    delete req.session.successMsg;
    next();
});

// ==========================================
// وسطاء التحقق من الصلاحيات (RBAC Middleware)
// ==========================================
function requireAuth(req, res, next) {
    if (!req.session.user) {
        req.session.errorMsg = 'يرجى تسجيل الدخول أولاً للمتابعة.';
        return res.redirect('/login');
    }
    next();
}

function requireRole(...allowedRoles) {
    return (req, res, next) => {
        if (!req.session.user) {
            req.session.errorMsg = 'يرجى تسجيل الدخول أولاً للمتابعة.';
            return res.redirect('/login');
        }
        if (!allowedRoles.includes(req.session.user.role)) {
            req.session.errorMsg = 'غير مصرح لك بالوصول إلى هذه الصفحة.';
            return res.redirect('/');
        }
        next();
    };
}

// ==========================================
// 1. مسارات المصادقة الحقيقية (Auth Routes)
// ==========================================

// صفحة تسجيل الدخول
app.get('/login', (req, res) => {
    if (req.session.user) {
        if (req.session.user.role === 'provider') return res.redirect('/provider');
        if (req.session.user.role === 'admin') return res.redirect('/admin');
        return res.redirect('/');
    }
    res.render('auth/login', { title: 'تسجيل الدخول' });
});

// تنفيذ تسجيل الدخول
app.post('/login', async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        req.session.errorMsg = 'يرجى ملء جميع الحقول المطلوبة.';
        return res.redirect('/login');
    }

    try {
        const result = await db.query(`
            SELECT u.*, p.company_name, p.iata_code
            FROM users u
            LEFT JOIN providers p ON u.provider_id = p.id
            WHERE u.email = $1
        `, [email.trim().toLowerCase()]);
        const user = result.rows[0];

        if (!user) {
            req.session.errorMsg = 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
            return res.redirect('/login');
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            req.session.errorMsg = 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
            return res.redirect('/login');
        }

        req.session.user = {
            id: user.id,
            provider_id: user.provider_id,
            name: user.name,
            company_name: user.company_name || null,
            iata_code: user.iata_code || null,
            email: user.email,
            phone: user.phone,
            passport_number: user.passport_number,
            role: user.role
        };

        req.session.successMsg = `أهلاً بك مجدداً، ${user.name}!`;

        if (user.role === 'provider') {
            return res.redirect('/provider');
        } else if (user.role === 'admin') {
            return res.redirect('/admin');
        } else {
            return res.redirect('/');
        }
    } catch (err) {
        console.error('Login error:', err);
        req.session.errorMsg = 'حدث خطأ أثناء معالجة تسجيل الدخول.';
        res.redirect('/login');
    }
});

// صفحة إنشاء الحساب
app.get('/register', (req, res) => {
    if (req.session.user) return res.redirect('/');
    res.render('auth/register', { title: 'إنشاء حساب جديد' });
});

// تنفيذ إنشاء الحساب (مسافر أو شركة طيران)
app.post('/register', async (req, res) => {
    const { 
        name, email, phone, role, password, confirm_password, passport_number,
        company_name, iata_code, license_number, city, address, company_phone
    } = req.body;

    if (!name || !email || !role || !password || !confirm_password) {
        req.session.errorMsg = 'يرجى ملء كافة الحقول الأساسية المطلوبة.';
        return res.redirect('/register');
    }

    if (password !== confirm_password) {
        req.session.errorMsg = 'كلمة المرور وتأكيدها غير متطابقين.';
        return res.redirect('/register');
    }

    if (!['client', 'provider'].includes(role)) {
        req.session.errorMsg = 'نوع الحساب المحدد غير صالح.';
        return res.redirect('/register');
    }

    try {
        const existing = await db.query('SELECT id FROM users WHERE email = $1', [email.trim().toLowerCase()]);
        if (existing.rows.length > 0) {
            req.session.errorMsg = 'البريد الإلكتروني مسجل مسبقاً، يرجى تسجيل الدخول.';
            return res.redirect('/register');
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        let assignedProviderId = null;

        // تسجيل شركة طيران
        if (role === 'provider') {
            if (!company_name || !license_number || !city) {
                req.session.errorMsg = 'يرجى استكمال بيانات شركة الطيران (الاسم، رخصة AOC، المطار الرئيسي).';
                return res.redirect('/register');
            }

            const provRes = await db.query(`
                INSERT INTO providers (company_name, iata_code, license_number, city, address, phone, email, status)
                VALUES ($1, $2, $3, $4, $5, $6, $7, 'active')
                RETURNING id, company_name, iata_code
            `, [
                company_name.trim(),
                iata_code ? iata_code.trim().toUpperCase() : 'AIR',
                license_number.trim(),
                city.trim(),
                address ? address.trim() : null,
                company_phone ? company_phone.trim() : phone.trim(),
                email.trim().toLowerCase()
            ]);

            assignedProviderId = provRes.rows[0].id;

            // إضافة طائرة أولية لأسطول الشركة الجديدة
            await db.query(`
                INSERT INTO aircrafts (provider_id, registration_code, model_name, economy_seats, business_seats)
                VALUES ($1, '5A-AIR', 'Airbus A320-200', 120, 16)
            `, [assignedProviderId]);
        }

        const userRes = await db.query(`
            INSERT INTO users (provider_id, name, email, phone, passport_number, role, password)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING id, provider_id, name, email, phone, passport_number, role
        `, [
            assignedProviderId, 
            name.trim(), 
            email.trim().toLowerCase(), 
            phone ? phone.trim() : null, 
            passport_number ? passport_number.trim().toUpperCase() : null,
            role, 
            hashedPassword
        ]);

        const newUser = userRes.rows[0];
        newUser.company_name = role === 'provider' ? company_name.trim() : null;

        req.session.user = newUser;
        req.session.successMsg = 'تم إنشاء الحساب بنجاح! مرحباً بك في منصة رؤيا للطيران.';

        if (newUser.role === 'provider') {
            res.redirect('/provider');
        } else {
            res.redirect('/');
        }
    } catch (err) {
        console.error('Registration error:', err);
        req.session.errorMsg = 'فشل في إتمام عملية التسجيل. قد تكون رخصة المشغل أو البريد مسجلاً مسبقاً.';
        res.redirect('/register');
    }
});

// تسجيل الخروج
app.post('/logout', (req, res) => {
    req.session.destroy((err) => {
        if (err) console.error('Logout error:', err);
        res.redirect('/');
    });
});

// ==========================================
// 2. مسارات العميل / المسافر (Client Flight Routes)
// ==========================================

// الصفحة الرئيسية: تصفح وبحث رحلات الطيران
app.get('/', async (req, res) => {
    try {
        const { origin, destination, trip_type } = req.query;
        let query = `
            SELECT f.*, p.company_name, p.iata_code, a.model_name, a.registration_code
            FROM flights f 
            JOIN providers p ON f.provider_id = p.id 
            LEFT JOIN aircrafts a ON f.aircraft_id = a.id
            WHERE f.status = 'active'
        `;
        const params = [];

        if (origin && origin.trim() !== '') {
            params.push(`%${origin.trim()}%`);
            query += ` AND f.origin_airport ILIKE $${params.length}`;
        }
        if (destination && destination.trim() !== '') {
            params.push(`%${destination.trim()}%`);
            query += ` AND f.destination_airport ILIKE $${params.length}`;
        }
        if (trip_type && ['one_way', 'round_trip'].includes(trip_type)) {
            params.push(trip_type);
            query += ` AND f.trip_type = $${params.length}`;
        }

        query += ' ORDER BY f.departure_time ASC';

        const result = await db.query(query, params);
        res.render('client/index', { 
            flights: result.rows, 
            search: { origin, destination, trip_type },
            title: 'رحلات الطيران المتاحة'
        });
    } catch (err) {
        console.error('Homepage flights error:', err);
        res.status(500).render('error', { message: 'تعذر الاتصال بقاعدة البيانات أو تحميل رحلات الطيران حالياً.' });
    }
});

// صفحة حجز تذكرة الطيران
app.get('/book/:id', requireRole('client'), async (req, res) => {
    try {
        const result = await db.query(`
            SELECT f.*, p.company_name, p.iata_code, a.model_name, a.registration_code
            FROM flights f 
            JOIN providers p ON f.provider_id = p.id 
            LEFT JOIN aircrafts a ON f.aircraft_id = a.id
            WHERE f.id = $1 AND f.status = 'active'
        `, [req.params.id]);

        const flight = result.rows[0];
        if (!flight) {
            return res.status(404).render('error', { message: 'رحلة الطيران المطلوبة غير موجودة أو تم تعليقها مؤقتاً.' });
        }
        if (flight.economy_available_seats <= 0 && flight.business_available_seats <= 0) {
            return res.render('error', { message: 'عذراً، اكتملت جميع مقاعد هذه الرحلة بالكامل لكافة الدرجات.' });
        }

        res.render('client/book', { flight, title: `حجز تذكرة الرحلة ${flight.flight_number}` });
    } catch (err) {
        console.error('Flight fetch error:', err);
        res.status(500).render('error', { message: 'حدث خطأ أثناء جلب بيانات الرحلة الجوية.' });
    }
});

// تأكيد الحجز وخصم المقاعد بحسب الدرجة (Economy vs Business)
app.post('/book/:id', requireRole('client'), async (req, res) => {
    const flightId = req.params.id;
    const seatsRequested = parseInt(req.body.seats_count) || 1;
    const ticketClass = req.body.ticket_class === 'business' ? 'business' : 'economy';
    const passengerName = req.body.passenger_name || req.session.user.name;
    const passportNumber = (req.body.passport_number || req.session.user.passport_number || '').trim().toUpperCase();
    const passengerPhone = req.body.passenger_phone || req.session.user.phone || '';
    const clientId = req.session.user.id;

    if (seatsRequested < 1 || seatsRequested > 6) {
        return res.render('error', { message: 'عدد التذاكر المطلوب غير صالح (من 1 إلى 6 مقاعد كحد أقصى).' });
    }

    if (!passportNumber) {
        return res.render('error', { message: 'رقم جواز السفر مطلوب لإصدار تذكرة الطيران.' });
    }

    try {
        const flightRes = await db.query(`
            SELECT f.*, p.company_name 
            FROM flights f
            JOIN providers p ON f.provider_id = p.id
            WHERE f.id = $1 FOR UPDATE
        `, [flightId]);
        const flight = flightRes.rows[0];

        if (!flight || flight.status !== 'active') {
            return res.render('error', { message: 'هذه الرحلة الجوية غير متاحة للحجز حالياً.' });
        }

        // فحص توفر المقاعد في الدرجة المحددة
        const availableSeats = ticketClass === 'business' ? flight.business_available_seats : flight.economy_available_seats;
        if (availableSeats < seatsRequested) {
            return res.render('error', { message: `عذراً، المقاعد المتبقية في درجة (${ticketClass === 'business' ? 'رجال الأعمال' : 'السياحية'}) هي (${availableSeats}) فقط.` });
        }

        const unitPrice = ticketClass === 'business' ? parseFloat(flight.business_price) : parseFloat(flight.economy_price);
        const totalPrice = (unitPrice * seatsRequested).toFixed(2);
        const pnrReference = `PNR-${Math.floor(10000 + Math.random() * 90000)}`;

        // خصم المقاعد من الدرجة المحددة
        if (ticketClass === 'business') {
            await db.query('UPDATE flights SET business_available_seats = business_available_seats - $1 WHERE id = $2', [seatsRequested, flightId]);
        } else {
            await db.query('UPDATE flights SET economy_available_seats = economy_available_seats - $1 WHERE id = $2', [seatsRequested, flightId]);
        }

        // 1. إنشاء الحجز في جدول bookings
        const bookingRes = await db.query(`
            INSERT INTO bookings (
                booking_reference, flight_id, client_id, trip_type, ticket_class, seats_count, unit_price, total_price, status
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'confirmed')
            RETURNING id
        `, [pnrReference, flightId, clientId, flight.trip_type, ticketClass, seatsRequested, unitPrice, totalPrice]);

        const bookingId = bookingRes.rows[0].id;

        // 2. إدراج ركاب الطائرة مع ترقيم المقاعد
        const seatPrefix = ticketClass === 'business' ? 'B' : 'E';
        for (let i = 0; i < seatsRequested; i++) {
            const seatNum = `${seatPrefix}${Math.floor(1 + Math.random() * 20)}${String.fromCharCode(65 + (i % 6))}`;
            const pName = i === 0 ? passengerName : `${passengerName} (مرافق ${i + 1})`;
            const pPassport = i === 0 ? passportNumber : `LBA${Math.floor(1000000 + Math.random() * 9000000)}`;

            await db.query(`
                INSERT INTO passengers (booking_id, flight_id, seat_number, ticket_class, full_name, passport_number, phone)
                VALUES ($1, $2, $3, $4, $5, $6, $7)
            `, [bookingId, flightId, seatNum, ticketClass, pName, pPassport, passengerPhone]);
        }

        res.render('client/success', {
            bookingReference: pnrReference,
            flight,
            tripType: flight.trip_type,
            ticketClass,
            seats: seatsRequested,
            passengerName,
            passportNumber,
            totalPrice,
            title: 'تم إصدار التذكرة وتأكيد الحجز'
        });
    } catch (err) {
        console.error('Flight booking submission error:', err);
        res.status(500).render('error', { message: 'حدث خطأ أثناء معالجة حجز تذكرة الطيران.' });
    }
});

// صفحة "تذاكري وحجوزاتي" للمسافر
app.get('/my-bookings', requireRole('client'), async (req, res) => {
    try {
        const result = await db.query(`
            SELECT b.*, f.flight_number, f.origin_airport, f.destination_airport, f.departure_time, p.company_name
            FROM bookings b
            JOIN flights f ON b.flight_id = f.id
            JOIN providers p ON f.provider_id = p.id
            WHERE b.client_id = $1
            ORDER BY b.booking_date DESC
        `, [req.session.user.id]);

        res.render('client/my-bookings', { bookings: result.rows, title: 'تذاكري وحجوزاتي الجوية' });
    } catch (err) {
        console.error('Fetch bookings error:', err);
        res.status(500).render('error', { message: 'خطأ أثناء استرجاع قائمة تذاكر الطيران الخاصة بك.' });
    }
});

// إلغاء تذكرة الطيران واسترجاع المقاعد
app.post('/bookings/cancel/:id', requireRole('client'), async (req, res) => {
    try {
        const bookingRes = await db.query(
            'SELECT * FROM bookings WHERE id = $1 AND client_id = $2',
            [req.params.id, req.session.user.id]
        );
        const booking = bookingRes.rows[0];

        if (!booking) {
            req.session.errorMsg = 'التذكرة غير موجودة أو لا تملك الصلاحية لإلغائها.';
            return res.redirect('/my-bookings');
        }

        if (booking.status === 'cancelled') {
            req.session.errorMsg = 'هذه التذكرة ملغاة بالفعل مسبقاً.';
            return res.redirect('/my-bookings');
        }

        // استرجاع المقاعد للدرجة المناسبة
        if (booking.ticket_class === 'business') {
            await db.query('UPDATE flights SET business_available_seats = business_available_seats + $1 WHERE id = $2', [booking.seats_count, booking.flight_id]);
        } else {
            await db.query('UPDATE flights SET economy_available_seats = economy_available_seats + $1 WHERE id = $2', [booking.seats_count, booking.flight_id]);
        }

        await db.query("UPDATE bookings SET status = 'cancelled' WHERE id = $1", [booking.id]);

        req.session.successMsg = 'تم إلغاء تذكرة الطيران بنجاح واسترجاع المقاعد للرحلة.';
        res.redirect('/my-bookings');
    } catch (err) {
        console.error('Cancel booking error:', err);
        req.session.errorMsg = 'تعذر إلغاء التذكرة حالياً.';
        res.redirect('/my-bookings');
    }
});

// ==========================================
// 3. مسارات شركة الطيران (Airline Provider Routes)
// ==========================================

// لوحة تحكم شركة الطيران
app.get('/provider', requireRole('provider'), async (req, res) => {
    try {
        const providerId = req.session.user.provider_id;

        const provRes = await db.query('SELECT * FROM providers WHERE id = $1', [providerId]);
        const provider = provRes.rows[0] || {};

        const aircraftsRes = await db.query('SELECT * FROM aircrafts WHERE provider_id = $1', [providerId]);

        const flightsRes = await db.query(`
            SELECT f.*, a.model_name, a.registration_code,
                   COALESCE(SUM(CASE WHEN b.status = 'confirmed' THEN b.seats_count ELSE 0 END), 0) AS total_booked,
                   COALESCE(SUM(CASE WHEN b.status = 'confirmed' AND b.ticket_class = 'economy' THEN b.seats_count ELSE 0 END), 0) AS economy_booked,
                   COALESCE(SUM(CASE WHEN b.status = 'confirmed' AND b.ticket_class = 'business' THEN b.seats_count ELSE 0 END), 0) AS business_booked,
                   COALESCE(SUM(CASE WHEN b.status = 'confirmed' THEN b.total_price ELSE 0 END), 0) AS total_sales
            FROM flights f
            LEFT JOIN aircrafts a ON f.aircraft_id = a.id
            LEFT JOIN bookings b ON f.id = b.flight_id
            WHERE f.provider_id = $1
            GROUP BY f.id, a.model_name, a.registration_code
            ORDER BY f.departure_time DESC
        `, [providerId]);

        res.render('provider/dashboard', { 
            provider, 
            aircrafts: aircraftsRes.rows, 
            flights: flightsRes.rows, 
            title: 'لوحة تحكم شركة الطيران' 
        });
    } catch (err) {
        console.error('Provider dashboard error:', err);
        res.status(500).render('error', { message: 'خطأ في جلب بيانات لوحة شركة الطيران.' });
    }
});

// كشف ركاب الرحلة الجوية (Flight Passenger Manifest)
app.get('/provider/flights/:id/passengers', requireRole('provider'), async (req, res) => {
    const flightId = req.params.id;
    const providerId = req.session.user.provider_id;

    try {
        const flightRes = await db.query(`
            SELECT f.*, a.model_name, a.registration_code, p.company_name
            FROM flights f
            JOIN providers p ON f.provider_id = p.id
            LEFT JOIN aircrafts a ON f.aircraft_id = a.id
            WHERE f.id = $1 AND f.provider_id = $2
        `, [flightId, providerId]);

        const flight = flightRes.rows[0];
        if (!flight) {
            req.session.errorMsg = 'الرحلة غير موجودة أو غير تابعة لشركتكم.';
            return res.redirect('/provider');
        }

        const passengersRes = await db.query(`
            SELECT p.*, b.booking_reference, b.status AS booking_status, u.name AS client_name
            FROM passengers p
            JOIN bookings b ON p.booking_id = b.id
            JOIN users u ON b.client_id = u.id
            WHERE p.flight_id = $1
            ORDER BY p.ticket_class DESC, p.seat_number ASC
        `, [flightId]);

        res.render('provider/passengers', {
            flight,
            passengers: passengersRes.rows,
            title: `كشف ركاب الرحلة ${flight.flight_number}`
        });
    } catch (err) {
        console.error('Fetch flight passengers error:', err);
        res.status(500).render('error', { message: 'تعذر جلب كشف ركاب الرحلة الجوية.' });
    }
});

// صفحة جدولة رحلة جوية جديدة
app.get('/provider/add-trip', requireRole('provider'), async (req, res) => {
    try {
        const aircraftsRes = await db.query('SELECT * FROM aircrafts WHERE provider_id = $1', [req.session.user.provider_id]);
        res.render('provider/add-trip', { aircrafts: aircraftsRes.rows, title: 'جدولة رحلة جوية جديدة' });
    } catch (err) {
        res.status(500).render('error', { message: 'تعذر فتح نموذج جدولة الرحلة.' });
    }
});

// حفظ ونشر الرحلة الجوية
app.post('/provider/add-trip', requireRole('provider'), async (req, res) => {
    const { 
        flight_number, trip_type, aircraft_id, 
        origin_airport, destination_airport, departure_time, arrival_time,
        return_departure_time, return_arrival_time,
        economy_price, business_price, economy_seats, business_seats, baggage_allowance
    } = req.body;
    const providerId = req.session.user.provider_id;

    if (!flight_number || !origin_airport || !destination_airport || !departure_time || !arrival_time || !economy_price) {
        req.session.errorMsg = 'يرجى استكمال جميع بيانات الرحلة الأساسية.';
        return res.redirect('/provider/add-trip');
    }

    try {
        const ecoSeats = parseInt(economy_seats) || 120;
        const bizSeats = parseInt(business_seats) || 16;
        const ecoPrice = parseFloat(economy_price);
        const bizPrice = parseFloat(business_price) || (ecoPrice * 1.8);

        await db.query(`
            INSERT INTO flights (
                provider_id, aircraft_id, flight_number, trip_type,
                origin_airport, destination_airport, departure_time, arrival_time,
                return_departure_time, return_arrival_time,
                economy_price, business_price, economy_available_seats, business_available_seats,
                baggage_allowance, status
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'active')
        `, [
            providerId,
            aircraft_id ? parseInt(aircraft_id) : null,
            flight_number.trim().toUpperCase(),
            trip_type || 'one_way',
            origin_airport.trim(),
            destination_airport.trim(),
            departure_time,
            arrival_time,
            trip_type === 'round_trip' ? return_departure_time : null,
            trip_type === 'round_trip' ? return_arrival_time : null,
            ecoPrice,
            bizPrice,
            ecoSeats,
            bizSeats,
            baggage_allowance ? baggage_allowance.trim() : '30 كجم مسجل + 7 كجم حقيبة يد'
        ]);

        req.session.successMsg = `تمت جدولة الرحلة الجوية رقم (${flight_number.trim().toUpperCase()}) بنجاح!`;
        res.redirect('/provider');
    } catch (err) {
        console.error('Add flight error:', err);
        req.session.errorMsg = 'فشل في حفظ الرحلة الجوية. تأكد من عدم تكرار رقم الرحلة.';
        res.redirect('/provider/add-trip');
    }
});

// تعليق / إعادة فتح حجز الرحلة
app.post('/provider/toggle-flight/:id', requireRole('provider'), async (req, res) => {
    try {
        await db.query(`
            UPDATE flights 
            SET status = CASE WHEN status = 'active' THEN 'blocked' ELSE 'active' END
            WHERE id = $1 AND provider_id = $2
        `, [req.params.id, req.session.user.provider_id]);

        req.session.successMsg = 'تم تحديث حالة الرحلة الجوية بنجاح.';
        res.redirect('/provider');
    } catch (err) {
        console.error('Toggle flight error:', err);
        req.session.errorMsg = 'تعذر تحديث حالة الرحلة.';
        res.redirect('/provider');
    }
});

// ==========================================
// 4. مسارات مدير النظام والملاحة الجوية (Admin Routes)
// ==========================================

// لوحة القيادة والمؤشرات العامة
app.get('/admin', requireRole('admin'), async (req, res) => {
    try {
        const statsRes = await db.query(`
            SELECT 
                (SELECT COUNT(*) FROM bookings) AS total_bookings,
                (SELECT COALESCE(SUM(total_price), 0) FROM bookings WHERE status = 'confirmed') AS total_revenue,
                (SELECT COUNT(*) FROM flights) AS total_flights,
                (SELECT COUNT(*) FROM providers) AS total_providers,
                (SELECT COUNT(*) FROM users WHERE role = 'client') AS total_clients
        `);

        const bookingsRes = await db.query(`
            SELECT b.*, c.name AS client_name, c.email AS client_email,
                   f.flight_number, f.origin_airport, f.destination_airport, p.company_name
            FROM bookings b
            JOIN users c ON b.client_id = c.id
            JOIN flights f ON b.flight_id = f.id
            JOIN providers p ON f.provider_id = p.id
            ORDER BY b.booking_date DESC
            LIMIT 15
        `);

        res.render('admin/dashboard', {
            stats: statsRes.rows[0],
            bookings: bookingsRes.rows,
            title: 'لوحة الملاحة والإدارة'
        });
    } catch (err) {
        console.error('Admin dashboard error:', err);
        res.status(500).render('error', { message: 'خطأ في استخراج تقارير الملاحة الجوية.' });
    }
});

// سجل تذاكر الطيران والنزاعات الشامل
app.get('/admin/bookings', requireRole('admin'), async (req, res) => {
    try {
        const { status } = req.query;
        let query = `
            SELECT b.*, c.name AS client_name, c.phone AS client_phone,
                   f.flight_number, f.origin_airport, f.destination_airport, p.company_name
            FROM bookings b
            JOIN users c ON b.client_id = c.id
            JOIN flights f ON b.flight_id = f.id
            JOIN providers p ON f.provider_id = p.id
        `;
        const params = [];

        if (status && ['confirmed', 'cancelled', 'disputed', 'resolved'].includes(status)) {
            params.push(status);
            query += ' WHERE b.status = $1';
        }

        query += ' ORDER BY b.booking_date DESC';

        const result = await db.query(query, params);
        const countRes = await db.query('SELECT COUNT(*) FROM bookings');

        res.render('admin/bookings', {
            bookings: result.rows,
            allCount: countRes.rows[0].count,
            selectedStatus: status || '',
            title: 'سجل تذاكر الطيران وإدارة النزاعات'
        });
    } catch (err) {
        console.error('Admin bookings fetch error:', err);
        res.status(500).render('error', { message: 'خطأ في جلب سجل تذاكر الطيران.' });
    }
});

// تعديل حالة التذكرة
app.post('/admin/bookings/update-status/:id', requireRole('admin'), async (req, res) => {
    const { status } = req.body;
    if (!['confirmed', 'cancelled', 'disputed', 'resolved'].includes(status)) {
        req.session.errorMsg = 'الحالة المحددة غير صالحة.';
        return res.redirect('back');
    }

    try {
        await db.query('UPDATE bookings SET status = $1 WHERE id = $2', [status, req.params.id]);
        req.session.successMsg = `تم تحديث حالة التذكرة إلى (${status}) بنجاح.`;
        res.redirect('/admin/bookings');
    } catch (err) {
        console.error('Update status error:', err);
        req.session.errorMsg = 'تعذر تحديث حالة التذكرة.';
        res.redirect('/admin/bookings');
    }
});

// معالجة 404
app.use((req, res) => {
    res.status(404).render('error', { message: 'عذراً، الصفحة التي تحاول الوصول إليها غير موجودة في منصة الطيران.' });
});

// بدء تشغيل الخادم
const PORT = process.env.PORT || 3000;
app.listen(PORT, async () => {
    console.log(`====================================================`);
    console.log(`✈️ خادم منصة رؤيا لحجز تذاكر الطيران يعمل الآن`);
    console.log(`🌐 الرابط المحلي: http://localhost:${PORT}`);
    console.log(`====================================================`);
    await db.initDb();
});
