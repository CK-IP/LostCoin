import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { App } from './ui/App';
import { openStore } from './storage/store';

async function start() {
  const root = createRoot(document.getElementById('root')!);
  try {
    const store = await openStore(undefined, {
      onBlocked: () => root.render(<main><h1>Updating LostCoin</h1><p>LostCoin is open in another tab or window. Close it to finish updating.</p></main>),
      onClosed: () => location.reload(),
    });
    // Ask the browser not to evict saved items under storage pressure; fine if it declines.
    void navigator.storage?.persist?.().catch(() => {});
    const native = Capacitor.isNativePlatform()
      ? (await import('./native/capacitor')).capacitorNative()
      : undefined;
    root.render(<App store={store} native={native} />);
    if (!native && import.meta.env.PROD && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
        console.warn('Offline app caching is unavailable. Your saved items remain on this device.');
      });
    }
  } catch {
    root.render(<main><h1>Couldn’t open your saved items</h1><p>Allow browser storage for LostCoin, then reload to try again.</p></main>);
  }
}
void start();
