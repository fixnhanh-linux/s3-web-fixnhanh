document.documentElement.dataset.theme = localStorage.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
// Màu lần trước, đặt sớm để trang không nháy màu khi tải.
window.setColor = (main, mark) => {
  const r = document.documentElement.style;
  r.setProperty('--main', main); r.setProperty('--mark', mark);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', main);
  localStorage.color = `${main},${mark}`;
};
// Mở từ biểu tượng đã cài: giao diện kiểu app, và mỗi lần mở hiện màn hình logo.
if (matchMedia('(display-mode: standalone)').matches || navigator.standalone === true || / FixNhanhApp\//.test(navigator.userAgent)) {
  const h = document.documentElement;
  h.classList.add('app');
  if (!sessionStorage.opened) {
    sessionStorage.opened = '1';
    h.dataset.name = localStorage.siteName || 'FixNhanh S3';
    h.classList.add('boot');
    const start = Date.now();
    window.booted = () => setTimeout(() => { h.classList.add('booted'); setTimeout(() => h.classList.remove('boot', 'booted'), 350); }, Math.max(0, 1200 - (Date.now() - start)));
    setTimeout(window.booted, 8000); // máy chủ không trả lời thì vẫn phải thấy thông báo lỗi
  }
}
if (/^#[0-9a-f]{6},#[0-9a-f]{6}$/.test(localStorage.color || '')) window.setColor(...localStorage.color.split(','));
