#!/usr/bin/env node
/**
 * Generate the site QR codes and point the site's share links at your real domain.
 *
 * Usage:
 *   npm run qr -- https://your-domain.org
 *   (or) node scripts/make-qr.js https://your-domain.org
 *   (or) SITE_URL=https://your-domain.org npm run qr
 *
 * Outputs (the QR opens https://your-domain.org/):
 *   public/qr-sign.svg   QR code with the web address printed underneath (used on the site)
 *   public/qr-sign.png   same, 1200 px wide (made with Chrome if it is installed; otherwise a plain QR)
 *   public/qr-plain.svg  QR code only (used on the flyer, which prints the address in large type)
 *
 * Also updates, in place:
 *   index.html  canonical, og:url, og:image, twitter:image
 *   flyer.html  the printed URL under the QR code
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const QRCode = require('qrcode');

const root = path.resolve(__dirname, '..');
const raw = process.argv[2] || process.env.SITE_URL;

if (!raw) {
  console.error('Usage: npm run qr -- https://your-domain.org');
  process.exit(1);
}

let origin;
try {
  const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  if (u.protocol !== 'https:') console.warn('Warning: the URL is not https. Vercel serves https; consider using it.');
  origin = `${u.protocol}//${u.host}`;
} catch {
  console.error(`Not a valid URL: ${raw}`);
  process.exit(1);
}

const siteUrl = `${origin}/`;
const display = origin.replace(/^https?:\/\//, '');
const outDir = path.join(root, 'public');
fs.mkdirSync(outDir, { recursive: true });

const DARK = '#141f6b';
const MARGIN = 4; // the "quiet zone" scanners need, in modules
const opts = {
  errorCorrectionLevel: 'M', // survives small smudges on printed flyers
  margin: MARGIN,
  color: { dark: DARK, light: '#ffffff' },
};

// Add the web address under the code. The text sits below the quiet zone (it may touch its last module).
function labeledSvg(plain) {
  const n = Number(plain.match(/viewBox="0 0 (\d+) \1"/)[1]);
  const body = plain.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  const size = +(n * 0.085).toFixed(2);
  const baseline = +(n - 1 + size * 0.75).toFixed(2);
  const h = +(baseline + size * 0.3 + 1.6).toFixed(2);
  const textW = n - 2 * (MARGIN - 1);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${h}" shape-rendering="crispEdges">` +
    `<rect width="${n}" height="${h}" fill="#ffffff"/>${body}` +
    `<text x="${n / 2}" y="${baseline}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" ` +
    `font-size="${size}" fill="${DARK}" textLength="${textW}" lengthAdjust="spacingAndGlyphs" shape-rendering="geometricPrecision">${display}</text></svg>\n`;
}

function findChrome() {
  const c = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ];
  return c.find((p) => p && fs.existsSync(p));
}

(async () => {
  const plain = await QRCode.toString(siteUrl, { ...opts, type: 'svg' });
  fs.writeFileSync(path.join(outDir, 'qr-plain.svg'), plain);
  const labeled = labeledSvg(plain);
  fs.writeFileSync(path.join(outDir, 'qr-sign.svg'), labeled);
  console.log(`QR code -> ${siteUrl}`);
  console.log('  wrote public/qr-sign.svg (with the web address underneath)');
  console.log('  wrote public/qr-plain.svg');

  // PNG: render the labeled SVG with headless Chrome if we can; otherwise write a plain PNG.
  const pngPath = path.join(outDir, 'qr-sign.png');
  const chrome = findChrome();
  let pngDone = false;
  if (chrome) {
    try {
      const [, w, h] = labeled.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).map(Number);
      const W = 1200, H = Math.round((1200 * h) / w);
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qr-'));
      const html = path.join(tmp, 'qr.html');
      fs.writeFileSync(html, `<!doctype html><style>html,body{margin:0;background:#fff}svg{display:block;width:${W}px;height:${H}px}</style>${labeled}`);
      execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--user-data-dir=${path.join(tmp, 'p')}`,
        `--window-size=${W},${H}`, `--screenshot=${pngPath}`, 'file:///' + html.split(path.sep).join('/')], { stdio: 'ignore', timeout: 60000 });
      pngDone = fs.existsSync(pngPath);
      fs.rmSync(tmp, { recursive: true, force: true });
    } catch { /* fall back below */ }
  }
  if (!pngDone) await QRCode.toFile(pngPath, siteUrl, { ...opts, type: 'png', width: 1200 });
  console.log(`  wrote public/qr-sign.png (${pngDone ? 'with the web address' : 'plain; Chrome not found'})`);

  // index.html: canonical + social tags
  const indexPath = path.join(root, 'index.html');
  let html = fs.readFileSync(indexPath, 'utf8');
  html = html
    .replace(/(<link rel="canonical" href=")[^"]*(")/, `$1${origin}/$2`)
    .replace(/(<meta property="og:url" content=")[^"]*(")/, `$1${origin}/$2`)
    .replace(/(<meta property="og:image" content=")[^"]*(")/, `$1${origin}/images/og-image.jpg$2`)
    .replace(/(<meta name="twitter:image" content=")[^"]*(")/, `$1${origin}/images/og-image.jpg$2`);
  fs.writeFileSync(indexPath, html);
  console.log('  updated index.html (canonical, og:url, og:image, twitter:image)');

  // flyer.html: printed URL
  const flyerPath = path.join(root, 'flyer.html');
  let flyer = fs.readFileSync(flyerPath, 'utf8');
  // Allow line breaks only at the dots so long addresses wrap cleanly on the flyer.
  const flyerDisplay = display.replace(/\./g, '<wbr>.');
  flyer = flyer.replace(/(<span data-site-url>)[\s\S]*?(<\/span>)/g, `$1${flyerDisplay}$2`);
  fs.writeFileSync(flyerPath, flyer);
  console.log(`  updated flyer.html (printed URL: ${display})`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
