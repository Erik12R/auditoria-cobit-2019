'use strict';

(() => {
  let preferencia;
  try { preferencia = localStorage.getItem('cobit-theme'); } catch (_) { /* preferencia no disponible */ }
  const oscuro = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.bsTheme = preferencia === 'dark' || (preferencia !== 'light' && oscuro)
    ? 'dark'
    : 'light';
})();
