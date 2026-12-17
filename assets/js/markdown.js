// A small markdown renderer for blog posts. No library.
//
// window.renderMarkdown(source) returns an HTML string. All HTML in the source is escaped
// first, so raw HTML always comes out as text. Supported: headings (# to ####, shifted down
// one level because the post title is the page's h1), paragraphs, **bold**, *italic*,
// `inline code`, fenced code blocks, [links](url), ![images](url), ordered and unordered
// lists, > blockquotes and horizontal rules.
//
// Links and images accept only http:, https:, mailto: and relative URLs. Anything else is
// left as plain text. Links to other sites open in a new tab.
(function () {
    'use strict';

    var ALLOWED_PROTOCOLS = ['http:', 'https:', 'mailto:'];

    function escapeHtml(text) {
        return text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function unescapeHtml(text) {
        return text
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'")
            .replace(/&amp;/g, '&');
    }

    // Checks an escaped URL. Returns {href, external} or null if the URL is not allowed.
    // The browser's own URL parser decides the protocol, so tricks such as tabs inside
    // "java\tscript:" are judged the way the browser would follow them.
    function checkUrl(escapedUrl) {
        var raw = unescapeHtml(escapedUrl);
        var url;
        try {
            url = new URL(raw, window.location.href);
        } catch (e) {
            return null;
        }
        if (ALLOWED_PROTOCOLS.indexOf(url.protocol) === -1) {
            return null;
        }
        var external = url.protocol !== 'mailto:' && url.origin !== window.location.origin;
        return { href: escapedUrl, external: external };
    }

    // Inline elements, on escaped text. Code spans, images and links are swapped for
    // placeholder tokens first, so their contents are not formatted again.
    function renderInline(text) {
        var stash = [];
        function keep(html) {
            stash.push(html);
            return '\u0000' + (stash.length - 1) + '\u0000';
        }

        text = text.replace(/`([^`]+)`/g, function (all, code) {
            return keep('<code>' + code + '</code>');
        });

        text = text.replace(/!\[([^\]]*)\]\(([^\s)]+)\)/g, function (all, alt, src) {
            var url = checkUrl(src);
            if (!url) {
                return keep(all);
            }
            return keep('<img src="' + url.href + '" alt="' + alt + '" loading="lazy">');
        });

        text = text.replace(/\[([^\]]+)\]\(([^\s)]+)\)/g, function (all, label, href) {
            var url = checkUrl(href);
            if (!url) {
                return keep(all);
            }
            var attrs = url.external ? ' target="_blank" rel="noopener"' : '';
            return keep('<a href="' + url.href + '"' + attrs + '>' + emphasis(label) + '</a>');
        });

        text = emphasis(text);

        // Kept pieces can hold other kept pieces (a code span inside a link), so restore until none are left.
        while (text.indexOf('\u0000') !== -1) {
            text = text.replace(/\u0000(\d+)\u0000/g, function (all, i) {
                return stash[+i];
            });
        }
        return text;
    }

    function emphasis(text) {
        return text
            .replace(/\*\*(?=\S)([^*]*?\S)\*\*/g, '<strong>$1</strong>')
            .replace(/(^|[^\w])__(?=\S)(.*?\S)__(?!\w)/g, '$1<strong>$2</strong>')
            .replace(/\*(?=\S)([^*]*?\S)\*/g, '<em>$1</em>')
            .replace(/(^|[^\w])_(?=\S)(.*?\S)_(?!\w)/g, '$1<em>$2</em>');
    }

    var FENCE = /^ {0,3}```\s*([\w-]*)\s*$/;
    var HEADING = /^ {0,3}(#{1,4})\s+(.*?)(?:\s+#+)?\s*$/;
    var RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
    var QUOTE = /^ {0,3}&gt; ?(.*)$/;
    var BULLET = /^( {0,3})([-*+])\s+(.*)$/;
    var NUMBER = /^( {0,3})(\d{1,9})[.)]\s+(.*)$/;

    function startsBlock(line) {
        return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) ||
            BULLET.test(line) || NUMBER.test(line);
    }

    // Block elements, on escaped lines.
    function renderBlocks(lines) {
        var out = [];
        var i = 0;
        var m;

        while (i < lines.length) {
            var line = lines[i];

            if (!line.trim()) {
                i++;
                continue;
            }

            if ((m = line.match(FENCE))) {
                var code = [];
                i++;
                while (i < lines.length && !/^ {0,3}```\s*$/.test(lines[i])) {
                    code.push(lines[i]);
                    i++;
                }
                i++; // the closing fence, if there is one
                var lang = m[1] ? ' class="language-' + m[1] + '"' : '';
                out.push('<pre><code' + lang + '>' + code.join('\n') + '</code></pre>');
                continue;
            }

            if ((m = line.match(HEADING))) {
                var level = m[1].length + 1;
                out.push('<h' + level + '>' + renderInline(m[2]) + '</h' + level + '>');
                i++;
                continue;
            }

            if (RULE.test(line)) {
                out.push('<hr>');
                i++;
                continue;
            }

            if (QUOTE.test(line)) {
                var quoted = [];
                // Quoted lines, plus unmarked lines that continue a quoted paragraph.
                while (i < lines.length && lines[i].trim()) {
                    m = lines[i].match(QUOTE);
                    if (m) {
                        quoted.push(m[1]);
                    } else if (!startsBlock(lines[i])) {
                        quoted.push(lines[i]);
                    } else {
                        break;
                    }
                    i++;
                }
                out.push('<blockquote>' + renderBlocks(quoted) + '</blockquote>');
                continue;
            }

            if (BULLET.test(line) || NUMBER.test(line)) {
                var ordered = !BULLET.test(line);
                var marker = ordered ? NUMBER : BULLET;
                var first = line.match(marker);
                var start = ordered ? parseInt(first[2], 10) : 1;
                var items = [];
                var item = null;
                while (i < lines.length) {
                    var l = lines[i];
                    var im = l.match(marker);
                    if (im && im[1].length === first[1].length) {
                        item = [im[3]];
                        items.push(item);
                    } else if (!l.trim()) {
                        // A blank line ends the list unless the next line is indented or a new item.
                        var next = lines[i + 1];
                        if (next === undefined || !(/^\s{2,}\S/.test(next) || (next.match(marker) || [])[1] === first[1])) {
                            break;
                        }
                        item.push('');
                    } else if (/^\s{2,}\S/.test(l) || !startsBlock(l)) {
                        item.push(l.replace(/^\s{2,4}/, ''));
                    } else {
                        break;
                    }
                    i++;
                }
                var tag = ordered ? 'ol' : 'ul';
                var startAttr = ordered && start !== 1 ? ' start="' + start + '"' : '';
                out.push('<' + tag + startAttr + '>' + items.map(function (it) {
                    var isPlain = it.every(function (x) { return x.trim() && !startsBlock(x); });
                    var inner = isPlain ? renderInline(it.join('\n')) : renderBlocks(it);
                    return '<li>' + inner + '</li>';
                }).join('') + '</' + tag + '>');
                continue;
            }

            var para = [];
            while (i < lines.length && lines[i].trim() && !(para.length && startsBlock(lines[i]))) {
                para.push(lines[i].trim());
                i++;
            }
            out.push('<p>' + renderInline(para.join('\n')) + '</p>');
        }

        return out.join('\n');
    }

    window.renderMarkdown = function (source) {
        var escaped = escapeHtml(String(source).replace(/\u0000/g, '').replace(/\r\n?/g, '\n'));
        return renderBlocks(escaped.split('\n'));
    };
})();
