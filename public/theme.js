document.documentElement.dataset.theme = localStorage.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
// Màu lần trước, đặt sớm để trang không nháy màu khi tải.
window.setColor = (main, mark) => {
  const r = document.documentElement.style;
  r.setProperty('--main', main); r.setProperty('--mark', mark);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', main);
  localStorage.color = `${main},${mark}`;
};
if (/^#[0-9a-f]{6},#[0-9a-f]{6}$/.test(localStorage.color || '')) window.setColor(...localStorage.color.split(','));
