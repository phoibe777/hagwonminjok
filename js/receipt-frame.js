'use strict';

window.addEventListener('message', function receive(event) {
  if (event.source !== window.parent) return;
  const { endpoint, requestId } = event.data || {};
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/?#]+\/exec$/.test(endpoint || '')) return;
  if (!/^[a-zA-Z0-9_-]{1,120}$/.test(requestId || '')) return;
  window.removeEventListener('message', receive);

  const callback = 'hagwonReceipt_' + Math.random().toString(36).slice(2);
  const script = document.createElement('script');
  function reply(saved, failed) {
    event.source.postMessage({ requestId, saved, failed }, event.origin);
    delete window[callback];
    script.remove();
  }
  window[callback] = result => reply(Boolean(result?.saved), false);
  script.onerror = () => reply(false, true);
  const url = new URL(endpoint);
  url.searchParams.set('action', 'status');
  url.searchParams.set('request_id', requestId);
  url.searchParams.set('callback', callback);
  script.src = url.toString();
  document.head.append(script);
});
