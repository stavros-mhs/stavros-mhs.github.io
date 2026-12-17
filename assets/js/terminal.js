// The terminal, for animated mode on screens that are not phone-like only.
//
// site.js loads this file the first time the terminal should run, and never in minimal mode or on a
// phone-like screen (600px or less, or a touch tablet); it calls start and stop. The terminal is built
// from the page's own sections: every element in <main> with a data-path becomes a folder or a file, so
// no section text lives here.
//
// The terminal shows one view at a time: the landing (`whoami`, `cat WHOAMI.md`, then `tree`), a
// folder page (`tree`) or a file page (`cat`, printing the file's section in the box). The address
// follows the view as #/path, and the tab title as ~/path (~/ at home). Folders open and close in
// place without moving. A navbar of the top-level folders sits above the box.
// Stopping removes the terminal, and the page shows again; starting again builds a fresh one.
//
// On post.html (body data-page="post") the terminal shows only that post: `cat <name>.md` at ~/blog,
// with the post that post.html rendered printed in the box, and > cd .. back to index.html#/blog/.
// On 404.html (body data-page="missing") it shows only `cat <path>` at ~ for the missing path, the
// error, and > cd ~ to the landing.
// Its > cd .. and navbar hand the move to the index, which plays it as a click there would.
(function () {
    'use strict';

    // Every duration in the terminal, in ms, and how output arrives. What a person does (typing a
    // command) takes time, at an uneven pace; what the machine does (prompts, output) appears at once.
    // These are the "human" preset, chosen by the User in the timing trial.
    var TIMING = {
        startDelay: 300,       // after a view's first prompt appears, before its first command types
        typeMin: 50,           // each typed character waits a random time from typeMin to typeMax
        typeMax: 110,
        enterDelay: 150,       // the pause before output: after a command is typed, before it prints
        betweenCommands: 300,  // after a new prompt appears, before the next command types
        readBase: 400,         // a reading pause after output, before the next command types:
        readPerLine: 120,      //   readBase plus readPerLine for each line printed, at most readCap
        readCap: 1900,
        output: 'instant',     // 'instant'; 'lines': one row every rowStep; 'fade': rows fade in, rowFade
        rowStep: 0,            //   each, starting rowStep apart (opacity only)
        rowFade: 0,
        clearMs: 150,          // on a click: the old view's text fades out over clearMs
        resizeMs: 200,         // the box's height follows its content over resizeMs, with resizeEase
        resizeEase: 'ease-out',
        tabBeat: 250,          // in a typed cd: after a name's first letters, the beat that stands for Tab
        navMs: 200,            // the navbar's entrance, once, over navMs:
        navEntrance: 'with-tree', // 'drop' (opacity and a small rise, after the first view's output),
                               //   'fade' (opacity only, in place), 'none' (shown from the start), or
                               //   'with-tree' (fades in as the view's last command starts typing)
        // cat's output sweeps in from the left, headings included: each line fades in and slides
        // catSlide px over catSlideMs, starting catStagger after the line above, with catEase.
        catSlide: 10,
        catSlideMs: 320,
        catStagger: 40,
        catEase: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
        interruptBeat: 200     // a move clicked mid-sequence prints ^C, then waits interruptBeat to start
    };

    // The prompt's user@host part, before the path; the tab title starts with it too, and whoami prints
    // its user.
    var USER_HOST = 'stavros-mhs@base:';

    // The navbar's top-level folders on the post page, which has no sections to read them from. On
    // index.html they come from the page, in page order; keep this list the same.
    var POST_PAGE_FOLDERS = ['skills/', 'projects/', 'blog/', 'archive/'];

    // The file the landing cats, at the root.
    var LANDING_FILE = 'WHOAMI.md';

    // The root files the navbar lists after ~/, before CV.pdf and the folders. Each opens as a file
    // click does.
    var NAV_FILES = ['CONTACT.md'];

    var view = null;         // the terminal view's element while it runs: heading, box, cd .. link
    var heading = null;      // the view's one <h1>, visually hidden
    var nav = null;          // the navbar of top-level folders, above the box
    var box = null;          // the terminal box
    var screen = null;       // the lines inside the box
    var below = null;        // what prints under the box: the cd .. link
    var cursor = null;
    var model = null;        // the file tree built from the page
    var nodes = null;        // every node of the tree by its path
    var current = null;      // the view on screen: { key, cwd }
    var treeRoot = null;     // the folder whose tree is on screen
    var countLine = null;    // that tree's "N directories, M files" line
    var actions = [];        // the running sequence's remaining steps
    var timer = null;
    var pageTitle = null;    // the page's own title, restored on stop
    var onPost = false;      // on post.html: the terminal shows only that post's cat view
    var onMissing = false;   // on 404.html: the terminal shows only the cat of the missing path
    var postWatch = null;    // watches post.html's <main> while it renders the post
    var ghost = null;        // after a clear: the next prompt line, laid out but not shown yet
    var sizer = null;        // keeps the box's height on its content, so it can transition

    // Helpers

    function el(tag, cls, text) {
        var node = document.createElement(tag);
        if (cls) {
            node.className = cls;
        }
        if (text !== undefined) {
            node.textContent = text;
        }
        return node;
    }

    function each(list, fn) {
        Array.prototype.forEach.call(list, fn);
    }

    function isDirName(name) {
        return /\/$/.test(name);
    }

    // The folder that holds a path: 'projects/ginny/' for 'projects/ginny/BRIEF.md', 'projects/' for
    // 'projects/ginny/', and '' (the root) for 'skills/' or 'WHOAMI.md'.
    function parentPath(path) {
        return path.replace(/[^\/]+\/?$/, '');
    }

    // ~, ~/projects or ~/projects/ginny: a path as the prompt shows it.
    function homePath(path) {
        return path ? '~/' + path.replace(/\/$/, '') : '~';
    }

    // The tab title and the view's h1: the path alone, ~/ at home (~/blog, ~/projects/ginny/BRIEF.md).
    function tabTitle(path) {
        return path ? '~/' + path.replace(/\/$/, '') : '~/';
    }

    // The file model, read from the page in page order

    // A node is { name, path, kind, ... }. kind is 'dir' (a folder), 'file' (a .md file with a page),
    // 'post' (a blog post, a link to its page) or 'link' (CV.pdf, or a project's source/ repository).
    function buildModel(doc) {
        var top = { name: '~/', path: '', kind: 'dir', children: [] };
        nodes = Object.create(null);
        nodes[''] = top;

        function folder(path) {
            if (!nodes[path]) {
                var up = parentPath(path);
                var node = { name: path.slice(up.length), path: path, kind: 'dir', children: [] };
                folder(up).children.push(node);
                nodes[path] = node;
            }
            return nodes[path];
        }

        function add(node) {
            var up = parentPath(node.path);
            node.name = node.path.slice(up.length);
            folder(up).children.push(node);
            nodes[node.path] = node;
        }

        var posts = [];
        each(doc.querySelectorAll('main [data-path]'), function (section) {
            var path = section.getAttribute('data-path');
            if (isDirName(path)) {
                folder(path);
            } else {
                add({ path: path, kind: 'file', source: section });
                // A project's brief brings its repository, as source/, from its heading link.
                var repo = section.tagName === 'ARTICLE' && section.querySelector('h3 a[href]');
                if (repo) {
                    add({ path: parentPath(path) + 'source/', kind: 'link', href: repo.getAttribute('href') });
                }
            }
            // The blog folder holds one file per post in its list, newest first as listed. For now a
            // post is a link to its page. They come after the folder's own files, such as WIP.md,
            // which stand before the list on the page.
            if (path === 'blog/') {
                each(section.querySelectorAll('li a[href]'), function (link) {
                    var m = link.getAttribute('href').match(/(?:^blog\/([a-z0-9-]+)\.md|[?&]p=([a-z0-9-]+))$/);
                    if (m) {
                        var name = m[1] || m[2];
                        posts.push({ path: path + name + '.md', kind: 'post', href: 'post.html?p=' + name });
                    }
                });
            }
        });
        posts.forEach(add);

        // CV.pdf sits at the root, after the root's files and before its folders, with the quick
        // links' href.
        var cv = doc.querySelector('.quick-links a[href$=".pdf"]');
        if (cv) {
            add({ path: 'CV.pdf', kind: 'link', href: cv.getAttribute('href') });
            var node = top.children.pop();
            var at = 0;
            while (at < top.children.length && top.children[at].kind !== 'dir') {
                at++;
            }
            top.children.splice(at, 0, node);
        }
        return top;
    }

    function closeAll(folder) {
        folder.children.forEach(function (node) {
            if (node.kind === 'dir') {
                node.open = false;
                closeAll(node);
            }
        });
    }

    // Addresses

    function hashFor(node) {
        return '#/' + node.path;
    }

    // The view for an address. A folder may be written without its last slash. A plain section anchor
    // opens the folder that section is in, as #skills opens #/skills/; an anchor in a root file opens
    // that file, as #contact opens #/CONTACT.md and #now #/WHOAMI.md, except #whoami, the landing's
    // own. It says so in `address`, so a shared link to a section works in both modes. Anything else that is not #/path,
    // or no hash, is the landing. key identifies the view, so the same view is never opened twice.
    function parse(hash) {
        var anchor = hash.match(/^#([A-Za-z][\w-]*)$/);
        if (anchor) {
            var target = document.getElementById(anchor[1]);
            var section = target && target.closest('main [data-path]');
            var path = section && section.getAttribute('data-path');
            if (path) {
                var folder = isDirName(path) ? path : parentPath(path);
                var whole = section === target;
                if (!folder && !isDirName(path) && nodes[path] && !(path === LANDING_FILE && whole)) {
                    return { key: path, node: nodes[path], address: '#/' + path };
                }
                var node = folder ? nodes[folder] : model;
                if (node) {
                    return { key: folder, node: node, address: '#/' + folder };
                }
            }
        }
        if (!/^#\//.test(hash)) {
            return { key: '', node: model };
        }
        var raw = hash.slice(2);
        try {
            raw = decodeURIComponent(raw);
        } catch (e) {
            // Keep it as written.
        }
        var found = nodes[raw] || (!isDirName(raw) && nodes[raw + '/']) || null;
        if (found && (found.kind !== 'link' || !isDirName(found.name))) {
            return { key: found.path, node: found };
        }
        return { key: '?' + raw, node: null, raw: raw };
    }

    // The folder the terminal is in on a view: the folder itself, or the file's folder.
    function cwdFor(route) {
        if (!route.node) {
            return '';
        }
        return route.node.kind === 'dir' ? route.node.path : parentPath(route.node.path);
    }

    // The cd typed when a click moves from one folder to another, or null when they are the same.
    function cdCommand(from, to) {
        if (to === from) {
            return null;
        }
        if (to === parentPath(from)) {
            return 'cd ..';
        }
        if (to === '') {
            return 'cd ~';
        }
        return 'cd ~/' + to;
    }

    // Tab completion in a typed cd: for each folder in the path, a person types the shortest prefix
    // that tells it apart from the other folders beside it, plus TAB_EXTRA letters; a beat stands for
    // the Tab key; then the machine completes the name and its slash at once. cd .. and cd ~ are
    // typed in full. A command is a list of parts: { text, typed } typed by a person, or completed.
    var TAB_EXTRA = 2;

    function cdParts(cd) {
        var m = cd.match(/^cd ~\/(.+)$/);
        if (!m) {
            return [{ text: cd, typed: true }];
        }
        var parts = [{ text: 'cd ~/', typed: true }];
        var path = '';
        m[1].split('/').filter(Boolean).forEach(function (name) {
            var folder = nodes[path];
            var others = folder ? folder.children.filter(function (node) {
                return node.kind === 'dir' && node.name !== name + '/';
            }).map(function (node) {
                return node.name;
            }) : [];
            var unique = 1;
            while (unique < name.length && others.some(function (other) {
                return other.slice(0, unique) === name.slice(0, unique);
            })) {
                unique++;
            }
            var typed = name.slice(0, Math.min(name.length, unique + TAB_EXTRA));
            parts.push({ text: typed, typed: true });
            parts.push({ text: name.slice(typed.length) + '/', typed: false });
            path += name + '/';
        });
        return parts;
    }

    // Lines

    function promptLine(cwd) {
        var line = el('p', 'term-line term-cmd');
        line.appendChild(el('span', 'term-prompt', promptText(cwd)));
        line.appendChild(document.createTextNode(' '));
        // What is typed, with the cursor: a long command wraps under its own start, not the prompt's.
        var input = el('span', 'term-input');
        input.appendChild(el('span', 'term-typed'));
        line.appendChild(input);
        return line;
    }

    function promptText(cwd) {
        return USER_HOST + homePath(cwd) + '$';
    }

    // A copy of one of the page's elements, without ids or data-path, so the copy never stands in for
    // the page's own section. Its links to other sites open in a new tab.
    function copyOf(node) {
        var copy = node.cloneNode(true);
        [copy].concat(Array.prototype.slice.call(copy.querySelectorAll('[id], [data-path]'))).forEach(function (n) {
            n.removeAttribute('id');
            n.removeAttribute('data-path');
        });
        markExternal(copy);
        return copy;
    }

    function markExternal(scope) {
        var links = scope.tagName === 'A' ? [scope] : scope.querySelectorAll('a[href]');
        each(links, function (a) {
            var url;
            try {
                url = new URL(a.getAttribute('href'), location.href);
            } catch (e) {
                return;
            }
            if (/^https?:$/.test(url.protocol) && url.origin !== location.origin) {
                a.setAttribute('target', '_blank');
                a.setAttribute('rel', 'noopener');
            }
        });
    }

    // cat prints a file the way `bat --style=header,grid` does: a rule, File: <name>, a rule, the file,
    // a rule. The file reads as its markdown would: headings keep their # marks (the file's top level
    // is #, the next ##), list items their - or 1., quotes their >. Inline markup shows as text, and links
    // stay links. The rules and marks are hidden from assistive technology; headings stay headings, at
    // level 2 and below, under the view's one h1. The lines are copies of the page's own nodes, so
    // links keep working and placeholders keep their markers.
    var RULE = new Array(201).join('─');

    function catOutput(name, sources) {
        var out = el('div', 'term-out term-cat');
        out.appendChild(rule());
        out.appendChild(el('p', 'term-line term-cat-file', 'File: ' + name));
        out.appendChild(rule());
        var body = el('div', 'term-cat-body');
        var top = 6;
        sources.forEach(function (source) {
            each(source.querySelectorAll('h1, h2, h3, h4, h5, h6'), function (h) {
                top = Math.min(top, +h.tagName.charAt(1));
            });
        });
        sources.forEach(function (source) {
            catBlocks(source, body, top);
        });
        out.appendChild(body);
        out.appendChild(rule());
        return out;
    }

    function rule() {
        var line = el('p', 'term-line term-rule', RULE);
        line.setAttribute('aria-hidden', 'true');
        return line;
    }

    function mark(text) {
        var span = el('span', 'term-mark', text);
        span.setAttribute('aria-hidden', 'true');
        return span;
    }

    // Each block of the source becomes one or more lines of the body.
    function catBlocks(source, body, top) {
        each(source.children, function (child) {
            var tag = child.tagName;
            var line;
            if (/^H[1-6]$/.test(tag)) {
                var depth = +tag.charAt(1) - top + 1;
                line = el('p', 'term-line term-md-h');
                line.setAttribute('role', 'heading');
                line.setAttribute('aria-level', String(Math.min(6, depth + 1)));
                line.appendChild(mark(new Array(depth + 1).join('#') + ' '));
                inline(child, line);
            } else if (tag === 'ARTICLE' || tag === 'SECTION' || tag === 'DIV' || tag === 'HEADER') {
                catBlocks(child, body, top);
                return;
            } else if (tag === 'UL' || tag === 'OL') {
                line = el(tag.toLowerCase(), 'term-md-list');
                var n = 0;
                each(child.children, function (li) {
                    n++;
                    var item = el('li', 'term-line term-md-item');
                    if (li.hasAttribute('data-placeholder')) {
                        item.setAttribute('data-placeholder', li.getAttribute('data-placeholder'));
                    }
                    // An item with an icon (the contact list) shows the icon before its text, in place
                    // of the - mark.
                    var icon = li.querySelector(':scope > svg');
                    if (icon) {
                        var copy = icon.cloneNode(true);
                        copy.setAttribute('aria-hidden', 'true');
                        copy.setAttribute('focusable', 'false');
                        copy.setAttribute('class', 'term-icon');
                        item.classList.add('term-md-icon-item');
                        item.appendChild(copy);
                    } else {
                        item.appendChild(mark(tag === 'OL' ? n + '. ' : '- '));
                    }
                    inline(li, item);
                    line.appendChild(item);
                });
            } else if (tag === 'BLOCKQUOTE') {
                line = el('blockquote', 'term-md-quote');
                var inner = el('div');
                catBlocks(child, inner, top);
                while (inner.firstChild) {
                    var row = inner.firstChild;
                    row.insertBefore(mark('> '), row.firstChild);
                    line.appendChild(row);
                }
            } else if (tag === 'PRE') {
                line = el('div', 'term-md-code');
                var fence = el('p', 'term-line', '```');
                fence.setAttribute('aria-hidden', 'true');
                line.appendChild(fence);
                line.appendChild(copyOf(child));
                line.appendChild(fence.cloneNode(true));
            } else if (tag === 'HR') {
                line = el('p', 'term-line', '---');
            } else if (tag === 'P') {
                line = copyOf(child);
                line.classList.add('term-line');
                // A line that starts with a lead-in (latest read:, hobbies:) joins the lead-in lines
                // next to it in one block, with no blank line between them.
                var lead = child.firstElementChild;
                if (lead && lead.classList.contains('lead-in') && !/\S/.test(textBefore(child, lead))) {
                    line.classList.add('term-lead');
                }
                trimEdges(line);
            } else {
                return;
            }
            body.appendChild(line);
        });
    }

    // A block's inline content, copied: text, links and the rest, without icons (catBlocks places a
    // list item's icon itself).
    function inline(from, to) {
        var copy = copyOf(from);
        each(copy.querySelectorAll('svg'), function (svg) {
            svg.parentNode.removeChild(svg);
        });
        while (copy.firstChild) {
            to.appendChild(copy.firstChild);
        }
        trimEdges(to);
    }

    // The text of a block before one of its children.
    function textBefore(block, child) {
        var text = '';
        for (var node = block.firstChild; node && node !== child; node = node.nextSibling) {
            text += node.textContent;
        }
        return text;
    }

    // Drops the source's indentation at the start and end of a line.
    function trimEdges(line) {
        var first = line.firstChild;
        while (first && first.nodeType === 1 && (first.classList.contains('term-mark') || first.classList.contains('term-icon'))) {
            first = first.nextSibling;
        }
        // A removed icon can leave two text nodes in a row: trim until there is text.
        while (first && first.nodeType === 3) {
            first.textContent = first.textContent.replace(/^\s+/, '');
            if (first.textContent) {
                break;
            }
            first = first.nextSibling;
        }
        var last = line.lastChild;
        if (last && last.nodeType === 3) {
            last.textContent = last.textContent.replace(/\s+$/, '');
        }
    }

    // The sweep, on cat's output only. Every line of the file, headings included, fades in and slides
    // in from the left, top to bottom. The rules and the File: line are machine output and show at
    // once. The text stays in the page throughout, so it is in the accessibility tree from the start.
    // Returns how long the whole takes, in ms.
    var catRuns = [];

    function sweep(out) {
        if (typeof out.animate !== 'function') {
            return 0;
        }
        var t = TIMING;
        var end = 0;
        var lines = [];
        each(out.querySelector('.term-cat-body').children, function (block) {
            var items = block.querySelectorAll(':scope > li, :scope > .term-line');
            lines = lines.concat(items.length ? Array.prototype.slice.call(items) : [block]);
        });
        lines.forEach(function (line, i) {
            run(line, [{ opacity: 0, transform: 'translateX(-' + t.catSlide + 'px)' }, { opacity: 1, transform: 'none' }],
                { delay: i * t.catStagger, duration: t.catSlideMs, easing: t.catEase });
            end = Math.max(end, i * t.catStagger + t.catSlideMs);
        });
        return end;
    }

    function run(target, frames, timing) {
        catRuns.push(target.animate(frames, {
            delay: timing.delay || 0,
            duration: timing.duration || 0,
            easing: timing.easing || 'linear',
            fill: timing.fill || 'backwards'
        }));
    }

    // Ends the sweep at once, on a skip or when its time is up: every line shown.
    function swept() {
        catRuns.forEach(function (anim) {
            anim.cancel();
        });
        catRuns = [];
    }

    // The tree, as `tree` draws it: each row's branch is its ancestors' rails, then ├── or └──.

    function countText() {
        var dirs = 0;
        var files = 0;
        (function walk(folder) {
            folder.children.forEach(function (node) {
                if (isDirName(node.name)) {
                    dirs++;
                } else {
                    files++;
                }
                if (node.kind === 'dir' && node.open) {
                    walk(node);
                }
            });
        })(treeRoot);
        return dirs + (dirs === 1 ? ' directory' : ' directories') + ', ' +
            files + (files === 1 ? ' file' : ' files');
    }

    function rowFor(node, rails, last) {
        var row = el('p', 'term-line term-row');
        var branch = el('span', 'term-branch', rails + (last ? '└── ' : '├── '));
        branch.setAttribute('aria-hidden', 'true');
        row.appendChild(branch);

        var name;
        if (node.kind === 'link' || node.kind === 'post') {
            name = el('a', isDirName(node.name) ? 'term-name term-repo' : 'term-name term-file', node.name);
            name.setAttribute('href', node.href);
            if (node.kind === 'link') {
                name.setAttribute('target', '_blank');
                name.setAttribute('rel', 'noopener');
            } else {
                name.addEventListener('click', function (e) {
                    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
                        return;
                    }
                    e.preventDefault();
                    interrupt(function () {
                        markVisit();
                        location.href = node.href;
                    });
                });
            }
        } else {
            name = el('button', node.kind === 'dir' ? 'term-name term-dir' : 'term-name term-file', node.name);
            name.setAttribute('type', 'button');
            if (node.kind === 'dir') {
                // A folder opens in place; it never moves.
                name.setAttribute('aria-expanded', 'false');
                name.addEventListener('click', function () {
                    toggle(node);
                });
            } else {
                name.addEventListener('click', function () {
                    interrupt(function () {
                        go(hashFor(node));
                    });
                });
            }
        }
        row.appendChild(name);

        node.row = row;
        node.button = name;
        node.rails = rails + (last ? '    ' : '│   ');
        return row;
    }

    function openFolder(node) {
        var after = node.row;
        node.children.forEach(function (child, i) {
            var row = rowFor(child, node.rails, i === node.children.length - 1);
            after.parentNode.insertBefore(row, after.nextSibling);
            after = row;
        });
        node.open = true;
        node.button.setAttribute('aria-expanded', 'true');
    }

    function closeFolder(node) {
        node.children.forEach(function (child) {
            if (child.kind === 'dir' && child.open) {
                closeFolder(child);
            }
            if (child.row && child.row.parentNode) {
                child.row.parentNode.removeChild(child.row);
            }
        });
        node.open = false;
        node.button.setAttribute('aria-expanded', 'false');
    }

    function toggle(node) {
        if (node.open) {
            closeFolder(node);
        } else {
            openFolder(node);
        }
        countLine.textContent = countText();
    }

    function treeOutput(folder) {
        treeRoot = folder;
        var out = el('div', 'term-out term-tree');
        var head = el('p', 'term-line term-head');
        head.appendChild(el('span', 'term-root', folder.path ? '~/' + folder.path : '~/'));
        out.appendChild(head);
        folder.rails = '';
        folder.children.forEach(function (child, i) {
            out.appendChild(rowFor(child, '', i === folder.children.length - 1));
        });
        out.appendChild(el('p', 'term-line term-blank'));
        countLine = el('p', 'term-line term-count', countText());
        out.appendChild(countLine);
        return out;
    }

    function errorOutput(path) {
        return el('p', 'term-line', 'cd: no such file or directory: ' + path);
    }

    // Going from the post page to index.html. A click on the post page's > cd .. or navbar leaves a
    // note in sessionStorage; the index reads it once, at start, and clears it. With it, the index
    // plays the move as a click inside it would: the ~/blog prompt the post page left, cleared, then
    // the cd typed from ~/blog, then the view. A note older than HANDOFF_MS, or for another address,
    // is ignored, so a reload, a typed address, Back or Forward never replays a move.
    var HANDOFF_KEY = 'terminal-handoff';
    var HANDOFF_MS = 10000;
    var POST_WAIT_MS = 3000; // how long the post page's cat waits for post.html to render the post

    function handOff(hash) {
        markVisit();
        try {
            sessionStorage.setItem(HANDOFF_KEY, JSON.stringify({
                from: onMissing ? '' : 'blog/', file: onMissing ? '' : postName() + '.md', to: hash, at: Date.now()
            }));
        } catch (err) {
            // No storage: the index opens as for a typed address.
        }
    }

    // The navbar fades in once per visit: on a fresh load or a reload, not on a move between index.html
    // and post.html by the terminal's own links, nor on Back or Forward, nor when the Animations switch
    // starts the terminal. A move leaves a note the next
    // page reads once, at its first start.
    var VISIT_KEY = 'terminal-visit';
    var firstStart = true;

    function markVisit() {
        try {
            sessionStorage.setItem(VISIT_KEY, String(Date.now()));
        } catch (err) {
            // No storage: the next page fades its navbar in.
        }
    }

    function sameVisit() {
        var at = NaN;
        try {
            at = Number(sessionStorage.getItem(VISIT_KEY));
            sessionStorage.removeItem(VISIT_KEY);
        } catch (err) {
            return false;
        }
        var entry = window.performance && performance.getEntriesByType &&
            performance.getEntriesByType('navigation')[0];
        var type = entry ? entry.type : '';
        if (type === 'reload') {
            return false;
        }
        return type === 'back_forward' || (Date.now() - at >= 0 && Date.now() - at <= HANDOFF_MS);
    }

    function switchedOn() {
        return Boolean(navigator.userActivation && navigator.userActivation.hasBeenActive);
    }

    // The note, if there is one for this address and it is fresh; null otherwise. Clears it either way.
    function takeHandoff(route) {
        var note = null;
        try {
            note = JSON.parse(sessionStorage.getItem(HANDOFF_KEY));
            sessionStorage.removeItem(HANDOFF_KEY);
        } catch (err) {
            return null;
        }
        if (!note || typeof note.from !== 'string' || typeof note.at !== 'number' ||
            Date.now() - note.at > HANDOFF_MS || Date.now() < note.at ||
            parse(note.to || '').key !== route.key) {
            return null;
        }
        return note;
    }

    // The > cd .. link: up one level. From a file that is its folder's page; from a folder, the folder
    // above. A top-level folder, a root file and the error view go to the landing. On the post page it
    // is a plain link to the blog folder's page on index.html; on the 404 page, > cd ~ to the landing.
    function upLink(href, text) {
        var p = el('p', 'term-up');
        var a = el('a', null, text || '> cd ..');
        a.setAttribute('href', href);
        a.addEventListener('click', function (e) {
            if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
                return;
            }
            e.preventDefault();
            interrupt(function () {
                if (onPost || onMissing) {
                    handOff(onMissing ? '' : '#/blog/');
                    location.href = a.href;
                    return;
                }
                go(a.getAttribute('href'));
            });
        });
        p.appendChild(a);
        below.appendChild(p);
    }

    // The navbar: ~/, CONTACT.md, CV.pdf and the top-level folders, in one row above the box. Each opens its folder page
    // through the cd model; from the post page and the 404 page each is a link to index.html. It shows
    // once the first view's sequence has finished, and stays.
    function buildNav() {
        var folders = onPost || onMissing ? POST_PAGE_FOLDERS : model.children.filter(function (node) {
            return node.kind === 'dir';
        }).map(function (node) {
            return node.path;
        });
        nav = el('nav', 'term-nav');
        nav.setAttribute('aria-label', 'Folders');
        nav.hidden = TIMING.navEntrance !== 'none';
        var list = el('ul');

        // A move: ~/, CONTACT.md or a folder. data-folder or data-file names it, for markNav.
        function move(path) {
            var item = el('li');
            var a = el('a', null, path || '~/');
            a.setAttribute('href', indexHref() + '#/' + path);
            a.setAttribute(isDirName(path) || !path ? 'data-folder' : 'data-file', path);
            a.addEventListener('click', function (e) {
                if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
                    return;
                }
                e.preventDefault();
                interrupt(function () {
                    if (onPost || onMissing) {
                        handOff('#/' + path);
                        location.href = a.href;
                        return;
                    }
                    go('#/' + path);
                });
            });
            item.appendChild(a);
            list.appendChild(item);
        }

        move('');
        NAV_FILES.forEach(move);
        // CV.pdf: a plain link that opens the file in a new tab, with no cd or cat. It is not a move.
        var cv = nodes && nodes['CV.pdf'];
        var cvItem = el('li');
        var cvLink = el('a', null, 'CV.pdf');
        cvLink.setAttribute('href', cv ? cv.href : indexHref().replace(/index\.html$/, '') + 'CV.pdf');
        cvLink.setAttribute('target', '_blank');
        cvLink.setAttribute('rel', 'noopener');
        cvItem.appendChild(cvLink);
        list.appendChild(cvItem);
        folders.forEach(move);
        nav.appendChild(list);
        return nav;
    }

    // The index, from a page that is not it: beside it for post.html; from the root for 404.html, which
    // is served at any depth.
    function indexHref() {
        return onMissing ? '/index.html' : onPost ? 'index.html' : '';
    }

    // Marks the top-level folder the view is in, or the navbar's file it shows, or ~/ on the landing,
    // another root file and the error view.
    function markNav(path) {
        var top = path.replace(/^([^\/]*\/).*$/, '$1');
        if (top === path && !isDirName(path)) {
            top = NAV_FILES.indexOf(path) >= 0 ? path : '';
        }
        each(nav.querySelectorAll('a'), function (a) {
            var name = a.hasAttribute('data-folder') ? a.getAttribute('data-folder') : a.getAttribute('data-file');
            if (name === top) {
                a.setAttribute('aria-current', 'page');
            } else {
                a.removeAttribute('aria-current');
            }
        });
    }

    function showNav() {
        if (!nav.hidden) {
            return;
        }
        if (TIMING.navMs) {
            var entrance = TIMING.navEntrance === 'drop' ? 'term-nav-enter' : 'term-nav-fade';
            nav.classList.add(entrance);
            nav.addEventListener('animationend', function () {
                nav.classList.remove(entrance);
            }, { once: true });
        }
        nav.hidden = false;
    }

    // With navEntrance 'with-tree', the navbar comes in as the view's last command starts typing.
    function navWithCommand() {
        if (TIMING.navEntrance === 'with-tree') {
            showNav();
        }
    }

    // Sequences: a list of steps, each run after its delay. A move clicked meanwhile interrupts it (^C);
    // any other click or key press runs the rest at once.

    var firstCommand = true;
    var reading = 0;         // the reading pause the last output asked for, taken by the next command
    var sequence = 0;        // counts skips and cancels, so a held step resumes only its own sequence

    function typeDelay() {
        return Math.round(TIMING.typeMin + Math.random() * (TIMING.typeMax - TIMING.typeMin));
    }

    // When a command's output prints, the next prompt appears with it, below it, with the cursor, in
    // the folder the command leaves the terminal in. Output still sweeping in prints above it, and the
    // next command is typed on it.
    var nextPrompt = null;

    function enter(cwd) {
        promptCwd = cwd;
        nextPrompt = promptLine(cwd);
        cursor.classList.remove('term-cursor-typing');
        nextPrompt.querySelector('.term-input').appendChild(cursor);
        screen.appendChild(nextPrompt);
    }

    // A new prompt line, at once: the one a command left waiting, or, after a clear, the line the
    // empty box was sized for, or a new one.
    function newPrompt(cwd) {
        promptCwd = cwd;
        var line = nextPrompt && nextPrompt.parentNode === screen ? nextPrompt : ghost;
        if (line && line === nextPrompt) {
            nextPrompt = null;
            line.querySelector('.term-prompt').textContent = promptText(cwd);
        } else if (line) {
            ghost = null;
            line.querySelector('.term-prompt').textContent = promptText(cwd);
            line.classList.remove('term-ghost');
        } else {
            line = promptLine(cwd);
            screen.appendChild(line);
        }
        // Moving the cursor restarts its blink, so leave it in place when it is already on this line.
        var input = line.querySelector('.term-input');
        cursor.classList.remove('term-cursor-typing');
        if (cursor.parentNode !== input) {
            input.appendChild(cursor);
        }
        return line;
    }

    // A command typed at cwd's prompt. after is the folder it leaves the terminal in (a cd's target);
    // by default, cwd.
    function command(cwd, text, output, onFirstKey, after) {
        var line;
        var next = typeof after === 'string' ? after : cwd;
        actions.push({ delay: 0, run: function () {
            line = newPrompt(cwd);
        } });
        var wait = firstCommand ? TIMING.startDelay : TIMING.betweenCommands;
        firstCommand = false;
        var firstKey = function () {
            var pause = wait + reading;
            reading = 0;
            return pause;
        };
        var parts = typeof text === 'string' ? [{ text: text, typed: true }] : text;
        var first = true;
        parts.forEach(function (part) {
            var keys = part.typed ? part.text.split('') : [part.text];
            keys.forEach(function (key) {
                var delay = first ? firstKey : part.typed ? typeDelay() : TIMING.tabBeat;
                var lead = first && onFirstKey;
                first = false;
                actions.push({ delay: delay, run: function () {
                    // The cursor holds still while a command types, and blinks again from the next prompt.
                    cursor.classList.add('term-cursor-typing');
                    line.querySelector('.term-typed').textContent += key;
                    if (lead) {
                        lead();
                    }
                } });
            });
        });
        // The output and the next prompt appear in the same frame, so the cursor goes straight from the
        // command to the prompt, and is never seen on the row the output then fills.
        actions.push({ delay: TIMING.enterDelay, run: function () {
            enter(next);
            var out = output && output();
            var rows = [];
            if (out) {
                screen.insertBefore(out, nextPrompt && nextPrompt.parentNode === screen ? nextPrompt : null);
                rows = /\bterm-tree\b/.test(out.className) ? Array.prototype.slice.call(out.children) : [out];
            }
            reading = readingPause(rows);
            if (out && out.classList.contains('term-cat') && out.querySelector('.term-cat-body').firstChild) {
                // The reading pause starts with the sweep: the next command waits for whichever ends
                // last.
                var ms = sweep(out);
                reading = Math.max(0, reading - ms);
                actions.unshift({ delay: ms, run: swept });
                return;
            }
            reveal(rows);
        } });
    }

    // How output arrives, by TIMING.output. 'lines' holds rows back and shows one every rowStep; 'fade'
    // shows them all, each fading in over rowFade, starting rowStep apart. The next step waits for it.
    function reveal(rows) {
        if (!rows.length || TIMING.output === 'instant') {
            return;
        }
        var steps = [];
        if (TIMING.output === 'lines') {
            rows.forEach(function (row, i) {
                if (i > 0) {
                    row.classList.add('term-wait');
                    steps.push({ delay: TIMING.rowStep, run: function () {
                        row.classList.remove('term-wait');
                    } });
                }
            });
        } else if (TIMING.output === 'fade') {
            rows.forEach(function (row, i) {
                row.classList.add('term-fade-row');
                row.style.animationDelay = (i * TIMING.rowStep) + 'ms';
                row.addEventListener('animationend', function () {
                    unfade(row);
                }, { once: true });
            });
            steps.push({ delay: (rows.length - 1) * TIMING.rowStep + TIMING.rowFade, run: function () {
                rows.forEach(unfade);
            } });
        }
        actions = steps.concat(actions);
    }

    // The pause to read what was printed: readBase plus readPerLine per rendered line, at most readCap.
    function readingPause(rows) {
        if (!rows.length) {
            return 0;
        }
        var lines = 0;
        rows.forEach(function (row) {
            var lineHeight = parseFloat(getComputedStyle(row).lineHeight) || 24;
            lines += Math.max(1, Math.round(row.getBoundingClientRect().height / lineHeight));
        });
        return Math.min(TIMING.readCap, TIMING.readBase + lines * TIMING.readPerLine);
    }

    function unfade(row) {
        row.classList.remove('term-fade-row');
        row.style.animationDelay = '';
    }

    function idle(cwd) {
        actions.push({ delay: 0, run: function () {
            newPrompt(cwd);
        } });
    }

    // Clear, then cd: the old view fades out inside the box, the box shrinks to its padding and one
    // prompt line (laid out but not shown), and then the sequence goes on from that prompt.
    // Each step waits for its motion to end, not for a timer, so the fade reaches 0 and the box its
    // new height before the next step.
    function clear() {
        actions.push({ delay: 0, hold: faded, run: function () {
            view.classList.add('term-clearing');
        } });
        actions.push({ delay: 0, hold: resized, run: function () {
            empty();
            ghost = promptLine('');
            ghost.classList.add('term-ghost');
            screen.appendChild(ghost);
            view.classList.remove('term-clearing');
        } });
    }

    // Resumes the sequence once the screen's fade-out has ended (or clearMs and a margin have passed).
    function faded(resume) {
        if (!TIMING.clearMs) {
            resume();
            return;
        }
        var target = screen;
        var fallback = setTimeout(done, TIMING.clearMs + 150);
        function done(e) {
            if (e && (e.target !== target || e.propertyName !== 'opacity')) {
                return;
            }
            clearTimeout(fallback);
            target.removeEventListener('transitionend', done);
            resume();
        }
        target.addEventListener('transitionend', done);
    }

    // Resumes the sequence once the box's height has stopped moving. The resize starts at the next
    // frame, when the ResizeObserver sees the emptied screen.
    function resized(resume) {
        var fallback = setTimeout(ready, TIMING.resizeMs + 150);
        var ran = false;
        function ready() {
            if (ran) {
                return;
            }
            ran = true;
            clearTimeout(fallback);
            resume();
        }
        requestAnimationFrame(function () {
            requestAnimationFrame(function () {
                if (resizing) {
                    resizeWaiters.push(ready);
                } else {
                    ready();
                }
            });
        });
    }

    function empty() {
        nextPrompt = null;
        screen.textContent = '';
        below.textContent = '';
        ghost = null;
        treeRoot = countLine = null;
        window.scrollTo(0, 0);
    }

    // The box's height: set from its content, so a change of content transitions it (animated mode,
    // TIMING.resizeMs). While it moves the box clips, so no text is ever outside it. instant sets it
    // at once, as after a skip.
    function fitBox(instant) {
        if (!box) {
            return;
        }
        // The first line sets the height at once; from then on every change moves smoothly.
        if (!box.style.height && !screen.firstChild) {
            return;
        }
        var style = getComputedStyle(box);
        var height = screen.offsetHeight;
        if (style.boxSizing === 'border-box') {
            height += parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) +
                parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
        }
        var target = height + 'px';
        if (box.style.height === target && !instant) {
            return;
        }
        if (instant || !TIMING.resizeMs || !box.style.height) {
            box.classList.add('term-still');
            box.style.height = target;
            void box.offsetHeight;
            box.classList.remove('term-still');
            setResizing(false);
            return;
        }
        box.style.height = target;
        setResizing(true);
    }

    // The resize has ended once no height transition is left: a retargeted one cancels the old first.
    function settled(e) {
        if (e.target === box && e.propertyName === 'height' && !box.getAnimations().some(function (a) {
            return a.transitionProperty === 'height';
        })) {
            setResizing(false);
        }
    }

    // The site:motion event, for the Animations icon: busy: true while the terminal types or moves (a
    // sequence, which includes the clear, or the box's resize), then busy: false once, when it ends, is
    // skipped or is stopped. The blinking cursor alone is not busy. A true is sent at once; a false waits
    // a moment, so a resize that starts as a sequence ends continues the same busy spell.
    var playing = false;
    var resizing = false;
    var resizeTimer = null;
    var resizeWaiters = [];  // steps held until the resize ends
    var busySent = false;
    var busyTimer = null;

    function setResizing(on) {
        resizing = on;
        if (!on) {
            var waiting = resizeWaiters;
            resizeWaiters = [];
            waiting.forEach(function (fn) {
                fn();
            });
        }
        clearTimeout(resizeTimer);
        if (on) {
            // In case the transition never reports its end.
            resizeTimer = setTimeout(function () {
                setResizing(false);
            }, TIMING.resizeMs + 100);
        }
        busy();
    }

    function busy() {
        var now = playing || resizing;
        clearTimeout(busyTimer);
        if (now && !busySent) {
            send(true);
        } else if (!now && busySent) {
            busyTimer = setTimeout(function () {
                if (!(playing || resizing) && busySent) {
                    send(false);
                }
            }, 50);
        }
    }

    function send(value) {
        busySent = value;
        document.dispatchEvent(new CustomEvent('site:motion', { detail: { busy: value } }));
    }

    function then(fn) {
        actions.push({ delay: 0, run: fn });
    }

    function next() {
        if (!actions.length) {
            finished();
            return;
        }
        var delay = actions[0].delay;
        timer = setTimeout(function () {
            timer = null;
            var action = actions.shift();
            action.run();
            if (action.hold) {
                // The step waits for its motion; a skip or a new sequence meanwhile wins.
                var run = sequence;
                action.hold(function () {
                    if (run === sequence) {
                        next();
                    }
                });
            } else {
                next();
            }
        }, typeof delay === 'function' ? delay() : delay);
    }

    // A move clicked while a sequence plays interrupts it, as ^C would: ^C prints where the sequence
    // is (after the last typed character, or on a line of its own after output), the rest of it never
    // comes, and after interruptBeat the move starts. A move clicked during the beat replaces the
    // waiting one. Other clicks and keys still finish the sequence at once.
    var pendingMove = null;  // the move that starts when the beat ends
    var beatTimer = null;
    var moving = false;      // the sequence playing was started by a move, which added a history entry
    var replaceNext = false; // the next move replaces that entry instead of adding one
    var promptCwd = null;    // the folder of the last prompt shown: where the next cd starts from

    function interrupt(move) {
        if (beatTimer !== null) {
            pendingMove = move;
            return;
        }
        if (!playing) {
            move();
            return;
        }
        replaceNext = moving;
        markInterrupt();
        sequence++;
        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
        actions = [];
        pendingMove = move;
        beatTimer = setTimeout(startPending, TIMING.interruptBeat);
    }

    function startPending() {
        clearTimeout(beatTimer);
        beatTimer = null;
        var move = pendingMove;
        pendingMove = null;
        if (move) {
            move();
        }
    }

    // Prints ^C where the sequence was cut.
    function markInterrupt() {
        var line;
        if (view.classList.contains('term-clearing') || ghost) {
            // Mid-clear: the clear ends now, and ^C shows at the prompt it left.
            view.classList.remove('term-clearing');
            empty();
            line = promptLine(promptCwd || '');
            screen.appendChild(line);
        } else {
            line = screen.lastElementChild;
        }
        // The sweep stops: lines already moving arrive, the rest never print.
        catRuns.forEach(function (anim) {
            if (anim.currentTime < anim.effect.getTiming().delay && anim.effect.target.parentNode) {
                anim.effect.target.parentNode.removeChild(anim.effect.target);
            } else {
                anim.finish();
            }
        });
        catRuns = [];
        if (line && line.classList.contains('term-cmd')) {
            line.querySelector('.term-typed').textContent += '^C';
            line.querySelector('.term-input').appendChild(cursor);
        } else {
            line = el('p', 'term-line term-cmd');
            var input = el('span', 'term-input');
            input.appendChild(el('span', 'term-typed', '^C'));
            input.appendChild(cursor);
            line.appendChild(input);
            screen.appendChild(line);
        }
    }

    // The terminal's own moves: navbar folders, > cd .., and the tree's files and posts. A tree folder
    // opens in place and is not a move; nor are links that open in a new tab.
    function isMove(target) {
        var control = target && target.closest && target.closest('.term-nav a, .term-up a, .term-tree .term-name');
        return Boolean(control && view && view.contains(control) && !control.hasAttribute('target') &&
            !control.classList.contains('term-dir'));
    }

    function onInput(e) {
        if (e.type === 'pointerdown' ? isMove(e.target) : (e.key === 'Enter' || e.key === ' ') && isMove(e.target)) {
            return;
        }
        skip();
    }

    function skip() {
        if (beatTimer !== null) {
            startPending();
            return;
        }
        sequence++;
        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
        while (actions.length) {
            actions.shift().run();
        }
        // Whatever is still moving ends now.
        each(view.querySelectorAll('.term-fade-row'), unfade);
        swept();
        nav.classList.remove('term-nav-enter', 'term-nav-fade');
        fitBox(true);
        finished();
    }

    function cancel() {
        sequence++;
        clearTimeout(beatTimer);
        beatTimer = null;
        pendingMove = null;
        swept();
        if (timer !== null) {
            clearTimeout(timer);
            timer = null;
        }
        actions = [];
        finished();
    }

    function finished() {
        document.removeEventListener('pointerdown', onInput, true);
        document.removeEventListener('keydown', onInput, true);
        playing = false;
        moving = false;
        busy();
    }

    function play() {
        // Capture listeners, added during the click or key press that started the sequence, do not see
        // that same event.
        document.addEventListener('pointerdown', onInput, true);
        document.addEventListener('keydown', onInput, true);
        playing = true;
        busy();
        next();
    }

    // Views

    // Shows the view for a route. moved is true when a click moved here: then a cd is typed first, at
    // the prompt of the folder the terminal was in. Back, Forward, typed addresses and the first view
    // type no cd: the new prompt appears at once.
    function show(route, moved, fromCwd) {
        cancel();
        closeAll(model);
        var from = typeof fromCwd === 'string' ? fromCwd : promptCwd !== null ? promptCwd : current ? current.cwd : '';
        var cwd = cwdFor(route);
        current = { key: route.key, cwd: cwd };
        view.classList.remove('term-clearing');

        // A click clears the old view first, if there is one and the clear takes time. Back, Forward
        // and typed addresses do not.
        actions = [];
        var shown = screen.childNodes.length > 0 || below.childNodes.length > 0;
        if (moved && shown && (TIMING.clearMs || TIMING.resizeMs)) {
            clear();
        } else {
            empty();
        }

        markNav(route.node ? route.node.path : '');

        // The tab title changes when the cd completes, or, with no cd, when the view's command starts.
        var title = tabTitle(route.node ? route.node.path : '');
        firstCommand = true;
        reading = 0;
        var cd = moved && route.node ? cdCommand(from, cwd) : null;
        if (cd) {
            command(from, cdParts(cd), null, null, cwd);
        }
        then(function () {
            setTitle(title);
        });
        var node = route.node;
        if (!node) {
            command('', 'cd ~/' + route.raw, function () {
                return errorOutput('~/' + route.raw);
            }, navWithCommand);
        } else if (node === model) {
            command('', 'whoami', function () {
                return el('p', 'term-line', USER_HOST.split('@')[0]);
            });
            command('', 'cat ' + LANDING_FILE, function () {
                var whoami = nodes[LANDING_FILE];
                return catOutput(LANDING_FILE, whoami ? [whoami.source] : []);
            });
            command('', 'tree', function () {
                return treeOutput(model);
            }, navWithCommand);
        } else if (node.kind === 'dir') {
            command(cwd, 'tree', function () {
                return treeOutput(node);
            }, navWithCommand);
        } else if (node.kind === 'link') {
            // CV.pdf: not text, so cat says so and offers the file itself.
            command(cwd, 'cat ' + node.name, function () {
                var line = el('p', 'term-line', 'binary file, not shown (');
                var a = el('a', null, 'open ' + node.name);
                a.setAttribute('href', node.href);
                a.setAttribute('target', '_blank');
                a.setAttribute('rel', 'noopener');
                line.appendChild(a);
                line.appendChild(document.createTextNode(')'));
                return line;
            });
            folderTree(cwd);
        } else {
            command(cwd, 'cat ' + node.name, function () {
                return catOutput(node.name, [node.source]);
            });
            folderTree(cwd);
        }
        idle(cwd);
        if (node !== model) {
            then(function () {
                upLink('#/' + (node ? parentPath(node.path) : ''));
            });
        }
        then(showNav);
        play();
    }

    // After a file's cat, the tree of its folder, so the next file in it is a click away.
    function folderTree(cwd) {
        command(cwd, 'tree', function () {
            return treeOutput(nodes[cwd] || model);
        }, navWithCommand);
    }

    function setTitle(title) {
        document.title = title;
        heading.textContent = title;
    }

    // The post page: post.html renders the post into its <main>, and the terminal prints a copy of it
    // in the box, as cat. The post's own h1 becomes the view's second heading level.
    function postName() {
        return new URLSearchParams(location.search).get('p') || '';
    }

    function showPost() {
        var given = postName();
        var name = given + '.md';
        // A missing or malformed name has no file to name in the title; the view is ~/blog.
        var title = tabTitle(/^[a-z0-9-]+$/.test(given) ? 'blog/' + name : 'blog/');
        current = { key: 'blog/' + name, cwd: 'blog/' };
        setTitle(title);
        markNav('blog/' + name);

        // post.html sets its own title once the post renders; keep it for stop, and show the terminal's.
        var main = document.querySelector('main');
        var pending = null; // the cat's output, if a skip printed it before the post rendered
        postWatch = new MutationObserver(function () {
            if (document.title !== title) {
                pageTitle = document.title;
                document.title = title;
            }
            if (pending && (main.querySelector('article') || main.querySelector('h1'))) {
                var late = print();
                pending.parentNode.replaceChild(late, pending);
                pending = null;
            }
        });

        function print() {
            var article = main.querySelector('article');
            if (article) {
                return catOutput(name, [article]);
            }
            title = tabTitle('blog/');
            setTitle(title);
            return el('p', 'term-line', 'cat: ' + name + ': No such file or directory');
        }
        postWatch.observe(main, { childList: true, subtree: true });

        // Waits for post.html to render the post, or to say there is none (at most POST_WAIT_MS).
        function rendered(resume) {
            var waited = 0;
            (function check() {
                if (!view || main.querySelector('article, h1') || waited >= POST_WAIT_MS) {
                    resume();
                    return;
                }
                waited += 50;
                setTimeout(check, 50);
            })();
        }

        actions = [];
        firstCommand = true;
        actions.push({ delay: 0, hold: rendered, run: function () {} });
        if (!given) {
            command('blog/', 'cat', function () {
                return el('p', 'term-line', 'cat: missing file operand');
            });
        } else {
            command('blog/', 'cat ' + name, function () {
                if (!main.querySelector('article') && !main.querySelector('h1')) {
                    pending = el('div', 'term-out');
                    return pending;
                }
                return print();
            });
        }
        // Then the blog folder's tree, read from index.html (the post page has no sections).
        actions.push({ delay: 0, hold: indexRead, run: function () {} });
        command('blog/', 'tree', function () {
            return treeOutput(nodes && nodes['blog/'] ? nodes['blog/'] : blogStub(main.querySelector('article') ? name : ''));
        }, navWithCommand);
        idle('blog/');
        then(function () {
            upLink('index.html#/blog/');
        });
        then(showNav);
        play();
    }

    // The 404 page: GitHub Pages serves 404.html at any missing address. The terminal, at ~, types
    // cat with the path that was asked for, says there is no such file, and offers > cd ~ to the landing.
    function missingPath() {
        var path = location.pathname.replace(/^\//, '');
        try {
            path = decodeURIComponent(path);
        } catch (e) {
            // Keep it as written.
        }
        return path;
    }

    function showMissing() {
        var path = missingPath();
        current = { key: '?' + path, cwd: '' };
        setTitle(tabTitle(''));
        markNav('');
        actions = [];
        firstCommand = true;
        command('', 'cat ' + path, function () {
            return el('p', 'term-line', 'cat: ' + path + ': No such file or directory');
        }, navWithCommand);
        idle('');
        then(function () {
            upLink('/', '> cd ~');
        });
        then(showNav);
        play();
    }

    // The post page's model, from index.html, read once per start; null until it arrives or if it
    // cannot be read.
    var indexModel = null;

    function readIndex() {
        indexModel = fetch('index.html').then(function (response) {
            if (!response.ok) {
                throw new Error(response.status);
            }
            return response.text();
        }).then(function (html) {
            if (view && onPost) {
                model = buildModel(new DOMParser().parseFromString(html, 'text/html'));
            }
        }).catch(function () {
            // Offline or blocked: the tree shows this post alone.
        });
    }

    // Waits for index.html to be read, at most POST_WAIT_MS.
    function indexRead(resume) {
        var done = false;
        var timer = setTimeout(finish, POST_WAIT_MS);
        function finish() {
            if (!done) {
                done = true;
                clearTimeout(timer);
                resume();
            }
        }
        (indexModel || Promise.resolve()).then(finish, finish);
    }

    // The blog folder with only this post, when index.html could not be read.
    function blogStub(name) {
        var folder = { name: 'blog/', path: 'blog/', kind: 'dir', children: [] };
        if (name) {
            folder.children.push({ name: name, path: 'blog/' + name, kind: 'post', href: location.href });
        }
        return folder;
    }

    // Moves by a click, or by siteTerminal.go(): types the cd, opens the view and adds a history entry.
    function go(hash) {
        if (!view) {
            return;
        }
        if (onPost || onMissing) {
            handOff(hash);
            location.href = indexHref() + hash;
            return;
        }
        var route = parse(hash);
        if (route.node && route.node.kind === 'post') {
            markVisit();
            location.href = route.node.href;
            return;
        }
        var target = route.node ? hashFor(route.node) : hash;
        // A move that interrupted another replaces its history entry: that view never showed.
        if (replaceNext) {
            history.replaceState(null, '', target);
        } else if (route.key !== current.key || location.hash !== target) {
            history.pushState(null, '', target);
        }
        replaceNext = false;
        show(route, true);
        moving = true;
        box.focus({ preventScroll: true });
    }

    // An address for a post opens the post page in its place. Setting location.hash fires both
    // popstate and hashchange; only the first leaves.
    var leaving = false;

    function leave(href) {
        leaving = true;
        markVisit();
        location.replace(href);
    }

    // Back to this page from the history cache: it is no longer leaving.
    window.addEventListener('pageshow', function (e) {
        if (e.persisted) {
            leaving = false;
        }
    });

    // Back, Forward and typed addresses open their view without a cd.
    function onAddress() {
        if (!view) {
            return;
        }
        if (leaving) {
            return;
        }
        var route = parse(location.hash);
        if (route.address) {
            history.replaceState(history.state, '', route.address);
        }
        if (route.key === current.key) {
            return;
        }
        if (route.node && route.node.kind === 'post') {
            leave(route.node.href);
            return;
        }
        var active = document.activeElement;
        var focusHere = !active || active === document.body || view.contains(active);
        show(route, false);
        if (focusHere) {
            box.focus({ preventScroll: true });
        }
    }

    // Start and stop, called from site.js on each switch of the Animations control

    function start() {
        if (view) {
            return;
        }
        if (pageTitle === null) {
            pageTitle = document.title;
        }
        onPost = document.body.getAttribute('data-page') === 'post';
        onMissing = document.body.getAttribute('data-page') === 'missing';
        current = null;

        view = el('div', 'term-view');
        heading = el('h1', 'term-heading');
        box = el('section', 'terminal');
        box.setAttribute('aria-label', 'Terminal');
        box.setAttribute('tabindex', '-1');
        screen = el('div', 'term-screen');
        box.appendChild(screen);
        below = el('div', 'term-below');
        view.appendChild(heading);
        view.appendChild(box);
        view.appendChild(below);
        cursor = el('span', 'term-cursor');
        cursor.setAttribute('aria-hidden', 'true');
        view.style.setProperty('--term-clear-ms', TIMING.clearMs + 'ms');
        view.style.setProperty('--term-resize-ms', TIMING.resizeMs + 'ms');
        view.style.setProperty('--term-resize-ease', TIMING.resizeEase);
        view.style.setProperty('--term-row-fade', TIMING.rowFade + 'ms');
        view.style.setProperty('--term-nav-ms', TIMING.navMs + 'ms');

        var main = document.querySelector('main');
        main.parentNode.insertBefore(view, main.nextSibling);
        box.addEventListener('transitionend', settled);
        box.addEventListener('transitioncancel', settled);
        if (window.ResizeObserver) {
            sizer = new ResizeObserver(function () {
                fitBox(false);
            });
            sizer.observe(screen);
        }

        // The navbar is there from the first frame on a move within the visit, and on a start by the
        // Animations switch, whose crossover already fades the whole view in. A start after the page's
        // first, or once the person has clicked or pressed a key on this page, is such a start.
        var visit = firstStart ? sameVisit() || switchedOn() : true;
        firstStart = false;
        if (onPost || onMissing) {
            view.insertBefore(buildNav(), box);
            nav.hidden = nav.hidden && !visit;
            if (onMissing) {
                showMissing();
            } else {
                readIndex();
                showPost();
            }
            return;
        }
        model = buildModel(document);
        view.insertBefore(buildNav(), box);
        nav.hidden = nav.hidden && !visit;
        window.addEventListener('popstate', onAddress);
        window.addEventListener('hashchange', onAddress);

        var route = parse(location.hash);
        if (route.address) {
            history.replaceState(history.state, '', route.address);
        }
        if (route.node && route.node.kind === 'post') {
            leave(route.node.href);
            route = parse('');
        }
        var note = takeHandoff(route);
        if (note && route.node) {
            // The prompt the post page ended on, so the move clears it and types the cd from there.
            // Until the cd completes, the title and the view's heading name where the move came from.
            var came = note.from + (/^[a-z0-9-]+\.md$/.test(note.file || '') ? note.file : '');
            setTitle(tabTitle(came));
            screen.appendChild(promptLine(note.from));
            // Style it now, so the clear's fade has a start to run from.
            getComputedStyle(screen).opacity;
            show(route, true, note.from);
            return;
        }
        show(route, false);
    }

    function stop() {
        if (!view) {
            return;
        }
        cancel();
        if (sizer) {
            sizer.disconnect();
            sizer = null;
        }
        ghost = null;
        setResizing(false);
        if (postWatch) {
            postWatch.disconnect();
            postWatch = null;
        }
        window.removeEventListener('popstate', onAddress);
        window.removeEventListener('hashchange', onAddress);
        view.parentNode.removeChild(view);
        view = heading = nav = box = screen = below = cursor = model = nodes = current = treeRoot = countLine = promptCwd = null;
        document.title = pageTitle;
    }

    // site.js decides when the terminal runs (animated mode, not phone-like) and calls start once this
    // file has loaded.
    window.siteTerminal = { start: start, stop: stop, go: go };
})();
