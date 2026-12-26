/**
 * Runs in every page before the page's own code, as `window.__stranger`. Text rather than
 * a function, because it is sent to the browser and the build has no browser types.
 *
 * It answers what the walk needs to know: what can be clicked, what has the focus, what a
 * control is called and whether the focus can be seen.
 */
export const PAGE_SCRIPT = String.raw`(() => {
  if (window.__stranger) return;

  // --- What the page listens to ---
  const listening = new WeakMap();
  const add = EventTarget.prototype.addEventListener;
  EventTarget.prototype.addEventListener = function (type, ...rest) {
    if (this instanceof Element) {
      const types = listening.get(this) ?? new Set();
      listening.set(this, types.add(type));
    }
    return add.call(this ?? window, type, ...rest);
  };
  const CLICKS = ["click", "mousedown", "mouseup", "pointerdown", "pointerup"];
  const PRESSES = ["keydown", "keyup", "keypress"];
  // React and Svelte listen at the top of the page and note the handler on the element.
  const noted = (el) => {
    const react = Object.keys(el).find((k) => k.startsWith("__reactProps$"));
    const props = react ? Object.keys(el[react] ?? {}) : [];
    const svelte = Object.keys(el).filter((k) => k.startsWith("__"));
    return new Set([
      ...props.filter((k) => /^on[A-Z]/.test(k)).map((k) => k.slice(2).toLowerCase()),
      ...svelte.map((k) => k.slice(2)),
    ]);
  };
  const handles = (el, types) => {
    const known = noted(el);
    return types.some(
      (t) => listening.get(el)?.has(t) || known.has(t) || el.hasAttribute("on" + t),
    );
  };

  // --- What is on the page ---
  const NATIVE =
    "a[href],button,input:not([type=hidden]),select,textarea,summary,[contenteditable=''],[contenteditable=true]";
  const ROLE =
    "[role=button],[role=link],[role=checkbox],[role=switch],[role=radio],[role=tab],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=option],[role=slider],[role=spinbutton],[role=combobox],[role=textbox],[role=searchbox]";
  const FOCUSABLE = NATIVE + "," + ROLE + ",[tabindex]";
  // One Tab stop for the group; the arrow keys do the rest.
  const GROUP =
    "[role=tablist],[role=menu],[role=menubar],[role=radiogroup],[role=listbox],[role=toolbar],[role=grid],[role=tree]";

  const all = (root = document) =>
    [...root.querySelectorAll("*")].flatMap((el) =>
      el.shadowRoot ? [el, ...all(el.shadowRoot)] : [el],
    );
  const visible = (el) => {
    const box = el.getBoundingClientRect();
    return (
      box.width > 0 && box.height > 0 &&
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    );
  };
  const openDialog = () => document.querySelector("dialog:modal,[aria-modal=true]");
  const usable = (el) => {
    const dialog = openDialog();
    return (
      visible(el) && !el.matches(":disabled,[aria-disabled=true]") &&
      !el.closest("[inert]") && (!dialog || !visible(dialog) || dialog.contains(el))
    );
  };

  const text = (s) => (s ?? "").replace(/\s+/g, " ").trim();
  const nameOf = (el) => {
    const ids = (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean);
    const root = el.getRootNode();
    const field = el.matches("input,select,textarea");
    const isButton = el.matches("input[type=submit],input[type=reset],input[type=button]");
    const inside = [...el.querySelectorAll("img[alt],[aria-label],svg title")];
    return (
      text(ids.map((id) => root.getElementById?.(id)?.textContent).join(" ")) ||
      text(el.getAttribute("aria-label")) ||
      text([...(el.labels ?? [])].map((l) => l.textContent).join(" ")) ||
      (isButton ? text(el.value) || (el.type === "button" ? "" : el.type) : "") ||
      (el.matches("input[type=image]") ? text(el.alt) : "") ||
      (field ? "" : text(el.innerText ?? el.textContent)) ||
      (field ? "" : text(inside.map((i) => i.getAttribute("alt") ?? i.getAttribute("aria-label") ?? i.textContent).join(" "))) ||
      text(el.getAttribute("title")) ||
      text(el.getAttribute("placeholder"))
    );
  };
  const describe = (el) => {
    const tag = el.tagName.toLowerCase();
    const name = nameOf(el).slice(0, 40);
    const mark = el.id ? "#" + el.id : el.name ? "[" + el.name + "]" : "";
    return name ? '"' + name + '" (' + tag + ")" : "an unnamed " + tag + mark;
  };

  // A box that only passes clicks on (a page wrapper, a card around a link) is not a control.
  const isClickableBox = (el) =>
    !el.matches("html,body,label,option,iframe," + NATIVE + "," + ROLE) &&
    handles(el, CLICKS) &&
    (getComputedStyle(el).cursor === "pointer" || text(el.textContent).length <= 80) &&
    (text(el.innerText) !== "" || !!el.querySelector("img,svg") || el.hasAttribute("aria-label")) &&
    !el.querySelector(FOCUSABLE) &&
    !el.parentElement?.closest(NATIVE + "," + ROLE + ",label");

  const known = [];
  const idOf = (el) => {
    const at = known.indexOf(el);
    return at >= 0 ? at : known.push(el) - 1;
  };
  const kindOf = (el) =>
    el.matches("button,a[href],summary,input[type=submit],input[type=button],input[type=reset],input[type=checkbox]")
      ? "native"
      : el.matches(NATIVE) ? "field" : "custom";
  const groupOf = (el) => {
    const group = el.closest(GROUP);
    if (group) return "g" + idOf(group);
    return el.type === "radio" && el.name ? "r" + el.name : "";
  };
  const about = (el) => ({
    id: idOf(el),
    label: describe(el),
    kind: kindOf(el),
    group: groupOf(el),
    named: nameOf(el) !== "",
    canFocus: el.tabIndex >= 0,
  });
  const controls = () =>
    all()
      .filter((el) => (el.matches(NATIVE + "," + ROLE) || isClickableBox(el)) && usable(el))
      .map(about);

  // --- The focus ---
  const focused = () => {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el === document.body || el === document.documentElement ? null : el;
  };
  const LOOKS = [
    "outlineStyle", "outlineWidth", "outlineColor", "boxShadow", "backgroundColor",
    "backgroundImage", "color", "borderColor", "borderWidth", "textDecorationLine",
    "transform", "opacity",
  ];
  const styleOf = (el, pseudo) => {
    const s = getComputedStyle(el, pseudo);
    return LOOKS.map((k) => s[k]).join("|");
  };
  const lookOf = (el) =>
    [
      styleOf(el), styleOf(el, "::before"), styleOf(el, "::after"),
      el.parentElement ? styleOf(el.parentElement) : "",
      el.nextElementSibling ? styleOf(el.nextElementSibling) : "",
    ].join("\n");
  const unfocused = new WeakMap();
  const rememberLooks = () => {
    for (const el of all())
      if (el !== focused() && el.matches(FOCUSABLE)) unfocused.set(el, lookOf(el));
  };
  const focus = () => {
    const el = focused();
    if (!el) return null;
    const before = unfocused.get(el);
    return {
      ...about(el),
      frame: el.tagName === "IFRAME",
      looksDifferent: before !== undefined && before !== lookOf(el),
    };
  };
  const boxOf = (id) => {
    let el = known[id];
    let box = el.getBoundingClientRect();
    if (box.width < 5 || box.height < 5 || !visible(el)) {
      el = el.closest("label") ?? el.parentElement ?? el;
      box = el.getBoundingClientRect();
    }
    const room = 8;
    return {
      x: Math.max(0, box.x + scrollX - room),
      y: Math.max(0, box.y + scrollY - room),
      width: Math.min(box.width, 1200) + 2 * room,
      height: Math.min(box.height, 1200) + 2 * room,
    };
  };
  const focusOn = (id) => {
    known[id].focus({ focusVisible: true });
    return focused() === known[id];
  };

  // --- Pressing Enter and Space ---
  let clicked = 0;
  let holdClicks = false;
  let changes = 0;
  add.call(window, "click", (e) => {
    clicked += 1;
    if (!holdClicks) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  new MutationObserver((list) => (changes += list.length)).observe(document, {
    subtree: true, childList: true, attributes: true, characterData: true,
  });

  window.__stranger = {
    controls,
    focus,
    focusOn,
    boxOf,
    rememberLooks,
    blur: () => focused()?.blur(),
    isThere: (id) => !!known[id]?.isConnected && usable(known[id]),
    holdClicks: (on) => { holdClicks = on; },
    signs: () => ({ clicked, changes, at: location.href, focus: idOf(focused() ?? document.body) }),
    hearsKeys: (id) => handles(known[id], PRESSES),
    focusNamed: (name) => {
      const wanted = name.toLowerCase();
      const els = all().filter((el) => el.matches(NATIVE + "," + ROLE) && visible(el));
      const names = els.map((el) => nameOf(el).toLowerCase());
      const at = names.indexOf(wanted) >= 0
        ? names.indexOf(wanted)
        : names.findIndex((n) => n.includes(wanted));
      els[at]?.focus();
      return at >= 0;
    },
    focusedName: () => { const el = focused(); return el ? nameOf(el) : null; },
  };
})();`;
