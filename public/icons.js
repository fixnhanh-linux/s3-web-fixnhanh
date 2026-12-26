/** Bộ icon nét, vẽ riêng cho trang, tự ăn theo màu chữ. */
const P = {
  home: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  bucket: '<ellipse cx="12" cy="6" rx="8" ry="2.8"/><path d="M4 6l2 13c.2 1 2.700 2 6 2s5.800-1 6-2l2-13"/>',
  key: '<circle cx="8" cy="15.500" r="4.500"/><path d="M11.300 12.200L20 3.500M16 7.500l3 3"/>',
  share: '<circle cx="6" cy="12" r="2.700"/><circle cx="17.500" cy="5.500" r="2.700"/><circle cx="17.500" cy="18.500" r="2.700"/><path d="M8.400 10.700l6.700-3.900M8.400 13.300l6.700 3.900"/>',
  inbox: '<path d="M12 3v9m-3.500-3.500L12 12l3.500-3.500M4 13v6a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-6h-4.500l-1.500 3h-4l-1.500-3z"/>',
  chart: '<path d="M4 20h16M7 16v-4M12 16V5M17 16V9"/>',
  plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>',
  plan: '<path d="M12 3l9 5-9 5-9-5zM3.500 12.500L12 17l8.500-4.500M3.500 16.500L12 21l8.500-4.500"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 20.500c.8-4 4-6 8-6s7.200 2 8 6"/>',
  users: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c.6-3.700 3.200-5.500 6.500-5.500s5.900 1.800 6.500 5.500M15.500 4.800a3.500 3.500 0 0 1 0 6.400M18 15c2 .8 3.200 2.500 3.500 5"/>',
  flag: '<path d="M5 21V4M5 4.500c4-2 8 2 14 0v9c-6 2-10-2-14 0"/>',
  up: '<path d="M12 16V5m-4.500 4.500L12 5l4.500 4.500M5 15v4h14v-4"/>',
  send: '<path d="M4 10v4h3l9 5V5L7 10zM19 9.500a4 4 0 0 1 0 5M8 14.500l1.500 5.500"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  server: '<rect x="3.500" y="4" width="17" height="7" rx="2"/><rect x="3.500" y="13" width="17" height="7" rx="2"/><path d="M7.500 7.500h.01M7.500 16.500h.01"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.300"/><circle cx="9" cy="17" r="2.300"/>',
  shield: '<path d="M12 3l7.500 3v5.500c0 4.500-3 8-7.500 9.500-4.500-1.500-7.500-5-7.500-9.500V6zM8.800 12l2.200 2.200 4.200-4.400"/>',
  search: '<circle cx="11" cy="11" r="6.500"/><path d="M16 16l4.500 4.500"/>',
  bell: '<path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 1.500h-15zM10 21h4"/>',
  theme: '<circle cx="12" cy="12" r="8.500"/><path d="M12 3.500a8.500 8.500 0 0 1 0 17z" fill="currentColor"/>',
  logout: '<path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5M10 12h10.500M16.500 8l4 4-4 4"/>',
  camera: '<path d="M4 7.500h3.500L9 5h6l1.500 2.500H20a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.500a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.500"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  star: '<path d="M12 4l2.500 5.200 5.500.7-4 3.900 1 5.600-5-2.700-5 2.700 1-5.600-4-3.900 5.500-.7z"/>',
  edit: '<path d="M4 20l1-4L16.500 4.500l3 3L8 19zM14 7l3 3"/>',
  move: '<path d="M4 12h15M13.500 6.500L19 12l-5.500 5.500"/>',
  copy: '<rect x="8.500" y="8.500" width="11.500" height="11.500" rx="2"/><path d="M15.500 8.500V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9.500a1 1 0 0 0 1 1h3.500"/>',
  left: '<path d="M14.500 5.500L8 12l6.500 6.500"/>',
  right: '<path d="M9.500 5.500L16 12l-6.500 6.500"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M5 7h14M10 7V4.500h4V7M7 7l.8 12.500h8.400L17 7M10.500 11v5M13.500 11v5"/>',
  file: '<path d="M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v4h4"/>',
  folder: '<path d="M3.500 18V6.500a1 1 0 0 1 1-1H9l2 2.500h8.500a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z"/>',
  disk: '<ellipse cx="12" cy="6" rx="7.500" ry="2.800"/><path d="M4.500 6v12c0 1.500 3.400 2.800 7.500 2.800s7.500-1.300 7.500-2.800V6M4.500 12c0 1.500 3.400 2.800 7.500 2.800s7.500-1.300 7.500-2.800"/>',
  mail: '<rect x="3.500" y="5" width="17" height="14" rx="2"/><path d="M4 7l8 6 8-6"/>',
  save: '<path d="M12 4v11m-4-4l4 4 4-4M5 17v3h14v-3"/>',
  lock: '<rect x="5" y="10.500" width="14" height="10" rx="2"/><path d="M8 10.500V8a4 4 0 0 1 8 0v2.500"/>',
  link: '<path d="M10 14a4.500 4.500 0 0 0 6.400 0l3-3A4.500 4.500 0 0 0 13 4.600l-1 1M14 10a4.500 4.500 0 0 0-6.400 0l-3 3a4.500 4.500 0 0 0 6.400 6.400l1-1"/>',
  undo: '<path d="M4 5v5h5M4.500 10a8 8 0 1 1-.5 4"/>',
  clock: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5l3.500 2"/>',
  phone: '<rect x="6.500" y="2.500" width="11" height="19" rx="2.500"/><path d="M11 18.500h2"/>',
  more: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  login: '<path d="M14 4h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5M3.500 12H14M10 8l4 4-4 4"/>',
};
export function icon(name) {
  const s = document.createElement('span');
  s.className = 'i';
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[name]}</svg>`;
  return s;
}
