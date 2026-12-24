// public/js/pwa.js
// إدارة التثبيت كـ PWA وتنبيهات الاتصال بالإنترنت

(function () {
  let deferredPrompt = null;

  // 1. تسجيل Service Worker عند اكتمال تحميل النافذة
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js')
        .then((reg) => {
          // تسجيل ناجح
        })
        .catch((err) => {
          console.warn('PWA: Service Worker registration failed:', err);
        });
    });
  }

  // 2. التقاط حدث التثبيت وإظهار زر "تثبيت التطبيق" في الشريط العلوي
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;

    const installBtn = document.getElementById('btnPwaInstall');
    if (installBtn) {
      installBtn.style.display = 'inline-flex';
    }
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    const installBtn = document.getElementById('btnPwaInstall');
    if (installBtn) {
      installBtn.style.display = 'none';
    }
  });

  // دالة النقر على زر التثبيت
  window.triggerPwaInstall = function () {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    deferredPrompt.userChoice.then((choiceResult) => {
      if (choiceResult.outcome === 'accepted') {
        const installBtn = document.getElementById('btnPwaInstall');
        if (installBtn) installBtn.style.display = 'none';
      }
      deferredPrompt = null;
    });
  };

  // 3. شريط تنبيه انقطاع الاتصال التلقائي (Connectivity Banner)
  function showConnectivityBanner(isOnline) {
    let banner = document.getElementById('pwaConnectivityBanner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'pwaConnectivityBanner';
      banner.style.cssText = `
        position: fixed;
        bottom: 20px;
        left: 20px;
        right: 20px;
        max-width: 450px;
        margin: 0 auto;
        padding: 12px 18px;
        border-radius: 6px;
        font-size: 0.9rem;
        font-weight: bold;
        z-index: 999999;
        display: flex;
        align-items: center;
        justify-content: space-between;
        box-shadow: 0 10px 15px -3px rgba(0,0,0,0.2);
        transition: all 0.3s ease;
      `;
      document.body.appendChild(banner);
    }

    if (!isOnline) {
      banner.style.background = '#ef4444';
      banner.style.color = '#ffffff';
      banner.innerHTML = `
        <div style="display:flex; align-items:center; gap:8px;">
          <i class="fa-solid fa-wifi-slash"></i>
          <span>انقطع الاتصال بالإنترنت · أنت تعمل في وضع عدم الاتصال</span>
        </div>
        <button type="button" onclick="this.parentElement.style.display='none'" style="background:none; border:none; color:#fff; font-size:1.1rem; cursor:pointer;">&times;</button>
      `;
      banner.style.display = 'flex';
    } else {
      banner.style.background = '#10b981';
      banner.style.color = '#ffffff';
      banner.innerHTML = `
        <div style="display:flex; align-items:center; gap:8px;">
          <i class="fa-solid fa-wifi"></i>
          <span>تم استعادة الاتصال بالإنترنت بنجاح</span>
        </div>
      `;
      banner.style.display = 'flex';
      setTimeout(() => {
        banner.style.display = 'none';
      }, 3500);
    }
  }

  window.addEventListener('online', () => showConnectivityBanner(true));
  window.addEventListener('offline', () => showConnectivityBanner(false));
})();
