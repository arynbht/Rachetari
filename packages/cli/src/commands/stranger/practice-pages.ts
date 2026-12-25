// The practice app's pages: one nobody can use without a mouse, and the same one done right.
const html = (body: string): string =>
  `<!doctype html><html lang="en"><head><title>Practice</title><script src="/assets/app.js"></script></head><body><main>${body}</main></body></html>`;

const OPEN = html(`
<h1>Practice</h1>
<style>.bare:focus { outline: none }</style>
<a href="/login">Sign in</a>
<button class="bare">Save</button>
<div onclick="document.title='gone'" style="cursor:pointer">Delete</div>
<div role="button" tabindex="0" onclick="document.title='shared'">Share</div>
<div role="button" tabindex="0" id="archive">Archive</div>
<input type="text">
<script>
document.getElementById("archive").addEventListener("keydown", () =>
  fetch("/api/notes/1", { method: "POST", body: '{"text":"changed by the walk"}' }),
);
</script>
`);

const TRAP = html(`
<h1>Editor</h1>
<a href="/">Home</a>
<textarea aria-label="Text" id="text"></textarea>
<button>Publish</button>
<script>
document.getElementById("text").addEventListener("keydown", (e) => {
  if (e.key === "Tab") e.preventDefault();
});
</script>
`);

const CLOSED = html(`
<h1>Practice</h1>
<a href="/login">Sign in</a>
<button>Save</button>
<button id="delete">Delete</button>
<div role="button" tabindex="0" id="share">Share</div>
<label>Name <input type="text"></label>
<fieldset><legend>Size</legend>
  <label><input type="radio" name="size" checked> Small</label>
  <label><input type="radio" name="size"> Large</label>
</fieldset>
<div role="tablist">
  <button role="tab" tabindex="0">One</button>
  <button role="tab" tabindex="-1">Two</button>
</div>
<script>
const share = document.getElementById("share");
const done = () => { document.title = "shared"; };
share.addEventListener("click", done);
share.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") done();
});
document.getElementById("delete").addEventListener("click", () =>
  fetch("/api/notes/1", { method: "POST", body: '{"text":"changed by the walk"}' }),
);
</script>
`);

export const page = (kind: "open" | "trap" | "closed"): string =>
  ({ open: OPEN, trap: TRAP, closed: CLOSED })[kind];

const login = (button: string): string =>
  html(`
<h1>Sign in</h1>
<form id="form">
  <label>Email <input name="email"></label>
  <label>Password <input name="password" type="password"></label>
  ${button}
</form>
<script>
const form = document.getElementById("form");
async function signIn(e) {
  e?.preventDefault();
  const res = await fetch("/api/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(Object.fromEntries(new FormData(form))),
  });
  if (res.ok) document.querySelector("main").innerHTML = "<h1>Welcome back</h1>";
}
form.addEventListener("submit", signIn);
</script>
`);

export const LOGIN_PAGE = {
  open: login(`<div onclick="signIn()">Sign in</div>`),
  closed: login(`<button>Sign in</button>`),
};
