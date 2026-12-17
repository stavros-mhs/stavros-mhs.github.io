// Sparkle: Animations on, on a phone or tablet. The normal page plus three effects: headings type in,
// sections rise into view, links draw an underline on tap or focus. site.js loads this file and switches it with window.sparkle.set(). Only opacity and
// transform animate, and a tap or key finishes what is running.
(function () {
    'use strict';

    // Every duration. The 1s failsafe, for when this file never runs, is in style.css.
    var CONFIG = {
        easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
        trigger: '0px 0px -10% 0px',
        type: { delayMs: 60, charMs: 45, holdMs: 450, fadeMs: 250, nextMs: 150 },
        rise: { ms: 480, offsetPx: 14 },
        underline: { drawMs: 320, lineStepMs: 100, holdMs: 500, fadeMs: 220, belowEm: 0.19 }
    };

    var root = document.documentElement;
    var on = false;
    var observers = [];
    var pending = new Map(); // element -> [play, undo]
    var running = new Set();
    var layer = null;

    function make(tag, className, hidden) {
        var node = document.createElement(tag);
        node.className = className || '';
        if (hidden) {
            node.setAttribute('aria-hidden', 'true');
        }
        return node;
    }

    function each(selector, fn) {
        Array.prototype.forEach.call(document.querySelectorAll(selector), fn);
    }

    // The busy signal for the Animations icon in site.js: busy when the first effect starts,
    // not busy once the last one has finished or been cancelled.
    function signal(busy) {
        document.dispatchEvent(new CustomEvent('site:motion', { detail: { busy: busy } }));
    }

    function play(target, frames, t) {
        var a = target.animate(frames, {
            duration: t.duration || 0,
            delay: t.delay || 0,
            easing: t.easing || CONFIG.easing,
            fill: t.fill || 'backwards'
        });
        if (!running.size) {
            signal(true);
        }
        running.add(a);
        a.finished.catch(function () {}).then(function () {
            running.delete(a);
            if (!running.size) {
                signal(false);
            }
        });
        return a;
    }

    function whenDone(anims, fn) {
        Promise.all(anims.map(function (a) { return a.finished; })).then(fn, fn);
    }

    // Finishes what is running.
    function finishAll() {
        running.forEach(function (a) {
            a.finish();
        });
    }

    // A target plays once its top passes 90% of the view, or once it is wholly in view.
    function watch(target, playFn, undoFn) {
        pending.set(target, [playFn, undoFn]);
        observers.forEach(function (o) { o.observe(target); });
    }

    function observer(minRatio, options) {
        return new IntersectionObserver(function (entries) {
            entries.forEach(function (e) {
                var item = pending.get(e.target);
                if (item && e.isIntersecting && e.intersectionRatio >= minRatio) {
                    pending.delete(e.target);
                    observers.forEach(function (o) { o.unobserve(e.target); });
                    item[0]();
                }
            });
        }, options);
    }

    // type: letters appear one by one after the # prefix, behind a block cursor. Screen
    // readers get a hidden copy of the whole text; the heading is plain text again after.
    // Returns the function that types it: given a wait in ms, it starts typing after it and
    // returns when the next heading may start, in ms from now.
    function prepType(h) {
        var text = h.textContent;
        var sr = make('span', 'sp-sr');
        var shown = make('span', 'sp-pre', true);
        var cursor = make('span', 'sp-cursor');
        sr.textContent = text;
        var letters = Array.prototype.map.call(text, function (ch) {
            var s = shown.appendChild(make('span'));
            s.textContent = ch;
            return s;
        });
        shown.appendChild(cursor);
        h.textContent = '';
        h.append(sr, shown);

        function restore() {
            if (sr.parentNode === h) {
                h.replaceChildren(text);
            }
        }

        function type(wait) {
            var n = letters.length;
            var t = CONFIG.type;
            var start = (wait || 0) + t.delayMs;
            var typed = start + n * t.charMs;
            shown.classList.remove('sp-pre');
            // The cursor shows when this heading's turn comes.
            var anims = [play(cursor, [{ opacity: 0 }, { opacity: 0 }], { duration: wait || 0 })];
            anims = anims.concat(letters.map(function (s, i) {
                return play(s, [{ opacity: 0 }, { opacity: 1 }], { delay: start + i * t.charMs });
            }));
            anims.push(play(cursor, [{ transform: 'translateX(-' + n + 'ch)' }, { transform: 'none' }],
                { delay: start, duration: n * t.charMs, easing: 'steps(' + n + ', start)' }));
            anims.push(play(cursor, [{ opacity: 1 }, { opacity: 0 }],
                { delay: typed + t.holdMs, duration: t.fadeMs, fill: 'forwards' }));
            whenDone(anims, restore);
            return typed + t.nextMs;
        }

        return { type: type, restore: restore };
    }

    // underline: a stroke draws along each line of the link, left to right. After a tap it
    // fades; after keyboard focus it stays until focus moves on.
    function fadeStrokes(link, delay) {
        (link.spStrokes || []).forEach(function (s) {
            whenDone([play(s, [{ opacity: 1 }, { opacity: 0 }],
                { delay: delay, duration: CONFIG.underline.fadeMs, fill: 'forwards' })], function () { s.remove(); });
        });
        link.spStrokes = [];
    }

    function drawUnderline(link, holds) {
        var u = CONFIG.underline;
        var size = parseFloat(getComputedStyle(link).fontSize);
        var range = document.createRange();
        var lines = [];
        layer = layer || document.body.appendChild(make('div', 'sp-layer', true));
        (link.spStrokes || []).forEach(function (s) { s.remove(); });
        link.spStrokes = [];
        range.selectNodeContents(link);
        Array.prototype.forEach.call(range.getClientRects(), function (r) {
            var line = lines.find(function (l) { return Math.abs(l.bottom - r.bottom) < 3; });
            if (r.width >= 1 && line) {
                line.left = Math.min(line.left, r.left);
                line.right = Math.max(line.right, r.right);
            } else if (r.width >= 1) {
                lines.push({ left: r.left, right: r.right, bottom: r.bottom });
            }
        });
        lines.forEach(function (r, i) {
            var s = layer.appendChild(make('div', 'sp-stroke'));
            s.style.left = (r.left + window.scrollX) + 'px';
            s.style.top = (r.bottom - size * u.belowEm + window.scrollY) + 'px';
            s.style.width = (r.right - r.left) + 'px';
            link.spStrokes.push(s);
            play(s, [{ transform: 'scaleX(0)' }, { transform: 'none' }],
                { delay: i * u.lineStepMs, duration: u.drawMs, easing: 'ease-out' });
        });
        if (!holds) {
            fadeStrokes(link, (lines.length - 1) * u.lineStepMs + u.drawMs + u.holdMs);
        }
    }

    // At page load, CSS has held back what will play, and what is in view plays at once.
    // Switched on later, what is already in view stays as it is.
    function start(atLoad) {
        on = true;
        observers = [observer(0, { rootMargin: CONFIG.trigger }), observer(0.99, { threshold: 1 })];

        function waits(node) {
            var r = node.getBoundingClientRect();
            return atLoad || r.top >= window.innerHeight || r.bottom <= 0;
        }

        function inView(node) {
            var r = node.getBoundingClientRect();
            return r.top < window.innerHeight && r.bottom > 0;
        }

        // rise: the sections after the intro (whoami). Those in view at load rise at once.
        // While the page loads, the browser keeps a URL fragment's target (#contact) lined up
        // with its scroll margin, measuring the box with its transform. So the section holding
        // the target fades in at load without the lift, and lands where it does in minimal mode.
        var target = atLoad ? document.querySelector(':target') : null;
        each('main > section:not(#whoami)', function (sec) {
            if (waits(sec)) {
                sec.classList.add('sp-pre');
                var lift = target && sec.contains(target) ? 0 : CONFIG.rise.offsetPx;
                var rise = function () {
                    sec.classList.remove('sp-pre');
                    play(sec, [{ opacity: 0, transform: 'translateY(' + lift + 'px)' }, { opacity: 1, transform: 'none' }],
                        { duration: CONFIG.rise.ms });
                };
                if (atLoad && inView(sec)) {
                    rise();
                } else {
                    watch(sec, rise, function () { sec.classList.remove('sp-pre'); });
                }
            }
        });
        // Headings in view at load type at once, one after another, top to bottom. The
        // rest type as they come into view.
        var wait = 0;
        each('main h1, main h2', function (h) {
            if (!waits(h)) {
                return;
            }
            var typing = prepType(h);
            if (atLoad && inView(h)) {
                wait = typing.type(wait);
            } else {
                watch(h, typing.type, typing.restore);
            }
        });
        root.setAttribute('data-sparkle', 'on');
    }

    function stop() {
        on = false;
        observers.forEach(function (o) { o.disconnect(); });
        pending.forEach(function (item) { item[1](); });
        pending.clear();
        running.forEach(function (a) { a.cancel(); });
        each('.sp-stroke', function (node) { node.remove(); });
        root.setAttribute('data-sparkle', 'off');
    }

    document.addEventListener('pointerdown', function (e) {
        var link = e.target.closest && e.target.closest('a[href]');
        if (on) {
            finishAll();
            if (link) {
                drawUnderline(link, false);
            }
        }
    }, true);
    document.addEventListener('keydown', function () {
        if (on) {
            finishAll();
        }
    }, true);
    document.addEventListener('focusin', function (e) {
        if (on && e.target.matches('a[href]:focus-visible')) {
            drawUnderline(e.target, true);
        }
    });
    document.addEventListener('focusout', function (e) {
        fadeStrokes(e.target, 0);
    });

    window.sparkle = {
        set: function (want) {
            if (want && !on) {
                start(false);
            } else if (!want && on) {
                stop();
            }
        }
    };

    // site.js asked for this file because sparkle was wanted; check it still is.
    if (window.site && window.site.sparkleWanted && !window.site.sparkleWanted()) {
        root.setAttribute('data-sparkle', 'off');
    } else {
        start(!root.hasAttribute('data-sparkle'));
    }
})();
