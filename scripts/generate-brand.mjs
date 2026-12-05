import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = fileURLToPath(new URL('../', import.meta.url));
const brand = 'assets/brand';
const android = 'android/app/src/main/res';
const svgNamespace = 'http://www.w3.org/2000/svg';
const androidNamespace = 'http://schemas.android.com/apk/res/android';
const masterPath = `${brand}/dentglide-icon.svg`;
const concepts = [
  { source: `${brand}/exploration/glide-curve.svg`, name: 'Glide Curve', description: 'An open line with a shallow crown.' },
  { source: masterPath, name: 'Abstract D', description: 'A single silhouette with a curved counter.' },
  { source: `${brand}/exploration/dental-path.svg`, name: 'Dental Path', description: 'Two forms divided by a rising path.' },
];

async function write(relativePath, content) {
  const destination = join(root, relativePath);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, content);
}

const master = await readFile(join(root, masterPath), 'utf8');
const background = master.match(/<rect[^>]+fill="([^"]+)"/)[1];
const pathElement = source => source.match(/<path\b[^>]+\/>/)[0];
const mark = pathElement(master);
const artwork = await Promise.all(concepts.map(async concept => {
  const selected = concept.source === masterPath;
  const path = selected ? mark : pathElement(await readFile(join(root, concept.source), 'utf8'));
  return { ...concept, selected, path };
}));

function tile(path, radius = 0, fill = background) {
  return `<svg xmlns="${svgNamespace}" viewBox="18 18 72 72" width="72" height="72">
  <rect x="18" y="18" width="72" height="72" rx="${radius}" fill="${fill}"/>
  ${path}
</svg>`;
}

const executablePath = process.env.CHROME_PATH;
const browser = await chromium.launch({ executablePath });
try {
  const page = await browser.newPage({ viewport: { width: 948, height: 650 }, deviceScaleFactor: 1 });
  const scales = [48, 32, 24];
  function thumbnails(path, tone, radius) {
    return `<div class="thumbnails ${tone}">
      <div class="icons">${scales.map(size => `<div style="width:${size}px;height:${size}px">${tile(path, radius)}</div>`).join('')}</div>
      <small>${tone === 'light' ? 'Light · round' : 'Dark · rounded square'}</small>
    </div>`;
  }

  await page.setContent(`<!doctype html><html lang="en"><meta charset="UTF-8"><style>
    *{box-sizing:border-box}body{margin:0;background:#EDF1F3;color:#132E39;font:14px Arial,sans-serif}
    main{padding:30px 36px 24px}header{border-bottom:1px solid #C6D3D9;padding-bottom:19px}
    h1{font-size:32px;letter-spacing:-.8px;margin:0 0 5px}p{margin:0;color:#405864;line-height:1.45}
    .grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-top:20px}
    article{background:#FFF;border:1px solid #CFDCE0;border-radius:14px;padding:16px;min-width:0}
    article.selected{border:2px solid #2A676C;padding:15px}
    h2{margin:0 0 5px;font-size:18px;letter-spacing:-.25px}
    .concept{margin-bottom:6px;font-size:11px;font-weight:bold;letter-spacing:1px;color:#43666F;text-transform:uppercase}
    article p{min-height:40px}.hero{height:150px;display:grid;place-items:center}
    .hero svg{width:116px;height:116px}
    .thumbnails{margin-top:8px;padding:8px 12px;border-radius:9px}
    .light{background:#EBF1F3}.dark{background:#1A222C;color:#E5EDEF}
    .icons{display:flex;align-items:center;gap:17px}.icons svg{display:block;width:100%;height:100%}
    small{display:block;margin-top:4px;letter-spacing:.1px}
    .foot{margin-top:17px;display:flex;justify-content:space-between;align-items:center;min-height:48px}
    .themed{display:flex;align-items:center;gap:9px;color:#405864}.themed svg{width:32px;height:32px}
  </style><main>
    <header><h1>Dentglide icon studies</h1><p>Three original marks at Android launcher sizes</p></header>
    <div class="grid">${artwork.map((concept, index) => `<article class="${concept.selected ? 'selected' : ''}">
      <div class="concept">Concept ${'ABC'[index]}${concept.selected ? ' · Selected' : ''}</div>
      <h2>${concept.name}</h2><p>${concept.description}</p>
      <div class="hero">${tile(concept.path, 16)}</div>
      ${thumbnails(concept.path, 'light', 36)}${thumbnails(concept.path, 'dark', 16)}
    </article>`).join('')}</div>
    <div class="foot"><p>Thumbnails shown at 48, 32 and 24 px.</p>
    <div class="themed"><span>Themed icon examples</span>
      ${tile(mark.replace(/fill="[^"]+"/, `fill="${background}"`), 36, '#CFEDE6')}
      ${tile(mark.replace(/fill="[^"]+"/, 'fill="#B3E2DB"'), 36, '#1C363D')}</div></div>
  </main></html>`);
  const pathData = mark.match(/\bd="([^"]+)"/)[1].replace(/\s+/g, ' ');
  const foreground = mark.match(/\bfill="([^"]+)"/)[1];
  const vector = (size, fill, scale = 1) => {
    const path = `<path android:fillColor="${fill}" android:fillType="evenOdd" android:pathData="${pathData}" />`;
    const drawable = scale === 1 ? path : `<group android:pivotX="54" android:pivotY="54" android:scaleX="${scale}" android:scaleY="${scale}">
      ${path}
  </group>`;
    return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="${androidNamespace}"
  android:width="${size}dp" android:height="${size}dp" android:viewportWidth="108" android:viewportHeight="108">
  ${drawable}
</vector>
`;
  };
  const adaptiveIcon = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="${androidNamespace}">
  <background android:drawable="@color/dentglide_icon_background" />
  <foreground android:drawable="@drawable/dentglide_icon_foreground" />
  <monochrome android:drawable="@drawable/dentglide_icon_monochrome" />
</adaptive-icon>
`;
  const launcherShapes = [['ic_launcher', 16], ['ic_launcher_round', 36]];
  const launcherSizes = [['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]];
  const rasterAssets = [
    [`${brand}/dentglide-play-store.png`, 512, tile(mark)],
    ...launcherSizes.flatMap(([density, size]) => launcherShapes.map(([name, radius]) => [
      `${android}/mipmap-${density}/${name}.png`, size, tile(mark, radius),
    ])),
  ];
  const rendered = await page.evaluate(async ({ rasterAssets, mark, svgNamespace }) => {
    async function draw(svg, size) {
      const image = new Image();
      image.src = 'data:image/svg+xml,' + encodeURIComponent(svg);
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0, size, size);
      return { canvas, context };
    }
    const { context } = await draw(`<svg xmlns="${svgNamespace}" viewBox="0 0 108 108" width="108" height="108">${mark}</svg>`, 432);
    const pixels = context.getImageData(0, 0, 432, 432).data;
    for (let y = 0; y < 432; y++) {
      for (let x = 0; x < 432; x++) {
        if (pixels[(y * 432 + x) * 4 + 3] && Math.hypot((x + .5) / 4 - 54, (y + .5) / 4 - 54) > 33) {
          throw new Error('The mark extends outside the centered 66 dp launcher safe zone.');
        }
      }
    }
    return Promise.all(rasterAssets.map(async ([path, size, svg]) => {
      const { canvas } = await draw(svg, size);
      return [path, canvas.toDataURL('image/png').split(',')[1]];
    }));
  }, { rasterAssets, mark, svgNamespace });
  const contactSheet = await page.locator('main').screenshot({ animations: 'disabled' });
  await Promise.all([
    write(`${brand}/exploration/contact-sheet.png`, contactSheet),
    ...rendered.map(([path, base64]) => write(path, Buffer.from(base64, 'base64'))),
    ...launcherShapes.map(([name]) => write(`${android}/mipmap-anydpi-v26/${name}.xml`, adaptiveIcon)),
    write(`${android}/values/dentglide_icon.xml`, `<?xml version="1.0" encoding="utf-8"?>
<resources>
  <color name="dentglide_icon_background">${background}</color>
</resources>
`),
    write(`${android}/drawable/dentglide_icon_foreground.xml`, vector(108, foreground)),
    write(`${android}/drawable/dentglide_icon_monochrome.xml`, vector(108, '#FFFFFF')),
    write(`${android}/drawable/dentglide_splash.xml`, vector(288, background)),
    write(`${android}/drawable/dentglide_notification.xml`, vector(24, '#FFFFFF', 1.45)),
    write('public/dentglide-icon.svg', tile(mark, 16) + '\n'),
  ]);
} finally {
  await browser.close();
}
