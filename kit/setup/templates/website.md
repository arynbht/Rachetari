# Website lines

The lines `website.mjs` adds to `CHECKLIST.md` in a repo with public web pages, each under
its section. Edit them there, not here. `<site>` is the live address, `<staging>` the
staging one, `<page>` any public page.

## accessibility

- [ ] unchecked: `web.headings` Each public page has one `h1` saying what it is about, and its headings go down in order · stage: building · check: list the `h1` to `h6` of each kind of page: one `h1`, no level skipped
- [ ] unchecked: `web.image-alt` Every image says what it shows in its alt text, left empty when it is only decoration · stage: building · check: search the pages for images with no `alt`; none

## cloud

- [ ] unchecked: `web.staging-hidden` Staging and preview copies stay out of search · stage: hardening · check: `curl -sI <staging>` asks for a sign-in or shows `X-Robots-Tag: noindex` (`robots.txt` alone doesn't keep a page out)

## development

- [ ] unchecked: `web.text-in-html` The text of a public page is in the HTML the server sends, not only drawn by JavaScript · stage: building · check: `curl -s <page>` shows the page's heading and main text

## performance

- [ ] unchecked: `web.core-web-vitals` Pages are fast and steady on a phone: main content in 2.5 s, a tap answered in 200 ms, layout shift under 0.1 · stage: live · check: run the home page and one inner page through pagespeed.web.dev and read the mobile result

## product

- [ ] unchecked: `web.canonical` Each public page names one address as the real one, and its other addresses redirect there · stage: hardening · check: the page has `rel="canonical"`, and `curl -sI` on the http and www (or no www) addresses shows a redirect to it
- [ ] unchecked: `web.sitemap` `sitemap.xml` lists every public page and nothing else · stage: hardening · check: `curl -s <site>/sitemap.xml`; each address in it answers 200
- [ ] unchecked: `web.robots` `robots.txt` names the sitemap and blocks no public page · stage: hardening · check: `curl -s <site>/robots.txt` has a `Sitemap:` line and no `Disallow: /`
- [ ] unchecked: `web.ai-crawlers` It is decided which AI crawlers may read the site, and `robots.txt` says so · stage: hardening · check: `robots.txt` allows or blocks each one by name (such as GPTBot, ClaudeBot and Google-Extended), and the reason is written down
- [ ] unchecked: `web.structured-data` Pages about a thing search engines show specially (an article, product, event or recipe) carry structured data · stage: hardening · check: validator.schema.org finds no errors on one page of each kind

## ux

- [ ] unchecked: `web.titles` Every public page has its own title and description · stage: hardening · check: list the `<title>` and `<meta name="description">` of each page in the sitemap; none missing, none used twice
- [ ] unchecked: `web.sharing-image` A shared link shows a title, a text and a picture · stage: hardening · check: `curl -s <page>` has `og:title`, `og:description` and `og:image`, and the picture's address answers 200
- [ ] unchecked: `web.redirects` A page that moved sends visitors to its new address for good · stage: live · check: `curl -sI` on each old address shows 301 or 308
- [ ] unchecked: `web.not-found` An address with no page answers 404, on a page that helps the visitor on · stage: hardening · check: `curl -sI <site>/no-such-page` shows 404, not 200
