// The theme toggle, the Animations button and the ~/ menu on phones.
//
// The head script has already set data-theme, data-motion and data-js on <html> before
// first paint, so the CSS shows the controls in the right state at once. Without
// JavaScript there is no data-js, and the CSS keeps the controls hidden and shows the
// quick links instead.
(function () {
    'use strict';

    var root = document.documentElement;

    // The terminal script, for animated mode when not phone-like. It is requested the first time the
    // terminal should run, and never in minimal mode or on a phone. Once loaded it sets
    // window.siteTerminal, and applyMotion() starts it.
    var TERMINAL_SRC = 'assets/js/terminal.js';
    var terminalRequested = false;

    // The full theme reveal, from nothing to the farthest corner of the window.
    var REVEAL_MS = 600;

    // How long a theme change is marked for the colour fade: a little longer than the 0.5s
    // transition in style.css, so the fade always ends before the marker goes.
    var FADE_MARK_MS = 600;
    var fadeTimer = null;

    // Phone-like: a narrow window, or a touch screen without hover, such as a phone or a
    // tablet. These get the phone page: no terminal, the ~/ menu, the toggles stacked at the
    // top right, and sparkle in animated mode. A narrow desktop window with a mouse is not
    // phone-like above 600px. The same query is in the head scripts of index.html and
    // post.html, and in style.css.
    var PHONE_QUERY = '(max-width: 600px), (hover: none) and (pointer: coarse)';
    var PHONE = window.matchMedia(PHONE_QUERY);

    function save(key, value) {
        try {
            localStorage.setItem(key, value);
        } catch (e) {
            // Storage is blocked: the choice lasts until the page is closed.
        }
    }

    function each(selector, fn) {
        Array.prototype.forEach.call(document.querySelectorAll(selector), fn);
    }

    function currentMotion() {
        return root.getAttribute('data-motion') === 'animated' ? 'animated' : 'minimal';
    }

    // ---------- Theme ----------

    // The theme the visitor has chosen. During a reveal the page's data-theme can lag
    // behind it: see below.
    var wanted = root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';

    function labelThemeToggles() {
        var label = wanted === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
        each('[data-control="theme"]', function (button) {
            button.setAttribute('aria-label', label);
        });
    }

    // The reveal's curves, as in CSS cubic-bezier(). The first spread eases out from the
    // toggle. A turn back eases in and out, so the circle slows to a stop and gathers speed
    // the other way instead of reversing at full speed. The script follows the same curve
    // as the CSS animation, so it knows where the circle is at any moment.
    var SPREAD = [0, 0, 0.2, 1];
    var TURN = [0.4, 0, 0.2, 1];

    function ease(curve, t) {
        if (t <= 0) {
            return 0;
        }
        if (t >= 1) {
            return 1;
        }
        function bezier(u, p1, p2) {
            return 3 * p1 * u * (1 - u) * (1 - u) + 3 * p2 * u * u * (1 - u) + u * u * u;
        }
        var lo = 0;
        var hi = 1;
        var u = t;
        for (var i = 0; i < 30; i++) {
            u = (lo + hi) / 2;
            if (bezier(u, curve[0], curve[2]) < t) {
                lo = u;
            } else {
                hi = u;
            }
        }
        return bezier(u, curve[1], curve[3]);
    }

    // The theme reveal: animated mode only, with View Transitions.
    //
    // One view transition carries the whole reveal, including any reversals. The old
    // snapshot shows the theme before the first toggle; the new layer is the live page,
    // already in the other theme, clipped to a circle from the toggle's corner. Toggling
    // mid-way restarts the circle's animation from its current radius towards full size or
    // towards 0, with the time scaled to the distance left. The page's data-theme only goes
    // back when a shrink reaches 0, where none of it shows, and the transition then ends
    // with the screen already matching the page. A second view transition is never started
    // over a running one, and none is skipped while its circle moves: both crash Chromium.
    //
    // Reveals alternate. After a circle that ended grown, the next toggle shrinks one back into
    // the corner: the old snapshot is on top, clipped to a circle that shrinks from full size
    // to 0, and the page in the new theme shows from underneath. The one after grows again.
    // A turn back mid-way works the same in both: the circle heads back to where it started.
    var reveal = null;
    var shrinkNext = false; // the last circle ended grown, so the next one shrinks

    // The radius that shows the wanted theme fully: full when the new layer is clipped (a
    // grow), 0 when the old layer is (a shrink).
    function revealTarget(state) {
        return (wanted === state.theme) === (state.layer === 'new') ? state.full : 0;
    }

    function revealRadius() {
        if (!reveal.animation || reveal.animation.currentTime === null) {
            return reveal.from;
        }
        var t = Math.min(1, reveal.animation.currentTime / reveal.duration);
        return reveal.from + (reveal.to - reveal.from) * ease(reveal.curve, t);
    }

    function runCircle(from, to, curve) {
        var duration = Math.max(1, REVEAL_MS * Math.abs(to - from) / reveal.full);
        reveal.from = from;
        reveal.to = to;
        reveal.curve = curve;
        reveal.duration = duration;
        reveal.run += 1;
        var run = reveal.run;
        var name = run % 2 ? 'a' : 'b';
        root.style.setProperty('--reveal-from', from + 'px');
        root.style.setProperty('--reveal-to', to + 'px');
        root.style.setProperty('--reveal-ms', duration + 'ms');
        root.style.setProperty('--reveal-ease', 'cubic-bezier(' + curve.join(', ') + ')');
        root.setAttribute('data-reveal', name);
        reveal.animation = document.getAnimations().filter(function (animation) {
            return animation.animationName === 'theme-reveal-' + name;
        })[0] || null;
        if (!reveal.animation) {
            endReveal();
            return;
        }
        reveal.animation.finished.then(function () {
            if (reveal && reveal.run === run) {
                endReveal();
            }
        }, function () {
            // Replaced by a newer run.
        });
    }

    function endReveal() {
        var state = reveal;
        if (!state) {
            return;
        }
        reveal = null;
        shrinkNext = state.to > 0;
        // After a turn back the page goes back to the theme the transition started from,
        // which is what the screen already shows.
        if (root.getAttribute('data-theme') !== wanted) {
            root.setAttribute('data-theme', wanted);
            // Apply the colours now, before the transition ends and shows the live page.
            void getComputedStyle(document.body).backgroundColor;
        }
        requestAnimationFrame(function () {
            state.transition.skipTransition();
            root.removeAttribute('data-reveal');
            root.removeAttribute('data-reveal-layer');
        });
    }

    function toggleTheme(event) {
        wanted = wanted === 'dark' ? 'light' : 'dark';
        save('theme', wanted);
        labelThemeToggles();

        if (reveal) {
            if (!reveal.animation) {
                // The circle has not started yet; it starts towards the wanted theme.
                return;
            }
            // Mid-way: turn back from where the circle is.
            runCircle(revealRadius(), revealTarget(reveal), TURN);
            return;
        }
        if (currentMotion() !== 'animated') {
            root.setAttribute('data-theme', wanted);
            shrinkNext = false;
            return;
        }
        if (typeof document.startViewTransition !== 'function') {
            // Without View Transitions, animated mode fades the colours. The marker turns the
            // fade on for this change only.
            root.setAttribute('data-theme-fading', '');
            root.setAttribute('data-theme', wanted);
            clearTimeout(fadeTimer);
            fadeTimer = setTimeout(function () {
                root.removeAttribute('data-theme-fading');
            }, FADE_MARK_MS);
            shrinkNext = false;
            return;
        }

        // The circle starts at the toggle's corner nearest the window's corner and grows
        // towards the opposite corner.
        var box = event.currentTarget.getBoundingClientRect();
        var w = root.clientWidth;
        var h = window.innerHeight;
        var x = (box.left + box.right) / 2 < w / 2 ? box.left : box.right;
        var y = (box.top + box.bottom) / 2 < h / 2 ? box.top : box.bottom;
        var state = {
            theme: wanted,
            layer: shrinkNext ? 'old' : 'new',
            full: Math.ceil(Math.max(Math.hypot(x, y), Math.hypot(w - x, y), Math.hypot(x, h - y), Math.hypot(w - x, h - y))),
            from: 0,
            to: 0,
            curve: SPREAD,
            duration: 1,
            run: 0,
            animation: null,
            transition: null
        };
        reveal = state;
        root.setAttribute('data-reveal-layer', state.layer);
        root.style.setProperty('--reveal-x', x + 'px');
        root.style.setProperty('--reveal-y', y + 'px');
        root.setAttribute('data-reveal', 'start');
        state.transition = document.startViewTransition(function () {
            root.setAttribute('data-theme', state.theme);
        });
        state.transition.ready.then(function () {
            if (reveal === state) {
                var start = state.layer === 'new' ? 0 : state.full;
                runCircle(start, revealTarget(state), SPREAD);
            }
        }, function () {
            if (reveal === state) {
                reveal = null;
                root.removeAttribute('data-reveal');
                root.removeAttribute('data-reveal-layer');
                root.setAttribute('data-theme', wanted);
            }
        });
    }

    // Turning animations off finishes a reveal at once.
    function stopReveal() {
        if (reveal) {
            if (reveal.animation) {
                reveal.animation.finish();
            }
            endReveal();
        }
    }

    // ---------- Animations ----------

    // The terminal runs in animated mode only when not phone-like (PHONE is the one query; style.css
    // holds the same one). On a phone or touch tablet, animated mode is the page with sparkle.
    function terminalWanted() {
        return currentMotion() === 'animated' && !PHONE.matches;
    }

    // The animated-mode hook: called at load, on every switch, and when the page becomes phone-like or
    // stops being it in animated mode. When the terminal should run it starts it, loading its script the first time.
    // Otherwise it stops the terminal, and the page shows again at the current path's section.
    // That scroll happens only when the page shows in place of the terminal, or for the first time at
    // load. A switch while the page already shows (minimal to animated on a phone, or back) leaves
    // the visitor where they are.
    var pageShown = false;

    function applyMotion() {
        var animated = currentMotion() === 'animated';
        each('[data-control="motion"]', function (button) {
            button.setAttribute('aria-checked', animated ? 'true' : 'false');
        });
        if (terminalWanted()) {
            endLanding();
            pageShown = false;
            if (window.siteTerminal) {
                window.siteTerminal.start();
            } else if (TERMINAL_SRC && !terminalRequested) {
                terminalRequested = true;
                var script = document.createElement('script');
                script.src = TERMINAL_SRC;
                script.onload = applyMotion;
                // If the terminal cannot load, show the minimal page for this visit, without saving.
                script.onerror = function () {
                    terminalRequested = false;
                    root.setAttribute('data-motion', 'minimal');
                    applyMotion();
                };
                document.head.appendChild(script);
            }
        } else {
            if (window.siteTerminal) {
                window.siteTerminal.stop();
            }
            if (!pageShown) {
                pageShown = true;
                scrollToPath();
            }
        }
    }

    // Without the terminal: a #/path address (shared from the terminal) scrolls to its section: the
    // element with that data-path, or the first one under it, or else its parent folder's. #/ goes to
    // the top.
    function scrollToPath() {
        var m = location.hash.match(/^#\/([\w.\/-]*)$/);
        if (!m || terminalWanted()) {
            endLanding();
            return;
        }
        var path = m[1];
        var target = null;
        while (path && !target) {
            target = document.querySelector('[data-path="' + path + '"]') ||
                document.querySelector('[data-path^="' + path + '"]');
            path = path.replace(/[^\/]*\/?$/, '');
        }
        if (target) {
            headerJump();
            target.scrollIntoView();
            holdLanding(target);
        } else {
            endLanding();
            window.scrollTo(0, 0);
        }
    }

    // At load the scroll above can run before the web fonts arrive, and their text reflows the page
    // above the section, so it would stop short. So while the page is still loading, each change in
    // the page's size lands the section again, instantly, until the page settles (the fonts are ready
    // and the page has loaded, then two frames). A call once the page has settled scrolls once, as
    // before. The hold ends at once on the visitor's first scroll input (wheel, touch, key or press),
    // on a window resize, on the next scrollToPath, and when the terminal takes over, so it never
    // fights anyone.
    var landing = null; // { target, observer } while a section is held in place
    var LANDING_ENDS = ['wheel', 'touchstart', 'keydown', 'mousedown', 'resize'];

    function pageSettled() {
        return document.readyState === 'complete' && (!document.fonts || document.fonts.status === 'loaded');
    }

    function endLanding() {
        if (!landing) {
            return;
        }
        if (landing.observer) {
            landing.observer.disconnect();
        }
        landing = null;
        LANDING_ENDS.forEach(function (type) {
            window.removeEventListener(type, endLanding, true);
        });
    }

    // Lands target where scrollIntoView() puts it (its top at its scroll-margin-top, within the page),
    // from its layout position, so a transform running on it or above it (sparkle's rise, the switch's
    // fade) cannot shift where it lands.
    function landOn(target) {
        var y = 0;
        for (var el = target; el; el = el.offsetParent) {
            y += el.offsetTop;
        }
        y -= parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
        var max = document.documentElement.scrollHeight - window.innerHeight;
        window.scrollTo(window.scrollX, Math.max(0, Math.min(y, max)));
    }

    function holdLanding(target) {
        endLanding();
        if (pageSettled()) {
            return;
        }
        var state = { target: target, observer: null };
        landing = state;
        function again() {
            if (landing !== state) {
                return;
            }
            if (terminalWanted()) {
                endLanding();
                return;
            }
            landOn(target);
        }
        LANDING_ENDS.forEach(function (type) {
            window.addEventListener(type, endLanding, true);
        });
        if (window.ResizeObserver) {
            state.observer = new ResizeObserver(again);
            state.observer.observe(document.body);
        }
        var fonts = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
        var loaded = document.readyState === 'complete' ? Promise.resolve() : new Promise(function (resolve) {
            window.addEventListener('load', resolve, { once: true });
        });
        Promise.all([fonts, loaded]).then(function () {
            again();
            requestAnimationFrame(function () {
                requestAnimationFrame(function () {
                    again();
                    if (landing === state) {
                        endLanding();
                    }
                });
            });
        });
    }

    // The Animations switch. A click asks for the other mode: the button's state and caption
    // change at once, the ball plays its switch bounces, and the mode applies when they end.
    // Until then the page keeps running as it was. A click during the bounces queues the
    // opposite request, once; more clicks while one is queued are ignored. The queued request
    // plays its bounces after the current ones, and then its mode applies, so on, off, on ends
    // on. Without the Web Animations API the mode applies at once.
    //
    // Where the switch swaps the terminal and the plain page (not phone-like), the bounces lead
    // into a short crossover: the outgoing view fades out, the mode applies, and the incoming
    // view fades in. A click during the crossover queues too: the crossover finishes, then the
    // queued request plays its bounces and crossover. On a phone-like screen the page stays
    // the same, so the mode applies straight after the bounces.
    var request = null; // { to: 'animated' or 'minimal', queued: true or false }
    var SWITCH = {
        outMs: 250,       // the outgoing view fades out
        inMs: 300,        // the incoming view fades in
        shiftPx: 6,       // each moves this far up as it goes: out upwards, in from below
        out: 'ease-in',
        in: 'ease-out',
        viewWaitMs: 3000  // switching on: how long to wait for terminal.js to show its view
    };

    function opposite(motion) {
        return motion === 'animated' ? 'minimal' : 'animated';
    }

    function showRequest(motion) {
        each('[data-control="motion"]', function (button) {
            button.setAttribute('aria-checked', motion === 'animated' ? 'true' : 'false');
            button.setAttribute('data-request', motion === 'animated' ? 'on' : 'off');
        });
    }

    function toggleMotion() {
        if (typeof root.animate !== 'function') {
            applyMode(opposite(currentMotion()));
            return;
        }
        if (!request) {
            request = { to: opposite(currentMotion()), queued: false };
            showRequest(request.to);
            playSwitch(request.to);
        } else if (!request.queued) {
            request.queued = true;
            showRequest(opposite(request.to));
        }
    }

    function switchEnded() {
        if (request.queued) {
            request = { to: opposite(request.to), queued: false };
            playSwitch(request.to);
            return;
        }
        var motion = request.to;
        crossover(motion, function () {
            var queued = request.queued;
            request = null;
            if (queued) {
                request = { to: opposite(motion), queued: false };
                showRequest(request.to);
                playSwitch(request.to);
            }
        });
    }

    // What each mode shows where the terminal can run: the terminal's view, or the page.
    function shownBy(motion) {
        var list = motion === 'animated' ? [document.querySelector('.term-view')] :
            [document.querySelector('main'), document.querySelector('.site-header .quick-links')];
        return list.filter(function (node) {
            return node && node.getClientRects().length > 0;
        });
    }

    // Fades out what the current mode shows, applies `motion`, then fades in what it shows.
    // The ball stays as the switch left it until the mode applies (switching stays true).
    function crossover(motion, done) {
        var outgoing = PHONE.matches || motion === currentMotion() ? [] : shownBy(currentMotion());
        if (!outgoing.length) {
            applyMode(motion);
            done();
            return;
        }
        switching = true;
        var lift = 'translateY(-' + SWITCH.shiftPx + 'px)';
        var outs = outgoing.map(function (node) {
            return node.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: lift }],
                { duration: SWITCH.outMs, easing: SWITCH.out, fill: 'forwards' });
        });
        Promise.all(outs.map(function (run) {
            return run.finished;
        })).then(function () {
            applyMode(motion);
            outs.forEach(function (run) {
                run.cancel();
            });
            fadeIn(motion, done);
        }, function () {
            applyMode(motion);
            done();
        });
    }

    function fadeIn(motion, done) {
        var drop = 'translateY(' + SWITCH.shiftPx + 'px)';
        function play(nodes) {
            var ins = nodes.map(function (node) {
                return node.animate([{ opacity: 0, transform: drop }, { opacity: 1, transform: 'none' }],
                    { duration: SWITCH.inMs, easing: SWITCH.in });
            });
            Promise.all(ins.map(function (run) {
                return run.finished;
            })).then(done, done);
        }
        var nodes = shownBy(motion);
        if (nodes.length || motion !== 'animated' || !window.MutationObserver) {
            play(nodes);
            return;
        }
        // The first switch on loads terminal.js; its view appears when the script has run.
        var timer = null;
        var watch = new MutationObserver(function () {
            var view = shownBy('animated');
            if (view.length) {
                watch.disconnect();
                clearTimeout(timer);
                play(view);
            }
        });
        watch.observe(document.body, { childList: true });
        timer = setTimeout(function () {
            watch.disconnect();
            play([]);
        }, SWITCH.viewWaitMs);
    }

    function applyMode(motion) {
        each('[data-control="motion"]', function (button) {
            button.removeAttribute('data-request');
        });
        save('motion', motion);
        if (motion !== currentMotion()) {
            if (motion === 'minimal') {
                stopReveal();
                busy = 0;
            }
            root.setAttribute('data-motion', motion);
        }
        stopBall();
        applyMotion();
        applySparkle();
        if (motion === 'animated' && busy > 0) {
            startBounce();
        }
    }

    // ---------- The phone header ----------

    // On a phone-like screen in animated mode, the header (~/ and the two toggles) scrolls away with
    // the page, and slides back (transform only) once the visitor has kept scrolling up for a while,
    // wherever they are. While it is back away from the top it is sticky (data-header on it;
    // style.css), so it keeps its place in the flow and nothing below it moves; at the top it is
    // simply in its place. In minimal mode it never comes back on its own: it stays at the top of
    // the page, and the visitor scrolls there to reach it.
    var HEADER = {
        slideMs: 200,        // the slide in or out
        showFraction: 0.25,  // shown after scrolling up this share of the window's height, in all
        pauseMs: 800,        // ...with no scroll down and no pause longer than this between steps
        hidePx: 8,           // hidden after scrolling down this far
        in: 'ease-out',
        out: 'ease-in'
    };
    var header = document.querySelector('.site-header');
    // Fully out of view from where it sticks (0.75rem down, its place at the top of the page).
    var HEADER_AWAY = 'translateY(calc(-100% - 0.75rem))';
    var headerState = 'static'; // 'static' (in its place, or scrolled away) or 'shown' (sticky)
    var headerSlide = null;
    var headerLastY = 0;
    var headerUp = 0;
    var headerUpAt = 0;
    var headerDown = 0;
    var headerTicking = false;
    // After a jump (an in-page link, a menu row, a section address), scrolling is the page's, not the
    // visitor's: the header goes and stays away until the visitor's next scroll input.
    var headerJumping = false;

    function headerMenuOpen() {
        return Boolean(menu && !menu.hidden);
    }

    function headerStop() {
        if (headerSlide) {
            headerSlide.onfinish = null;
            headerSlide.cancel();
            headerSlide = null;
        }
    }

    function headerSet(state, slide) {
        headerStop();
        var animate = slide && currentMotion() === 'animated' && typeof header.animate === 'function';
        if (state === 'shown') {
            headerState = 'shown';
            header.setAttribute('data-header', 'shown');
            if (animate) {
                headerSlide = header.animate([{ transform: HEADER_AWAY }, { transform: 'none' }],
                    { duration: HEADER.slideMs, easing: HEADER.in });
                headerSlide.onfinish = headerStop;
            }
        } else if (animate) {
            headerState = 'static';
            headerSlide = header.animate([{ transform: 'none' }, { transform: HEADER_AWAY }],
                { duration: HEADER.slideMs, easing: HEADER.out, fill: 'forwards' });
            headerSlide.onfinish = function () {
                header.removeAttribute('data-header');
                headerStop();
            };
        } else {
            headerState = 'static';
            header.removeAttribute('data-header');
        }
        headerUp = 0;
        headerDown = 0;
    }

    // Where the header's top and bottom sit in the page when it is in its place. A sticky element
    // reports where it is stuck, so this is measured while it is not sticky, and kept.
    var headerHome = null;

    function headerSpan() {
        if (!headerHome || !header.hasAttribute('data-header')) {
            var top = 0;
            for (var el = header; el; el = el.offsetParent) {
                top += el.offsetTop;
            }
            headerHome = { top: top, bottom: top + header.offsetHeight };
        }
        return headerHome;
    }

    function headerUpdate() {
        headerTicking = false;
        var max = Math.max(0, root.scrollHeight - window.innerHeight);
        // Rubber-band overscroll (iOS) reports positions past either end: read them as the end.
        var y = Math.min(Math.max(window.scrollY, 0), max);
        var delta = y - headerLastY;
        headerLastY = y;
        if (currentMotion() !== 'animated') {
            if (headerState === 'shown' || headerSlide) {
                headerSet('static', false);
            }
            return;
        }
        if (!PHONE.matches || headerMenuOpen() || headerJumping) {
            return;
        }
        var span = headerSpan();
        if (y <= 0) {
            // At the top it sticks exactly where its place is: drop the sticky state, nothing moves.
            if (headerState === 'shown' || headerSlide) {
                headerSet('static', false);
            }
            return;
        }
        // Only a sustained scroll up counts: any scroll down, or a pause, starts the count again, so
        // jitter, a fling settling and a bounce at either end never add up to it.
        var now = performance.now();
        if (delta < 0) {
            if (now - headerUpAt > HEADER.pauseMs) {
                headerUp = 0;
            }
            headerUp -= delta;
            headerUpAt = now;
            headerDown = 0;
        } else if (delta > 0) {
            headerDown += delta;
            headerUp = 0;
        }
        if (headerState === 'static' && headerUp >= window.innerHeight * HEADER.showFraction &&
                y > span.bottom) {
            headerSet('shown', true);
        } else if (headerState === 'shown' && headerDown >= HEADER.hidePx) {
            // Near the top it is partly in view in its place: go there at once, not by a slide.
            headerSet('static', y > span.bottom);
        }
    }

    function headerJump() {
        if (!header || !PHONE.matches) {
            return;
        }
        headerJumping = true;
        if (headerState === 'shown' || headerSlide) {
            headerSet('static', false);
        }
    }

    function initPhoneHeader() {
        if (!header) {
            return;
        }
        ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach(function (type) {
            window.addEventListener(type, function () {
                headerJumping = false;
            }, { capture: true, passive: true });
        });
        window.addEventListener('hashchange', headerJump);
        document.addEventListener('click', function (event) {
            var link = event.target.closest && event.target.closest('a[href^="#"]');
            if (link) {
                headerJump();
            }
        });
        headerLastY = window.scrollY;
        window.addEventListener('scroll', function () {
            if (!headerTicking) {
                headerTicking = true;
                requestAnimationFrame(headerUpdate);
            }
        }, { passive: true });
        // In animated mode, Tab into the header from further down the page shows it where the visitor
        // is. The browser has already scrolled the page up to the focused control by now, but the
        // scroll handler has not run yet, so headerLastY still holds where the visitor was: show the
        // header and go back. (In minimal mode the browser's scroll to the top stands.)
        header.addEventListener('focusin', function () {
            var before = headerLastY;
            if (!PHONE.matches || currentMotion() !== 'animated' || headerJumping ||
                    headerState === 'shown' || before <= headerSpan().top) {
                return;
            }
            headerSet('shown', false);
            if (Math.abs(window.scrollY - before) > 1) {
                window.scrollTo(window.scrollX, before);
            }
        });
        // Focus that lands under the shown header (Shift+Tab up the page, say) sends the header away,
        // so the focused control is never covered.
        document.addEventListener('focusin', function (event) {
            if (headerState !== 'shown' || header.contains(event.target)) {
                return;
            }
            if (event.target.getBoundingClientRect().top < header.getBoundingClientRect().bottom) {
                headerSet('static', false);
            }
        });
        // Switching to minimal puts the header back in its place. It keeps its place in the flow
        // while sticky, so nothing moves and the scroll position stays.
        new MutationObserver(function () {
            if (currentMotion() !== 'animated' && (headerState === 'shown' || headerSlide)) {
                headerSet('static', false);
            }
        }).observe(root, { attributes: true, attributeFilter: ['data-motion'] });
        // Leaving phone-like (a wider window, or a rotated tablet) puts the header back in its place.
        PHONE.addEventListener('change', function () {
            if (!PHONE.matches) {
                headerSet('static', false);
            }
        });
    }

    // ---------- Sparkle (phones and tablets) ----------

    // On a phone-like screen, Animations on is the normal page with a few effects from
    // sparkle.js, never the terminal. The file is requested once, the first time it is wanted.
    // Switching Animations off, or a window that stops being phone-like, stops it at once; it
    // starts again without a second request. Until it first runs, CSS holds back what it will
    // play, with a failsafe.
    var SPARKLE_SRC = 'assets/js/sparkle.js';
    var sparkleRequested = false;

    function sparkleWanted() {
        return currentMotion() === 'animated' && PHONE.matches && Boolean(document.querySelector('main [data-path]'));
    }

    function applySparkle() {
        var wanted = sparkleWanted();
        if (window.sparkle) {
            window.sparkle.set(wanted);
        } else if (wanted && !sparkleRequested) {
            sparkleRequested = true;
            var script = document.createElement('script');
            script.src = SPARKLE_SRC;
            script.onerror = function () {
                root.setAttribute('data-sparkle', 'off');
            };
            document.head.appendChild(script);
        } else if (!sparkleRequested) {
            // Not wanted at load: nothing is held back, now or after a later switch.
            root.setAttribute('data-sparkle', 'off');
        }
    }

    // ---------- The Animations icon: a bouncing ball ----------

    // In animated mode the ball bounces while something on the page animates. The terminal
    // and sparkle announce that with a site:motion event on document, with detail
    // { busy: true } when a sequence or effect starts and { busy: false } when it ends or is
    // skipped. A count keeps overlapping sources apart, so one source ending does not land the
    // ball while another still runs. Every bounce is a whole cycle, floor to floor, so when the
    // count reaches 0 the ball finishes the bounce it is in and rests on the floor: it never
    // stops in the air. A switch plays a few bounces, each lower and quicker than the last; the
    // fill fades in over the first when switching on, and out over the last when switching
    // off. Minimal mode never bounces on the busy signal.
    var BALL = {
        bounceMs: 600,     // one full-height bounce, floor to floor
        risePx: 7,         // its height, in the icon's 24-unit grid
        shadowScale: 0.55, // the shadow's width at the top of a full-height bounce
        switchBounces: 3,  // bounces a switch plays
        decay: 0.6,        // each switch bounce's height, relative to the one before
        rise: 'cubic-bezier(0.33, 1, 0.68, 1)',
        fall: 'cubic-bezier(0.32, 0, 0.67, 0)'
    };
    var busy = 0;
    var runs = null;      // the animations playing now: a busy bounce or a switch
    var switching = false;

    // One animation per part, through the given bounces: each { h: 0 to 1 of full height,
    // ms }. The fill's keyframes, when given, run over the same time.
    function playBounces(bounces, fillFrames, done) {
        var total = bounces.reduce(function (sum, b) {
            return sum + b.ms;
        }, 0);
        function frames(top) {
            var list = [];
            var at = 0;
            bounces.forEach(function (b) {
                list.push({ offset: at / total, transform: 'none', easing: BALL.rise });
                list.push({ offset: (at + b.ms / 2) / total, transform: top(b.h), easing: BALL.fall });
                at += b.ms;
            });
            list.push({ offset: 1, transform: 'none' });
            return list;
        }
        // What played before has ended; this also drops a fill held from an earlier switch.
        if (runs) {
            runs.forEach(function (run) {
                run.cancel();
            });
        }
        var list = [];
        each('[data-control="motion"] .ball', function (ball) {
            list.push(ball.animate(frames(function (h) {
                return 'translateY(-' + (BALL.risePx * h) + 'px)';
            }), { duration: total }));
        });
        each('[data-control="motion"] .ball-shadow', function (shadow) {
            list.push(shadow.animate(frames(function (h) {
                return 'scaleX(' + (1 - (1 - BALL.shadowScale) * h) + ')';
            }), { duration: total }));
        });
        if (fillFrames) {
            each('[data-control="motion"] .ball-fill', function (fill) {
                list.push(fill.animate(fillFrames(total), { duration: total, fill: 'forwards' }));
            });
        }
        runs = list;
        Promise.all(list.map(function (run) {
            return run.finished;
        })).then(function () {
            if (runs === list) {
                done();
            }
        }, function () {
            // Cancelled.
        });
    }

    function stopBall() {
        if (runs) {
            runs.forEach(function (run) {
                run.cancel();
            });
        }
        runs = null;
        switching = false;
    }

    // A busy bounce, again and again while the page is busy, in animated mode.
    function startBounce() {
        if (runs || switching || typeof root.animate !== 'function') {
            return;
        }
        playBounces([{ h: 1, ms: BALL.bounceMs }], null, function () {
            runs = null;
            if (busy > 0 && !switching && currentMotion() === 'animated') {
                startBounce();
            }
        });
    }

    // The switch bounces towards `motion`, then switchEnded(). A busy bounce in the air lands
    // first, so the ball never jumps.
    function playSwitch(motion) {
        var on = motion === 'animated';
        var bounces = [];
        var h = 1;
        for (var i = 0; i < BALL.switchBounces; i++) {
            bounces.push({ h: h, ms: BALL.bounceMs * Math.sqrt(h) });
            h *= BALL.decay;
        }
        function fillFrames(total) {
            var first = bounces[0].ms / total;
            var last = 1 - bounces[bounces.length - 1].ms / total;
            return on ?
                [{ offset: 0, opacity: 0 }, { offset: first, opacity: 1 }, { offset: 1, opacity: 1 }] :
                [{ offset: 0, opacity: 1 }, { offset: last, opacity: 1 }, { offset: 1, opacity: 0 }];
        }
        function go() {
            switching = true;
            playBounces(bounces, fillFrames, function () {
                // Holds the end state (the fill's last frame) until the mode applies, and keeps
                // busy bounces out through the crossover; applyMode() releases both.
                switchEnded();
            });
        }
        if (runs && !switching) {
            // A busy bounce: let it land, then switch.
            var landing = runs;
            switching = true;
            Promise.all(landing.map(function (run) {
                return run.finished;
            })).then(go, go);
        } else {
            go();
        }
    }

    document.addEventListener('site:motion', function (event) {
        busy = Math.max(0, busy + (event.detail && event.detail.busy ? 1 : -1));
        if (busy > 0 && currentMotion() === 'animated') {
            startBounce();
        }
    });

    // ---------- Blog links ----------

    // With JavaScript, posts open on the post page instead of as raw markdown.
    var POST_LINK = /^(?:blog\/([a-z0-9-]+)\.md|post\.html\?p=([a-z0-9-]+))$/;

    function rewriteBlogLinks() {
        each('[data-path="blog/"] a[href]', function (link) {
            var m = link.getAttribute('href').match(POST_LINK);
            if (m && m[1]) {
                link.setAttribute('href', 'post.html?p=' + m[1]);
            }
        });
    }

    // ---------- The ~/ menu (phones) ----------

    // The tree comes from the sections of index.html, marked with data-path, so it never
    // repeats their content. The post page has no sections, so it reads index.html the
    // first time the menu opens.
    function buildTree(doc, base) {
        var top = { kids: [] };

        function folder(parent, name) {
            for (var i = 0; i < parent.kids.length; i++) {
                if (parent.kids[i].name === name && parent.kids[i].kids) {
                    return parent.kids[i];
                }
            }
            var made = { name: name, kids: [] };
            parent.kids.push(made);
            return made;
        }

        Array.prototype.forEach.call(doc.querySelectorAll('main [data-path]'), function (el) {
            var path = el.getAttribute('data-path');
            var parts = path.split('/');
            var node = top;
            for (var i = 0; i < parts.length - 1; i++) {
                node = folder(node, parts[i] + '/');
            }
            var file = parts[parts.length - 1];
            if (file) {
                var target = el.id ? el : el.closest('[id]');
                node.kids.push({ name: file, href: base + '#' + (target ? target.id : ''), path: path, markdown: true });
                // A project's repository, as in the terminal: source/ beside its BRIEF.md.
                var repo = /\/BRIEF\.md$/.test(path) && el.querySelector('h3 a[href]');
                if (repo) {
                    node.kids.push({ name: 'source/', href: repo.getAttribute('href'), newTab: true });
                }
            } else if (path === 'blog/') {
                Array.prototype.forEach.call(el.querySelectorAll('a[href]'), function (link) {
                    var m = link.getAttribute('href').match(POST_LINK);
                    if (m) {
                        var name = m[1] || m[2];
                        node.kids.push({ name: name + '.md', href: 'post.html?p=' + name });
                    }
                });
            }
        });
        // CV.pdf sits at ~ after the files there (WHOAMI.md, CONTACT.md), before the folders.
        var firstFolder = 0;
        while (firstFolder < top.kids.length && !top.kids[firstFolder].kids) {
            firstFolder++;
        }
        top.kids.splice(firstFolder, 0, { name: 'CV.pdf', href: 'CV.pdf', newTab: true });
        return top.kids;
    }

    var menu = null;
    var menuScrim = null;
    var MENU_FADE_MS = 150;
    var menuButton = document.querySelector('[data-control="menu"]');
    var menuTree = null;
    var outside = [];
    var folderCount = 0;
    var CLOSE_ICON = '<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';

    function make(tag, className, text) {
        var el = document.createElement(tag);
        if (className) {
            el.className = className;
        }
        if (text) {
            el.textContent = text;
        }
        return el;
    }

    // One row: the line cells for each level above, the branch, then the entry.
    function renderList(nodes, rails) {
        var list = make('ul');
        nodes.forEach(function (node, index) {
            var last = index === nodes.length - 1;
            var item = make('li');
            var row = make('div', 'tree-row');
            rails.forEach(function (rail) {
                row.appendChild(make('span', 'tree-line' + (rail ? ' tree-rail' : ''), rail ? '│   ' : '    '));
            });
            row.appendChild(make('span', 'tree-line ' + (last ? 'tree-elbow' : 'tree-tee'), last ? '└── ' : '├── '));
            Array.prototype.forEach.call(row.childNodes, function (cell) {
                cell.setAttribute('aria-hidden', 'true');
            });
            var entry;
            if (node.kids) {
                folderCount += 1;
                var children = renderList(node.kids, rails.concat([!last]));
                children.id = 'site-menu-folder-' + folderCount;
                children.hidden = true;
                entry = make('button', null, node.name);
                entry.type = 'button';
                entry.setAttribute('aria-expanded', 'false');
                entry.setAttribute('aria-controls', children.id);
                entry.addEventListener('click', function () {
                    var open = entry.getAttribute('aria-expanded') !== 'true';
                    entry.setAttribute('aria-expanded', open ? 'true' : 'false');
                    children.hidden = !open;
                });
                row.appendChild(entry);
                item.appendChild(row);
                item.appendChild(children);
            } else {
                entry = make('a', null, node.name);
                entry.href = node.href;
                if (node.newTab) {
                    entry.target = '_blank';
                    entry.rel = 'noopener';
                }
                entry.addEventListener('click', function (event) {
                    if (node.markdown && !PHONE.matches) {
                        site.openFile(node, event);
                    } else {
                        closeMenu(false);
                    }
                });
                row.appendChild(entry);
                item.appendChild(row);
            }
            list.appendChild(item);
        });
        return list;
    }

    // What a tap on a markdown file does: the link goes to its section and the menu closes.
    // On phone-like screens this is always so, in both modes, since they have no terminal.
    // Elsewhere the terminal may replace it to cat the file instead.
    var site = window.site = window.site || {};
    site.openFile = function () {
        closeMenu(false);
    };

    function buildMenu() {
        menu = make('div', 'menu');
        menu.id = 'site-menu';
        menu.hidden = true;
        var scrim = menuScrim = make('div', 'menu-scrim');
        var panel = make('div', 'menu-panel');
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-modal', 'true');
        panel.setAttribute('aria-label', 'Site menu');
        var head = make('div', 'menu-head');
        head.appendChild(make('span', 'menu-root', '~/'));
        var close = make('button', 'icon-button menu-close');
        close.type = 'button';
        close.setAttribute('aria-label', 'Close menu');
        close.innerHTML = CLOSE_ICON;
        head.appendChild(close);
        menuTree = make('nav');
        menuTree.setAttribute('aria-label', 'Site');
        panel.appendChild(head);
        panel.appendChild(menuTree);
        menu.appendChild(scrim);
        menu.appendChild(panel);
        document.body.appendChild(menu);

        close.addEventListener('click', function () {
            closeMenu(true);
        });
        scrim.addEventListener('click', function () {
            closeMenu(true);
        });
        menu.addEventListener('keydown', function (event) {
            if (event.key === 'Escape') {
                event.preventDefault();
                closeMenu(true);
            } else if (event.key === 'Tab') {
                var list = focusables();
                var first = list[0];
                var last = list[list.length - 1];
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        });
    }

    function fillTree(nodes) {
        var list = renderList(nodes, []);
        list.className = 'tree';
        menuTree.textContent = '';
        menuTree.appendChild(list);
    }

    // The tree, from this page or from index.html. Resolves once it is in the panel.
    var treeReady = null;

    function loadTree() {
        if (treeReady) {
            return treeReady;
        }
        if (document.querySelector('main [data-path]')) {
            fillTree(buildTree(document, ''));
            treeReady = Promise.resolve();
        } else {
            treeReady = fetch('index.html').then(function (response) {
                if (!response.ok) {
                    throw new Error(response.status);
                }
                return response.text();
            }).then(function (html) {
                fillTree(buildTree(new DOMParser().parseFromString(html, 'text/html'), 'index.html'));
            }).catch(function () {
                // Offline or blocked: one way home instead of the tree.
                fillTree([{ name: 'index.html', href: 'index.html' }]);
            });
        }
        return treeReady;
    }

    function focusables() {
        return Array.prototype.filter.call(menu.querySelectorAll('a[href], button'), function (el) {
            return el.offsetParent !== null;
        });
    }

    function openMenu() {
        loadTree().then(function () {
            // The panel always opens at the top level, every folder closed.
            Array.prototype.forEach.call(menu.querySelectorAll('.tree button[aria-expanded="true"]'), function (folder) {
                folder.setAttribute('aria-expanded', 'false');
                document.getElementById(folder.getAttribute('aria-controls')).hidden = true;
            });
            menu.hidden = false;
            menuButton.setAttribute('aria-expanded', 'true');
            // Animated mode: the blurred backdrop fades in; the panel shows at once.
            if (currentMotion() === 'animated' && typeof menuScrim.animate === 'function') {
                menuScrim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MENU_FADE_MS, easing: 'ease-out' });
            }
            outside = Array.prototype.filter.call(document.body.children, function (el) {
                return el !== menu && el.tagName !== 'SCRIPT' && !el.inert;
            });
            outside.forEach(function (el) {
                el.inert = true;
            });
            root.style.overflow = 'hidden';
            var first = menu.querySelector('.tree a, .tree button');
            (first || focusables()[0]).focus();
        });
    }

    // Closing returns focus to the ~/ button, except when an entry moves the reader on.
    function closeMenu(returnFocus) {
        if (!menu || menu.hidden) {
            return;
        }
        menu.hidden = true;
        menuButton.setAttribute('aria-expanded', 'false');
        outside.forEach(function (el) {
            el.inert = false;
        });
        outside = [];
        root.style.overflow = '';
        if (returnFocus) {
            menuButton.focus({ preventScroll: true });
        }
    }

    // ---------- Wire up ----------

    rewriteBlogLinks();
    each('[data-control="theme"]', function (button) {
        button.addEventListener('click', toggleTheme);
    });
    // While a view transition runs, the browser sends clicks and taps to <html>, not to the
    // element under them, and hit-testing finds only <html>. A click there that lands on a theme
    // toggle's box goes to the toggle, so the circle can be turned back mid-spread. Any other
    // click during the reveal finishes the reveal at once, then goes to the element under it
    // once the snapshot is gone. Clicks that reach their element are left alone.
    document.addEventListener('click', function (event) {
        if (event.target !== root) {
            return;
        }
        var onToggle = false;
        each('[data-control="theme"]', function (button) {
            var box = button.getBoundingClientRect();
            if (box.width && event.clientX >= box.left && event.clientX <= box.right &&
                    event.clientY >= box.top && event.clientY <= box.bottom) {
                onToggle = true;
                toggleTheme({ currentTarget: button });
            }
        });
        if (onToggle || !reveal || !reveal.transition) {
            return;
        }
        var transition = reveal.transition;
        var init = {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: event.clientX,
            clientY: event.clientY,
            screenX: event.screenX,
            screenY: event.screenY,
            button: event.button,
            ctrlKey: event.ctrlKey,
            shiftKey: event.shiftKey,
            altKey: event.altKey,
            metaKey: event.metaKey
        };
        stopReveal();
        transition.finished.then(function () {
            requestAnimationFrame(function () {
                var target = document.elementFromPoint(init.clientX, init.clientY);
                if (target && target !== root) {
                    target.dispatchEvent(new MouseEvent('click', init));
                }
            });
        });
    });
    each('[data-control="motion"]', function (button) {
        button.addEventListener('click', toggleMotion);
    });
    window.addEventListener('hashchange', scrollToPath);
    initPhoneHeader();
    labelThemeToggles();
    applyMotion();
    site.sparkleWanted = sparkleWanted;
    applySparkle();
    PHONE.addEventListener('change', applySparkle);
    // Becoming phone-like, or not, in animated mode stops or starts the terminal.
    PHONE.addEventListener('change', function () {
        if (currentMotion() === 'animated') {
            applyMotion();
        }
    });
    if (menuButton) {
        buildMenu();
        menuButton.addEventListener('click', openMenu);
    }
})();
