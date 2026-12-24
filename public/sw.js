// public/sw.js
// Service Worker لموقع رؤيا للطيران (Roya Flights PWA)
// إدارة الكاش الثابت ومسارات الشبكة أولاً مع دعم العمل بدون إنترنت

const CACHE_NAME = 'roya-flights-v2';
const STATIC_ASSETS = [
  '/',
  '/offline.html',
  '/css/style-rtl.css',
  '/js/main.js',
  '/js/pwa.js',
  '/js/flight-map.js',
  '/assets/favicon.png',
  '/assets/logo.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/assets/fontawesome/css/all.min.css',
  '/assets/fontawesome/webfonts/fa-solid-900.woff2'
];

// تثبيت عامل الخدمة وتخزين الأصول الأساسية
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch((err) => {
        console.warn('SW: Cache addAll partial skip:', err);
      });
    }).then(() => self.skipWaiting())
  );
});

// تفعيل عامل الخدمة وتنظيف الكاش القديم
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// استراتيجية الاسترجاع (Fetch Event)
// 1. Static Assets (CSS, JS, Fonts, Images) -> Cache-First / Stale-While-Revalidate
// 2. Dynamic SSR, HTML, Auth, and /api/* -> Strict Network-First (NEVER serve stale inventory/sessions)
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // الطلبات غير الآمنة أو غير GET نمررها مباشرة للشبكة
  if (req.method !== 'GET') {
    return;
  }

  // 1. طلبات التنقل بين صفحات HTML أو مسارات API والتوثيق
  // Strict Network-First لضمان توافق الجلسات وأحدث توافر للمقاعد
  if (req.mode === 'navigate' || url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) {
    event.respondWith(
      fetch(req)
        .catch(() => {
          if (req.mode === 'navigate') {
            return caches.match('/offline.html');
          }
          return new Response(JSON.stringify({ error: 'offline', message: 'لا يوجد اتصال بالإنترنت' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' }
          });
        })
    );
    return;
  }

  // 2. خريطة العالم SVG: تُخزن في الكاش عند طلبها لأول مرة فقط
  if (url.pathname === '/assets/world-map.svg') {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return res;
        });
      })
    );
    return;
  }

  // 3. باقي الأصول الثابتة (CSS, JS, خطوط, صور)
  event.respondWith(
    caches.match(req).then((cached) => {
      const fetchPromise = fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return res;
      }).catch(() => null);

      return cached || fetchPromise;
    })
  );
});
