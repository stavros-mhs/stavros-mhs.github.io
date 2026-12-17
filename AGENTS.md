# Notes for agents maintaining this site

This is the source of [stavros-mhs.com](https://stavros-mhs.com), a personal website. It is plain HTML, CSS and JavaScript, served as written. A GitHub Actions workflow minifies the JS and CSS when it deploys. Read this file before you change anything. The rules under "Conventions" are hard rules.

## What the site is

One page (`index.html`) with two modes and two themes. The visitor picks both with the buttons at the top right, and the choices are saved in `localStorage`.

- **Minimal** (Animations off): the plain page. Nothing moves. It works fully without JavaScript.
- **Animated** (Animations on):
  - **Desktop:** a terminal. The page's sections become folders and files you click through, and the commands type themselves. It lands on `whoami`, `cat WHOAMI.md`, then `tree`. A navbar above the box reads `~/ CONTACT.md CV.pdf skills/ projects/ blog/ archive/`, in the same order as the minimal page's quick links. It stays on one line at every width above 600px.
  - **Phones and tablets** ("phone-like"): the plain page with small "sparkle" effects. Headings type in, sections rise into view, and links draw an underline.
- **Themes:** light and dark. The theme change is a circular reveal from the toggle.

How the mode and theme are chosen:

- A small inline script in the `<head>` of `index.html`, `post.html` and `404.html` runs before first paint. It sets three attributes on `<html>`:
  - `data-js`: JavaScript runs.
  - `data-theme`: `light` or `dark`.
  - `data-motion`: `minimal` or `animated`.
- The head script is copied into each of the three pages. Change all three together. `index.html`'s copy also preloads the Lora font.
- On a first visit:
  - The theme follows the system setting.
  - Motion is `minimal` on every screen. The visitor turns Animations on with the button, and the choice is saved.
- **Phone-like** is the media query `(max-width: 600px), (hover: none) and (pointer: coarse)`. It is `PHONE_QUERY` in `assets/js/site.js`, and the same string appears in `index.html`'s head script and `assets/css/style.css`. Keep them identical.
- **Without JavaScript** there are no attributes. The CSS shows the minimal page in the system's theme, with the quick links in place of the controls.

## Architecture

### Files

| Path | What it is |
|---|---|
| `index.html` | All of the site's content. |
| `post.html` | Shows one blog post: `post.html?p=<name>`. |
| `404.html` | GitHub Pages serves it for any missing address. |
| `blog/<name>.md` | The posts, in markdown. |
| `assets/css/style.css` | All styles. The colour tokens are at the top. |
| `assets/js/site.js` | The theme and Animations buttons, the theme reveal, the switch between modes, the phone menu, pointing blog links at `post.html`, and loading the two scripts below when they are wanted. |
| `assets/js/terminal.js` | The desktop terminal (animated mode, not phone-like). |
| `assets/js/sparkle.js` | The phone and tablet effects (animated mode, phone-like). |
| `assets/js/markdown.js` | A small markdown renderer, used by `post.html` only. It escapes all HTML in the source. |
| `assets/fonts/` | Self-hosted woff2 subsets, each family with its licence (`OFL-Lora.txt`, `OFL-NotoSansMono.txt`). |
| `assets/img/og-image.png` | The link preview image (1200×630). |
| `CV.pdf`, `cv/index.html` | The CV, and a `/cv` short link that redirects to it. |
| `robots.txt`, `sitemap.xml`, `llms.txt`, `humans.txt`, `.nojekyll` | Crawler and site metadata. |
| `.github/workflows/deploy.yml` | Minifies and deploys to GitHub Pages. |

### Content lives once, in `index.html`

- Every part of the page is an element in `<main>` with a `data-path` attribute:
  - A path ending in `/` is a folder, such as `skills/`, `projects/` or `blog/`.
  - Anything else is a file, such as `WHOAMI.md`, `CONTACT.md` or `projects/ginny/BRIEF.md`. `WHOAMI.md` and `CONTACT.md` sit at the root, beside `CV.pdf`.
- The terminal and the phone menu both build their file trees from these elements. Never copy section text into JavaScript.
- How the terminal reads the page:
  - `cat` on a file prints a copy of its element. So never nest a file inside another file: its text would print twice. Put files inside folders.
  - A file's `id` gives its anchor (`#contact`). The terminal's address is `#/path`, such as `#/CONTACT.md`.
  - A plain anchor opens the terminal on what holds it: `#skills` opens `#/skills/`; `#contact` opens `#/CONTACT.md`; `#now` and `#hobbies`, inside whoami, open `#/WHOAMI.md`; `#whoami` opens the landing.
  - In `blog/`, every link to `blog/<name>.md` in the post list becomes a post file. The terminal and the menu add these themselves.
- Edit comments mark the parts that change often. Keep them intact and accurate:
  - `<!-- NOW: … -->` … `<!-- END NOW -->`
  - `<!-- BLOG: … -->` … `<!-- END BLOG -->`
  - `<!-- ARCHIVE: … -->` … `<!-- END ARCHIVE -->`

### The post page

- `post.html?p=<name>` fetches `blog/<name>.md` and renders it with `markdown.js`.
- `<name>` must match `^[a-z0-9-]+$`.
- Without JavaScript, the blog links stay pointed at the raw `.md` files. `site.js` rewrites them to `post.html?p=…` when it runs.
- The post page and the 404 page have no sections, so the terminal there takes its navbar folders from `POST_PAGE_FOLDERS` in `assets/js/terminal.js`. That list must match the top-level folders of `index.html`, in page order. The navbar's root files come from `NAV_FILES` (`CONTACT.md`), and `CV.pdf` follows them.

### The 404 page

- Pages serves `404.html` at whatever depth the missing address was. So it has `<base href="/">`, and every URL in it is root-absolute (`/assets/...`).
- Relative URLs built by the scripts (`index.html`, `post.html?p=…`) resolve from the root through the base.

### Timing

- Every terminal duration is in the single `TIMING` object near the top of `terminal.js`. Add new durations there; never scatter numbers through the code.
- `sparkle.js` keeps its durations in `CONFIG`.
- `site.js` keeps the mode-switch durations in `SWITCH`.

## Conventions (hard rules)

### Stack and hosting
- Plain HTML, CSS and vanilla JavaScript. No frameworks, libraries, package managers, or build step in the source. The only processing is minification in the deploy workflow.
- No request may go to any host other than the site itself: no CDNs, web fonts, analytics or embeds.

### Colours
- Every colour comes from the custom properties in the token blocks at the top of `style.css`. The blocks are light, dark, and a dark copy for no-JS visitors whose system is dark.
- Never write a raw colour value anywhere else.
- The palette is [Flexoki](https://stephango.com/flexoki) by Steph Ango (MIT).

### Fonts
- Noto Sans Mono for headings, code, the terminal and the quick links. Lora for prose.
- Keep ligatures off in code and the terminal (`font-variant-ligatures: none`).
- The fonts are self-hosted woff2 subsets in `assets/fonts/`. Each family's OFL licence file stays beside them.

### Motion
- `data-motion` on `<html>` is the only switch between modes. Do not use `prefers-reduced-motion` in CSS. The site does not read it at all: every first visit starts in minimal mode.
- Minimal mode has no transitions, animations or smooth scrolling.
  - The one exception is the switch routine started by the Animations button. The ball bounces 3 times, then the outgoing view fades out and the incoming one fades in.
  - Nothing moves once the routine ends.
- Animate only `opacity` and `transform`. Two exceptions, both in animated mode only:
  - the theme change (a circular `clip-path` reveal, with a colour fade as fallback);
  - the terminal box's `height` transition. The box clips its content while it resizes.
- Put hover effects inside `@media (hover: hover)`.
- In the terminal, what the machine does appears at once: prompts, paths, output. What a person does (typing a command) is typed character by character.
- A click on one of the terminal's moves (`~/`, `CONTACT.md` or a folder in the navbar, `> cd ..`, or a file or post in the tree), or Enter or Space on one, while a terminal sequence plays interrupts it as `^C` would. `^C` prints right after the last typed character. When a command's output prints, the next prompt shows below it in the same frame, with the cursor, and cat's sweep runs above that prompt; `^C` then prints after that prompt. The rest of the sequence never appears. After `TIMING.interruptBeat` the box clears and the move plays as usual, typing its `cd` from the prompt that was on screen. A move clicked during the beat replaces the waiting one. The interrupted move's history entry is replaced, not kept. A tree folder opens in place and is not a move. Nor is `CV.pdf`, in the navbar or the tree, which opens the PDF in a new tab, and nor are the theme and Animations controls.
- Any other click or key press during a terminal or sparkle sequence (Esc, say) finishes it at once.

### Accessibility
- Every link, control, folder, file and post is reachable with Tab and shows a visible focus ring: 2px in `--accent`, offset 3px.
- Clickable things are real `<a>` or `<button>` elements. One `<h1>` per page, with headings in order. Icons that carry meaning have text alternatives.
- Tap targets are at least 44px at 600px wide or less. Links inside a sentence of prose are exempt; controls, menu rows and stand-alone links are not.
- Nothing may scroll sideways at 390px.

### Contrast
Check with any WCAG contrast calculator, in both themes:
- Normal text: at least 4.5:1 against the background it sits on, including terminal text on `--surface`.
- Large text (h1 and h2, 24px and up): at least 3:1.
- Focus rings, icons and other non-text indicators: at least 3:1.

### Weight
- The first visit to the minimal page must stay at or under 150 KB transferred, not counting `CV.pdf`.
- Minimal mode loads neither `terminal.js` nor `markdown.js`.
- Measure with the browser's network panel (cache disabled) before and after any change that adds weight.

### Commits
- Use `type: description`, where type is feat, fix, refactor, docs, test or chore.
- The description is lowercase, imperative, and under 72 characters.

## Checklists

### Add a blog post
1. Create `blog/<name>.md`. The name uses lowercase letters, digits and hyphens only. The file is:
   ```
   # Title
   YYYY-MM-DD

   The body, in markdown.
   ```
2. In `index.html`, inside the BLOG block, add one `<li>` at the top of the list (newest first):
   ```html
   <li><a href="blog/<name>.md">Title</a> <time datetime="YYYY-MM-DD">YYYY-MM-DD</time></li>
   ```
3. Add `<url><loc>https://stavros-mhs.com/post.html?p=<name></loc></url>` to `sitemap.xml`.
4. In `llms.txt`, under `## Blog`, add `- [Title](https://stavros-mhs.com/blog/<name>.md): one line on the post (YYYY-MM-DD)`. Remove the "No posts yet" line with the first post.
5. Check the post in all three places: on `post.html?p=<name>`, in the terminal under `blog/`, and in the phone menu.

### Add an archive link
1. In `index.html`, inside the ARCHIVE block, add:
   ```html
   <li><a href="URL">Title</a> – Author</li>
   ```
   The dash is an en dash with a space on each side.
2. Check at 390px that a long title wraps without scrolling sideways.

### Update Now
The now lines live in the whoami section, in two NOW blocks: the updated date first, under the heading, and the three lines further down.
1. In the second NOW block, edit the three lines (`latest listen:`, `latest read:`, `on my mind:`). Keep each line's `<span class="lead-in">`.
2. In the first NOW block, update the date in both places: the `datetime="YYYY-MM-DD"` attribute and the text shown inside `<time>`, such as `17 Dec 2026`.

### Mark something as unfinished
1. Inside a folder section (a `data-path` ending in `/`), add, right after its heading:
   ```html
   <!-- WIP: … -->
   <div class="wip" id="<folder>-wip" data-path="<folder>/WIP.md">
       <p>work in progress: …</p>
   </div>
   <!-- END WIP -->
   ```
   The `.wip` style is kept in `style.css` for this. The terminal lists the block as `WIP.md`, and the menu gives it a row.
2. Do not put it inside a file section: its text would print twice in the terminal.
3. Remove the block when the work is done.

### Add a top-level section
1. Add the section to `<main>` in `index.html`, with an `id`, a `data-path` (a folder `name/`, or a root file `NAME.md`) and an `<h2>`.
2. Add its link to the quick links (`<nav class="quick-links">`) in the header of `index.html`. `post.html` and `404.html` have no quick links. Their phone menu reads `index.html`, so it picks up the new section by itself.
3. Add a folder to `POST_PAGE_FOLDERS` in `terminal.js`, in page order. A root file shows in the navbar only if it is in `NAV_FILES`. Then check that the navbar still fits on one line at 601px.
4. Add a line under `## Pages` in `llms.txt`.
5. Check the terminal navbar on `index.html` and `post.html`, the phone menu, and Tab order.

### Change the palette
1. Replace the token blocks at the top of `style.css`: light, dark, and the no-JS dark copy inside `@media (prefers-color-scheme: dark)`. Keep every token name.
2. Check every text and indicator pair against the contrast rules above, in both themes.

### Recapture `og-image.png`
Do this when the whoami text changes, because the image shows it.
1. Open the site in dark mode with Animations on, so the terminal runs, in a window wide enough for the 1200:630 crop around the box. The box is 760px wide at most, so a tall box needs a wider window: 1600px fits the current whoami.
2. Wait until the landing has finished: `whoami`, `cat WHOAMI.md`, then `tree`.
3. Leave out the `tree` command and its output, and hide the cursor.
4. Capture the terminal box with a small margin of the page around it, at a 1200:630 ratio. Capture at a higher device pixel ratio, then scale down to exactly 1200×630.
5. Reduce the colours so the PNG stays small; about 50 KB is the target.
6. Save it as `assets/img/og-image.png`. If the visible text changed, update `og:image:alt` in `index.html` and `post.html`.

## Testing locally

1. From the repository root, run `python3 -m http.server 8000` and open http://localhost:8000. Use a server, not `file://`, because posts are fetched.
2. Python's server does not serve `404.html` for missing paths. Open http://localhost:8000/404.html directly to see it.
3. Before committing, check the change:
   - in both themes, light and dark;
   - in both modes, minimal and animated;
   - wider than 600px, and at 600px or below, including 390px;
   - with JavaScript turned off, for anything in minimal mode or the blog links;
   - with Tab only, for anything clickable;
   - against the contrast rules, for any colour or indicator change;
   - against the 150 KB budget, for anything that adds weight.

## Deploying

- Push to `main`. `.github/workflows/deploy.yml`:
  1. copies the site to `_site`, leaving out the repository docs;
  2. minifies every `.js` and `.css` file with a pinned esbuild version;
  3. publishes the result to GitHub Pages.
- In the repository settings, Pages' source must be "GitHub Actions".
- HTML is not minified, because the terminal reads the page's HTML as written.
- The source on `main` stays readable. Never commit minified files.
- To update esbuild, change the pinned version in the workflow. Then serve a locally minified copy and check it as in "Testing locally".

### Domain
- The site lives at `https://stavros-mhs.com/`, the apex domain with no `www`. GitHub redirects `www.stavros-mhs.com` and `stavros-mhs.github.io` to it.
- The custom domain is set in the repository's Settings → Pages. With an Actions deploy, no `CNAME` file is needed.
- DNS lives at Cloudflare. Keep its records for the site on "DNS only" (grey cloud), not proxied, so GitHub can serve the site and its HTTPS certificate.
- Absolute URLs in the site (`og:url`, `og:image`, `sitemap.xml`, `robots.txt`, `llms.txt`, the `cv/` canonical) use `https://stavros-mhs.com`. If the domain changes, change them all.
