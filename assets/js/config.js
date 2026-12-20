/*
 * ============================================================
 *  KONFIGURASI RUDI'S BOX
 *  Satu-satunya file yang WAJIB Anda ubah sebelum upload ke GitHub.
 * ============================================================
 *  API_URL : URL Web App Google Apps Script Anda
 *            (berakhiran /exec), didapat dari Deploy > New deployment.
 */
window.RB_CONFIG = Object.freeze({
  API_URL: 'https://script.google.com/macros/s/AKfycbwMebsTvdhoDHx-SFZmEPeBcx_UrgsIMp99FQWlc2C2dLS8noEvly1XtVI0KNRIbXVm3w/exec',

  // Gambar QRIS bawaan (bisa diganti dari Panel Admin > Pengaturan > Pembayaran)
  QRIS_IMAGE: 'assets/img/qris.png',

  // Logout otomatis panel admin bila tidak ada aktivitas (menit)
  ADMIN_IDLE_MINUTES: 30
});
