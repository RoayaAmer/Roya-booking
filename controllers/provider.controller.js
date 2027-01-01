// controllers/provider.controller.js
// التحكم في عمليات ولوحة تحكم شركات الطيران وإدارة الرحلات والأسطول والركاب

const ProviderModel = require('../models/provider.model');
const AircraftModel = require('../models/aircraft.model');
const FlightModel = require('../models/flight.model');
const PassengerModel = require('../models/passenger.model');
const AirportModel = require('../models/airport.model');

const ProviderController = {
  // 1. لوحة تحكم شركة الطيران (مؤشرات سريعة + ويدجات + أحدث الرحلات)
  async showDashboard(req, res) {
    try {
      const providerId = req.session.user.provider_id;

      const [provider, aircrafts, allFlightsWithStats, latestFlights] = await Promise.all([
        ProviderModel.findById(providerId),
        AircraftModel.getByProvider(providerId),
        FlightModel.getByProviderWithStats(providerId),
        FlightModel.getByProviderWithStats(providerId, {}, 4) // أحدث 4 رحلات فقط للويدجت
      ]);

      // حساب ملخصات المؤشرات
      const totalBooked = allFlightsWithStats.reduce((acc, f) => acc + parseInt(f.total_booked || 0), 0);
      const totalSales = allFlightsWithStats.reduce((acc, f) => acc + parseFloat(f.total_sales || 0), 0);

      res.render('provider/dashboard', {
        provider: provider || {},
        aircrafts,
        totalFlightsCount: allFlightsWithStats.length,
        totalBooked,
        totalSales,
        latestFlights,
        title: 'لوحة تحكم شركة الطيران'
      });
    } catch (err) {
      console.error('Provider dashboard error:', err);
      res.status(500).render('error', {
        message: 'خطأ في جلب بيانات لوحة شركة الطيران.'
      });
    }
  },

  // 2. الصفحة المستقلة لكافة الرحلات الجوية مع الفلترة المتقدمة
  async showFlights(req, res) {
    try {
      const providerId = req.session.user.provider_id;
      const { flight_number, airport, status, trip_type, aircraft_id } = req.query;

      const filters = {
        flight_number: flight_number || '',
        airport: airport || '',
        status: status || 'all',
        trip_type: trip_type || 'all',
        aircraft_id: aircraft_id || 'all'
      };

      const [flights, aircrafts] = await Promise.all([
        FlightModel.getByProviderWithStats(providerId, filters),
        AircraftModel.getByProvider(providerId)
      ]);

      res.render('provider/flights', {
        flights,
        aircrafts,
        filters,
        title: 'إدارة وجدول الرحلات الجوية'
      });
    } catch (err) {
      console.error('Provider flights fetch error:', err);
      res.status(500).render('error', {
        message: 'تعذر جلب جدول الرحلات الجوية.'
      });
    }
  },

  // 3. الصفحة المستقلة لإدارة أسطول الطائرات
  async showAircrafts(req, res) {
    try {
      const providerId = req.session.user.provider_id;
      const aircrafts = await AircraftModel.getByProvider(providerId);

      res.render('provider/aircrafts', {
        aircrafts,
        title: 'إدارة أسطول الطائرات'
      });
    } catch (err) {
      console.error('Provider aircrafts fetch error:', err);
      res.status(500).render('error', {
        message: 'تعذر جلب أسطول الطائرات.'
      });
    }
  },

  // إضافة طائرة جديدة لأسطول الشركة
  async addAircraft(req, res) {
    const { registration_code, model_name, economy_seats, business_seats } = req.body;
    const providerId = req.session.user.provider_id;

    if (!registration_code || !model_name) {
      req.session.errorMsg = 'يرجى إدخال رمز تسجيل الطائرة وطرازها.';
      return res.redirect('/provider/aircrafts');
    }

    try {
      const exists = await AircraftModel.existsByRegistration(registration_code, providerId);
      if (exists) {
        req.session.errorMsg = `الطائرة ذات رمز التسجيل (${registration_code.trim().toUpperCase()}) مسجلة بالفعل ضمن أسطولكم.`;
        return res.redirect('/provider/aircrafts');
      }

      await AircraftModel.create({
        provider_id: providerId,
        registration_code: registration_code.trim().toUpperCase(),
        model_name: model_name.trim(),
        economy_seats: parseInt(economy_seats) || 120,
        business_seats: parseInt(business_seats) || 0
      });

      req.session.successMsg = `تمت إضافة الطائرة (${registration_code.trim().toUpperCase()}) بنجاح إلى أسطول شركتكم.`;
      res.redirect('/provider/aircrafts');
    } catch (err) {
      console.error('Add aircraft error:', err);
      req.session.errorMsg = 'تعذر إضافة الطائرة إلى الأسطول.';
      res.redirect('/provider/aircrafts');
    }
  },

  // حذف طائرة من الأسطول (إن لم تكن مرتبطة برحلات مجدولة)
  async deleteAircraft(req, res) {
    try {
      await AircraftModel.delete(req.params.id, req.session.user.provider_id);
      req.session.successMsg = 'تم حذف الطائرة من أسطول شركتكم بنجاح.';
      res.redirect('/provider/aircrafts');
    } catch (err) {
      console.error('Delete aircraft error:', err);
      req.session.errorMsg = err.message || 'تعذر حذف الطائرة من الأسطول.';
      res.redirect('/provider/aircrafts');
    }
  },

  // كشف ركاب الرحلة الجوية (Flight Passenger Manifest)
  async showFlightPassengers(req, res) {
    const flightId = req.params.id;
    const providerId = req.session.user.provider_id;

    try {
      const flight = await FlightModel.findByProviderAndId(flightId, providerId);

      if (!flight) {
        req.session.errorMsg = 'الرحلة غير موجودة أو غير تابعة لشركتكم.';
        return res.redirect('/provider/flights');
      }

      const passengers = await PassengerModel.getByFlight(flightId);

      res.render('provider/passengers', {
        flight,
        passengers,
        title: `كشف ركاب الرحلة ${flight.flight_number}`
      });
    } catch (err) {
      console.error('Fetch flight passengers error:', err);
      res.status(500).render('error', {
        message: 'تعذر جلب كشف ركاب الرحلة الجوية.'
      });
    }
  },

  // صفحة نموذج جدولة رحلة جوية جديدة
  async showAddFlightPage(req, res) {
    try {
      const [aircrafts, airports] = await Promise.all([
        AircraftModel.getByProvider(req.session.user.provider_id),
        AirportModel.getAll()
      ]);
      res.render('provider/add-trip', {
        aircrafts,
        airports,
        title: 'جدولة رحلة جوية جديدة'
      });
    } catch (err) {
      res.status(500).render('error', {
        message: 'تعذر فتح نموذج جدولة الرحلة.'
      });
    }
  },

  // حفظ وجدولة الرحلة الجوية (ذهاب فقط أو ذهاب وعودة كمسارين مستقلين مع دعم الترانزيت)
  async addFlight(req, res) {
    const {
      flight_number,
      trip_type,
      aircraft_id,
      origin_iata,
      destination_iata,
      origin_airport,
      destination_airport,
      transit_iata,
      layover_hours,
      is_self_transfer,
      departure_time,
      arrival_time,
      return_flight_number,
      return_departure_time,
      return_arrival_time,
      economy_price,
      business_price,
      economy_seats,
      business_seats,
      baggage_allowance
    } = req.body;
    const providerId = req.session.user.provider_id;

    if (
      !flight_number ||
      (!origin_iata && !origin_airport) ||
      (!destination_iata && !destination_airport) ||
      !departure_time ||
      !arrival_time ||
      !economy_price
    ) {
      req.session.errorMsg = 'يرجى استكمال جميع بيانات الرحلة الأساسية.';
      return res.redirect('/provider/add-trip');
    }

    try {
      const [origRow, destRow] = await Promise.all([
        origin_iata ? AirportModel.findByCode(origin_iata) : null,
        destination_iata ? AirportModel.findByCode(destination_iata) : null
      ]);

      const cleanOrigIata = origRow ? origRow.iata_code : (origin_iata ? origin_iata.trim().toUpperCase() : null);
      const cleanDestIata = destRow ? destRow.iata_code : (destination_iata ? destination_iata.trim().toUpperCase() : null);
      const cleanTransitIata = transit_iata && transit_iata.trim() !== '' ? transit_iata.trim().toUpperCase() : null;

      if (cleanOrigIata && cleanDestIata && cleanOrigIata === cleanDestIata) {
        req.session.errorMsg = 'لا يمكن أن يكون مطار الإقلاع ومطار الوصول متطابقين.';
        return res.redirect('/provider/add-trip');
      }

      if (cleanTransitIata && (cleanTransitIata === cleanOrigIata || cleanTransitIata === cleanDestIata)) {
        req.session.errorMsg = 'لا يمكن أن تكون محطة الترانزيت نفس مطار الإقلاع أو الوصول.';
        return res.redirect('/provider/add-trip');
      }

      const resolvedOriginName = origRow
        ? `${origRow.airport_name} - ${origRow.city_name} (${origRow.iata_code})`
        : origin_airport.trim();
      const resolvedDestName = destRow
        ? `${destRow.airport_name} - ${destRow.city_name} (${destRow.iata_code})`
        : destination_airport.trim();

      const ecoSeats = parseInt(economy_seats) || 120;
      const bizSeats = parseInt(business_seats) || 16;
      const ecoPrice = parseFloat(economy_price);
      const bizPrice = parseFloat(business_price) || ecoPrice * 1.8;
      const baggage = baggage_allowance
        ? baggage_allowance.trim()
        : '30 كجم مسجل + 7 كجم حقيبة يد';
      const resolvedLayover = cleanTransitIata ? (parseFloat(layover_hours) || 2.5) : 0;
      const resolvedSelfTransfer = cleanTransitIata ? (is_self_transfer === 'on' || is_self_transfer === 'true') : false;

      // 1. إدراج رحلة الذهاب الأساسية
      await FlightModel.create({
        provider_id: providerId,
        aircraft_id,
        flight_number,
        origin_airport: resolvedOriginName,
        destination_airport: resolvedDestName,
        origin_iata: cleanOrigIata,
        destination_iata: cleanDestIata,
        transit_iata: cleanTransitIata,
        layover_hours: resolvedLayover,
        is_self_transfer: resolvedSelfTransfer,
        departure_time,
        arrival_time,
        economy_price: ecoPrice,
        business_price: bizPrice,
        economy_seats: ecoSeats,
        business_seats: bizSeats,
        baggage_allowance: baggage
      });

      // 2. إذا كانت ذهاب وعودة، ندرج رحلة العودة المقابلة كمسار مستقل معاكس
      if (trip_type === 'round_trip' && return_departure_time && return_arrival_time) {
        const retNum = (return_flight_number && return_flight_number.trim() !== '')
          ? return_flight_number.trim().toUpperCase()
          : `${flight_number.trim().toUpperCase()}-R`;

        await FlightModel.create({
          provider_id: providerId,
          aircraft_id,
          flight_number: retNum,
          origin_airport: resolvedDestName,
          destination_airport: resolvedOriginName,
          origin_iata: cleanDestIata,
          destination_iata: cleanOrigIata,
          transit_iata: cleanTransitIata,
          layover_hours: resolvedLayover,
          is_self_transfer: resolvedSelfTransfer,
          departure_time: return_departure_time,
          arrival_time: return_arrival_time,
          economy_price: ecoPrice,
          business_price: bizPrice,
          economy_seats: ecoSeats,
          business_seats: bizSeats,
          baggage_allowance: baggage
        });
      }

      req.session.successMsg = trip_type === 'round_trip'
        ? 'تمت جدولة رحلتي الذهاب والعودة المستقلتين بنجاح!'
        : `تمت جدولة الرحلة الجوية رقم (${flight_number.trim().toUpperCase()}) بنجاح!`;

      res.redirect('/provider/flights');
    } catch (err) {
      console.error('Add flight error:', err);
      req.session.errorMsg = 'فشل في حفظ الرحلة الجوية. تأكد من عدم تكرار أرقام الرحلات.';
      res.redirect('/provider/add-trip');
    }
  },

  // تعليق أو إعادة فتح حجز رحلة جوية
  async toggleFlightStatus(req, res) {
    try {
      await FlightModel.toggleStatus(req.params.id, req.session.user.provider_id);
      req.session.successMsg = 'تم تحديث حالة الرحلة الجوية بنجاح.';
      const redirectUrl = req.headers.referer || '/provider/flights';
      res.redirect(redirectUrl);
    } catch (err) {
      console.error('Toggle flight error:', err);
      req.session.errorMsg = 'تعذر تحديث حالة الرحلة.';
      res.redirect('/provider/flights');
    }
  }
};

module.exports = ProviderController;
