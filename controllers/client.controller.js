// controllers/client.controller.js
// التحكم في تصفح وبحث وحجز وإلغاء رحلات الطيران للعملاء مع دعم المقارنة المرنة والشفافية السعرية
// ونظام حماية مخاطر التأشيرات وجواز السفر وخريطة العالم التفاعلية

const ProviderModel = require('../models/provider.model');
const FlightModel = require('../models/flight.model');
const BookingModel = require('../models/booking.model');
const PassengerModel = require('../models/passenger.model');
const AirportModel = require('../models/airport.model');
const NotificationService = require('../services/notification.service');
const { evaluateCompliance } = require('../services/visaGuard');

// دالة مساعدة لتوليد مصفوفة أسعار نافذة الـ 7 أيام (+/- 3 أيام) ومطابقة اليوم الأرخص سعراً
function buildPriceMatrix(targetDateStr, flights) {
  const arabicDays = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const arabicMonths = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

  let centerDate;
  if (targetDateStr && targetDateStr.trim() !== '') {
    const parts = targetDateStr.trim().split('-');
    if (parts.length === 3) {
      centerDate = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
    } else {
      centerDate = new Date(targetDateStr.trim());
    }
  } else if (flights.length > 0) {
    centerDate = new Date(flights[0].departure_time);
  } else {
    centerDate = new Date();
  }

  if (isNaN(centerDate.getTime())) centerDate = new Date();

  const targetYear = centerDate.getFullYear();
  const targetMonth = String(centerDate.getMonth() + 1).padStart(2, '0');
  const targetDay = String(centerDate.getDate()).padStart(2, '0');
  const targetDateOnly = targetDateStr ? targetDateStr.trim() : `${targetYear}-${targetMonth}-${targetDay}`;

  const days = [];
  let minPrice = Infinity;
  let cheapestDate = null;
  let cheapestFormattedDate = null;

  for (let i = -3; i <= 3; i++) {
    const cur = new Date(centerDate);
    cur.setDate(centerDate.getDate() + i);

    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, '0');
    const d = String(cur.getDate()).padStart(2, '0');
    const dateStr = `${y}-${m}-${d}`;

    // فلترة الرحلات التي تقلع في هذا التاريخ
    const matchingFlights = flights.filter(f => {
      const fDate = new Date(f.departure_time);
      const fy = fDate.getFullYear();
      const fm = String(fDate.getMonth() + 1).padStart(2, '0');
      const fd = String(fDate.getDate()).padStart(2, '0');
      return `${fy}-${fm}-${fd}` === dateStr;
    });

    let lowest = null;
    if (matchingFlights.length > 0) {
      lowest = Math.min(...matchingFlights.map(f => parseFloat(f.total_final_price || f.economy_price)));
      if (lowest < minPrice) {
        minPrice = lowest;
        cheapestDate = dateStr;
        cheapestFormattedDate = `${cur.getDate()} ${arabicMonths[cur.getMonth()]}`;
      }
    }

    const todayZero = new Date();
    todayZero.setHours(0, 0, 0, 0);
    const curZero = new Date(cur);
    curZero.setHours(0, 0, 0, 0);
    const isPast = curZero < todayZero;

    days.push({
      date: dateStr,
      dayName: arabicDays[cur.getDay()],
      formattedDate: `${cur.getDate()} ${arabicMonths[cur.getMonth()]}`,
      lowestPrice: lowest !== null ? lowest.toFixed(2) : null,
      flightsCount: matchingFlights.length,
      hasFlights: matchingFlights.length > 0,
      isSearchedDate: dateStr === targetDateOnly,
      isPast,
      isCheapest: false
    });
  }

  // تمييز اليوم الأرخص على الإطلاق في نافذة الـ 7 أيام
  if (minPrice < Infinity) {
    days.forEach(item => {
      if (item.lowestPrice && parseFloat(item.lowestPrice) === minPrice) {
        item.isCheapest = true;
      }
    });
  }

  return {
    days,
    cheapestPrice: minPrice < Infinity ? minPrice.toFixed(2) : null,
    cheapestDate,
    cheapestFormattedDate,
    targetDate: targetDateOnly,
    hasFlights: flights.length > 0
  };
}

const ClientController = {
  // الصفحة الرئيسية: تصفح وبحث رحلات الطيران مع المقارنة المرنة والشفافية السعرية ومخاطر التأشيرات
  async showHomePage(req, res) {
    if (req.session.user) {
      if (req.session.user.role === 'provider') return res.redirect('/provider');
      if (req.session.user.role === 'admin') return res.redirect('/admin');
    }

    try {
      const {
        origin,
        destination,
        trip_type,
        departure_date,
        return_date,
        provider_id,
        passport_country,
        passport_expiry,
        exemptions
      } = req.query;

      // تحديد بيانات جواز السفر (الافتراضي للمسافر المسجل أو LY)
      const userPassportCountry = (passport_country || req.session.user?.passport_country || 'LY').trim().toUpperCase();
      let userPassportExpiry = passport_expiry || '';
      if (!userPassportExpiry && req.session.user?.passport_expiry) {
        userPassportExpiry = new Date(req.session.user.passport_expiry).toISOString().split('T')[0];
      }

      // تجهيز الإعفاءات
      let heldExemptions = [];
      if (exemptions) {
        heldExemptions = Array.isArray(exemptions) ? exemptions : [exemptions];
      }

      const isRoundTrip = trip_type === 'round_trip';
      const [providers, airports] = await Promise.all([
        ProviderModel.getActiveProviders(),
        AirportModel.getAll()
      ]);

      if (isRoundTrip) {
        // رحلات الذهاب ورحلات العودة بنافذة مرنة وتقييم مخاطر التأشيرة
        const [outboundFlights, returnFlights] = await Promise.all([
          FlightModel.searchFlights({
            origin,
            destination,
            date: departure_date,
            provider_id,
            passport_country: userPassportCountry,
            passport_expiry: userPassportExpiry,
            held_exemptions: heldExemptions
          }),
          FlightModel.searchFlights({
            origin: destination,
            destination: origin,
            date: return_date,
            provider_id,
            passport_country: userPassportCountry,
            passport_expiry: userPassportExpiry,
            held_exemptions: heldExemptions
          })
        ]);

        const priceMatrix = buildPriceMatrix(departure_date, outboundFlights);
        const returnPriceMatrix = buildPriceMatrix(return_date, returnFlights);

        return res.render('client/index', {
          isRoundTrip: true,
          outboundFlights,
          returnFlights,
          flights: outboundFlights,
          providers,
          airports,
          priceMatrix,
          returnPriceMatrix,
          search: {
            origin,
            destination,
            trip_type: 'round_trip',
            departure_date,
            return_date,
            provider_id,
            passport_country: userPassportCountry,
            passport_expiry: userPassportExpiry,
            exemptions: heldExemptions
          },
          passport_country: userPassportCountry,
          passport_expiry: userPassportExpiry,
          held_exemptions: heldExemptions,
          title: 'رحلات الذهاب والعودة المتاحة'
        });
      } else {
        // رحلات ذهاب فقط مع مصفوفة الأسعار المرنة لـ 7 أيام
        const flights = await FlightModel.searchFlights({
          origin,
          destination,
          date: departure_date,
          provider_id,
          passport_country: userPassportCountry,
          passport_expiry: userPassportExpiry,
          held_exemptions: heldExemptions
        });

        const priceMatrix = buildPriceMatrix(departure_date, flights);

        return res.render('client/index', {
          isRoundTrip: false,
          flights,
          outboundFlights: flights,
          returnFlights: [],
          providers,
          airports,
          priceMatrix,
          search: {
            origin,
            destination,
            trip_type: trip_type || 'one_way',
            departure_date,
            return_date,
            provider_id,
            passport_country: userPassportCountry,
            passport_expiry: userPassportExpiry,
            exemptions: heldExemptions
          },
          passport_country: userPassportCountry,
          passport_expiry: userPassportExpiry,
          held_exemptions: heldExemptions,
          title: 'رحلات الطيران المتاحة'
        });
      }
    } catch (err) {
      console.error('Homepage flights error:', err);
      res.status(500).render('error', {
        message: 'تعذر الاتصال بقاعدة البيانات أو تحميل رحلات الطيران حالياً.'
      });
    }
  },

  // واجهة برمجية لاستكشاف الميزانية الصادقة على خريطة العالم (GET /api/map/explore)
  async getExploreMapApi(req, res) {
    try {
      const origin = req.query.origin || 'MJI';
      const passport_country = (req.query.passport || req.query.passport_country || req.session.user?.passport_country || 'LY').trim().toUpperCase();
      const passport_expiry = req.query.expiry || req.query.passport_expiry || null;
      let held_exemptions = [];
      if (req.query.exemptions) {
        held_exemptions = Array.isArray(req.query.exemptions)
          ? req.query.exemptions
          : req.query.exemptions.split(',').map(s => s.trim().toUpperCase());
      }

      const routes = await FlightModel.getExploreDestinations({
        origin,
        passport_country,
        passport_expiry,
        held_exemptions
      });

      res.json({
        success: true,
        origin,
        passport_country,
        passport_expiry,
        count: routes.length,
        routes
      });
    } catch (err) {
      console.error('Explore Map API error:', err);
      res.status(500).json({
        success: false,
        error: 'حدث خطأ أثناء تحميل بيانات مسارات الخريطة التفاعلية.'
      });
    }
  },

  // صفحة حجز تذكرة الطيران
  async showBookingPage(req, res) {
    try {
      const outboundId = req.params.id;
      const returnId = req.query.return_flight_id;
      const userPassportCountry = (req.query.passport || req.session.user?.passport_country || 'LY').trim().toUpperCase();
      const userPassportExpiry = req.query.expiry || req.session.user?.passport_expiry || null;

      const flight = await FlightModel.findById(outboundId, userPassportCountry, userPassportExpiry);
      if (!flight) {
        return res.status(404).render('error', {
          message: 'رحلة الطيران المطلوبة غير موجودة أو تم تعليقها مؤقتاً.'
        });
      }

      // منع فتح صفحة الحجز لرحلة أقلعت بالفعل أو مضى موعدها
      if (new Date(flight.departure_time) <= new Date()) {
        return res.render('error', {
          message: 'عذراً، هذه الرحلة الجوية قد أقلعت بالفعل أو تجاوزت موعد الإقلاع المحدد، ولا يمكن حجز مقاعد عليها.'
        });
      }

      if (flight.economy_available_seats <= 0 && flight.business_available_seats <= 0) {
        return res.render('error', {
          message: 'عذراً، اكتملت جميع مقاعد رحلة الذهاب بالكامل لكافة الدرجات.'
        });
      }

      let returnFlight = null;
      if (returnId) {
        returnFlight = await FlightModel.findById(returnId, userPassportCountry, userPassportExpiry);
        if (returnFlight && new Date(returnFlight.departure_time) <= new Date()) {
          return res.render('error', {
            message: 'عذراً، رحلة العودة المختارة قد أقلعت بالفعل أو تجاوزت موعد الإقلاع المحدد.'
          });
        }
      }

      // فحص مخاطر التأشيرة للرحلة
      const outboundCompliance = flight.visa_guard || evaluateCompliance(flight, userPassportCountry, userPassportExpiry);
      const returnCompliance = returnFlight ? (returnFlight.visa_guard || evaluateCompliance(returnFlight, userPassportCountry, userPassportExpiry)) : null;

      const requiresAcknowledgment = outboundCompliance.requiresAcknowledgment ||
        (returnCompliance && returnCompliance.requiresAcknowledgment);

      res.render('client/book', {
        flight,
        returnFlight,
        outboundCompliance,
        returnCompliance,
        requiresAcknowledgment,
        passport_country: userPassportCountry,
        passport_expiry: userPassportExpiry,
        title: returnFlight
          ? `حجز رحلة ذهاب وعودة (${flight.flight_number} / ${returnFlight.flight_number})`
          : `حجز تذكرة الرحلة ${flight.flight_number}`
      });
    } catch (err) {
      console.error('Flight fetch error:', err);
      res.status(500).render('error', {
        message: 'حدث خطأ أثناء جلب بيانات الرحلة الجوية.'
      });
    }
  },

  // تأكيد الحجز وإصدار التذاكر
  async processBooking(req, res) {
    const flightId = req.params.id;
    const returnFlightId = req.body.return_flight_id ? parseInt(req.body.return_flight_id) : null;
    const seatsRequested = parseInt(req.body.seats_count) || 1;
    const ticketClass = req.body.ticket_class === 'business' ? 'business' : 'economy';
    const passengerName = req.body.passenger_name || req.session.user.name;
    const passportNumber = (req.body.passport_number || req.session.user.passport_number || '').trim().toUpperCase();
    const passengerPhone = req.body.passenger_phone || req.session.user.phone || '';
    const clientId = req.session.user.id;
    const userPassportCountry = req.session.user.passport_country || 'LY';
    const userPassportExpiry = req.session.user.passport_expiry || null;
    const visaAck = req.body.visa_acknowledgment;

    if (seatsRequested < 1 || seatsRequested > 6) {
      return res.render('error', {
        message: 'عدد التذاكر المطلوب غير صالح (من 1 إلى 6 مقاعد كحد أقصى).'
      });
    }

    if (!passportNumber) {
      return res.render('error', {
        message: 'رقم جواز السفر مطلوب لإصدار تذكرة الطيران.'
      });
    }

    try {
      const flight = await FlightModel.findById(flightId, userPassportCountry, userPassportExpiry);
      if (!flight) {
        return res.render('error', {
          message: 'رحلة الذهاب غير متاحة للحجز حالياً.'
        });
      }

      // التحقق الصارم من أن موعد الإقلاع في المستقبل ولم يمضِ بعد
      if (new Date(flight.departure_time) <= new Date()) {
        return res.render('error', {
          message: 'لا يمكن حجز التذكرة: الرحلة الجوية قد أقلعت بالفعل أو تجاوزت موعد الإقلاع المحدد.'
        });
      }

      let returnFlight = null;
      if (returnFlightId) {
        returnFlight = await FlightModel.findById(returnFlightId, userPassportCountry, userPassportExpiry);
        if (!returnFlight) {
          return res.render('error', {
            message: 'رحلة العودة غير متاحة للحجز حالياً.'
          });
        }
        if (new Date(returnFlight.departure_time) <= new Date()) {
          return res.render('error', {
            message: 'لا يمكن حجز التذكرة: رحلة العودة المختارة قد أقلعت بالفعل أو تجاوزت موعد الإقلاع المحدد.'
          });
        }
      }

      // التحقق من إقرار مخاطر التأشيرة وجواز السفر (Checkout Acknowledgment Guard)
      const outboundCompliance = flight.visa_guard || evaluateCompliance(flight, userPassportCountry, userPassportExpiry);
      const returnCompliance = returnFlight ? (returnFlight.visa_guard || evaluateCompliance(returnFlight, userPassportCountry, userPassportExpiry)) : null;

      const hasRisk = (outboundCompliance && outboundCompliance.requiresAcknowledgment) ||
        (returnCompliance && returnCompliance.requiresAcknowledgment);

      if (hasRisk && visaAck !== 'acknowledged' && visaAck !== 'on') {
        return res.render('error', {
          message: 'يتطلب حجز هذه الرحلة الإقرار الصريح بمتطلبات تأشيرة العبور وصلاحية جواز السفر قبل إتمام الحجز.'
        });
      }

      // فحص توافر مقاعد الذهاب
      const outboundAvail = ticketClass === 'business'
        ? flight.business_available_seats
        : flight.economy_available_seats;

      if (outboundAvail < seatsRequested) {
        return res.render('error', {
          message: `عذراً، المقاعد المتبقية في رحلة الذهاب (${flight.flight_number}) هي (${outboundAvail}) فقط.`
        });
      }

      // فحص توافر مقاعد العودة إن وجدت
      if (returnFlight) {
        const returnAvail = ticketClass === 'business'
          ? returnFlight.business_available_seats
          : returnFlight.economy_available_seats;

        if (returnAvail < seatsRequested) {
          return res.render('error', {
            message: `عذراً، المقاعد المتبقية في رحلة العودة (${returnFlight.flight_number}) هي (${returnAvail}) فقط.`
          });
        }
      }

      // حساب الأسعار الإجمالية الشفافة
      const outboundUnitPrice = ticketClass === 'business'
        ? parseFloat(flight.business_price)
        : parseFloat(flight.total_final_price || flight.economy_price);

      const returnUnitPrice = returnFlight
        ? (ticketClass === 'business' ? parseFloat(returnFlight.business_price) : parseFloat(returnFlight.total_final_price || returnFlight.economy_price))
        : 0;

      const unitPrice = outboundUnitPrice + returnUnitPrice;
      const totalPrice = (unitPrice * seatsRequested).toFixed(2);
      const pnrReference = `PNR-${Math.floor(10000 + Math.random() * 90000)}`;
      const tripType = returnFlight ? 'round_trip' : 'one_way';

      // خصم المقاعد من رحلة الذهاب ورحلة العودة
      await FlightModel.deductSeats(flightId, seatsRequested, ticketClass);
      if (returnFlight) {
        await FlightModel.deductSeats(returnFlight.id, seatsRequested, ticketClass);
      }

      // إنشاء سجل الحجز
      const newBooking = await BookingModel.create({
        booking_reference: pnrReference,
        flight_id: flightId,
        return_flight_id: returnFlightId,
        client_id: clientId,
        trip_type: tripType,
        ticket_class: ticketClass,
        seats_count: seatsRequested,
        unit_price: unitPrice,
        total_price: totalPrice
      });

      const bookingId = newBooking.id;

      // إصدار تذاكر الركاب مع ترقيم المقاعد
      const seatPrefix = ticketClass === 'business' ? 'B' : 'E';
      for (let i = 0; i < seatsRequested; i++) {
        const seatNumOut = `${seatPrefix}${Math.floor(1 + Math.random() * 20)}${String.fromCharCode(65 + (i % 6))}`;
        const pName = i === 0 ? passengerName : `${passengerName} (مرافق ${i + 1})`;
        const pPassport = i === 0 ? passportNumber : `LBA${Math.floor(1000000 + Math.random() * 9000000)}`;

        // مقعد الذهاب
        await PassengerModel.create({
          booking_id: bookingId,
          flight_id: flightId,
          seat_number: seatNumOut,
          ticket_class: ticketClass,
          full_name: pName,
          passport_number: pPassport,
          phone: passengerPhone
        });

        // مقعد العودة
        if (returnFlight) {
          const seatNumRet = `${seatPrefix}${Math.floor(21 + Math.random() * 20)}${String.fromCharCode(65 + (i % 6))}`;
          await PassengerModel.create({
            booking_id: bookingId,
            flight_id: returnFlight.id,
            seat_number: seatNumRet,
            ticket_class: ticketClass,
            full_name: pName,
            passport_number: pPassport,
            phone: passengerPhone
          });
        }
      }

      // إرسال وتوثيق إشعار التأكيد الفوري عبر البريد والرسائل القصيرة (US-07 / Step 8)
      const notification = await NotificationService.sendBookingConfirmation({
        bookingReference: pnrReference,
        clientName: passengerName,
        clientEmail: req.session.user.email,
        clientPhone: passengerPhone,
        flight,
        returnFlight,
        tripType,
        ticketClass,
        seats: seatsRequested,
        totalPrice
      });

      res.render('client/success', {
        bookingReference: pnrReference,
        flight,
        returnFlight,
        tripType,
        ticketClass,
        seats: seatsRequested,
        passengerName,
        passportNumber,
        passengerPhone,
        totalPrice,
        notification,
        title: 'تم إصدار التذكرة وتأكيد الحجز'
      });
    } catch (err) {
      console.error('Flight booking submission error:', err);
      res.status(500).render('error', {
        message: 'حدث خطأ أثناء معالجة حجز تذكرة الطيران.'
      });
    }
  },

  // صفحة "تذاكري وحجوزاتي"
  async showMyBookings(req, res) {
    try {
      const bookings = await BookingModel.findByClient(req.session.user.id);
      res.render('client/my-bookings', {
        bookings,
        title: 'تذاكري وحجوزاتي الجوية'
      });
    } catch (err) {
      console.error('Fetch bookings error:', err);
      res.status(500).render('error', {
        message: 'خطأ أثناء استرجاع قائمة تذاكر الطيران الخاصة بك.'
      });
    }
  },

  // إلغاء تذكرة الطيران واسترجاع المقاعد
  async cancelBooking(req, res) {
    try {
      const booking = await BookingModel.findByIdAndClient(req.params.id, req.session.user.id);

      if (!booking) {
        req.session.errorMsg = 'التذكرة غير موجودة أو لا تملك الصلاحية لإلغائها.';
        return res.redirect('/my-bookings');
      }

      if (booking.status === 'cancelled') {
        req.session.errorMsg = 'هذه التذكرة ملغاة بالفعل مسبقاً.';
        return res.redirect('/my-bookings');
      }

      // التحقق الصارم من شرط الـ 24 ساعة قبل موعد إقلاع الرحلة (US-05)
      const departureTime = new Date(booking.departure_time);
      const currentTime = new Date();
      const hoursRemaining = (departureTime.getTime() - currentTime.getTime()) / (1000 * 60 * 60);

      if (hoursRemaining < 24) {
        req.session.errorMsg = 'لا يمكن إلغاء التذكرة: تنص سياسة الطيران وشروط الحجز على أن الإلغاء مسموح به فقط قبل 24 ساعة على الأقل من موعد إقلاع الرحلة الجوية.';
        return res.redirect('/my-bookings');
      }

      // استرجاع المقاعد لرحلة الذهاب
      await FlightModel.restoreSeats(booking.flight_id, booking.seats_count, booking.ticket_class);

      // استرجاع المقاعد لرحلة العودة إن وجدت
      if (booking.return_flight_id) {
        await FlightModel.restoreSeats(booking.return_flight_id, booking.seats_count, booking.ticket_class);
      }

      // تحديث حالة الحجز إلى ملغى
      await BookingModel.cancel(booking.id);

      req.session.successMsg = 'تم إلغاء تذكرة الطيران بنجاح واسترجاع كافة المقاعد للرحلة.';
      res.redirect('/my-bookings');
    } catch (err) {
      console.error('Cancel booking error:', err);
      req.session.errorMsg = 'تعذر إلغاء التذكرة حالياً.';
      res.redirect('/my-bookings');
    }
  }
};

module.exports = ClientController;
