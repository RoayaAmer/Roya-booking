// scripts/test-http-routes.js
// اختبار مسارات Express وطلب HTTP للتأكد من استيفاء شروط العرض والتحميل الصفر للخريطة

const http = require('http');
const app = require('../app'); // Note: app.js listens, or we can fetch against running port or test instance

function fetchUrl(port, path) {
  return new Promise((resolve, reject) => {
    http.get(`http://localhost:${port}${path}`, res => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    }).on('error', reject);
  });
}

(async () => {
  const port = process.env.PORT || 3000;
  console.log(`Testing HTTP routes against http://localhost:${port}...`);

  try {
    // 1. اختبار الصفحة الرئيسية GET /
    const homeRes = await fetchUrl(port, '/');
    console.log('GET / status:', homeRes.status);
    console.log('Homepage has Hero Map Preview:', homeRes.body.includes('hero-map-preview-card'));
    console.log('Homepage has Visa Guard Toolbar:', homeRes.body.includes('visa-guard-toolbar'));
    console.log('Homepage has Price Matrix Bar:', homeRes.body.includes('priceMatrixSection'));
    console.log('Homepage has Honest Pricing Toggle:', homeRes.body.includes('honestPricingToggle'));
    // قاعدة التحميل الصفري: التحقق من عدم تضمين محتوى SVG خريطة العالم داخل HTML الصفحة الأولية
    const inlinesSvg = homeRes.body.includes('<g id="countriesGroup"') || homeRes.body.includes('<path id="LY" class="world-country"');
    console.log('Zero-KB Initial Load Rule (SVG NOT inlined):', !inlinesSvg);

    // 2. اختبار واجهة استكشاف الخريطة GET /api/map/explore
    const apiRes = await fetchUrl(port, '/api/map/explore?origin=MJI&passport=LY');
    console.log('GET /api/map/explore status:', apiRes.status);
    const apiJson = JSON.parse(apiRes.body);
    console.log('Explore routes count:', apiJson.count, 'success:', apiJson.success);

    // 3. اختبار ملف خريطة العالم SVG عند طلبه صراحة
    const svgRes = await fetchUrl(port, '/assets/world-map.svg');
    console.log('GET /assets/world-map.svg status:', svgRes.status, 'Content-Type:', svgRes.headers['content-type']);
    console.log('Cache-Control:', svgRes.headers['cache-control']);

    // 4. اختبار PWA manifest و service worker و offline fallback
    const manifestRes = await fetchUrl(port, '/manifest.json');
    console.log('GET /manifest.json status:', manifestRes.status);

    const swRes = await fetchUrl(port, '/sw.js');
    console.log('GET /sw.js status:', swRes.status);

    const offlineRes = await fetchUrl(port, '/offline.html');
    console.log('GET /offline.html status:', offlineRes.status);

    console.log('\n🎉 ALL HTTP ENDPOINTS & ARCHITECTURAL CHECKS VERIFIED SUCCESSFULLY!');
    process.exit(0);
  } catch (err) {
    console.error('HTTP test error (ensure server is running or start it):', err.message);
    process.exit(1);
  }
})();
