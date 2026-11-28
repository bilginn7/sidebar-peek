// Sidebar Peek: in-place previews on stream cards (Home, Browse, Following).
// Hovering a stream card's thumbnail plays the live stream, muted, right
// inside the thumbnail. Twitch's own LIVE badge, viewer count, title and hover
// effect stay exactly as Twitch draws them.

(() => {
  let settings = { ...THP_DEFAULTS };
  thpLoadSettings().then((s) => { settings = s; });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync') return;
    for (const [k, v] of Object.entries(changes)) settings[k] = v.newValue;
    if (!settings.cardPreviews) stop();
  });

  // The player is rendered at 534x300 (Twitch's minimum embed height, 16:9)
  // and scaled down to the card's size with a CSS transform.
  const BASE_W = 534;
  const BASE_H = 300;
  const LIVE_IMG = 'img[src*="previews-ttv/live_user_"]';
  const CLOSE_DELAY_MS = 120;

  let current = null; // { card, channel, wrap, iframe }
  let startTimer = null;
  let stopTimer = null;
  let pendingCard = null; // card whose preview is scheduled but not started

  // Find the stream card under the mouse and its live thumbnail.
  function cardFromTarget(t) {
    if (!(t instanceof Element) || !settings.cardPreviews) return null;
    if (t.closest('.thp-popup, .thp-card-wrap')) return null;
    const card = t.closest('article');
    if (!card) return null;
    const img = card.querySelector(LIVE_IMG);
    if (!img || img.offsetWidth < 120) return null; // ignore tiny thumbnails
    const m = img.src.match(/live_user_([a-z0-9_]+)-\d+x\d+/i);
    if (!m) return null;
    return { card, img, channel: m[1].toLowerCase() };
  }

  function start(info) {
    stop();
    const { card, img, channel } = info;
    const box = img.parentElement; // Twitch's aspect-ratio box around the thumbnail
    if (!box) return;
    const w = img.offsetWidth;
    const h = img.offsetHeight;

    const wrap = document.createElement('div');
    wrap.className = 'thp-card-wrap';

    const iframe = document.createElement('iframe');
    iframe.name = 'thp-card'; // player-gate.js: video only, no Twitch overlay
    const params = new URLSearchParams({
      channel,
      parent: location.hostname, // required by Twitch: must equal the embedding domain
      muted: 'true',
      autoplay: 'true'
    });
    iframe.src = `https://player.twitch.tv/?${params}`;
    iframe.width = BASE_W;
    iframe.height = BASE_H;
    iframe.allow = 'autoplay';
    iframe.tabIndex = -1;
    iframe.setAttribute('scrolling', 'no');
    iframe.style.transform = `scale(${w / BASE_W}, ${h / BASE_H})`;

    wrap.appendChild(iframe);
    // Right after the image, inside the same box: Twitch's badges come later in
    // the page and therefore stay on top of the video.
    img.after(wrap);
    current = { card, channel, wrap, iframe };
  }

  function stop() {
    clearTimeout(startTimer);
    pendingCard = null;
    clearTimeout(stopTimer);
    if (current) current.wrap.remove(); // removing the iframe stops the stream
    current = null;
  }

  // Fade the video in once real frames play (signal comes from player-gate.js).
  window.addEventListener('message', (e) => {
    if (e.origin !== 'https://player.twitch.tv' || !e.data || e.data.thp !== 'playing') return;
    if (current && current.iframe.contentWindow === e.source) {
      current.wrap.classList.add('thp-card-ready');
    }
  });

  document.addEventListener('mouseover', (e) => {
    const info = cardFromTarget(e.target);
    if (!info) return;
    clearTimeout(stopTimer);
    if (current && current.card === info.card) return; // still on the same card
    if (pendingCard === info.card) return;               // already waiting for this card
    clearTimeout(startTimer);
    pendingCard = info.card;
    // The thumbnail stays visible while the stream loads, so waiting is invisible.
    startTimer = setTimeout(() => { pendingCard = null; start(info); }, settings.openDelay);
  }, true);

  document.addEventListener('mouseout', (e) => {
    const card = e.target instanceof Element ? e.target.closest('article') : null;
    if (!card) return;
    const to = e.relatedTarget instanceof Node ? e.relatedTarget : null;
    if (to && card.contains(to)) return; // moving within the same card
    clearTimeout(startTimer);
    if (pendingCard === card) pendingCard = null;
    if (current && current.card === card) {
      stopTimer = setTimeout(stop, CLOSE_DELAY_MS);
    }
  }, true);

  document.addEventListener('click', (e) => {
    if (current && e.target instanceof Element && current.card.contains(e.target)) stop();
  }, true);
  window.addEventListener('blur', stop);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
})();
