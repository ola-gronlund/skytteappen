/* og-design 0.2.0. Byggd fil, ändra i tokens/ och src/. */
(() => {
// base.js
// Gemensamt för alla komponenter
const ICONS = {
  close: '<path d="M4 4l16 16M20 4L4 20"/>',
  check: '<path d="M4 12.5l5.5 5.5L20 7"/>',
  'chevron-down': '<path d="M5 9l7 7 7-7"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 11v6M12 6.5v1"/>',
  warning: '<path d="M12 3L22 21H2Z"/><path d="M12 10v5M12 17.5v1"/>'
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">${ICONS[name] || ''}</svg>`;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const define = (name, cls) => { if (!customElements.get(name)) customElements.define(name, cls); };
const RESET = '*{box-sizing:border-box}:host([hidden]){display:none!important}';
const FOCUS = ':focus-visible{outline:var(--sys-border-focus) solid var(--sys-color-border-focus);outline-offset:2px}';

let uid = 0;
const nextId = p => `og-${p}-${++uid}`;

// Bas för komponenter som innehåller en riktig <button> i skugg-DOM.
// aria-label, aria-pressed och aria-expanded på värden flyttas till knappen, där de hör hemma.
const ARIA = ['aria-label', 'aria-pressed', 'aria-expanded'];
class OgPressable extends HTMLElement {
  static observedAttributes = ['disabled', ...ARIA];
  constructor() {
    super();
    this.attachShadow({ mode: 'open', delegatesFocus: true }).innerHTML = this.constructor.template;
    this.button = this.shadowRoot.querySelector('button');
    // En avstängd knapp ska inte reagera på klick på innehållet heller
    this.addEventListener('click', e => { if (this.disabled) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  }
  attributeChangedCallback(name, old, value) {
    if (name === 'disabled') this.button.disabled = value !== null;
    else if (value !== null) { this.button.setAttribute(name, value); this.removeAttribute(name); }
  }
  get disabled() { return this.hasAttribute('disabled'); }
  set disabled(v) { this.toggleAttribute('disabled', !!v); }
}

// Kör fn när elementet har fått innehåll som matchar selector. Behövs när skriptet laddas innan sidan är färdigläst.
function whenChild(host, selector, fn) {
  const c = host.querySelector(selector); if (c) return fn(c);
  const o = new MutationObserver(() => { const k = host.querySelector(selector); if (k) { o.disconnect(); fn(k); } });
  o.observe(host, { childList: true, subtree: true });
}

// button.js
// <og-button rank="primary|secondary" size="md|lg|xl" disabled full>Text</og-button>
class OgButton extends OgPressable {
  static template = `<style>${RESET}${FOCUS}
    :host{display:inline-block;max-width:100%}
    :host([full]){display:block}
    button{width:100%;min-height:var(--sys-size-control-md);padding:var(--sys-space-2xs) var(--sys-space-md);border-radius:var(--sys-radius-pill);border:var(--sys-border-control) solid var(--sys-color-border-default);background:transparent;color:var(--sys-color-text-primary);font:var(--sys-text-label);cursor:pointer;touch-action:manipulation}
    :host([size=lg]) button{min-height:var(--sys-size-control-lg);padding-inline:var(--sys-space-lg);font:var(--sys-text-title)}
    :host([size=xl]) button{min-height:var(--sys-size-control-xl);padding-inline:var(--sys-space-xl);font:var(--sys-text-action-xl)}
    :host([rank=primary]) button{background:var(--sys-color-action-bg);color:var(--sys-color-text-on-action);border-color:var(--sys-color-action-border)}
    button[aria-pressed=true]{background:var(--sys-color-bg-selected);color:var(--sys-color-text-on-selected)}
    button:disabled,:host([rank=primary]) button:disabled{background:transparent;color:var(--sys-color-text-disabled);border-color:var(--sys-color-border-disabled);cursor:default}
    @media(hover:hover){button:not(:disabled):hover{text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:.2em}}
  </style><button type="button"><slot></slot></button>`;
}
define('og-button', OgButton);

// icon-button.js
// <og-icon-button icon="close" aria-label="Stäng kameran"></og-icon-button>
class OgIconButton extends OgPressable {
  static template = `<style>${RESET}${FOCUS}
    :host{display:inline-block;flex:none}
    button{display:grid;place-content:center;width:var(--sys-size-marker);height:var(--sys-size-marker);padding:0;border-radius:var(--sys-radius-pill);border:var(--sys-border-control) solid var(--sys-color-border-default);background:transparent;color:var(--sys-color-text-primary);cursor:pointer;touch-action:manipulation}
    svg{width:1.5rem;height:1.5rem;display:block}
    button:disabled{color:var(--sys-color-text-disabled);border-color:var(--sys-color-border-disabled)}
  </style><button type="button"></button>`;
  static observedAttributes = [...OgPressable.observedAttributes, 'icon'];
  attributeChangedCallback(n, o, v) { if (n === 'icon') this.button.innerHTML = icon(v); else super.attributeChangedCallback(n, o, v); }
}
define('og-icon-button', OgIconButton);

// option.js
// Ett val i en grupp: <div role="group" aria-label="Skjutlag"><og-option aria-pressed="true" aria-label="Skjutlag 1">1</og-option>…</div>
class OgOption extends OgPressable {
  static template = `<style>${RESET}${FOCUS}
    :host{display:inline-block;flex:none}
    button{min-width:var(--sys-size-marker);height:var(--sys-size-marker);padding:0 var(--sys-space-2xs);border-radius:var(--sys-radius-pill);border:var(--sys-border-control) solid var(--sys-color-border-default);background:transparent;color:var(--sys-color-text-primary);font:var(--sys-text-title);cursor:pointer;touch-action:manipulation}
    :host([size=md]) button{min-width:var(--sys-size-control-md);height:var(--sys-size-control-md)}
    button[aria-pressed=true]{background:var(--sys-color-bg-selected);color:var(--sys-color-text-on-selected)}
    @media(forced-colors:active){button[aria-pressed=true]{border-width:6px}}
  </style><button type="button"><slot></slot></button>`;
}
define('og-option', OgOption);

// marker.js
// Banans nummer: <og-lane-marker>8</og-lane-marker>
class OgLaneMarker extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' }).innerHTML = `<style>${RESET}
      :host{display:inline-grid;place-content:center;flex:none;width:var(--sys-size-marker);height:var(--sys-size-marker);border-radius:var(--sys-radius-pill);border:var(--sys-border-control) solid var(--sys-color-border-default);background:var(--sys-color-bg-selected);color:var(--sys-color-text-on-selected);font:var(--sys-text-heading);letter-spacing:var(--sys-tracking-heading)}
    </style><slot></slot>`;
  }
}
define('og-lane-marker', OgLaneMarker);

// series-ring.js
// <og-series-ring type="precision|c30" result="normal|gold|missing" value="46"></og-series-ring>
// Formen bär betydelsen: ring = precision, avskuren = C30, fylld prick = guldserie, streckad = saknas.
const SHAPE = {
  precision: ['M1 17a16 16 0 1 0 32 0a16 16 0 1 0 -32 0Z', 'M3.6 17a13.4 13.4 0 1 0 26.8 0a13.4 13.4 0 1 0 -26.8 0Z'],
  c30: ['M7.4 29.8A16 16 0 1 1 26.6 29.8Z', 'M9 27.6A13.4 13.4 0 1 1 25 27.6Z']
};
const ringSvg = ({ type = 'precision', result = 'normal', value = '' }) => {
  const [o, i] = SHAPE[type] || SHAPE.precision, v = String(value), miss = result === 'missing', gold = result === 'gold';
  return `<svg class="ring" viewBox="0 0 34 34" aria-hidden="true"><path d="${o}" fill="none" stroke="var(--sys-color-border-${miss ? 'pending' : 'default'})" stroke-width="${miss ? 1.6 : 1.3}"${miss ? ' stroke-dasharray="4 3.2"' : ''}/>${gold ? `<path d="${i}" fill="var(--sys-color-bg-selected)"/>` : ''}${miss ? '' : `<text x="17" y="${v.length > 2 ? 21.3 : 22}" text-anchor="middle" font-weight="700" font-size="${v.length > 3 ? 10.5 : v.length > 2 ? 13.2 : 15.4}" fill="var(--sys-color-text-${gold ? 'on-selected' : 'primary'})">${esc(v)}</text>`}</svg>`;
};
const ringText = ({ type = 'precision', result = 'normal', value = '' }) =>
  result === 'missing' ? 'saknas' : (type === 'c30' ? String(value).replace('/', ' av ') + ' träffar, C30' : value + ' poäng') + (result === 'gold' ? ', guldserie' : '');
class OgSeriesRing extends HTMLElement {
  static observedAttributes = ['type', 'result', 'value'];
  constructor() { super(); this.attachShadow({ mode: 'open' }); }
  connectedCallback() { this.draw(); }
  attributeChangedCallback() { if (this.isConnected) this.draw(); }
  draw() {
    const d = { type: this.getAttribute('type') || undefined, result: this.getAttribute('result') || undefined, value: this.getAttribute('value') || '' };
    this.setAttribute('role', 'img'); this.setAttribute('aria-label', ringText(d));
    this.shadowRoot.innerHTML = `<style>${RESET}:host{display:inline-block;width:var(--sys-size-ring);flex:none}svg{display:block;width:100%;font-family:var(--sys-text-family)}</style>${ringSvg(d)}`;
  }
}
define('og-series-ring', OgSeriesRing);

// shot-ring.js
// Ett skotts värde. Med attributet selectable blir det en knapp som markerar skottet på tavlan.
class OgShotRing extends OgPressable {
  static template = `<style>${RESET}${FOCUS}
    :host{display:inline-block;flex:none}
    button{min-width:var(--sys-size-shot);height:var(--sys-size-shot);padding:0 var(--sys-space-2xs);border-radius:var(--sys-radius-pill);border:var(--sys-border-control) solid var(--sys-color-border-default);background:transparent;color:var(--sys-color-text-primary);font:var(--sys-text-title);font-size:1.25rem}
    :host([unsure]) button{border-style:dashed}
    :host([selectable]) button{cursor:pointer;touch-action:manipulation}
    button[aria-pressed=true]{background:var(--sys-color-bg-selected);color:var(--sys-color-text-on-selected)}
  </style><button type="button"><slot></slot></button>`;
  connectedCallback() {
    if (this.hasAttribute('selectable')) return;
    const s = document.createElement('style'), d = document.createElement('div');
    s.textContent = this.shadowRoot.querySelector('style').textContent.replaceAll('button', 'div') + 'div{display:grid;place-content:center}';
    d.innerHTML = '<slot></slot>'; this.shadowRoot.replaceChildren(s, d);
  }
}
define('og-shot-ring', OgShotRing);

// legend-item.js
// <og-legend-item type="gold|c30">Guldserie</og-legend-item>
class OgLegendItem extends HTMLElement {
  constructor() { super(); this.attachShadow({ mode: 'open' }); }
  connectedCallback() {
    const c30 = this.getAttribute('type') === 'c30';
    this.shadowRoot.innerHTML = `<style>${RESET}:host{display:inline-flex;align-items:center;gap:var(--sys-space-xs);font:var(--sys-text-small)}svg{width:1.25rem;height:1.25rem;flex:none}</style>
      <svg viewBox="0 0 34 34" aria-hidden="true"><path d="${c30 ? 'M7.4 29.8A16 16 0 1 1 26.6 29.8Z' : 'M1.3 17a15.7 15.7 0 1 0 31.4 0a15.7 15.7 0 1 0 -31.4 0Z'}" fill="none" stroke="var(--sys-color-border-default)" stroke-width="2.5"/>${c30 ? '' : '<circle cx="17" cy="17" r="11" fill="var(--sys-color-bg-selected)"/>'}</svg><slot></slot>`;
  }
}
define('og-legend-item', OgLegendItem);

// lane-row.js
// En bana med sina serier. Hela raden är en knapp.
// layout="stacked": ringarna ligger på egen rad under namnet, upp till åtta per rad. Tar även sub (text under namnet) och golds (antal guldserier).
// el.data = { lane: 1, name: 'Anna Lind', caliber: '.22', total: 228, series: [{ nr: 1, type: 'precision', result: 'gold', value: 46 }, …] }
class OgLaneRow extends HTMLElement {
  constructor() { super(); this.attachShadow({ mode: 'open', delegatesFocus: true }); }
  set data(d) { this._d = d; this.draw(); }
  get data() { return this._d; }
  connectedCallback() { if (this._d) this.draw(); }
  draw() {
    const d = this._d, stacked = this.getAttribute('layout') === 'stacked', s = d.series || [], had = this.shadowRoot.activeElement;
    const label = [`Bana ${d.lane}`, d.name || 'inget namn', stacked ? d.sub : d.caliber, d.golds ? `${d.golds} guldserie${d.golds > 1 ? 'r' : ''}` : '', d.total == null ? 'inget resultat' : `totalt ${d.total} poäng`].filter(Boolean).join(', ') + '.' + (s.length ? ' ' + s.map(x => `Serie ${x.nr}: ${ringText(x)}`).join('. ') + '.' : '');
    this.shadowRoot.innerHTML = `<style>${RESET}${FOCUS}
      :host{display:block;container-type:inline-size;border-top:var(--sys-border-line) solid var(--sys-color-border-default)}
      button{position:relative;display:grid;grid-template:"n who who" auto "n rings total" auto / 1.75rem minmax(0,16.875rem) minmax(3.4375rem,1fr);column-gap:.375rem;row-gap:.125rem;align-items:center;width:100%;min-height:4.5rem;padding:.25rem 0 .3125rem;border:0;background:transparent;color:var(--sys-color-text-primary);font:var(--sys-text-small);text-align:left;cursor:pointer;touch-action:manipulation}
      button:focus-visible{outline-offset:-2px}
      .n{grid-area:n;align-self:end;font:var(--sys-text-heading);letter-spacing:var(--sys-tracking-heading);line-height:2.625rem}
      .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
      .who{grid-area:who;display:flex;justify-content:space-between;gap:.5rem;max-width:16.875rem}
      .name{font:var(--sys-text-small-strong);min-width:0;overflow-wrap:anywhere}
      .none{font:var(--sys-text-small)}
      .cal,.none{color:var(--sys-color-text-secondary)}
      .cal{flex:none}
      .rings{grid-area:rings;display:grid;grid-template-columns:repeat(6,minmax(0,2.625rem));justify-content:space-between;gap:.1875rem;min-height:2.625rem;align-items:center}
      .ring{display:block;width:100%;font-family:var(--sys-text-family)}
      .total{grid-area:total;font:var(--sys-text-total);letter-spacing:var(--sys-tracking-total);text-align:right}
      @media(hover:hover){button:hover .name{text-decoration:underline;text-decoration-thickness:2px}}
      @container (max-width:20rem){button{grid-template:"n who total" auto "rings rings rings" auto / 1.75rem minmax(0,1fr) auto}.rings{justify-content:start}}
      :host([layout=stacked]) button{grid-template:"n who total" auto "rings rings rings" auto / auto minmax(0,1fr) auto;column-gap:.75rem;row-gap:.5rem;padding:.75rem 0}
      :host([layout=stacked]) .n{align-self:center;display:grid;place-content:center;width:2.75rem;height:2.75rem;border-radius:50%;background:var(--sys-color-bg-selected);color:var(--sys-color-text-on-selected);font:var(--sys-text-title)}
      :host([layout=stacked]) .who{display:block;max-width:none}
      :host([layout=stacked]) .rings{grid-template-columns:repeat(8,minmax(0,2.625rem));gap:.25rem;justify-content:space-between;min-height:0}
      .sub{display:block;color:var(--sys-color-text-secondary)}
      @container (max-width:17rem){:host([layout=stacked]) .rings{grid-template-columns:repeat(5,minmax(0,1fr))}}
      @container (max-width:12rem){:host([layout=stacked]) button{grid-template:"n total" auto "who who" auto "rings rings" auto / auto 1fr}:host([layout=stacked]) .rings{grid-template-columns:repeat(3,minmax(0,1fr))}}
    </style><button type="button"><span class="sr">${esc(label)}</span><span class="n" aria-hidden="true">${esc(d.lane)}</span><span class="who" aria-hidden="true"><span class="name${d.name ? '' : ' none'}">${esc(d.name || 'Inget namn')}</span><span class="${stacked ? 'sub' : 'cal'}">${esc(stacked ? [d.sub, d.golds ? d.golds + ' guld' : ''].filter(Boolean).join(', ') : d.caliber)}</span></span>${s.length || !stacked ? `<span class="rings" aria-hidden="true">${s.map(ringSvg).join('')}</span>` : ''}<span class="total" aria-hidden="true">${esc(d.total ?? '–')}</span></button>`;
    if (had) this.shadowRoot.querySelector('button').focus();
  }
}
define('og-lane-row', OgLaneRow);

// score-summary.js
// <og-score-summary score="45" details="5 träffar, träffbild 90 mm"><og-shot-ring>10</og-shot-ring>…</og-score-summary>
class OgScoreSummary extends HTMLElement {
  static observedAttributes = ['score', 'details'];
  constructor() {
    super();
    this.attachShadow({ mode: 'open' }).innerHTML = `<style>${RESET}
      :host{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--sys-space-xs) var(--sys-space-sm)}
      .score{margin:0;font:var(--sys-text-display);letter-spacing:var(--sys-tracking-display)}
      .right{display:flex;flex-direction:column;align-items:flex-end;gap:var(--sys-space-xs);margin-left:auto;min-width:0}
      .shots{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:var(--sys-space-2xs)}
      .details{margin:0;width:0;min-width:100%;font:var(--sys-text-small);text-align:right}
    </style><p class="score"></p><div class="right"><div class="shots"><slot></slot></div><p class="details"></p></div>`;
  }
  attributeChangedCallback(n, o, v) { this.shadowRoot.querySelector('.' + n).textContent = v || ''; }
}
define('og-score-summary', OgScoreSummary);

// message.js
// <og-message type="info|success|warning|error" heading="Rubrik">Text</og-message>
// Skapa elementet när meddelandet ska visas, så läses det upp av skärmläsare.
const KIND = { info: ['info', 'status', 'Information'], success: ['check', 'status', 'Klart'], warning: ['warning', 'status', 'Varning'], error: ['warning', 'alert', 'Fel'] };
class OgMessage extends HTMLElement {
  constructor() { super(); this.attachShadow({ mode: 'open' }); }
  connectedCallback() {
    const [ic, role, word] = KIND[this.getAttribute('type')] || KIND.info, err = this.getAttribute('type') === 'error', h = this.getAttribute('heading');
    if (!this.hasAttribute('role')) this.setAttribute('role', role);
    this.shadowRoot.innerHTML = `<style>${RESET}
      :host{display:flex;gap:var(--sys-space-sm);padding:var(--sys-space-sm) var(--sys-space-md);border-radius:var(--sys-radius-field);border:var(--sys-border-control) solid var(--sys-color-border-default);background:var(--sys-color-bg-field);color:var(--sys-color-text-primary);font:var(--sys-text-small)}
      :host([type=error]){border:var(--sys-border-focus) solid var(--sys-color-border-error)}
      svg{flex:none;width:1.5rem;height:1.5rem;${err ? 'color:var(--sys-color-text-error)' : ''}}
      b{display:block;font:var(--sys-text-small-strong)}
      div{min-width:0;align-self:center}
      .word{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
    </style>${icon(ic)}<div><span class="word">${word}: </span><b></b><slot></slot></div>`;
    const b = this.shadowRoot.querySelector('b'); if (h) b.textContent = h; else b.remove();
  }
}
define('og-message', OgMessage);

// field.js
// <og-field label="Kaliber" error="Välj en kaliber"><select>…</select></og-field>
// Arbetar i vanlig DOM, så att etikett och felmeddelande kopplas till fältet på riktigt.
class OgField extends HTMLElement {
  static observedAttributes = ['label', 'error'];
  connectedCallback() { if (!this._label) whenChild(this, 'input,select', c => this.setup(c)); }
  attributeChangedCallback() { if (this._label) this.sync(); }
  setup(c) {
    if (this._label) return;
    this.control = c; c.id ||= nextId('field');
    this._label = document.createElement('label'); this._label.htmlFor = c.id; this.prepend(this._label);
    if (c.tagName === 'SELECT') { const s = document.createElement('span'); s.className = 'og-chevron'; s.innerHTML = icon('chevron-down'); this.append(s); }
    this.sync();
  }
  sync() {
    this._label.textContent = this.getAttribute('label') || '';
    const e = this.getAttribute('error'); this.querySelector('.og-error')?.remove();
    if (e) { const p = document.createElement('p'); p.className = 'og-error'; p.id = this.control.id + '-error'; p.innerHTML = icon('warning'); p.append(e); this.append(p); this.control.setAttribute('aria-invalid', 'true'); this.control.setAttribute('aria-describedby', p.id); }
    else { this.control.removeAttribute('aria-invalid'); this.control.removeAttribute('aria-describedby'); }
  }
}
define('og-field', OgField);

// checkbox.js
// <og-checkbox label="Ta bild automatiskt"><input type="checkbox"></og-checkbox>
class OgCheckbox extends HTMLElement {
  connectedCallback() {
    whenChild(this, 'input', i => {
      if (this.querySelector('label')) return;
      const l = document.createElement('label'); i.replaceWith(l); l.append(i, this.getAttribute('label') || '');
    });
  }
}
define('og-checkbox', OgCheckbox);
})();
