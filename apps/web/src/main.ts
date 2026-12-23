import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import './styles/tokens.css';
import './styles/ui.css';

createApp(App).use(createPinia()).mount('#app');

// Offline app shell: register the tiny same-origin service worker only in
// the production build (docs/02 section 9).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // BASE_URL is './' with the relative build, so registration also works
  // when the app is served from a subpath.
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
    // Offline support is best-effort; the app works online regardless.
  });
}
