// Language of the whole game: Arabic (default) or English, chosen once per page load.
// Every user-facing string is written in both languages side by side, L('عربي', 'English'), so text
// and logic stay in one place. Switching language stores the choice and reloads the page.

function read() {
  try { return globalThis.CC_LANG || new URLSearchParams(location.search).get('lang') || localStorage.getItem('cc-lang'); }
  catch { return null; }   // Node tests, or storage blocked: fall back to Arabic
}

export const LANG = read() === 'en' ? 'en' : 'ar';
export const L = (ar, en) => (LANG === 'en' ? en : ar);

export function setLang(lang) {
  try { localStorage.setItem('cc-lang', lang); } catch { /* storage blocked: the URL still carries it */ }
  const u = new URL(location.href);
  u.searchParams.set('lang', lang);
  location.href = u.href;
}
