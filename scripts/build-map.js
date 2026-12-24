// scripts/build-map.js
// تحميل وتبسيط بيانات Natural Earth 50m عالية الدقة وتوليد خريطة SVG متساوية المستطيلات
// viewBox="0 0 1000 500" مع معرفات ISO-A2 وشبكة خطوط الطول والعرض وإحداثيات أسماء الدول

const https = require('https');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execSync } = require('child_process');

const url50m = 'https://d2ad6b4ur7yvpq.cloudfront.net/naturalearth-3.3.0/ne_50m_admin_0_countries.geojson';
const localRawGeoPath = path.join(__dirname, 'ne_50m_raw.geojson');
const localSimpleGeoPath = path.join(__dirname, 'ne_50m_simple.geojson');

function downloadGeoJson(cb) {
  if (fs.existsSync(localRawGeoPath) && fs.statSync(localRawGeoPath).size > 100000) {
    console.log('Raw 50m GeoJSON already cached at', localRawGeoPath);
    return cb();
  }
  console.log('Downloading Natural Earth 50m high-detail dataset...');
  const file = fs.createWriteStream(localRawGeoPath);
  https.get(url50m, res => {
    if (res.statusCode !== 200) {
      console.error('Failed to download 50m GeoJSON, status:', res.statusCode);
      process.exit(1);
    }
    res.pipe(file);
    file.on('finish', () => {
      file.close();
      console.log('Download complete.');
      cb();
    });
  }).on('error', err => {
    console.error('Download error:', err);
    process.exit(1);
  });
}

function project(lon, lat) {
  const x = ((Number(lon) + 180) / 360) * 1000;
  const y = ((90 - Number(lat)) / 180) * 500;
  return [Math.round(x * 100) / 100, Math.round(y * 100) / 100];
}

function ringToPath(ring) {
  if (!ring || ring.length < 3) return '';
  let d = '';
  let lastX = null;
  let lastY = null;
  let count = 0;
  for (let i = 0; i < ring.length; i++) {
    const pt = project(ring[i][0], ring[i][1]);
    if (pt[0] === lastX && pt[1] === lastY) continue;
    lastX = pt[0];
    lastY = pt[1];
    if (d === '') d += 'M' + pt[0] + ' ' + pt[1];
    else d += 'L' + pt[0] + ' ' + pt[1];
    count++;
  }
  if (count < 3) return '';
  return d + 'Z';
}

function ringBoundsAndArea(ring) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const p1 = project(ring[i][0], ring[i][1]);
    const p2 = project(ring[(i + 1) % ring.length][0], ring[(i + 1) % ring.length][1]);
    if (p1[0] < minX) minX = p1[0];
    if (p1[0] > maxX) maxX = p1[0];
    if (p1[1] < minY) minY = p1[1];
    if (p1[1] > maxY) maxY = p1[1];
    area += (p1[0] * p2[1] - p2[0] * p1[1]);
  }
  area = Math.abs(area) / 2;
  return {
    area,
    cx: Math.round(((minX + maxX) / 2) * 100) / 100,
    cy: Math.round(((minY + maxY) / 2) * 100) / 100
  };
}

function geomToPathAndCenter(geom) {
  let pathStr = '';
  let largestPoly = { area: 0, cx: 500, cy: 250 };
  let totalArea = 0;

  if (geom.type === 'Polygon') {
    for (let i = 0; i < geom.coordinates.length; i++) {
      const ring = geom.coordinates[i];
      pathStr += ringToPath(ring);
      if (i === 0) {
        const stats = ringBoundsAndArea(ring);
        largestPoly = stats;
        totalArea += stats.area;
      }
    }
  } else if (geom.type === 'MultiPolygon') {
    for (const poly of geom.coordinates) {
      for (let i = 0; i < poly.length; i++) {
        const ring = poly[i];
        pathStr += ringToPath(ring);
        if (i === 0) {
          const stats = ringBoundsAndArea(ring);
          totalArea += stats.area;
          if (stats.area > largestPoly.area) {
            largestPoly = stats;
          }
        }
      }
    }
  }
  return {
    d: pathStr,
    cx: largestPoly.cx,
    cy: largestPoly.cy,
    area: Math.round(totalArea * 10) / 10
  };
}

function buildGraticule() {
  const majorLines = [];
  const minorLines = [];

  for (let lon = -165; lon <= 165; lon += 15) {
    const x = (((lon + 180) / 360) * 1000).toFixed(2);
    const cls = lon === 0 ? 'graticule-prime' : 'graticule-major';
    majorLines.push(`<line x1="${x}" y1="0" x2="${x}" y2="500" class="${cls}" vector-effect="non-scaling-stroke" />`);
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    const y = (((90 - lat) / 180) * 500).toFixed(2);
    const cls = lat === 0 ? 'graticule-equator' : 'graticule-major';
    majorLines.push(`<line x1="0" y1="${y}" x2="1000" y2="${y}" class="${cls}" vector-effect="non-scaling-stroke" />`);
  }
  for (let lon = -175; lon <= 175; lon += 5) {
    if (lon % 15 === 0) continue;
    const x = (((lon + 180) / 360) * 1000).toFixed(2);
    minorLines.push(`<line x1="${x}" y1="0" x2="${x}" y2="500" class="graticule-minor" vector-effect="non-scaling-stroke" />`);
  }
  for (let lat = -80; lat <= 80; lat += 5) {
    if (lat % 15 === 0) continue;
    const y = (((90 - lat) / 180) * 500).toFixed(2);
    minorLines.push(`<line x1="0" y1="${y}" x2="1000" y2="${y}" class="graticule-minor" vector-effect="non-scaling-stroke" />`);
  }

  return { major: majorLines.join('\n    '), minor: minorLines.join('\n    ') };
}

downloadGeoJson(() => {
  console.log('Simplifying 50m GeoJSON using mapshaper...');
  try {
    execSync(`npx mapshaper "${localRawGeoPath}" -simplify 12% keep-shapes -o "${localSimpleGeoPath}" format=geojson`, { stdio: 'inherit' });
  } catch (err) {
    console.warn('Mapshaper simplification error, using raw GeoJSON:', err.message);
  }

  const activeGeoPath = fs.existsSync(localSimpleGeoPath) ? localSimpleGeoPath : localRawGeoPath;
  const raw = fs.readFileSync(activeGeoPath, 'utf8');
  const geo = JSON.parse(raw);

  const manualIsoMap = {
    'France': 'FR',
    'Norway': 'NO',
    'Northern Cyprus': 'CY',
    'Somaliland': 'SO',
    'Kosovo': 'XK',
    'Taiwan': 'TW'
  };

  const arabicCountryNames = {
    LY: 'ليبيا', TN: 'تونس', EG: 'مصر', DZ: 'الجزائر', MA: 'المغرب',
    SD: 'السودان', TD: 'تشاد', NE: 'النيجر', SA: 'السعودية', AE: 'الإمارات',
    JO: 'الأردن', QA: 'قطر', KW: 'الكويت', BH: 'البحرين', OM: 'عُمان',
    TR: 'تركيا', GR: 'اليونان', IT: 'إيطاليا', FR: 'فرنسا', DE: 'ألمانيا',
    ES: 'إسبانيا', PT: 'البرتغال', GB: 'بريطانيا', IE: 'أيرلندا', CH: 'سويسرا',
    AT: 'النمسا', NL: 'هولندا', BE: 'بلجيكا', PL: 'بولندا', SE: 'السويد',
    NO: 'النرويج', FI: 'فنلندا', RO: 'رومانيا', BG: 'بلغاريا', UA: 'أوكرانيا',
    RU: 'روسيا', US: 'الولايات المتحدة', CA: 'كندا', MX: 'المكسيك', BR: 'البرازيل',
    AR: 'الأرجنتين', CN: 'الصين', IN: 'الهند', JP: 'اليابان', AU: 'أستراليا',
    MT: 'مالطا', CY: 'قبرص', IQ: 'العراق', SY: 'سوريا', LB: 'لبنان'
  };

  const paths = [];
  const seenIds = new Set();

  for (const feat of geo.features) {
    const p = feat.properties;
    let iso = p.iso_a2;
    if (!iso || iso === '-99') iso = p.wb_a2;
    if (!iso || iso === '-99') iso = manualIsoMap[p.name] || manualIsoMap[p.admin];
    if (!iso || iso === '-99') iso = p.postal;
    if (!iso || iso === '-99') iso = p.sov_a3;
    if (!iso) continue;
    iso = iso.trim().toUpperCase();

    const geomData = geomToPathAndCenter(feat.geometry);
    if (!geomData.d) continue;

    // تجنب تكرار معرف id نفسه للأقاليم التابعة (وضع الأقاليم الإضافية تحت id فريد أو دمجه)
    let elemId = iso;
    if (seenIds.has(iso)) {
      elemId = `${iso}_${seenIds.size}`;
    } else {
      seenIds.add(iso);
    }

    const arName = arabicCountryNames[iso] || '';
    const safeName = (p.name || '').replace(/"/g, '&quot;');
    paths.push(`  <path id="${elemId}" data-iso="${iso}" class="world-country" data-name="${safeName}" data-name-ar="${arName}" data-cx="${geomData.cx}" data-cy="${geomData.cy}" data-area="${geomData.area}" vector-effect="non-scaling-stroke" d="${geomData.d}" />`);
  }

  const grid = buildGraticule();

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 500" width="100%" height="100%" id="worldMapSvg">
  <defs>
    <radialGradient id="oceanGrad" cx="52%" cy="42%" r="65%">
      <stop offset="0%" stop-color="#112240" />
      <stop offset="60%" stop-color="#0b172e" />
      <stop offset="100%" stop-color="#060d1c" />
    </radialGradient>
    <filter id="glowAmber" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="0" stdDeviation="2.5" flood-color="#f59e0b" flood-opacity="0.7"/>
    </filter>
    <filter id="glowGreen" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="0" stdDeviation="2.5" flood-color="#10b981" flood-opacity="0.7"/>
    </filter>
  </defs>
  <rect x="-500" y="-250" width="2000" height="1000" fill="url(#oceanGrad)" class="map-ocean" />
  <g id="graticuleGroup" class="graticule-group">
    ${grid.major}
    <g id="graticuleMinorGroup" class="graticule-minor-group" style="opacity:0">
    ${grid.minor}
    </g>
  </g>
  <g id="countriesGroup" class="countries-group">
${paths.join('\n')}
  </g>
  <g id="countryLabelsGroup" class="country-labels-group"></g>
  <g id="routesGroup" class="routes-group"></g>
  <g id="airportsGroup" class="airports-group"></g>
</svg>`;

  const destDir = path.join(__dirname, '..', 'public', 'assets');
  if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });

  const outPath = path.join(destDir, 'world-map.svg');
  fs.writeFileSync(outPath, svg, 'utf8');

  const stat = fs.statSync(outPath);
  const gz = zlib.gzipSync(svg);
  console.log(`\n========================================`);
  console.log(`SUCCESS: High-detail 50m world-map.svg created!`);
  console.log(`Path: ${outPath}`);
  console.log(`Raw Size: ${(stat.size / 1024).toFixed(1)} KB`);
  console.log(`Gzipped Size: ${(gz.length / 1024).toFixed(1)} KB`);
  console.log(`Countries rendered: ${paths.length}`);
  console.log(`========================================\n`);
});
