import { initLanding } from './pages/landing';
import { initNotes } from './pages/notes';

// No client-side history/pushState routing — plain <a href> links do full
// page loads. nginx (prod, see nginx.conf) and Vite (dev) both fall back
// to index.html for any unmatched path, so this always gets a fresh load
// to route from. Simpler than an SPA router for a few pages. (/recipes manages its own
// views with pushState inside the page, see pages/recipes.ts.)
function route(): void {
  if (window.location.pathname.startsWith('/notes')) {
    void initNotes();
  } else if (window.location.pathname.startsWith('/recipes')) {
    // Lazy chunk: its fonts and stylesheet only load on this page.
    void import('./pages/recipes').then((m) => m.initRecipes());
  } else if (window.location.pathname.startsWith('/maps')) {
    void import('./pages/maps').then((m) => m.initMaps());
  } else if (window.location.pathname.startsWith('/sdd')) {
    void import('./pages/sdd').then((m) => m.initSdd());
  } else {
    void initLanding();
  }
}

route();
