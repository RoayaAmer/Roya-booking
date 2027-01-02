// public/js/flight-map.js
// خريطة مسارات الطيران العالمية التفاعلية بصيغة SVG حسب الطلب (On-Demand Whole-World SVG Flight Map)
// التحميل الصامت حسب الطلب (Strict Zero-KB Initial Load) + دقة 50m + تكبير وتصغير ديناميكي متكيف مع المقياس (Dynamic Semantic Zoom & Scale-Invariant Vector Rendering)

(function () {
  let cachedWorldSvg = null;
  let activeSvgElement = null;
  let currentViewBox = { x: 0, y: 0, w: 1000, h: 500 };
  let isPanning = false;
  let panStart = { x: 0, y: 0 };
  let panMoved = false;
  let exploreRoutes = [];
  let windowListenersBound = false;
  let countryLabelsBuilt = false;

  // الإسقاط المتساوي المستطيلات (Equirectangular WGS84: 1000x500)
  function project(lat, lon) {
    return {
      x: ((Number(lon) + 180) / 360) * 1000,
      y: ((90 - Number(lat)) / 180) * 500
    };
  }

  // حساب مقياس الوحدات مقابل البيكسل الفعلي للشاشة لضمان ثبات سمك الخطوط والأيقونات عند أي مستوى تكبير
  function getUnitPerPixel() {
    if (!activeSvgElement) return 1;
    const widthPx = Math.max(activeSvgElement.clientWidth || window.innerWidth, 320);
    return currentViewBox.w / widthPx;
  }

  // مطابقة نسبة أبعاد الـ viewBox مع أبعاد حاوية العرض الفعلية لمنع أي فراغات جانبية أو انحراف في المؤشر
  function enforceAspectRatio(box) {
    if (!activeSvgElement) return box;
    const cw = activeSvgElement.clientWidth || window.innerWidth;
    const ch = activeSvgElement.clientHeight || window.innerHeight;
    if (cw <= 0 || ch <= 0) return box;
    const targetAspect = ch / cw;
    const newH = box.w * targetAspect;
    const cy = box.y + box.h / 2;
    return {
      x: box.x,
      y: cy - newH / 2,
      w: box.w,
      h: newH
    };
  }

  // حساب أقواس بيزييه المنحنية مع إزاحة تفريق المسارات المتداخلة + نقطة المنتصف وزاوية الطائرة
  function calculateArcGeometry(p1, p2, fanIndex = 0) {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const dist = Math.hypot(dx, dy) || 1;
    const midX = (p1.x + p2.x) / 2;
    const midY = (p1.y + p2.y) / 2;

    // متجه عمودي على الخط لإزاحة المسارات المتعددة بين نفس نقطتين
    const nx = -dy / dist;
    const ny = dx / dist;
    const baseCurve = Math.min(dist * 0.22, 48);
    const fanShift = fanIndex * 10;

    // توجيه الانحناء نحو الأعلى عموماً مع التفريق للمسارات التنافسية
    const cx = midX + nx * fanShift;
    const cy = Math.max(8, midY - baseCurve + ny * fanShift);

    // نقطة المنتصف الفعلية لمنحنى بيزييه التربيعي عند t = 0.5
    const t = 0.5;
    const mx = (1 - t) * (1 - t) * p1.x + 2 * (1 - t) * t * cx + t * t * p2.x;
    const my = (1 - t) * (1 - t) * p1.y + 2 * (1 - t) * t * cy + t * t * p2.y;

    // زاوية المماس عند t = 0.5 لتوجيه أيقونة الطائرة بدقة
    const tx = 2 * (1 - t) * (cx - p1.x) + 2 * t * (p2.x - cx);
    const ty = 2 * (1 - t) * (cy - p1.y) + 2 * t * (p2.y - cy);
    const angleDeg = Math.atan2(ty, tx) * (180 / Math.PI);

    return {
      d: `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} Q ${cx.toFixed(2)} ${cy.toFixed(2)} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
      mx,
      my,
      angleDeg
    };
  }

  // 1. فتح خريطة العالم والتحميل الكسول الموفر للبيانات
  window.openFlightMap = async function (focusFlight = null) {
    const mapWorkspace = document.getElementById('mapWorkspaceModal');
    const container = document.getElementById('svgMapCanvas');
    if (!mapWorkspace || !container) return;

    mapWorkspace.style.display = 'flex';
    document.body.style.overflow = 'hidden';

    const dataSaverNotice = document.getElementById('mapDataSaverBadge');
    if (dataSaverNotice && navigator.connection && navigator.connection.saveData) {
      dataSaverNotice.style.display = 'inline-block';
    }

    if (!cachedWorldSvg) {
      container.innerHTML = `
        <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; height:100%; color:#94a3b8; gap:12px;">
          <i class="fa-solid fa-circle-notch fa-spin" style="font-size:2.5rem; color:#3b82f6;"></i>
          <span>جاري تحميل خريطة العالم عالية الدقة (~88 KB مضغوط)...</span>
        </div>
      `;

      try {
        const res = await fetch('/assets/world-map.svg');
        if (!res.ok) throw new Error('فشل جلب ملف الخريطة');
        cachedWorldSvg = await res.text();
      } catch (err) {
        console.error('Error loading world map SVG:', err);
        container.innerHTML = `
          <div style="text-align:center; padding:40px; color:#ef4444;">
            <i class="fa-solid fa-triangle-exclamation" style="font-size:2rem; margin-bottom:10px;"></i>
            <p>تعذر تحميل خريطة العالم. يرجى التحقق من اتصالك بالإنترنت والمحاولة مجدداً.</p>
          </div>
        `;
        return;
      }
    }

    container.innerHTML = cachedWorldSvg;
    activeSvgElement = container.querySelector('svg');
    if (!activeSvgElement) return;

    countryLabelsBuilt = false;
    buildCountryLabels();
    bindCountryHoverEvents();
    initMapPanAndZoom(activeSvgElement);

    await loadExploreDestinations();

    if (focusFlight) {
      focusOnSpecificFlight(focusFlight);
    } else {
      setMapPreset('mena');
      renderAllVisibleFlightsOnMap();
    }
  };

  window.closeFlightMap = function () {
    const mapWorkspace = document.getElementById('mapWorkspaceModal');
    if (mapWorkspace) {
      mapWorkspace.style.display = 'none';
    }
    const tooltip = document.getElementById('mapRouteTooltip');
    if (tooltip) tooltip.style.display = 'none';
    const countryBadge = document.getElementById('mapCountryHoverHud');
    if (countryBadge) countryBadge.style.display = 'none';
    document.body.style.overflow = '';
  };

  // بناء طبقة أسماء الدول مع المساحات للتظهير التدريجي حسب مستوى التقريب (LOD)
  function buildCountryLabels() {
    if (!activeSvgElement || countryLabelsBuilt) return;
    const labelsGroup = activeSvgElement.querySelector('#countryLabelsGroup');
    if (!labelsGroup) return;
    labelsGroup.innerHTML = '';

    const countryPaths = activeSvgElement.querySelectorAll('.world-country[data-cx][data-cy]');
    const addedIso = new Set();

    countryPaths.forEach((p) => {
      const iso = p.getAttribute('data-iso') || p.id;
      if (!iso || addedIso.has(iso)) return;
      addedIso.add(iso);

      const cx = parseFloat(p.getAttribute('data-cx'));
      const cy = parseFloat(p.getAttribute('data-cy'));
      const area = parseFloat(p.getAttribute('data-area')) || 0;
      const arName = p.getAttribute('data-name-ar');
      const enName = p.getAttribute('data-name') || iso;
      if (isNaN(cx) || isNaN(cy) || area < 1.5) return;

      const labelText = arName ? arName : enName;
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'country-label-item');
      g.setAttribute('data-x', cx);
      g.setAttribute('data-y', cy);
      g.setAttribute('data-area', area);
      g.setAttribute('transform', `translate(${cx}, ${cy})`);
      g.style.pointerEvents = 'none';

      const textEl = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      textEl.setAttribute('x', '0');
      textEl.setAttribute('y', '0');
      textEl.setAttribute('text-anchor', 'middle');
      textEl.setAttribute('dominant-baseline', 'central');
      textEl.setAttribute('class', 'svg-country-label');
      textEl.textContent = labelText;

      g.appendChild(textEl);
      labelsGroup.appendChild(g);
    });

    countryLabelsBuilt = true;
  }

  // تفاعل التحويم على الدول لعرض اسم الدولة وحالة التأشيرة
  function bindCountryHoverEvents() {
    if (!activeSvgElement) return;
    let hud = document.getElementById('mapCountryHoverHud');
    if (!hud) {
      hud = document.createElement('div');
      hud.id = 'mapCountryHoverHud';
      hud.className = 'map-country-hud';
      document.getElementById('mapWorkspaceModal')?.appendChild(hud);
    }

    activeSvgElement.querySelectorAll('.world-country').forEach((pathEl) => {
      pathEl.addEventListener('mouseenter', () => {
        const ar = pathEl.getAttribute('data-name-ar');
        const en = pathEl.getAttribute('data-name');
        const iso = pathEl.getAttribute('data-iso') || pathEl.id;
        const isWarn = pathEl.classList.contains('country-visa-warning');
        const isClear = pathEl.classList.contains('country-visa-clear');

        let visaStatusHtml = '';
        if (isWarn) {
          visaStatusHtml = '<span style="color:#fbbf24; font-weight:bold;"> · تتطلب تأشيرة عبور / توقف خاص</span>';
        } else if (isClear) {
          visaStatusHtml = '<span style="color:#34d399; font-weight:bold;"> · عبور آمن / معفى</span>';
        }

        hud.innerHTML = `<i class="fa-solid fa-flag"></i> <strong>${ar ? `${ar} (${en})` : en}</strong> <span style="opacity:0.75;">[${iso}]</span>${visaStatusHtml}`;
        hud.style.display = 'flex';
      });

      pathEl.addEventListener('mouseleave', () => {
        hud.style.display = 'none';
      });
    });
  }

  // 2. إعداد تفاعل السحب والتقريب الدقيق بالماوس واللمس (Pan & Zoom)
  function initMapPanAndZoom(svg) {
    currentViewBox = enforceAspectRatio({ x: 0, y: 0, w: 1000, h: 500 });
    updateViewBox();

    svg.style.cursor = 'grab';

    svg.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      isPanning = true;
      panMoved = false;
      svg.style.cursor = 'grabbing';
      panStart = { x: e.clientX, y: e.clientY };
    });

    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const zoomFactor = e.deltaY < 0 ? 0.82 : 1.22;
      zoomAtPoint(zoomFactor, e.clientX, e.clientY, svg);
    }, { passive: false });

    let touchStart = { x: 0, y: 0 };
    let initialPinchDist = null;

    svg.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) {
        touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      } else if (e.touches.length === 2) {
        initialPinchDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
      }
    }, { passive: true });

    svg.addEventListener('touchmove', (e) => {
      if (e.touches.length === 1 && svg.clientWidth > 0) {
        const dx = (e.touches[0].clientX - touchStart.x) * (currentViewBox.w / svg.clientWidth);
        const dy = (e.touches[0].clientY - touchStart.y) * (currentViewBox.h / svg.clientHeight);
        currentViewBox.x -= dx;
        currentViewBox.y -= dy;
        touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        updateViewBox();
      } else if (e.touches.length === 2 && initialPinchDist) {
        const newDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        const factor = initialPinchDist / Math.max(newDist, 10);
        initialPinchDist = newDist;
        zoomAtPoint(Math.max(0.7, Math.min(1.4, factor)), midX, midY, svg);
      }
    }, { passive: true });

    if (!windowListenersBound) {
      window.addEventListener('mousemove', (e) => {
        if (!isPanning || !activeSvgElement) return;
        const dxPx = e.clientX - panStart.x;
        const dyPx = e.clientY - panStart.y;
        if (Math.abs(dxPx) > 2 || Math.abs(dyPx) > 2) panMoved = true;

        const rect = activeSvgElement.getBoundingClientRect();
        const dx = dxPx * (currentViewBox.w / Math.max(rect.width, 1));
        const dy = dyPx * (currentViewBox.h / Math.max(rect.height, 1));

        currentViewBox.x -= dx;
        currentViewBox.y -= dy;
        panStart = { x: e.clientX, y: e.clientY };
        updateViewBox();
      });

      window.addEventListener('mouseup', () => {
        if (isPanning && activeSvgElement) {
          isPanning = false;
          activeSvgElement.style.cursor = 'grab';
        }
      });

      window.addEventListener('resize', () => {
        if (activeSvgElement && document.getElementById('mapWorkspaceModal')?.style.display !== 'none') {
          currentViewBox = enforceAspectRatio(currentViewBox);
          updateViewBox();
        }
      });

      windowListenersBound = true;
    }
  }

  function zoomAtPoint(factor, clientX, clientY, svg) {
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const svgX = currentViewBox.x + ((clientX - rect.left) / rect.width) * currentViewBox.w;
    const svgY = currentViewBox.y + ((clientY - rect.top) / rect.height) * currentViewBox.h;

    const newW = Math.max(18, Math.min(1000, currentViewBox.w * factor));
    const aspect = rect.height / rect.width;
    const newH = newW * aspect;

    currentViewBox.x = svgX - ((clientX - rect.left) / rect.width) * newW;
    currentViewBox.y = svgY - ((clientY - rect.top) / rect.height) * newH;
    currentViewBox.w = newW;
    currentViewBox.h = newH;

    updateViewBox();
  }

  function updateViewBox() {
    if (!activeSvgElement) return;

    // تقييد الحدود بحيث لا تضيع الخريطة خارج الشاشة تماماً
    currentViewBox.x = Math.max(-150, Math.min(1150 - currentViewBox.w, currentViewBox.x));
    currentViewBox.y = Math.max(-80, Math.min(580 - currentViewBox.h, currentViewBox.y));

    activeSvgElement.setAttribute(
      'viewBox',
      `${currentViewBox.x.toFixed(2)} ${currentViewBox.y.toFixed(2)} ${currentViewBox.w.toFixed(2)} ${currentViewBox.h.toFixed(2)}`
    );

    rescaleMapElements();
  }

  // تحديث أحجام العناصر والخطوط والشارات ومستوى التفاصيل ديناميكياً مع مستوى التقريب
  function rescaleMapElements() {
    if (!activeSvgElement) return;

    const unitPerPx = getUnitPerPixel();
    const zoomRatio = 1000 / Math.max(currentViewBox.w, 1);

    // تحديث مؤشر التكبير في الواجهة إن وُجد
    const zoomHud = document.getElementById('mapZoomLevelBadge');
    if (zoomHud) {
      zoomHud.innerText = `${zoomRatio.toFixed(1)}x`;
    }

    // 1. إظهار شبكة خطوط الطول والعرض الدقيقة (5 درجات) عند التقريب
    const minorGrid = activeSvgElement.querySelector('#graticuleMinorGroup');
    if (minorGrid) {
      minorGrid.style.opacity = currentViewBox.w < 320 ? '1' : '0';
    }

    // 2. تحديث خطوط التقطع على مسارات الترانزيت التحذيرية لتبقى بنفس المقياس البصري بالبيكسل
    activeSvgElement.querySelectorAll('.flight-arc-dashed').forEach((pathEl) => {
      const dash = (7 * unitPerPx).toFixed(3);
      const gap = (5 * unitPerPx).toFixed(3);
      pathEl.setAttribute('stroke-dasharray', `${dash} ${gap}`);
    });

    // 3. إعادة تحجيم أيقونات الطائرات على المسارات
    activeSvgElement.querySelectorAll('.arc-plane-marker').forEach((g) => {
      const mx = g.getAttribute('data-mx');
      const my = g.getAttribute('data-my');
      const ang = g.getAttribute('data-angle') || '0';
      const s = (unitPerPx * 1.05).toFixed(4);
      g.setAttribute('transform', `translate(${mx}, ${my}) scale(${s}) rotate(${ang})`);
    });

    // 4. إعادة تحجيم دبابيس المطارات والشارات السعرية لتبقى مقروءة وواضحة مهما بلغ التقريب
    activeSvgElement.querySelectorAll('.airport-pin').forEach((pin) => {
      const x = pin.getAttribute('data-x');
      const y = pin.getAttribute('data-y');
      const s = unitPerPx.toFixed(4);
      pin.setAttribute('transform', `translate(${x}, ${y}) scale(${s})`);

      // إظهار اسم المدينة التفصيلي عند التقريب الإقليمي والمحلي
      const citySub = pin.querySelector('.airport-city-sublabel');
      if (citySub) {
        citySub.style.display = currentViewBox.w < 300 ? 'block' : 'none';
      }
    });

    // 5. التظهير التدريجي لأسماء الدول حسب المساحة ومستوى التقريب (Semantic LOD)
    activeSvgElement.querySelectorAll('.country-label-item').forEach((lbl) => {
      const area = parseFloat(lbl.getAttribute('data-area')) || 0;
      const cx = lbl.getAttribute('data-x');
      const cy = lbl.getAttribute('data-y');

      let visible = false;
      if (currentViewBox.w >= 480) {
        visible = area > 180;
      } else if (currentViewBox.w >= 210) {
        visible = area > 22;
      } else if (currentViewBox.w >= 95) {
        visible = area > 5;
      } else {
        visible = area > 1.2;
      }

      lbl.style.display = visible ? 'block' : 'none';
      if (visible) {
        lbl.setAttribute('transform', `translate(${cx}, ${cy}) scale(${unitPerPx.toFixed(4)})`);
      }
    });
  }

  window.zoomMapIn = function () {
    if (!activeSvgElement) return;
    const rect = activeSvgElement.getBoundingClientRect();
    zoomAtPoint(0.75, rect.left + rect.width / 2, rect.top + rect.height / 2, activeSvgElement);
  };

  window.zoomMapOut = function () {
    if (!activeSvgElement) return;
    const rect = activeSvgElement.getBoundingClientRect();
    zoomAtPoint(1.33, rect.left + rect.width / 2, rect.top + rect.height / 2, activeSvgElement);
  };

  // أزرار الضبط الإقليمي السريع (Regional Presets)
  window.setMapPreset = function (preset) {
    let baseBox;
    if (preset === 'world') {
      baseBox = { x: 0, y: 20, w: 1000, h: 430 };
    } else if (preset === 'mena') {
      // ضبط دقيق على حوض المتوسط وأوروبا والشرق الأوسط (من لندن ومدريد إلى دبي)
      baseBox = { x: 465, y: 92, w: 205, h: 105 };
    } else if (preset === 'americas') {
      baseBox = { x: 110, y: 55, w: 340, h: 240 };
    } else {
      baseBox = { x: 0, y: 0, w: 1000, h: 500 };
    }

    currentViewBox = enforceAspectRatio(baseBox);
    updateViewBox();

    document.querySelectorAll('.map-preset-btn').forEach(b => b.classList.remove('active'));
    const btn = document.getElementById(`presetBtn_${preset}`);
    if (btn) btn.classList.add('active');
  };

  // 3. جلب مسارات استكشاف الميزانية الصادقة (Honest Budget Discovery API)
  async function loadExploreDestinations() {
    try {
      const passport = document.getElementById('passport_country')?.value || 'LY';
      const expiry = document.getElementById('passport_expiry')?.value || '';
      const exemptions = getSelectedExemptions().join(',');

      const res = await fetch(`/api/map/explore?origin=MJI&passport=${encodeURIComponent(passport)}&expiry=${encodeURIComponent(expiry)}&exemptions=${encodeURIComponent(exemptions)}`);
      const data = await res.json();
      if (data && data.success) {
        exploreRoutes = data.routes || [];
        updateBudgetSliderMax();
      }
    } catch (err) {
      console.warn('Could not load explore routes:', err);
    }
  }

  // 4. تجميع وفهرسة المسارات لمنع التطابق الأعمى ورسم المسارات المنحنية والأسهم الديناميكية
  function renderAllVisibleFlightsOnMap(specificFocusFlight = null) {
    if (!activeSvgElement) return;

    const routesGroup = activeSvgElement.querySelector('#routesGroup');
    const airportsGroup = activeSvgElement.querySelector('#airportsGroup');
    if (!routesGroup || !airportsGroup) return;

    routesGroup.innerHTML = '';
    airportsGroup.innerHTML = '';

    activeSvgElement.querySelectorAll('.world-country').forEach(c => {
      c.classList.remove('country-visa-warning', 'country-visa-clear');
    });

    const sourceFlights = specificFocusFlight
      ? [specificFocusFlight]
      : ((window.PAGE_FLIGHTS_DATA && window.PAGE_FLIGHTS_DATA.length > 0) ? window.PAGE_FLIGHTS_DATA : exploreRoutes);

    const maxBudget = parseFloat(document.getElementById('mapBudgetSlider')?.value || 99999);
    const hideTransit = document.getElementById('chkHideTransitVisas')?.checked || false;
    const exemptions = getSelectedExemptions();

    // تجميع الرحلات حسب المسار الفريد (Origin - Transit - Destination) لاختيار الأرخص وتجنب تكديس 15 خطاً متطابقاً
    const corridorMap = new Map();
    sourceFlights.forEach((f) => {
      const compliance = reevaluateFlightCompliance(f, exemptions);
      f.currentCompliance = compliance;

      if (!specificFocusFlight && hideTransit && compliance.status === 'WARNING') {
        return;
      }

      const key = `${f.origin_iata || 'MJI'}|${f.transit_iata || 'DIRECT'}|${f.destination_iata || f.destination_airport}`;
      const price = parseFloat(f.total_final_price || f.economy_price) || 999999;

      if (!corridorMap.has(key)) {
        corridorMap.set(key, { flight: f, count: 1, minPrice: price });
      } else {
        const entry = corridorMap.get(key);
        entry.count += 1;
        if (price < entry.minPrice) {
          entry.flight = f;
          entry.minPrice = price;
        }
      }
    });

    // حساب عدد المسارات التنافسية لكل زوج (Origin - Destination) لتفريق الأقواس (Fanning)
    const pairCounters = new Map();
    const renderedAirports = new Map();

    corridorMap.forEach((entry) => {
      const f = entry.flight;
      const compliance = f.currentCompliance;
      const totalPrice = parseFloat(f.total_final_price || f.economy_price);
      const isWithinBudget = specificFocusFlight ? true : (totalPrice <= maxBudget);

      const pairKey = `${f.origin_iata || 'MJI'}-${f.destination_iata || 'DEST'}`;
      const fanIdx = pairCounters.get(pairKey) || 0;
      pairCounters.set(pairKey, fanIdx + 1);
      // إزاحة متناوبة: 0, +1, -1, +2, -2
      const fanOffset = fanIdx === 0 ? 0 : (fanIdx % 2 === 1 ? Math.ceil(fanIdx / 2) : -Math.ceil(fanIdx / 2));

      const origPt = project(f.orig_lat || 32.8941, f.orig_lon || 13.2760);
      const destPt = project(f.dest_lat || 30.1219, f.dest_lon || 31.4056);

      let color = '#10b981';
      let isDashed = false;
      if (compliance.status === 'WARNING') {
        color = '#f59e0b';
        isDashed = true;
      } else if (compliance.status === 'DANGER') {
        color = '#ef4444';
        isDashed = true;
      }

      // تظليل دولة الترانزيت بالمعرف ISO-A2
      if (f.transit_iata && f.trans_country) {
        const countryEl = activeSvgElement.querySelector(`#${f.trans_country}`);
        if (countryEl) {
          if (compliance.status === 'WARNING') {
            countryEl.classList.add('country-visa-warning');
          } else {
            countryEl.classList.add('country-visa-clear');
          }
        }
      }

      const opacity = isWithinBudget ? '0.95' : '0.18';
      const gRoute = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      gRoute.setAttribute('class', 'flight-arc-group');
      gRoute.setAttribute('opacity', opacity);
      gRoute.style.cursor = 'pointer';

      const appendSegment = (pA, pB, segFan) => {
        const arc = calculateArcGeometry(pA, pB, segFan);

        // خط شفاف عريض غير مرئي لتسهيل النقر بالماوس أو اللمس
        const hitPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        hitPath.setAttribute('d', arc.d);
        hitPath.setAttribute('stroke', 'transparent');
        hitPath.setAttribute('stroke-width', '14');
        hitPath.setAttribute('vector-effect', 'non-scaling-stroke');
        hitPath.setAttribute('fill', 'none');
        gRoute.appendChild(hitPath);

        // خط المسار الأساسي غير المتضخم عند التكبير
        const pathEl = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        pathEl.setAttribute('d', arc.d);
        pathEl.setAttribute('stroke', color);
        pathEl.setAttribute('stroke-width', specificFocusFlight ? '2.8' : '2.1');
        pathEl.setAttribute('vector-effect', 'non-scaling-stroke');
        pathEl.setAttribute('fill', 'none');
        pathEl.setAttribute('stroke-linecap', 'round');
        if (isDashed) {
          pathEl.setAttribute('class', 'flight-arc-dashed');
        }
        gRoute.appendChild(pathEl);

        // أيقونة طائرة صغيرة متجهة على طول المسار
        const planeG = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        planeG.setAttribute('class', 'arc-plane-marker');
        planeG.setAttribute('data-mx', arc.mx.toFixed(2));
        planeG.setAttribute('data-my', arc.my.toFixed(2));
        planeG.setAttribute('data-angle', arc.angleDeg.toFixed(1));
        planeG.innerHTML = `<path d="M-5,-2 L2,0 L-5,2 L-3,0 Z" fill="${color}" stroke="#0f172a" stroke-width="0.6" />`;
        gRoute.appendChild(planeG);
      };

      if (f.transit_iata && f.trans_lat && f.trans_lon) {
        const transPt = project(f.trans_lat, f.trans_lon);
        appendSegment(origPt, transPt, fanOffset * 0.4);
        appendSegment(transPt, destPt, fanOffset * 0.4);

        if (!renderedAirports.has(f.transit_iata)) {
          renderedAirports.set(f.transit_iata, {
            ...transPt,
            code: f.transit_iata,
            name: f.trans_city || f.transit_iata,
            isHub: true,
            color,
            flight: f
          });
        }
      } else {
        appendSegment(origPt, destPt, fanOffset);
      }

      gRoute.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!panMoved) {
          showRouteInspectorTooltip(f, e.clientX, e.clientY, entry.count);
        }
      });

      routesGroup.appendChild(gRoute);

      if (!renderedAirports.has(f.origin_iata)) {
        renderedAirports.set(f.origin_iata, {
          ...origPt,
          code: f.origin_iata,
          name: f.orig_city || 'طرابلس',
          isOrigin: true
        });
      }

      const existingDest = renderedAirports.get(f.destination_iata);
      if (!existingDest || (!existingDest.isOrigin && totalPrice < (existingDest.price || Infinity))) {
        renderedAirports.set(f.destination_iata, {
          ...destPt,
          code: f.destination_iata,
          name: f.dest_city || f.destination_iata,
          price: totalPrice,
          isWithinBudget,
          flight: f
        });
      }
    });

    // رسم دبابيس المطارات بنظام إحداثيات مستقل عن المقياس (تُحجّم تلقائياً في rescaleMapElements)
    renderedAirports.forEach((apt) => {
      const gApt = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      gApt.setAttribute('class', 'airport-pin');
      gApt.setAttribute('data-x', apt.x.toFixed(2));
      gApt.setAttribute('data-y', apt.y.toFixed(2));
      gApt.style.cursor = 'pointer';

      if (apt.isOrigin) {
        gApt.innerHTML = `
          <circle cx="0" cy="0" r="10" fill="rgba(37, 99, 235, 0.25)" />
          <circle cx="0" cy="0" r="5.5" fill="#2563eb" stroke="#ffffff" stroke-width="2" />
          <text x="0" y="-11" text-anchor="middle" font-size="11" font-weight="bold" fill="#93c5fd" stroke="#0b1120" stroke-width="3" paint-order="stroke">${apt.code}</text>
          <text class="airport-city-sublabel" x="0" y="-23" text-anchor="middle" font-size="9.5" fill="#e2e8f0" stroke="#0b1120" stroke-width="2.5" paint-order="stroke" style="display:none;">${apt.name}</text>
        `;
      } else if (apt.isHub) {
        gApt.innerHTML = `
          <circle cx="0" cy="0" r="9" fill="${apt.color}" opacity="0.28" class="pulsing-hub-ring" />
          <circle cx="0" cy="0" r="4.5" fill="${apt.color}" stroke="#ffffff" stroke-width="1.5" />
          <text x="0" y="-9" text-anchor="middle" font-size="10" font-weight="bold" fill="#fcd34d" stroke="#0b1120" stroke-width="2.5" paint-order="stroke">${apt.code}</text>
          <text class="airport-city-sublabel" x="0" y="-20" text-anchor="middle" font-size="9" fill="#fde68a" stroke="#0b1120" stroke-width="2.5" paint-order="stroke" style="display:none;">${apt.name} (ترانزيت)</text>
        `;
        if (apt.flight) {
          gApt.addEventListener('click', (e) => {
            e.stopPropagation();
            showRouteInspectorTooltip(apt.flight, e.clientX, e.clientY);
          });
        }
      } else {
        const opacity = apt.isWithinBudget ? '1' : '0.32';
        gApt.setAttribute('opacity', opacity);
        const priceStr = apt.price ? `${Math.round(apt.price)} د.ل` : '';
        const pillWidth = Math.max(48, priceStr.length * 6.5 + 12);

        gApt.innerHTML = `
          <circle cx="0" cy="0" r="5" fill="#10b981" stroke="#ffffff" stroke-width="1.8" />
          <text x="0" y="-9" text-anchor="middle" font-size="10.5" font-weight="bold" fill="#6ee7b7" stroke="#0b1120" stroke-width="2.8" paint-order="stroke">${apt.code}</text>
          <text class="airport-city-sublabel" x="0" y="-21" text-anchor="middle" font-size="9.5" fill="#f1f5f9" stroke="#0b1120" stroke-width="2.5" paint-order="stroke" style="display:none;">${apt.name}</text>
          ${priceStr ? `<g transform="translate(${-pillWidth / 2}, 7)">
              <rect width="${pillWidth}" height="15" rx="4" fill="#065f46" stroke="#34d399" stroke-width="0.9" />
              <text x="${pillWidth / 2}" y="10.5" text-anchor="middle" font-size="9" font-weight="bold" fill="#ffffff">${priceStr}</text>
            </g>` : ''}
        `;

        gApt.addEventListener('click', (e) => {
          e.stopPropagation();
          onDestinationPinClick(apt);
        });
      }

      airportsGroup.appendChild(gApt);
    });

    rescaleMapElements();
  }

  // 5. التركيز على رحلة محددة عند النقر على "الخريطة"
  function focusOnSpecificFlight(flight) {
    if (!activeSvgElement) return;

    const origPt = project(flight.orig_lat || 32.8941, flight.orig_lon || 13.2760);
    const destPt = project(flight.dest_lat || 30.1219, flight.dest_lon || 31.4056);

    let minX = Math.min(origPt.x, destPt.x);
    let maxX = Math.max(origPt.x, destPt.x);
    let minY = Math.min(origPt.y, destPt.y);
    let maxY = Math.max(origPt.y, destPt.y);

    if (flight.transit_iata && flight.trans_lat) {
      const transPt = project(flight.trans_lat, flight.trans_lon);
      minX = Math.min(minX, transPt.x);
      maxX = Math.max(maxX, transPt.x);
      minY = Math.min(minY, transPt.y);
      maxY = Math.max(maxY, transPt.y);
    }

    const padding = 28;
    const rawW = Math.max(75, (maxX - minX) + padding * 2);
    const rawH = Math.max(40, (maxY - minY) + padding * 2);
    const rect = activeSvgElement.getBoundingClientRect();
    const aspect = rect.width > 0 ? (rect.height / rect.width) : 0.5;
    const w = Math.max(rawW, rawH / Math.max(aspect, 0.3));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    currentViewBox = enforceAspectRatio({
      x: cx - w / 2,
      y: cy - (w * aspect) / 2,
      w,
      h: w * aspect
    });
    updateViewBox();

    renderAllVisibleFlightsOnMap(flight);
    showRouteInspectorTooltip(flight, window.innerWidth / 2, window.innerHeight * 0.32);
  }

  // 6. نافذة فحص تفاصيل المسار (Multi-Leg Route Inspector Tooltip)
  function showRouteInspectorTooltip(flight, screenX, screenY, corridorCount = 1) {
    let tooltip = document.getElementById('mapRouteTooltip');
    if (!tooltip) {
      tooltip = document.createElement('div');
      tooltip.id = 'mapRouteTooltip';
      tooltip.className = 'map-tooltip-box';
      document.body.appendChild(tooltip);
    }

    const comp = flight.currentCompliance || flight.visa_guard || {};
    const isAmber = comp.status === 'WARNING';
    const isDanger = comp.status === 'DANGER';
    const statusColor = isDanger ? '#ef4444' : (isAmber ? '#f59e0b' : '#10b981');

    tooltip.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; border-bottom:1px solid #e2e8f0; padding-bottom:6px;">
        <strong style="color:#0f172a; font-size:1rem;">
          ${flight.origin_iata || 'MJI'} 
          ${flight.transit_iata ? `→ <span style="color:#2563eb;">${flight.transit_iata}</span> →` : '→'} 
          ${flight.destination_iata || flight.destination_airport}
        </strong>
        <button type="button" onclick="document.getElementById('mapRouteTooltip').style.display='none'" style="background:none; border:none; color:#64748b; font-size:1.2rem; cursor:pointer;">&times;</button>
      </div>
      <div style="font-size:0.85rem; color:#475569; display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-bottom:10px;">
        <div>الناقل: <strong>${flight.company_name || 'رؤيا للطيران'}</strong></div>
        <div>رقم الرحلة: <strong>${flight.flight_number}</strong></div>
        <div>المسافة الإجمالية: <strong>${flight.total_km || 0} كم</strong></div>
        <div>مدة الترانزيت: <strong>${flight.layover_hours ? flight.layover_hours + ' ساعة' : 'مباشرة'}</strong></div>
        <div>السعر الصافي الشامل: <strong style="color:#16a34a; font-size:1rem;">${flight.total_final_price || flight.economy_price} د.ل</strong></div>
        ${corridorCount > 1 ? `<div>خيارات هذا المسار: <strong style="color:#2563eb;">${corridorCount} رحلات</strong></div>` : ''}
      </div>
      <div style="background:${isDanger ? '#fef2f2' : (isAmber ? '#fffbeb' : '#f0fdf4')}; border:1px solid ${statusColor}; border-radius:4px; padding:8px; font-size:0.82rem; color:${statusColor};">
        <div style="font-weight:bold; margin-bottom:3px;">
          <i class="fa-solid ${isDanger ? 'fa-circle-xmark' : (isAmber ? 'fa-triangle-exclamation' : 'fa-circle-check')}"></i>
          ${comp.headline || 'رحلة آمنة ومؤكدة'}
        </div>
        <p style="margin:0; font-size:0.8rem; line-height:1.4;">${comp.details || ''}</p>
      </div>
      <div style="margin-top:12px; display:flex; justify-content:space-between; align-items:center;">
        <button type="button" class="btn btn-secondary btn-sm" onclick="closeFlightMap()">العودة للقائمة</button>
        <a href="/book/${flight.id}" class="btn btn-primary btn-sm" style="font-weight:bold;">حجز هذه الرحلة</a>
      </div>
    `;

    tooltip.style.left = `${Math.min(window.innerWidth - 330, Math.max(15, screenX - 150))}px`;
    tooltip.style.top = `${Math.min(window.innerHeight - 290, Math.max(70, screenY - 140))}px`;
    tooltip.style.display = 'block';
  }

  // 7. النقر على دبوس الوجهة (Map-to-Matrix Synchronization)
  function onDestinationPinClick(apt) {
    const previewBox = document.getElementById('mapDestinationPreview');
    if (previewBox) {
      previewBox.style.display = 'block';
      previewBox.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:12px;">
          <div>
            <h4 style="margin:0; font-size:1.05rem; color:#1e293b;">
              <i class="fa-solid fa-location-dot" style="color:#10b981;"></i> ${apt.name} (${apt.code})
            </h4>
            <span style="font-size:0.85rem; color:#64748b;">
              أرخص سعر صافي متاح: <strong style="color:#15803d; font-size:1.05rem;">${apt.price} د.ل</strong>
            </span>
          </div>
          <button type="button" class="btn btn-primary btn-sm" onclick="filterListByDestination('${apt.code}')">
            عرض التذاكر في القائمة
          </button>
        </div>
      `;
    }
  }

  window.filterListByDestination = function (iataCode) {
    closeFlightMap();
    const destInput = document.getElementById('destination');
    if (destInput) {
      destInput.value = iataCode;
      document.getElementById('searchFlightForm')?.submit();
    }
  };

  // 8. شريط الميزانية الصادقة (Honest Budget Discovery Slider)
  function updateBudgetSliderMax() {
    const slider = document.getElementById('mapBudgetSlider');
    const label = document.getElementById('mapBudgetVal');
    if (!slider) return;

    let maxFound = 3000;
    exploreRoutes.forEach(r => {
      const p = parseFloat(r.total_final_price || r.economy_price);
      if (p > maxFound) maxFound = p;
    });

    slider.max = Math.ceil(maxFound);
    if (!slider.value || slider.value === '3000') {
      slider.value = Math.ceil(maxFound);
    }
    if (label) label.innerText = `${slider.value} د.ل`;
  }

  window.onBudgetSliderChange = function (val) {
    const label = document.getElementById('mapBudgetVal');
    if (label) label.innerText = `${val} د.ل`;
    renderAllVisibleFlightsOnMap();
  };

  // 9. إعادة تقييم الامتثال في المتصفح فورياً بدون إعادة تحميل الصفحة (Zero-Reload Re-evaluation)
  function reevaluateFlightCompliance(flight, exemptions) {
    const normExemptions = exemptions.map(e => e.toUpperCase());
    const minVal = flight.min_passport_validity_months || 6;
    const hub = flight.transit_iata || (flight.trans_city || 'محطة العبور');

    const expDateStr = document.getElementById('passport_expiry')?.value;
    if (expDateStr) {
      const expDate = new Date(expDateStr);
      const depDate = new Date(flight.departure_time);
      if (!isNaN(expDate.getTime()) && !isNaN(depDate.getTime())) {
        const diffMs = expDate.getTime() - depDate.getTime();
        const months = diffMs / (1000 * 60 * 60 * 24 * 30.4375);
        if (months < minVal) {
          return {
            status: 'DANGER',
            code: 'PASSPORT_EXPIRY_RISK',
            headline: 'مخاطر منع الصعود للطائرة: انتهاء صلاحية الجواز',
            details: `ينتهي الجواز خلال ${months > 0 ? months.toFixed(1) : '0'} أشهر؛ تتطلب الوجهة ${minVal} أشهر على الأقل.`
          };
        }
      }
    }

    if (!flight.transit_iata) {
      return {
        status: 'CLEAR',
        code: 'DIRECT_CLEAR',
        headline: 'رحلة مباشرة · عبور آمن ومؤكد',
        details: 'رحلة مباشرة دون الحاجة لأي تأشيرة ترانزيت.'
      };
    }

    const requiresAirside = flight.requires_airside_visa === true || flight.requires_airside_visa === 'true';
    const requiresLandside = flight.requires_landside_visa === true || flight.requires_landside_visa === 'true';
    const ruleExemptions = Array.isArray(flight.exemption_visas)
      ? flight.exemption_visas.map(v => String(v).toUpperCase())
      : [];
    const matched = normExemptions.find(e => ruleExemptions.includes(e));

    if (flight.is_self_transfer === true || flight.is_self_transfer === 'true') {
      if (requiresLandside) {
        if (matched) {
          return {
            status: 'EXEMPT_CLEAR',
            code: 'EXEMPTION_APPLIED',
            headline: `عبور مسموح بتأشيرة [${matched}] السارية`,
            details: `تسمح تأشيرة ${matched} بإنهاء إجراءات الجمارك وإعادة شحن الأمتعة في ${hub}.`
          };
        }
        return {
          status: 'WARNING',
          code: 'SELF_TRANSFER_VISA',
          headline: `تنبيه الترانزيت الذاتي والجمارك (${hub})`,
          details: 'تذاكر منفصلة تتطلب استلام الحقائب وإعادة وزنها؛ تأشيرة دخول للمنطقة الدولية/البلد مطلوبة.'
        };
      }
    }

    const layover = Number(flight.layover_hours || 0);
    const maxHours = Number(flight.max_visa_free_hours || 24);
    if (layover > maxHours) {
      return {
        status: 'WARNING',
        code: 'LAYOVER_EXCEEDED',
        headline: `مدة الترانزيت تتجاوز الحد المسموح (${hub})`,
        details: `مدة الترانزيت (${layover} ساعة) تتجاوز الحد الأقصى (${maxHours} ساعة) في هذا المطار.`
      };
    }

    if (requiresAirside) {
      if (matched) {
        return {
          status: 'EXEMPT_CLEAR',
          code: 'EXEMPTION_APPLIED',
          headline: `عبور مصرّح ومؤكد بحمل تأشيرة [${matched}]`,
          details: `أنت معفى من تأشيرة الترانزيت في ${hub} لحيازتك تأشيرة ${matched} سارية.`
        };
      }
      return {
        status: 'WARNING',
        code: 'ATV_REQUIRED',
        headline: `تأشيرة عبور مطار مطلوبة (${hub})`,
        details: flight.advisory_note || 'تأشيرة ترانزيت مطار مطلوبة حتى عند البقاء داخل الصالة الدولية.'
      };
    }

    return {
      status: 'CLEAR',
      code: 'AIRSIDE_CLEAR',
      headline: `ترانزيت جوي بدون تأشيرة (${hub})`,
      details: flight.advisory_note || `عبور دولي مسموح بدون تأشيرة حتى ${maxHours} ساعة.`
    };
  }

  function getSelectedExemptions() {
    const list = [];
    if (document.getElementById('chkExemptSchengen')?.checked) list.push('SCHENGEN');
    if (document.getElementById('chkExemptUS')?.checked) list.push('US');
    if (document.getElementById('chkExemptUK')?.checked) list.push('UK');
    return list;
  }

  window.onVisaFilterChange = function () {
    const exemptions = getSelectedExemptions();
    const hideTransit = document.getElementById('chkHideTransitVisas')?.checked || false;

    document.querySelectorAll('.trip-card').forEach(card => {
      const fid = card.getAttribute('data-flight-id');
      const flight = (fid && window.FLIGHTS_BY_ID && window.FLIGHTS_BY_ID[fid])
        ? window.FLIGHTS_BY_ID[fid]
        : null;
      if (!flight) return;
      try {
        const comp = reevaluateFlightCompliance(flight, exemptions);

        const badgeEl = card.querySelector('.visa-compliance-badge');
        if (badgeEl) {
          badgeEl.className = `visa-compliance-badge compliance-${comp.status.toLowerCase()}`;
          badgeEl.innerHTML = `
            <i class="fa-solid ${comp.status === 'DANGER' ? 'fa-circle-xmark' : (comp.status === 'WARNING' ? 'fa-triangle-exclamation' : 'fa-circle-check')}"></i>
            <span>${comp.headline}</span>
          `;
          badgeEl.title = comp.details || '';
        }

        if (hideTransit && comp.status === 'WARNING') {
          card.style.display = 'none';
        } else {
          const currentFilterDate = window.CURRENT_MATRIX_DATE || 'all';
          const flightDate = card.getAttribute('data-flight-date');
          if (currentFilterDate === 'all' || flightDate === currentFilterDate) {
            card.style.display = 'flex';
          }
        }
      } catch (err) {
        // تجاهل
      }
    });

    if (activeSvgElement) {
      renderAllVisibleFlightsOnMap();
    }
  };

  window.viewFlightRouteOnMap = function (flightData) {
    window.openFlightMap(flightData);
  };
})();
