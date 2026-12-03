// Focus mode for the game pages: the ⛶ button hides the rest of the page,
// locks scrolling to the game, and (where the browser allows it) goes real full screen.
// The choice is remembered, so your next match opens focused too.
(function () {
    const KEY = 'tpFocusMode';
    const canFullscreen = !!(document.documentElement.requestFullscreen && document.fullscreenEnabled);
    const isFull = () => !!document.fullscreenElement;

    function setFocus(on) {
        document.body.classList.toggle('tp-focus', on);
        try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) {}
        document.querySelectorAll('.tp-focus-btn').forEach(b => {
            b.setAttribute('aria-pressed', String(on));
            b.title = on ? 'Exit full screen' : 'Full screen';
        });
        window.scrollTo(0, 0);
        window.dispatchEvent(new Event('resize')); // games re-measure their scroll arrows
    }

    document.addEventListener('click', (e) => {
        const btn = e.target.closest('.tp-focus-btn');
        if (!btn) return;
        const on = !document.body.classList.contains('tp-focus');
        setFocus(on);
        if (canFullscreen) {
            if (on && !isFull()) document.documentElement.requestFullscreen().catch(() => {});
            if (!on && isFull()) document.exitFullscreen().catch(() => {});
        }
    });

    // Pressing Esc leaves browser full screen; treat that as leaving focus mode too.
    document.addEventListener('fullscreenchange', () => {
        if (!isFull() && document.body.classList.contains('tp-focus')) setFocus(false);
    });

    let saved = false;
    try { saved = localStorage.getItem(KEY) === '1'; } catch (e) {}
    if (saved) setFocus(true);
})();
