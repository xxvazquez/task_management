/** Creates an element. Text is always added as text, never as HTML. */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'style') for (const [k, v] of Object.entries(value)) el.style.setProperty(k, v);
    else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

/** "Morning & Night Routines" -> light first word, bold rest, as on the paper sheets. */
export function heading(name) {
  const [first, ...rest] = name.split(' ');
  return rest.length ? [h('span', { class: 'light' }, `${first} `), rest.join(' ')] : [name];
}

const SVG = 'http://www.w3.org/2000/svg';
/** An icon in both styles; the style sheet shows pixels on the screen and lines on the printed sheets. */
export const icon = (name) => h('span', { class: 'icon' }, name && ['', 'px-'].map((style) => {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', style ? 'pixels' : 'lines');
  svg.setAttribute('aria-hidden', 'true');
  svg.append(document.createElementNS(SVG, 'use'));
  svg.firstChild.setAttribute('href', `icons.svg#${style}${name}`);
  return svg;
}));
