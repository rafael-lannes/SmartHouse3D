// Lightweight bilingual i18n helper (English & Brazilian Portuguese).
// Uses the resolved language sent by the Windows shell (window.__HOUSE_BOOT__.language)
// or falls back to the browser's navigator.language in standalone previews.

function detectInitial() {
  const bootLang = window.__HOUSE_BOOT__?.language;
  if (bootLang === 'pt-BR' || bootLang === 'pt') return 'pt-BR';
  if (bootLang === 'en') return 'en';
  const nav = (typeof navigator !== 'undefined' && navigator.language) || 'en';
  return nav.toLowerCase().startsWith('pt') ? 'pt-BR' : 'en';
}

let current = detectInitial();

export function getLang() {
  return current;
}

export function isPt() {
  return current === 'pt-BR';
}

export function setLang(lang) {
  if (lang === 'pt-BR' || lang === 'pt') current = 'pt-BR';
  else if (lang === 'en') current = 'en';
  else current = detectInitial();
  if (typeof document !== 'undefined') document.documentElement.lang = current;
}

/** Inline bilingual selector: returns Portuguese when active, otherwise English. */
export function L(en, pt) {
  return current === 'pt-BR' ? pt : en;
}

if (typeof document !== 'undefined') document.documentElement.lang = current;
