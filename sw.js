/**
 * Service Worker لتطبيق تقييم أداء المعارض (PWA / iOS Safari)
 * - يخزن ملفات الواجهة الأساسية (App Shell) لتحقيق شروط التثبيت والفتح السريع.
 * - يستثني تماماً جميع طلبات الـ API (Network-Only) لضمان بقاء البيانات حية دائماً.
 */
const CACHE_NAME = 'showroom-eval-shell-v1';
const APP_SHELL = [
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png'
];

function isApiRequest(request) {
  // أي طلب غير GET (مثل POST إلى Apps Script) يُرسل للشبكة مباشرة بدون تخزين مؤقت
  if (request.method !== 'GET') return true;

  let url;
  try {
    url = new URL(request.url);
  } catch (e) {
    return true;
  }

  // استثناء أي بروتوكول غير http/https
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return true;

  // استثناء جميع الطلبات الخارجية (Google Apps Script / Google Drive / googleusercontent)
  if (url.origin !== self.location.origin) return true;

  // حماية إضافية: استثناء أي مسار API محتمل أو باراميتر action
  const host = url.hostname.toLowerCase();
  if (
    host.includes('script.google.com') ||
    host.includes('googleusercontent.com') ||
    url.pathname.endsWith('/exec') ||
    url.searchParams.has('action')
  ) {
    return true;
  }

  return false;
}

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;

  // 1) طلبات الـ API والـ POST والخارجية: Network-Only بالكامل (لا تخزين مؤقت أبداً)
  if (isApiRequest(request)) {
    if (request.method === 'GET') {
      event.respondWith(fetch(request, { cache: 'no-store' }));
    }
    return;
  }

  const url = new URL(request.url);

  // لا تخزّن ملف sw.js نفسه لسهولة التحديث
  if (url.pathname.endsWith('/sw.js')) {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

  // 2) صفحات التنقل (index.html): الشبكة أولاً لضمان تحديث الواجهة، ثم الكاش عند انقطاع الاتصال
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put('./index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // 3) ملفات الواجهة الثابتة (الأيقونات والـ manifest): من الكاش مع التحديث في الخلفية
  event.respondWith(
    caches.match(request).then(cached => {
      const networkFetch = fetch(request)
        .then(response => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
