'use strict';

const range = document.querySelector('#comparison-range');
const comparison = document.querySelector('.comparison');
const value = document.querySelector('#comparison-value');
function updateComparison() {
  const split = Number(range.value);
  comparison.style.setProperty('--split', `${split}%`);
  value.textContent = `${split} / ${100 - split}`;
  range.setAttribute('aria-valuetext', `${split} percent source visible`);
}
range.addEventListener('input', updateComparison);
updateComparison();

const edits = {
  paper: {
    before: 'paper-world.webp', after: 'paper-night.webp', ratio: '2 / 1',
    inputAlt: 'A miniature paper mountain city and red train in warm studio light',
    outputAlt: 'The paper mountain city edited into a moonlit scene with illuminated windows',
    description: 'Reimagine the paper city at night. A reference image guides the architecture, train, and handcrafted material as the lighting changes.',
  },
  season: {
    before: 'atrium.webp', after: 'atrium-winter.webp', ratio: '2 / 1',
    inputAlt: 'A miniature green mountain city inside a transparent sphere in a museum atrium',
    outputAlt: 'The miniature city transformed into a snow-covered winter scene',
    description: 'Turn a miniature mountain city into a winter scene, using the original atrium image as visual context.',
  },
  landscape: {
    before: 'landscape-input.webp', after: 'landscape-output.webp',
    inputAlt: 'A landscape with mountains, water, and architecture',
    outputAlt: 'The landscape translated into a monochrome Chinese ink painting',
    description: 'Turn a landscape into an ink painting while retaining its scene. Move the slider to explore the transformation.',
  },
  architecture: {
    before: 'architecture-input.webp', after: 'architecture-output.webp',
    inputAlt: 'A rough black-and-white architectural floor-plan sketch',
    outputAlt: 'A photorealistic concept rendering of a modern multi-level home with greenery',
    description: 'Turn a black-and-white sketch into a photorealistic architectural concept. This is a visual interpretation, not a dimensionally verified reconstruction.',
  },
  navigation: {
    before: 'navigation-input.webp', after: 'navigation-output.webp',
    inputAlt: 'A Kyoto travel itinerary interface with destination photographs',
    outputAlt: 'The interface in night mode with a blue walking route and itinerary cards',
    description: 'Switch a travel interface to night mode and edit its walking route, while retaining the destination photographs and itinerary cards.',
  },
};
const tabs = [...document.querySelectorAll('[data-edit]')];
function selectEdit(tab, focus = false) {
  for (const item of tabs) {
    item.setAttribute('aria-selected', String(item === tab));
    item.tabIndex = item === tab ? 0 : -1;
  }
  const edit = edits[tab.dataset.edit];
  comparison.style.aspectRatio = edit.ratio || '3 / 2';
  const before = comparison.querySelector('.comparison-before');
  const after = comparison.querySelector('.comparison-base');
  before.src = `assets/${edit.before}`;
  before.alt = edit.inputAlt;
  after.src = `assets/${edit.after}`;
  after.alt = edit.outputAlt;
  document.querySelector('#edit-description').textContent = edit.description;
  document.querySelector('#edit-panel').setAttribute('aria-labelledby', tab.id);
  range.value = 50;
  updateComparison();
  if (focus) tab.focus();
}
tabs.forEach((tab, index) => {
  tab.id = `edit-tab-${tab.dataset.edit}`;
  tab.addEventListener('click', () => selectEdit(tab));
  tab.addEventListener('keydown', event => {
    let next;
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
    if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = tabs.length - 1;
    if (next === undefined) return;
    event.preventDefault();
    selectEdit(tabs[next], true);
  });
});
selectEdit(tabs[0]);

const dialog = document.querySelector('.image-dialog');
let previousFocus;
function showImage(image) {
  previousFocus = document.activeElement;
  dialog.querySelector('img').src = image.currentSrc || image.src;
  dialog.querySelector('img').alt = image.alt;
  dialog.querySelector('p').textContent = image.alt;
  dialog.showModal();
}
const zoomImages = document.querySelectorAll('.hero-image img, .creation-grid img, .chat-sequence img, .tryon-grid > figure > img, .comic-grid img, .robot-grid img, .benchmark-figure img');
for (const image of zoomImages) {
  image.tabIndex = 0;
  image.setAttribute('role', 'button');
  image.setAttribute('aria-label', `Enlarge: ${image.alt}`);
  image.addEventListener('click', () => showImage(image));
  image.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      showImage(image);
    }
  });
}
for (const button of document.querySelectorAll('[data-zoom]')) {
  button.addEventListener('click', () => showImage(button.querySelector('img')));
}
dialog.querySelector('.dialog-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', event => {
  if (event.target === dialog) dialog.close();
});
dialog.addEventListener('close', () => {
  if (previousFocus) previousFocus.focus({ preventScroll: true });
});

document.querySelector('.copy-code').addEventListener('click', async event => {
  const code = document.querySelector('.code-card code').textContent;
  const status = document.querySelector('#copy-status');
  try {
    await navigator.clipboard.writeText(code);
    status.textContent = 'Python example copied.';
    event.target.textContent = 'Copied';
    setTimeout(() => { event.target.textContent = 'Copy code'; }, 1800);
  } catch {
    const selection = window.getSelection();
    const codeRange = document.createRange();
    codeRange.selectNodeContents(document.querySelector('.code-card code'));
    selection.removeAllRanges();
    selection.addRange(codeRange);
    status.textContent = 'Code selected. Use your device’s copy command.';
  }
});

const icons = {
  github: '<path d="m8 5-6 7 6 7m8-14 6 7-6 7m-3-17-2 20"/>',
  weights: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  paper: '<path d="M6 2h8l4 4v16H6zM14 2v5h4M9 11h6M9 15h6"/>',
};
fetch('links.json').then(response => {
  if (!response.ok) throw new Error('Resource configuration unavailable');
  return response.json();
}).then(links => {
  const container = document.querySelector('#resource-links');
  for (const [key, label] of [['paper', 'Paper'], ['github', 'Code'], ['weights', 'Weights']]) {
    if (!links[key]) continue;
    let url;
    try { url = new URL(links[key]); } catch { continue; }
    if (url.protocol !== 'https:') continue;
    const link = document.createElement('a');
    link.href = url.href;
    link.innerHTML = `<svg class="resource-icon" viewBox="0 0 24 24" aria-hidden="true">${icons[key]}</svg><span>${label}</span>`;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    container.append(link);
    for (const other of document.querySelectorAll(`[data-resource="${key}"]`)) {
      other.href = url.href;
      other.hidden = false;
    }
  }
  container.hidden = !container.children.length;
}).catch(() => { /* Unavailable resource links remain hidden. */ });
