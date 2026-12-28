import { useEffect, useRef } from 'react';
import { useApp } from '../../state/store';

/**
 * Reloads the page after an update of the server. Over plain http there is no
 * service worker to do that, and nobody refreshes a screen on the wall. Looks
 * only when the connection comes back, which is what an update causes.
 */
export function useFreshPage() {
  const socket = useApp((s) => s.socket);
  const connected = useRef(false);
  useEffect(() => {
    if (socket !== 'open') return;
    if (!connected.current) {
      connected.current = true;
      return;
    }
    // The built script has a hash in its name: another name is another version.
    const script = document.querySelector('script[type="module"][src]')?.getAttribute('src');
    if (!script) return;
    fetch('./', { cache: 'no-store', credentials: 'same-origin' })
      .then((res) => (res.ok ? res.text() : null))
      .then((html) => {
        if (html?.includes('<script') && !html.includes(script)) window.location.reload();
      })
      .catch(() => undefined);
  }, [socket]);
}
