// Custom board colors: the reward for solving every hand-made puzzle (skin:thermo_colors,
// supabase/unlocks.sql). A player who holds it can swap red and blue for any two colors.
// The page then calls them "hot" and "cold" and draws those words in the chosen colors.
// Everything red/blue on the page reads CSS variables (site.css :root), so applying
// colors means setting those variables on <body>. The solver's own text still says red/blue;
// words are swapped only on display.
// On the holiday (HOLIDAY_KEY) the same machinery turns the page red and green for everyone.

import { dayKey } from '../core/daily';

export const COLORS_KEY = 'thermo_colors';
export const COLORS_UNLOCK = 'skin:thermo_colors';
export const DEFAULT_COLORS: Colors = { a: '#e0463b', b: '#2f6fdc' };

/** Christmas 2026 (an EST day key): the page is red and green that day, then goes back by itself. */
export const HOLIDAY_KEY = 20261225;
/** The green is lighter than the red, which helps colorblind players tell them apart. */
export const HOLIDAY_COLORS: Colors = { a: '#e0463b', b: '#3dbb6c' };
export const isHoliday = (key = dayKey()) => key === HOLIDAY_KEY;

/** a takes red's place, b takes blue's. */
export interface Colors {
  a: string;
  b: string;
}

type RGB = [number, number, number];
const BG: RGB = [0x0f, 0x0f, 0x0f];
const INK: RGB = [0xe5, 0xe0, 0xd8]; // black clues on the dark page
const ANY: RGB = [0x9a, 0xa0, 0xaa]; // the "Either" gray

const HEX = /^#[0-9a-f]{6}$/i;
export const isHex = (s: unknown): s is string => typeof s === 'string' && HEX.test(s);

const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const hex = (c: RGB) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as RGB;

/**
 * The three shades the page uses for one color: the fill itself, a lighter one for text
 * on the dark page, and a dim tint for marked-but-unfilled thermometers. The mixes match
 * how the default red and blue relate to their hand-picked text and tint shades.
 */
export function derive(color: string) {
  const c = rgb(color);
  return { base: hex(c), text: hex(mix(c, [255, 255, 255], 0.25)), tint: hex(mix(BG, c, 0.38)) };
}

/** "Redmean" color distance: cheap, and close enough to how far apart colors look. */
function distance(x: RGB, y: RGB): number {
  const r = (x[0] + y[0]) / 2;
  const [dr, dg, db] = [x[0] - y[0], x[1] - y[1], x[2] - y[2]];
  return Math.sqrt((2 + r / 256) * dr * dr + 4 * dg * dg + (2 + (255 - r) / 256) * db * db);
}
const SIMILAR = 110;

export const tooSimilar = (a: string, b: string) => distance(rgb(a), rgb(b)) < SIMILAR;

function luminance(c: RGB): number {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** Too dark to see on the page's near-black background. */
export const tooDark = (color: string) => (luminance(rgb(color)) + 0.05) / (luminance(BG) + 0.05) < 2.5;

/** What's wrong with a pair, or null if it's fine. */
export function problem(c: Colors): string | null {
  if (!isHex(c.a) || !isHex(c.b)) return 'Pick two colors.';
  if (tooSimilar(c.a, c.b)) return 'Those two are too alike to tell apart.';
  if (tooDark(c.a) || tooDark(c.b)) return "That's too dark to see on the board.";
  for (const x of [c.a, c.b]) {
    if (distance(rgb(x), INK) < SIMILAR) return 'Too close to the black-clue color.';
    if (distance(rgb(x), ANY) < SIMILAR) return 'Too close to the gray "Either" fill.';
  }
  return null;
}

// ---- words ---------------------------------------------------------------------------

export type Piece = string | { cls: 't-red' | 't-blue'; text: string };

const WORDS = /\b(red|blue)\b/gi;

/** What the page calls the two colors. */
export interface Names {
  red: string;
  blue: string;
}
export const CUSTOM_NAMES: Names = { red: 'hot', blue: 'cold' };
export const HOLIDAY_NAMES: Names = { red: 'red', blue: 'green' };

/** Same words, renamed (red → hot, blue → cold), keeping a leading capital. */
function rename(word: string, names: Names): { cls: 't-red' | 't-blue'; text: string } {
  const red = word.toLowerCase() === 'red';
  const text = red ? names.red : names.blue;
  return { cls: red ? 't-red' : 't-blue', text: word[0] === word[0].toUpperCase() ? text[0].toUpperCase() + text.slice(1) : text };
}

/** Splits text into plain runs and renamed color words. */
export function swapWords(text: string, names = CUSTOM_NAMES): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  for (const m of text.matchAll(WORDS)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    out.push(rename(m[0], names));
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** The plain-text version, for tooltips. */
export const swapPlain = (text: string, names = CUSTOM_NAMES) => swapWords(text, names).map((p) => (typeof p === 'string' ? p : p.text)).join('');

// ---- page ----------------------------------------------------------------------------

let active = false;
/** Is the custom palette on right now (reward owned and colors saved)? */
export const colorsActive = () => active;
/** The color names in use, or null for plain red and blue. */
let shown: Names | null = null;

/** Puts text into el, with the color words renamed and colored when custom or holiday colors are on. */
export function setColorText(el: HTMLElement, text: string) {
  el.textContent = '';
  if (!shown) {
    el.textContent = text;
    return;
  }
  for (const p of swapWords(text, shown)) {
    if (typeof p === 'string') el.append(p);
    else el.append(Object.assign(document.createElement('span'), { className: p.cls, textContent: p.text }));
  }
}

/** Page text that names red and blue. Its original markup is kept so it can be put back. */
const RELABEL = ['.sub', '.rules', '.tool[data-tool="red"]', '.tool[data-tool="blue"]', '.tool[data-tool="xr"]', '.tool[data-tool="xb"]'];
const originals = new Map<Element, { html: string; title: string | null }>();

function relabel(names: Names | null) {
  for (const sel of RELABEL) {
    document.querySelectorAll<HTMLElement>(sel).forEach((el) => {
      if (!originals.has(el)) originals.set(el, { html: el.innerHTML, title: el.getAttribute('title') });
      const o = originals.get(el)!;
      el.innerHTML = o.html;
      if (o.title !== null) el.title = names ? swapPlain(o.title, names) : o.title;
      if (names) swapTextNodes(el, names);
    });
  }
}

function swapTextNodes(root: HTMLElement, names: Names) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) {
    const pieces = swapWords(node.data, names);
    if (pieces.every((p) => typeof p === 'string')) continue;
    // A word already inside a .t-red / .t-blue tag just needs its text changed.
    const parent = node.parentElement;
    const tagged = parent && parent !== root && (parent.classList.contains('t-red') || parent.classList.contains('t-blue'));
    const frag = document.createDocumentFragment();
    for (const p of pieces) {
      if (typeof p === 'string') frag.append(p);
      else if (tagged) frag.append(p.text);
      else frag.append(Object.assign(document.createElement('span'), { className: p.cls, textContent: p.text }));
    }
    node.replaceWith(frag);
  }
}

// --accent is the page's thermometer red (tabs, buttons, the current level), so it follows hot.
const VARS = ['--red', '--blue', '--red-text', '--blue-text', '--red-tint', '--blue-tint', '--accent', '--accent-light'];

/** Applies a player's palette, or (null) goes back to red and blue: red and green on the holiday. */
export function applyColors(c: Colors | null) {
  const body = document.body.style;
  const palette = c ?? (isHoliday() ? HOLIDAY_COLORS : null);
  const names = c ? CUSTOM_NAMES : palette ? HOLIDAY_NAMES : null;
  if (!palette) {
    for (const v of VARS) body.removeProperty(v);
  } else {
    const [a, b] = [derive(palette.a), derive(palette.b)];
    body.setProperty('--red', a.base);
    body.setProperty('--blue', b.base);
    body.setProperty('--red-text', a.text);
    body.setProperty('--blue-text', b.text);
    body.setProperty('--red-tint', a.tint);
    body.setProperty('--blue-tint', b.tint);
    body.setProperty('--accent', a.base);
    body.setProperty('--accent-light', a.text);
  }
  active = !!c;
  if (shown !== names) {
    shown = names;
    relabel(names);
  }
  document.dispatchEvent(new CustomEvent('thermo:colors'));
}

export function savedColors(): Colors | null {
  try {
    const c = JSON.parse(localStorage.getItem(COLORS_KEY) ?? 'null') as Partial<Colors> | null;
    return c && isHex(c.a) && isHex(c.b) && !problem(c as Colors) ? { a: c.a, b: c.b } : null;
  } catch {
    return null;
  }
}

function storeColors(c: Colors | null) {
  try {
    if (c) localStorage.setItem(COLORS_KEY, JSON.stringify(c));
    else localStorage.removeItem(COLORS_KEY);
  } catch {
    /* private mode */
  }
}

let owned = false;
/** Does this account hold the reward? Read from shared/unlocks.js. */
export const ownsColors = () => owned;

async function refreshOwned(button: HTMLElement) {
  try {
    owned = !!(await window.Unlocks?.has(COLORS_UNLOCK));
  } catch {
    owned = false;
  }
  button.hidden = !owned;
  // The Colors button takes the beta tag's place.
  const beta = document.querySelector<HTMLElement>('.beta');
  if (beta) beta.hidden = owned;
  applyColors(owned ? savedColors() : null);
}

/** Wires up the 🎨 Colors button and applies saved colors once the reward checks out. */
export function initColors(button: HTMLElement) {
  button.addEventListener('click', () => openPicker());
  document.addEventListener('unlocks:changed', () => refreshOwned(button));
  applyColors(null); // holiday colors right away, before the reward check answers
  refreshOwned(button);
}

// ---- picker --------------------------------------------------------------------------

/** HSV (h 0-360, s and v 0-1) to #rrggbb. */
export function hsvToHex(h: number, sat: number, v: number): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * sat * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return hex([f(5) * 255, f(3) * 255, f(1) * 255]);
}

/** #rrggbb to HSV. */
export function hexToHsv(color: string): { h: number; s: number; v: number } {
  const [r, g, b] = rgb(color).map((x) => x / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text = '') =>
  Object.assign(document.createElement(tag), { className: cls, textContent: text });

/**
 * The color editor: a saturation/brightness square, a hue slider and a hex box. It's always
 * open inside the dialog (the browser's own picker floats over the page and can't be given
 * a button). edit() points it at a color; onChange fires as the player moves it.
 */
function colorEditor(onChange: (hex: string) => void) {
  let h = 0;
  let sat = 0;
  let v = 0;
  const wrap = el('div', 'cp');
  const sv = el('div', 'cp-sv');
  const knob = el('div', 'cp-knob');
  sv.append(knob);
  const hue = Object.assign(document.createElement('input'), { type: 'range', min: '0', max: '359', className: 'cp-hue' });
  hue.setAttribute('aria-label', 'Hue');
  const hexIn = Object.assign(document.createElement('input'), { type: 'text', className: 'cp-hex', maxLength: 7, spellcheck: false });
  hexIn.setAttribute('aria-label', 'Hex color');
  wrap.append(sv, hue, hexIn);

  /** Redraws the controls; notify = the player moved them (not just a switch of color). */
  const draw = (notify: boolean, fromHex = false) => {
    const color = hsvToHex(h, sat, v);
    sv.style.backgroundColor = `hsl(${h}, 100%, 50%)`;
    knob.style.left = `${sat * 100}%`;
    knob.style.top = `${(1 - v) * 100}%`;
    knob.style.backgroundColor = color;
    hue.value = String(Math.round(h));
    if (!fromHex) hexIn.value = color;
    if (notify) onChange(color);
  };

  const pick = (e: PointerEvent) => {
    const r = sv.getBoundingClientRect();
    sat = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    v = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height));
    draw(true);
  };
  sv.addEventListener('pointerdown', (e) => {
    sv.setPointerCapture(e.pointerId);
    pick(e);
  });
  sv.addEventListener('pointermove', (e) => {
    if (sv.hasPointerCapture(e.pointerId)) pick(e);
  });
  hue.addEventListener('input', () => {
    h = Number(hue.value);
    draw(true);
  });
  hexIn.addEventListener('input', () => {
    const t = hexIn.value.trim();
    const full = t.startsWith('#') ? t : '#' + t;
    if (!isHex(full)) return;
    ({ h, s: sat, v } = hexToHsv(full));
    draw(true, true);
  });

  const edit = (color: string) => {
    ({ h, s: sat, v } = hexToHsv(color));
    draw(false);
  };
  return { node: wrap, edit };
}

/**
 * The colors dialog: the hot and cold rows, with the editor open below them. Clicking a row
 * points the editor at that color and boxes the row. Save keeps the pair; Close puts back
 * what was.
 */
export function openPicker() {
  if (!owned || document.querySelector('.colors-overlay')) return;
  const before = active ? savedColors() : null;
  const draft: Colors = { ...(before ?? (isHoliday() ? HOLIDAY_COLORS : DEFAULT_COLORS)) };

  const overlay = el('div', 'colors-overlay');
  const box = el('div', 'colors-box');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Board colors');
  const warn = el('p', 'colors-warn');
  const save = el('button', 'start-btn', 'SAVE');

  let editing: 'a' | 'b' = 'a';
  const rows: Record<'a' | 'b', { r: HTMLButtonElement; paint: () => void }> = {} as never;
  const editor = colorEditor((color) => {
    draft[editing] = color;
    rows[editing].paint();
    update();
  });
  const select = (key: 'a' | 'b') => {
    editing = key;
    for (const k of ['a', 'b'] as const) {
      rows[k].r.classList.toggle('selected', k === key);
      rows[k].r.setAttribute('aria-pressed', String(k === key));
    }
    editor.edit(draft[key]);
  };

  const row = (key: 'a' | 'b', label: string, cls: string) => {
    const r = el('button', 'colors-row');
    r.type = 'button';
    r.setAttribute('aria-label', `Edit the ${label} color`);
    const swatch = el('span', 'colors-swatch');
    const paint = () => {
      swatch.style.backgroundColor = draft[key];
    };
    paint();
    r.addEventListener('click', () => select(key));
    r.append(swatch, el('span', `colors-name ${cls}`, label), el('span', `dot ${key === 'a' ? 'red' : 'blue'}`));
    rows[key] = { r, paint };
  };
  row('a', 'hot', 't-red');
  row('b', 'cold', 't-blue');

  const update = () => {
    const bad = problem(draft);
    warn.textContent = bad ?? '';
    save.disabled = !!bad;
    applyColors(draft); // live preview, even of a bad pair, so the player sees why
  };
  const close = (keep: Colors | null) => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
    applyColors(keep);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close(before);
  };

  save.addEventListener('click', () => {
    if (problem(draft)) return;
    storeColors(draft);
    close({ ...draft });
  });
  const reset = el('button', 'pill', `Reset to red & ${isHoliday() ? 'green' : 'blue'}`);
  reset.addEventListener('click', () => {
    storeColors(null);
    close(null);
  });
  const cancel = el('button', 'pill', 'Close');
  cancel.addEventListener('click', () => close(before));
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close(before);
  });
  document.addEventListener('keydown', onKey);

  const pair = el('div', 'colors-pair');
  pair.append(rows.a.r, rows.b.r);
  const actions = el('div', 'colors-actions');
  actions.append(save, reset, cancel);
  box.append(el('div', 'colors-title', 'Board colors'), pair, editor.node, warn, actions);
  overlay.append(box);
  document.body.append(overlay);
  select('a');
  update();
  rows.a.r.focus();
}
