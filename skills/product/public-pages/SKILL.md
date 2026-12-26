---
name: public-pages
description: Make a public page say what it offers, tell the truth, and be found and shared correctly - titles, addresses, sitemap, sharing cards, pricing, sign-up. Use on a card that adds or changes a landing, pricing, marketing, blog or other public page.
---

# Public pages

A public page has three readers: a visitor deciding in a few seconds, a search engine or
assistant reading the HTML, and a link preview in someone's chat. Get the claim right for
the first and the plumbing right for the other two.

## 1. What the page is for

Write one line in the card: who comes here, what they want to know, and the one thing they
should be able to do. Then check the page against it:

- The first screen says what this is, who it is for and what to do next, in plain words.
- The question a visitor would ask before saying yes is answered on the page: the price,
  what happens after sign-up, how to stop.
- One main action, with the same name everywhere it appears. The address it leads to works.
- If the product counts anything, the main action records an event named the way the
  repo's other events are. Nothing personal goes in it.

## 2. Only true things

- No invented customers, quotes, logos, numbers, awards or star ratings. If a real one is
  missing, leave the space out and list it under "For the owner".
- No countdown that restarts, no "3 left" that isn't counted.
- The full price, the period and the renewal are shown before the button that pays.
  Cancelling is as easy as joining.
- A box that adds someone to a mailing list starts unticked.
- Fonts, pictures and icons are ones the project may use.

## 3. Being found

| Thing | Rule |
| --- | --- |
| Text | The heading and main text are in the HTML the server sends, not only drawn by script |
| Headings | One `h1` that says what the page is about; no level skipped |
| Title and description | Its own on every page, used once |
| Address | Short, readable, one per page: `rel="canonical"` names it and the others redirect there |
| Moved pages | The old address answers 301 or 308 to the new one. Never remove a public address without that |
| Missing pages | Answer 404, on a page that helps the visitor on |
| `sitemap.xml` | Every public page and nothing else |
| `robots.txt` | Names the sitemap and blocks no public page. Says which AI crawlers may read the site, once the owner has decided |
| Previews and staging | `X-Robots-Tag: noindex` or a sign-in; `robots.txt` alone doesn't hide a page |
| Structured data | On an article, product, event or recipe, and only for what is visible on the page |

## 4. Being shared

`og:title`, `og:description` and `og:image` on every page. The image is a full address
(`https://...`), about 1200 by 630, and readable when small.

## 5. Quick to open

- Pictures have a `width` and `height`, a modern format and an `alt` (empty when they are
  decoration). The main picture isn't lazy-loaded; those further down are.
- Scripts that aren't needed to read the page load later. Look twice at a new third-party
  script: it costs speed, and it may need consent (`legal/privacy-in-code`).

## Prove it

Build or render the page the way the repo's tests do, and check the HTML. Paste the
results under "Evidence".

- **Text without script:** the server-rendered or built HTML contains the `h1` and the
  main text. Search the build output, or the string the render function returns.
- **Head:** a test over every public page checks that the title and description exist and
  none is used twice, that there is one `h1`, a canonical address and the three `og:` tags,
  and that every image has an `alt`.
- **Sitemap:** a test compares its addresses with the list of public routes. Same set, no
  private ones.
- **Links:** every internal link on the page matches a route that exists.
- **Moved:** each old address has a redirect rule, with a test or the line that holds it.
- **Claims:** list each number, name and quote on the page with where it came from. One
  with no source is taken out.
- **Not checked here:** page speed on a phone and the preview in a real chat app. Mark them
  `UNTESTED` for a person to look at after the release.
