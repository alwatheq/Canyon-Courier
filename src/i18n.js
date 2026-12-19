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
  const u = new URL(location.href);
  // Reload when storage holds the choice and no ?lang overrides it: hosts that embed the game in a
  // frame may not allow navigating to a new query string.
  try { localStorage.setItem('cc-lang', lang); if (!u.searchParams.has('lang')) { location.reload(); return; } } catch { /* storage blocked: the URL carries it */ }
  u.searchParams.set('lang', lang);
  location.href = u.href;
}
