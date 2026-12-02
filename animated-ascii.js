/*
 * Animated ASCII Portrait
 * ---------------------
 * Turns a photo into ASCII characters on a <canvas> and brings it to life in a
 * cinematic full-window scene: a camera pull-back reveal, breathing, swaying hair,
 * blinking eyes that follow your cursor, a drifting ASCII backdrop with a beam
 * of light, film grain, a soft spotlight under the cursor, and click ripples.
 *
 * Plain JavaScript, no libraries, no build step. MIT licensed.
 */
(() => {
  "use strict";

  // ---------- Settings you can tweak ----------
  // Light → dense. Plain keyboard characters, sorted by how much "ink" they use.
  const RAMP = "  .:-~=+*?!7%8@0";   // a space means "leave this spot black"
  const BG_RAMP = " .,:;~-";           // characters for the drifting backdrop
  const SCRAMBLE = "!<>-_\\/[]{}=+*^?#%@$&01";
  const FONT = "'Courier New', ui-monospace, Menlo, monospace";
  const CHAR_ASPECT = 0.6;             // monospace glyph width ÷ height
  const CHAR_SIZE = 6.6;               // character height in px: smaller = sharper portrait detail
  const REVEAL_SECONDS = 3.4;
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const canvas = document.getElementById("portrait");
  const ctx = canvas.getContext("2d");

  let settings = window.PORTRAIT_SETTINGS || {};
  let theme = localStorage.getItem("ascii-theme") || "dark"; // "dark" | "paper"
  let image = null;
  let cells = [];        // every visible character of the portrait
  let grid = [];         // grid[row][col] -> cell or null
  let eyes = [];
  let cols = 0, rows = 0, cellW = 0, cellH = 0, offsetX = 0, offsetY = 0;
  let stage = { x: 0, y: 0, w: 0, h: 0 };   // the scene area (the whole window)
  let bg = { cols: 0, rows: 0, w: 0, h: 0, skip: null };
  let mouseRadius = 180;
  let grain = null;
  let startTime = performance.now();
  let debug = false;
  const SHAYARI_LINES = [
    "Teri muskurahat mein hi meri saari duniya basti hai...",
    "Har lamha khoobsurat lagta hai, jab tera khayal saath hota hai...",
    "Chaand bhi sharma jaaye, jab tu ek baar muskura de...",
    "Lafzon mein kya bayaan karun, tu har dua ka sabse haseen hissa hai...",
    "Teri aankhon ki chamak se roshan hai meri har subah...",
    "Waqt tham sa jaata hai, jab teri tasveer saamne hoti hai...",
    "Dil ki har dhadkan mein bas tera hi naam likha hai...",
    "Khushiyon ki har wajah bas tujhse hi judi hai...",
  ];
  const shayariEl = document.getElementById("shayari-line");
  function updateShayari(idx) {
    if (!shayariEl) return;
    shayariEl.classList.remove("is-visible");
    setTimeout(() => {
      shayariEl.textContent = `"${SHAYARI_LINES[idx % SHAYARI_LINES.length]}"`;
      shayariEl.hidden = false;
      shayariEl.classList.add("is-visible");
    }, 260);
  }

  const ANIM_MODES = [
    "Living Glow",
    "Heartbeat Close-Up",
    "Starfall 3D",
    "Aurora Pan",
    "Radiant Showcase",
    "Celebration Finale",
    "Galaxy Orbit",
    "Neon Prism",
  ];
  let animMode = 0;
  let lastAutoModeIndex = -1;
  let manualModeOffset = 0;
  const poseState = { zoom: 1, panX: 0, panY: 0, tiltX: 0, tiltY: 0, clarity: 0.26 };

  // Mouse: raw position, a smoothed position that glides after it, and a 0..1
  // "presence" that fades in and out so the effect never pops.
  const mouse = { x: 0, y: 0, sx: 0, sy: 0, active: false, presence: 0 };
  const gaze = { x: 0, y: 0 };
  const ripples = [];
  const dust = Array.from({ length: 90 }, () => ({
    x: Math.random(), y: Math.random(), s: 0.2 + Math.random() * 0.8, p: Math.random() * 6.28,
  }));

  // ---------- Helpers ----------
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const easeOut = (x) => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
  const hash = (a, b, c = 0) => {
    const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };

  // Is point (x, y) inside the polygon [[x, y], ...]?
  const pointInPoly = (x, y, poly) => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };

  // ---------- Layout: the portrait framed inside #portrait-frame ----------
  function build() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const W = Math.max(1, Math.round(rect.width || window.innerWidth));
    const H = Math.max(1, Math.round(rect.height || window.innerHeight));
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    stage = { x: 0, y: 0, w: W, h: H };
    if (!image) return;

    // Portrait fills the frame height and runs off the bottom edge, like a film close-up.
    const imgAspect = image.width / image.height;
    const portraitH = W >= H ? stage.h * (imgAspect > 1 ? 1.0 : 1.08) : Math.min(stage.h * 0.92, (stage.w * 0.96) / imgAspect);
    rows = clamp(Math.round(portraitH / CHAR_SIZE), 56, 185);   // crisp, detailed characters
    cols = Math.round((rows * imgAspect) / CHAR_ASPECT);
    cellH = portraitH / rows; cellW = cellH * CHAR_ASPECT;
    offsetX = stage.x + (stage.w - cols * cellW) / 2;
    offsetY = W >= H ? stage.y + stage.h * 0.04 : stage.y + (stage.h - rows * cellH) / 2;
    mouseRadius = Math.max(100, stage.h * 0.16);

    // Shrink the photo to one pixel per character and read the pixels.
    const off = document.createElement("canvas");
    off.width = cols; off.height = rows;
    const octx = off.getContext("2d", { willReadFrequently: true });
    octx.imageSmoothingQuality = "high";
    octx.drawImage(image, 0, 0, cols, rows);
    const px = octx.getImageData(0, 0, cols, rows).data;
    const lumAt = (c, r) => {
      const j = (clamp(r, 0, rows - 1) * cols + clamp(c, 0, cols - 1)) * 4;
      return (0.299 * px[j] + 0.587 * px[j + 1] + 0.114 * px[j + 2]) / 255;
    };
    const localMean = (c, r) => {
      let sum = 0, n = 0;
      for (let y = r - 2; y <= r + 2; y++) for (let x = c - 4; x <= c + 4; x++) { sum += lumAt(x, y); n++; }
      return sum / n;
    };

    // Background = transparent pixels, plus near-white pixels connected to the
    // photo's border (flood fill), so plain white backdrops disappear too.
    const isBackdrop = (c, r) => {
      const j = (r * cols + c) * 4;
      if (px[j + 3] < 200) return true;
      const sat = Math.max(px[j], px[j + 1], px[j + 2]) - Math.min(px[j], px[j + 1], px[j + 2]);
      return lumAt(c, r) > 0.8 && sat < 30;
    };
    const bgMask = new Uint8Array(cols * rows);
    const stack = [];
    for (let c = 0; c < cols; c++) stack.push(c, 0, c, rows - 1);
    for (let r = 0; r < rows; r++) stack.push(0, r, cols - 1, r);
    while (stack.length) {
      const r = stack.pop(), c = stack.pop();
      if (c < 0 || r < 0 || c >= cols || r >= rows || bgMask[r * cols + c] || !isBackdrop(c, r)) continue;
      bgMask[r * cols + c] = 1;
      stack.push(c + 1, r, c - 1, r, c, r + 1, c, r - 1);
    }
    const bgAt = (c, r) => c < 0 || r < 0 || c >= cols || r >= rows ? r < rows : bgMask[r * cols + c];

    const hand = settings.hand && settings.hand.length > 2 ? settings.hand : null;
    const fingers = (settings.fingers || []).map((line) => line.map(([x, y]) => [x * cols, y * rows]));
    // Distance from cell (c, r) to a finger line, plus position along it (0..1).
    const distToLine = (c, r, pts) => {
      let best = 1e9, bestU = 0, total = 0, run = 0;
      for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      for (let i = 1; i < pts.length; i++) {
        const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
        const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy, len = Math.sqrt(len2);
        const k = clamp(((c - ax) * dx + (r - ay) * dy) / len2, 0, 1);
        const d = Math.hypot((ax + dx * k - c) * CHAR_ASPECT, ay + dy * k - r);
        if (d < best) { best = d; bestU = (run + k * len) / total; }
        run += len;
      }
      return [best, bestU];
    };

    const face = settings.face || { x: 0.5, y: 0.35, w: 0.22, h: 0.28 };
    const fcx = face.x * cols, fcy = face.y * rows;
    cells = []; grid = Array.from({ length: rows }, () => new Array(cols).fill(null));

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = (r * cols + c) * 4;
        // Skip the background, and trim one cell off its edge to remove halos.
        if (bgAt(c, r) || bgAt(c - 1, r) || bgAt(c + 1, r) || bgAt(c, r - 1) || bgAt(c, r + 1)) continue;
        const R = px[i], G = px[i + 1], B = px[i + 2];
        // Brightness, with local contrast boosted so hair strands and features pop.
        const base = lumAt(c, r);
        const detail = base - localMean(c, r);
        const inHand = hand && pointInPoly(c / cols, r / rows, hand);
        const lum = clamp(base + detail * 1.6, 0, 1);

        const cell = { c, r, R, G, B, lum };
        // Face oval distance (1 = on the edge). Hair = darker cells outside the face.
        const fd = Math.hypot((c - fcx) / (face.w * cols), (r - fcy) / (face.h * rows));
        const onBody = (settings.body || []).some((poly) => pointInPoly(c / cols, r / rows, poly));
        cell.hair = fd > 1 && lum < 0.33 && !onBody ? clamp((fd - 1) * 1.4, 0, 1) * smooth(fcy - face.h * rows, rows * 0.7, r) : 0;
        cell.body = r / rows;   // 0 at the top → 1 at the bottom (used for breathing)
        // Reveal from the face outwards, with a little randomness.
        cell.delay = 0.4 + clamp(fd / 3.2, 0, 1) * (REVEAL_SECONDS - 1.2) + hash(c, r) * 0.6;
        cell.seed = hash(r, c, 7);
        if (inHand && fingers.length) {
          // Find the nearest finger line (distance in character heights) and how far along it we are.
          let d1 = 1e9, d2 = 1e9, best = -1, along = 0;
          fingers.forEach((line, fi) => {
            const [d, u] = distToLine(c, r, line);
            if (d < d1) { d2 = d1; d1 = d; best = fi; along = u; } else if (d < d2) d2 = d;
          });
          if (d1 < 2.2) {
            cell.finger = best;                 // which finger (0 = index)
            cell.along = along;                 // 0 at the knuckle → 1 at the tip
            cell.crease = d2 - d1 < 0.6;        // halfway between two fingers = the gap
            cell.core = d1 < 0.7;               // the middle of the finger
          }
        }
        if (cell.hair) {
          // Split hair into thin strands that follow the hair's gentle curve.
          // Every strand gets its own speed, swing and timing so they move independently.
          const strand = Math.floor((c + Math.sin(r * 0.08) * 2.5) / 1.5);
          cell.sPhase = hash(strand, 1) * 6.283;
          cell.sSpeed = 0.6 + hash(strand, 2) * 0.8;
          // Only some strands catch the wind: about 1 in 4, plus loose strands at the outer
          // edge on the windward side. The rest stay almost still, like real hair.
          // (worked out below, once we know which cells are at the edge)
          cell.strand = strand;
          cell.windSide = smooth(face.x - 0.05, face.x + 0.3, c / cols);   // 0 = sheltered side
        }
        cells.push(cell);
        grid[r][c] = cell;
      }
    }

    // Backdrop grid: bigger, faint characters. Skip spots hidden behind the portrait.
    bg.h = cellH * 2; bg.w = bg.h * CHAR_ASPECT;
    bg.cols = Math.ceil(stage.w / bg.w); bg.rows = Math.ceil(stage.h / bg.h);
    bg.skip = new Uint8Array(bg.cols * bg.rows);
    for (let r = 0; r < bg.rows; r++) for (let c = 0; c < bg.cols; c++) {
      const gc = Math.floor((stage.x + (c + 0.5) * bg.w - offsetX) / cellW);
      const gr = Math.floor((stage.y + (r + 0.5) * bg.h - offsetY) / cellH);
      if (grid[gr] && grid[gr][gc]) bg.skip[r * bg.cols + c] = 1;
    }

    // Stretch the tones so the darkest 3% and brightest 3% use the full ramp.
    const sorted = cells.map((k) => k.lum).sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.03)] || 0, hi = sorted[Math.floor(sorted.length * 0.97)] || 1;
    for (const k of cells) if (!k.hand) k.lum = clamp((k.lum - lo) / (hi - lo || 1), 0, 1);

    // Feather: how many cells each character is from the background (or the photo's edge).
    // Characters near the edge fade out, so the portrait melts into the backdrop.
    const FEATHER = Math.round(60 / cellH);   // ~60px soft edge, whatever the character size
    const dist = new Float32Array(cols * rows).fill(FEATHER);
    const queue = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (bgMask[i]) { dist[i] = 0; queue.push(i); }
      else {
        const edge = Math.min(c + 1, cols - c, r + 1, rows - r);   // distance to the photo's border
        if (edge < FEATHER) { dist[i] = edge; queue.push(i); }
      }
    }
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q], c = i % cols, r = (i / cols) | 0, d = dist[i] + 1;
      if (d >= FEATHER) continue;
      for (const j of [c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, r > 0 ? i - cols : -1, r < rows - 1 ? i + cols : -1]) {
        if (j >= 0 && dist[j] > d) { dist[j] = d; queue.push(j); }
      }
    }
    for (const k of cells) {
      const f = smooth(0, FEATHER, dist[k.r * cols + k.c]);
      k.fade = f;
      if (k.hair) {
        const loose = f < 0.9;
        const active = hash(k.strand, 4) > 0.75 || (loose && hash(k.strand, 5) > 0.4);
        k.sAmp = active ? (0.6 + hash(k.strand, 3) * 0.9) * (0.3 + 0.7 * k.windSide) : 0.08;
      }
    }

    addFlyaways();
    applyTheme();
    buildEyes();
  }

  // Flyaway hairs: thin strands that reach out over the photo's white background.
  // They are only a pixel or two wide, so we look at the photo in finer detail (4×4 samples
  // per character), measure how much of each background spot is covered by dark hair, and
  // work out which way the strand runs so it can be drawn as - / | \ .
  function addFlyaways() {
    const SUB = 4, w = cols * SUB, h = rows * SUB;
    const hi = document.createElement("canvas");
    hi.width = w; hi.height = h;
    const hctx = hi.getContext("2d", { willReadFrequently: true });
    hctx.drawImage(image, 0, 0, w, h);
    const d = hctx.getImageData(0, 0, w, h).data;
    const dark = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const j = i * 4;
      if (d[j + 3] < 128) continue;
      if ((0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]) / 255 < 0.8) dark[i] = 1;
    }
    const face = settings.face || { x: 0.5 };
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c]) continue;   // already a normal character
        // Skip spots touching the hair's solid edge, otherwise the edge itself would be traced
        // as an outline. Real flyaways reach further out than that.
        let touching = false;
        for (let y = r - 1; y <= r + 1 && !touching; y++) for (let x = c - 1; x <= c + 1; x++) if (grid[y]?.[x]) { touching = true; break; }
        if (touching) continue;
        // How much of this spot is hair, and the average hair colour.
        let n = 0, R = 0, G = 0, B = 0;
        for (let y = r * SUB; y < (r + 1) * SUB; y++) for (let x = c * SUB; x < (c + 1) * SUB; x++) {
          const i = y * w + x;
          if (dark[i]) { n++; R += d[i * 4]; G += d[i * 4 + 1]; B += d[i * 4 + 2]; }
        }
        const cover = n / (SUB * SUB);
        if (cover < 0.06 || cover > 0.55) continue;   // thin strands only, not solid hair
        // Direction of the strand: spread of dark samples in a 3×3-character window.
        let m = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
        for (let y = (r - 1) * SUB; y < (r + 2) * SUB; y++) for (let x = (c - 1) * SUB; x < (c + 2) * SUB; x++) {
          if (x < 0 || y < 0 || x >= w || y >= h || !dark[y * w + x]) continue;
          const X = x * CHAR_ASPECT, Y = y;   // undo the narrow character shape
          m++; sx += X; sy += Y; sxx += X * X; syy += Y * Y; sxy += X * Y;
        }
        const mx = sx / m, my = sy / m;
        const cxx = sxx / m - mx * mx, cyy = syy / m - my * my, cxy = sxy / m - mx * my;
        const angle = 0.5 * Math.atan2(2 * cxy, cxx - cyy);           // strand direction
        const spread = Math.sqrt((cxx - cyy) ** 2 + 4 * cxy * cxy) / (cxx + cyy + 1e-6);
        let ch = "~";
        if (spread > 0.35) {
          const a = ((angle % Math.PI) + Math.PI) % Math.PI;          // 0..π, y points down
          ch = a < Math.PI / 8 || a > (7 * Math.PI) / 8 ? "-" : a < (3 * Math.PI) / 8 ? "\\" : a < (5 * Math.PI) / 8 ? "|" : "/";
        }
        const strand = Math.floor((c + Math.sin(r * 0.08) * 2.5) / 1.5);
        cells.push({
          c, r, R: R / n, G: G / n, B: B / n, lum: 0.3, wisp: ch,
          fade: clamp(cover * 2.2, 0.25, 0.85),          // thin strands are faint
          hair: 1, strand, body: r / rows,
          sPhase: hash(strand, 1) * 6.283, sSpeed: 0.6 + hash(strand, 2) * 0.8,
          // Flyaways always catch the wind, more on the windward side.
          sAmp: (0.7 + hash(strand, 3) * 0.8) * (0.4 + 0.6 * smooth(face.x - 0.05, face.x + 0.3, c / cols)),
          delay: 0.4 + (REVEAL_SECONDS - 1.2) + hash(c, r) * 0.6, seed: hash(r, c, 7),
        });
      }
    }
  }

  // Character + colour for every cell depend on the theme.
  function applyTheme() {
    document.body.dataset.theme = theme;
    for (const cell of cells) {
      const { lum, R, G, B } = cell;
      // High contrast: shadows thin out, skin and highlights become bright solid glyphs.
      const n = clamp(((theme === "dark" ? lum : 1 - lum) - 0.04) / 0.92, 0, 1);
      // Dark hair still gets light strokes; edge characters get lighter so the outline dissolves.
      const ink = (0.2 + 0.8 * Math.pow(n, 0.85)) * (0.45 + 0.55 * cell.fade);
      cell.ink = ink;
      cell.ch = cell.wisp || RAMP[clamp(Math.round(ink * (RAMP.length - 1)), 0, RAMP.length - 1)];

      // Colour: the photo's own colour, a little more saturated, at the brightness of the tone.
      const grey = (R + G + B) / 3, sat = 1.35;
      let r = grey + (R - grey) * sat, g = grey + (G - grey) * sat, b = grey + (B - grey) * sat;
      const m = Math.max(r, g, b, 1);
      const value = theme === "dark" ? 120 + ink * 135 : 110 - ink * 100;
      r = clamp((r / m) * value, 0, 255) | 0; g = clamp((g / m) * value, 0, 255) | 0; b = clamp((b / m) * value, 0, 255) | 0;
      cell.color = `rgb(${r},${g},${b})`;
    }
    // Film grain texture, made once.
    grain = document.createElement("canvas");
    grain.width = grain.height = 160;
    const g = grain.getContext("2d");
    const img = g.createImageData(160, 160);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    grain = ctx.createPattern(grain, "repeat");
  }

  // Collect the cells inside each eye so we can blink and move the pupils.
  function buildEyes() {
    eyes = (settings.eyes || []).map((e) => {
      const cx = e.x * cols, cy = e.y * rows, rx = (e.w * cols) / 2, ry = Math.max((e.h * rows) / 2, 1.5);
      const list = [];
      for (let r = Math.floor(cy - ry); r <= Math.ceil(cy + ry); r++) {
        for (let c = Math.floor(cx - rx); c <= Math.ceil(cx + rx); c++) {
          const cell = grid[r] && grid[r][c];
          if (!cell) continue;
          const u = (c - cx) / rx, v = (r - cy) / ry;
          if (u * u + v * v <= 1) { cell.eye = { u, v }; list.push(cell); }
        }
      }
      // Eyelid colour = skin just above the eye.
      const lid = grid[Math.round(cy - ry - 1.5)]?.[Math.round(cx)] || list[0];
      for (const cell of list) cell.eye.lid = lid;
      return { cells: list, cx, cy, rx, ry };
    });
  }

  // 0 = open, 1 = closed. Blinks every few seconds, sometimes twice.
  function blinkAmount(t) {
    const period = 4.2;
    const n = Math.floor(t / period);
    const local = t - n * period - hash(n, 3) * 1.5;
    const one = (x) => (x > 0 && x < 0.22 ? Math.sin((x / 0.22) * Math.PI) : 0);
    return Math.max(one(local), hash(n, 9) > 0.7 ? one(local - 0.3) : 0);
  }

  // ---------- Draw one frame ----------
  function frame(now) {
    requestAnimationFrame(frame);
    const W = stage.w || 1, H = stage.h || 1;
    const t = (now - startTime) / 1000;
    const motion = calib && !calib.done ? 0 : reduceMotion ? 0.2 : 1;   // hold still during set-up
    const dark = theme === "dark";
    const S = stage;

    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.beginPath(); ctx.rect(S.x, S.y, S.w, S.h); ctx.clip();
    ctx.fillStyle = dark ? "#050505" : "#f2f2f2";
    ctx.fillRect(S.x, S.y, S.w, S.h);
    if (!cells.length) { ctx.restore(); return; }

    // Smooth mouse: glide toward the pointer, fade in/out.
    mouse.sx += (mouse.x - mouse.sx) * 0.14;
    mouse.sy += (mouse.y - mouse.sy) * 0.14;
    mouse.presence += ((mouse.active ? 1 : 0) - mouse.presence) * 0.06;

    drawBackdrop(t, motion, dark);

    // Dynamic Animation Director: automatically cycles poses, frame designs & effects every ~3.2s
    const MODE_DURATION = 3.2;
    const postRevealT = Math.max(0, t - REVEAL_SECONDS * 0.55);
    const autoIndex = Math.floor(postRevealT / MODE_DURATION);
    animMode = (autoIndex + manualModeOffset) % ANIM_MODES.length;
    const modeLocalT = postRevealT - autoIndex * MODE_DURATION;
    const modeFade = smooth(0, 0.45, modeLocalT) * (1 - smooth(MODE_DURATION - 0.45, MODE_DURATION, modeLocalT));
    if (autoIndex !== lastAutoModeIndex) {
      lastAutoModeIndex = autoIndex;
      document.body.setAttribute("data-chapter", String(animMode));
      if (scene && !scene.hidden && !calib) {
        updateShayari(autoIndex);
        spawnBalloon();
        spawnSparkleBurst(window.innerWidth * (0.2 + Math.random() * 0.6), window.innerHeight * 0.35, 18);
        if (animMode === 5) {
          spawnConfettiBurst(70);
          for (let k = 0; k < 4; k++) setTimeout(() => spawnBalloon(), k * 140);
        }
      }
    }

    // Target camera pose & photo clarity for the active automatic chapter
    const poseTargets = [
      { zoom: 1.00, panX: 0, panY: 0, tiltX: 0, tiltY: 0, clarity: 0.26 },
      { zoom: 1.15, panX: 0, panY: -10, tiltX: 1.4, tiltY: -1.2, clarity: 0.32 },
      { zoom: 1.04, panX: Math.sin(t * 0.5) * 14, panY: 4, tiltX: Math.cos(t * 0.6) * 2.8, tiltY: Math.sin(t * 0.7) * 3.2, clarity: 0.28 },
      { zoom: 1.09, panX: Math.sin(t * 0.45) * 24, panY: Math.cos(t * 0.35) * 10, tiltX: -1.6, tiltY: Math.sin(t * 0.4) * 2.4, clarity: 0.30 },
      { zoom: 1.06, panX: 0, panY: -4, tiltX: 0.8, tiltY: 1.4, clarity: 0.50 },
      { zoom: 0.96, panX: 0, panY: 6, tiltX: Math.sin(t * 0.8) * 1.8, tiltY: Math.cos(t * 0.7) * 2.0, clarity: 0.34 },
      { zoom: 1.11, panX: Math.cos(t * 0.9) * 16, panY: Math.sin(t * 0.9) * 10, tiltX: Math.sin(t * 0.9) * 2.4, tiltY: Math.cos(t * 0.9) * 2.4, clarity: 0.36 },
      { zoom: 1.03, panX: 0, panY: -2, tiltX: -1.4, tiltY: Math.sin(t * 1.1) * 2.6, clarity: 0.42 },
    ];
    const targetPose = poseTargets[animMode] || poseTargets[0];
    poseState.zoom += (targetPose.zoom - poseState.zoom) * 0.07;
    poseState.panX += (targetPose.panX - poseState.panX) * 0.08;
    poseState.panY += (targetPose.panY - poseState.panY) * 0.08;
    poseState.tiltX += (targetPose.tiltX - poseState.tiltX) * 0.08;
    poseState.tiltY += (targetPose.tiltY - poseState.tiltY) * 0.08;
    poseState.clarity += (targetPose.clarity - poseState.clarity) * 0.08;

    if (portraitFrame && !reduceMotion && scene && !scene.hidden && !mouse.active) {
      portraitFrame.style.transform = `rotateY(${poseState.tiltY.toFixed(2)}deg) rotateX(${poseState.tiltX.toFixed(2)}deg)`;
    }

    // Camera: starts close on the eyes and pulls back during the reveal,
    // then glides smoothly between automatic poses.
    const face = settings.face || { x: 0.5, y: 0.35 };
    const eyeY = eyes.length ? eyes[0].cy / rows : face.y;
    const intro = easeOut(t / (REVEAL_SECONDS + 1.6));
    const fx = offsetX + face.x * cols * cellW;
    const fy = offsetY + (eyeY + (face.y - eyeY) * intro) * rows * cellH;
    const zoom = (1 + (1 - intro) * 0.9 * motion) *
                 (1 + motion * (poseState.zoom - 1) * smooth(REVEAL_SECONDS * 0.8, REVEAL_SECONDS + 2, t));
    const driftX = (Math.sin(t * 0.25) * 8 + poseState.panX) * motion;
    const driftY = (Math.cos(t * 0.2) * 5 + poseState.panY) * motion;
    const breathe = Math.sin(t * 1.25) * motion;  // ~12 breaths a minute
    ctx.save();
    ctx.translate(fx + driftX, fy + driftY);
    ctx.scale(zoom, zoom);
    ctx.translate(-fx, -fy);

    // Screen → portrait space (so the cursor lines up even while zoomed).
    const toWorld = (sx, sy) => [(sx - fx - driftX) / zoom + fx, (sy - fy - driftY) / zoom + fy];
    const [mx, my] = toWorld(mouse.sx, mouse.sy);
    const R = mouseRadius / zoom, pres = mouse.presence;

    // Soft spotlight under the cursor.
    if (pres > 0.01) {
      const spot = ctx.createRadialGradient(mx, my, 0, mx, my, R * 1.3);
      spot.addColorStop(0, dark ? `rgba(255,255,255,${0.12 * pres})` : `rgba(255,255,255,${0.5 * pres})`);
      spot.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = spot;
      ctx.fillRect(mx - R * 1.3, my - R * 1.3, R * 2.6, R * 2.6);
    }

    // Eyes follow the cursor (or wander when idle).
    const eyeMidX = offsetX + (eyes.length ? eyes.reduce((s, e) => s + e.cx, 0) / eyes.length : 0) * cellW;
    const eyeMidY = offsetY + (eyes.length ? eyes[0].cy : 0) * cellH;
    const wanderX = Math.sin(t * 0.4) * 0.4, wanderY = Math.sin(t * 0.3) * 0.2;
    const targetX = wanderX + (clamp((mx - eyeMidX) / 300, -1, 1) - wanderX) * pres;
    const targetY = wanderY + (clamp((my - eyeMidY) / 300, -1, 1) - wanderY) * pres;
    gaze.x += (targetX - gaze.x) * 0.08; gaze.y += (targetY - gaze.y) * 0.08;
    const blink = blinkAmount(t);
    const wind = settings.wind || { x: 1, y: 0 };
    const chestX = offsetX + cols * cellW * 0.5;

    for (let i = ripples.length - 1; i >= 0; i--) if (t - ripples[i].t > 2.5) ripples.splice(i, 1);
    const rippleWorld = ripples.map((rp) => { const [x, y] = toWorld(rp.x, rp.y); return { x, y, age: t - rp.t }; });

    ctx.font = `bold ${cellH * 1.1}px ${FONT}`;
    ctx.textBaseline = "top";

    // Subtle photo under-layer so facial features & details look super clear behind the ASCII art.
    if (image) {
      const clarityAlpha = (dark ? poseState.clarity : poseState.clarity * 0.82) * smooth(0.4, 2.8, t);
      if (clarityAlpha > 0.01) {
        ctx.save();
        ctx.globalAlpha = clarityAlpha;
        ctx.drawImage(image, offsetX, offsetY, cols * cellW, rows * cellH);
        ctx.restore();
      }
    }

    let lastStyle = "";
    const glowing = [];   // characters to re-draw with a light overlay

    for (const cell of cells) {
      // Reveal: characters scramble, then settle into place.
      const p = (t - cell.delay) / 0.7;
      if (p <= 0) continue;
      let ch = cell.ch, color = cell.color, alpha = cell.fade;
      if (p < 1) {
        alpha *= p;
        ch = SCRAMBLE[(Math.floor(t * 30 + cell.seed * 100)) % SCRAMBLE.length];
      }

      let x = offsetX + cell.c * cellW;
      let y = offsetY + cell.r * cellH;
      let glow = 0;

      // Shoulders rise and fall a little with each breath.
      // Breathing moves the whole lower body: the chest rises, widens slightly and settles,
      // and the shoulders sway a touch from side to side.
      const lower = smooth(0.45, 1, cell.body);
      y -= breathe * 3.2 * lower;
      x += (x - chestX) * 0.006 * breathe * lower + Math.sin(t * 0.55) * 1.6 * lower * motion;

      // Hair sways like it is caught in a soft breeze.
      // Hair: gusts push the strands that catch the wind in the wind's direction,
      // then they settle back. The push grows toward the tips.
      if (cell.hair) {
        const w = cell.hair * motion * cell.sAmp;
        const sp = cell.sSpeed, ph = cell.sPhase;
        const gust = Math.pow(0.5 + 0.5 * Math.sin(t * sp + ph - cell.r * 0.09), 2);   // 0..1
        const flutter = Math.sin(t * sp * 3.1 + cell.r * 0.35 + ph * 2) * 0.25;
        x += (wind.x * gust * 2.4 + flutter) * w * cellW;
        y += (wind.y * gust * 2.4) * w * cellH * 0.6;
      }

      // Fingers: a dark gap between them, a brighter core, and a glint that runs
      // from knuckle to fingertip, one finger after another.
      if (cell.finger !== undefined && p >= 1) {
        if (cell.crease) { ch = ":"; alpha *= 0.5; }
        else {
          if (cell.core) ch = "@";
          const wave = (t * 0.7 - cell.finger * 0.18) % 2.5;         // each finger a little later
          const glint = 1 - Math.abs(wave * 1.6 - cell.along) * 4;      // bright spot sliding along
          glow = Math.max(glow, cell.core ? 0.25 : 0.1, glint > 0 ? glint * 0.9 : 0);
        }
      }

      // Eyes: move pupils toward the gaze, close the lids when blinking.
      if (cell.eye && p >= 1) {
        const src = grid[cell.r - Math.round(gaze.y)]?.[cell.c - Math.round(gaze.x * 2)];
        if (src && src.eye && Math.abs(cell.eye.u) < 0.85) { ch = src.ch; color = src.color; }
        const lidLine = -1 + 2.2 * blink;   // lid moves from top (-1) to bottom
        if (cell.eye.v < lidLine - 0.35) { ch = cell.eye.lid.ch; color = cell.eye.lid.color; }
        else if (cell.eye.v < lidLine + 0.35 && blink > 0.05) { ch = "-"; color = dark ? "#2a2a2a" : "#111"; }
      }

      // Cursor: soft water-like ripples that keep rolling outward from the pointer.
      if (pres > 0.01) {
        const dx = x - mx, dy = y - my, d2 = dx * dx + dy * dy;
        if (d2 < R * R) {
          const d = Math.sqrt(d2) || 1;
          const f = Math.pow(1 - d2 / (R * R), 2) * pres;        // fades out toward the edge
          const wave = Math.sin(d * 0.09 - t * 6);               // rings moving outward
          const push = wave * f * 4.5 * motion;                  // small, subtle movement
          x += (dx / d) * push; y += (dy / d) * push;
          glow = Math.max(0, wave) * f * 0.6;                   // crests catch the light
        }
      }

      // Click ripples: an expanding ring that lifts and lights the characters.
      for (const rp of rippleWorld) {
        const radius = rp.age * 420;
        const rdx = x - rp.x, rdy = y - rp.y, rd = Math.hypot(rdx, rdy);
        const band = 1 - Math.abs(rd - radius) / 50;
        if (band > 0) {
          const k = band * band * (1 - rp.age / 2.5);
          x += (rdx / (rd || 1)) * k * 10; y += (rdy / (rd || 1)) * k * 10;
          glow = Math.max(glow, k);
        }
      }

      // Shimmer: a few random characters twinkle each moment.
      if (p >= 1 && hash(cell.c, cell.r, Math.floor(t * 4)) > 0.996) glow = Math.max(glow, 0.6);

      // Dynamic Animation Modes (keeps changing automatically so it never feels static)
      if (p >= 1 && modeFade > 0.01 && motion > 0) {
        if (animMode === 1) {
          // Heartbeat Pulse: radial warm pulse expanding from face center
          const fdx = (cell.c - face.x * cols) * CHAR_ASPECT;
          const fdy = cell.r - face.y * rows;
          const dist = Math.hypot(fdx, fdy);
          const beat = Math.sin(dist * 0.28 - t * 5.2);
          if (beat > 0.45) glow = Math.max(glow, (beat - 0.45) * 1.4 * modeFade);
          const push = Math.max(0, beat) * 0.9 * modeFade;
          x += (fdx / (dist || 1)) * push;
          y += (fdy / (dist || 1)) * push;
        } else if (animMode === 2) {
          // Starfall Cascade: glowing stardust streaks falling down columns
          const colSpeed = 14 + hash(cell.c, 7) * 16;
          const colOffset = hash(cell.c, 19) * rows;
          const dropY = (t * colSpeed + colOffset) % (rows + 18);
          const trail = dropY - cell.r;
          if (trail > 0 && trail < 10) {
            glow = Math.max(glow, (1 - trail / 10) * 0.95 * modeFade);
          }
        } else if (animMode === 3) {
          // Aurora Wave: diagonal undulating wave + gentle floating motion
          const wave = Math.sin(cell.c * 0.14 + cell.r * 0.12 - t * 3.6);
          x += wave * 1.6 * modeFade;
          y += Math.cos(cell.c * 0.1 - t * 2.8) * 1.2 * modeFade;
          if (wave > 0.5) glow = Math.max(glow, (wave - 0.5) * 1.5 * modeFade);
        } else if (animMode === 4) {
          // Sparkle Decode: sweeping glints that briefly scramble & sparkle
          const sweep = ((t * 0.55) % 1.4) - 0.2;
          const normC = cell.c / Math.max(1, cols);
          const band = 1 - Math.abs(normC - sweep) / 0.11;
          if (band > 0) {
            glow = Math.max(glow, band * 0.9 * modeFade);
            if (hash(cell.c, cell.r, Math.floor(t * 14)) > 0.55) {
              ch = SCRAMBLE[Math.floor(t * 24 + cell.seed * 80) % SCRAMBLE.length];
            }
          }
        } else if (animMode === 5) {
          // Celebration Storm: golden edge & highlight shimmer
          if (cell.fade < 0.7 || hash(cell.c, cell.r, Math.floor(t * 8)) > 0.97) {
            glow = Math.max(glow, 0.85 * modeFade);
          }
        } else if (animMode === 6) {
          // Galaxy Orbit: swirling orbital sparkle ring around the portrait
          const fdx = (cell.c - face.x * cols) * CHAR_ASPECT;
          const fdy = cell.r - face.y * rows;
          const ang = Math.atan2(fdy, fdx);
          const dist = Math.hypot(fdx, fdy);
          const spiral = Math.sin(dist * 0.22 - t * 4.5 + ang * 2);
          if (spiral > 0.55) glow = Math.max(glow, (spiral - 0.55) * 1.7 * modeFade);
        } else if (animMode === 7) {
          // Neon Prism: vertical holographic scan-beam sweeping top-to-bottom
          const beam = ((t * 0.75) % 1.3) - 0.15;
          const normR = cell.r / Math.max(1, rows);
          const band = 1 - Math.abs(normR - beam) / 0.10;
          if (band > 0) {
            glow = Math.max(glow, band * 1.0 * modeFade);
            y -= band * 2.2 * modeFade;
          }
        }
      }

      if (ch === " ") continue;
      if (color + alpha !== lastStyle) {
        ctx.fillStyle = color; ctx.globalAlpha = alpha; lastStyle = color + alpha;
      }
      ctx.fillText(ch, x, y);
      if (glow > 0.03) glowing.push(ch, x, y, glow * cell.fade);
    }

    // Light overlay for glowing characters: fades smoothly with the glow amount.
    ctx.fillStyle = dark ? "#ffffff" : "#000000";
    for (let i = 0; i < glowing.length; i += 4) {
      ctx.globalAlpha = Math.min(1, glowing[i + 3] * 0.8);
      ctx.fillText(glowing[i], glowing[i + 1], glowing[i + 2]);
    }
    ctx.globalAlpha = 1;

    if (debug) {   // press D to check eye/face positions against the photo
      ctx.globalAlpha = 0.4;
      ctx.drawImage(image, offsetX, offsetY, cols * cellW, rows * cellH);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "lime"; ctx.lineWidth = 1;
      const f = settings.face || {};
      ctx.beginPath();
      ctx.ellipse(offsetX + f.x * cols * cellW, offsetY + f.y * rows * cellH, f.w * cols * cellW, f.h * rows * cellH, 0, 0, 6.29);
      for (const e of eyes) { ctx.moveTo(offsetX + (e.cx + e.rx) * cellW, offsetY + e.cy * cellH); ctx.ellipse(offsetX + e.cx * cellW, offsetY + e.cy * cellH, e.rx * cellW, e.ry * cellH, 0, 0, 6.29); }
      for (const poly of settings.body || []) {
        poly.forEach(([hx, hy], i) => ctx[i ? "lineTo" : "moveTo"](offsetX + hx * cols * cellW, offsetY + hy * rows * cellH));
        ctx.closePath();
      }
      for (const line of settings.fingers || []) {
        line.forEach(([hx, hy], i) => ctx[i ? "lineTo" : "moveTo"](offsetX + hx * cols * cellW, offsetY + hy * rows * cellH));
      }
      if (settings.hand) {
        settings.hand.forEach(([hx, hy], i) => ctx[i ? "lineTo" : "moveTo"](offsetX + hx * cols * cellW, offsetY + hy * rows * cellH));
        ctx.closePath();
      }
      ctx.stroke();
    }
    ctx.restore();

    if (dark) drawBloom(W, H);
    drawLens(t, dark);
    ctx.restore();
  }

  // Faint drifting ASCII "fog" behind the portrait, brighter inside a beam of light.
  function drawBackdrop(t, motion, dark) {
    const S = stage;
    ctx.font = `${bg.h * 0.95}px ${FONT}`;
    ctx.textBaseline = "top";
    ctx.fillStyle = dark ? "rgb(200,200,200)" : "rgb(90,90,90)";
    const tm = t * motion;
    const fade = smooth(0, 1.5, t);
    for (let r = 0; r < bg.rows; r++) {
      for (let c = 0; c < bg.cols; c++) {
        if (bg.skip[r * bg.cols + c]) continue;
        // Layered waves = cheap smooth noise.
        const n = Math.sin(c * 0.09 + tm * 0.35) + Math.sin(r * 0.15 - tm * 0.25 + c * 0.03) +
                  Math.sin((c + r) * 0.05 + tm * 0.2);
        const v = (n + 3) / 6;                                   // 0..1
        // Diagonal beam from the top-left corner.
        const u = c / bg.cols, w = r / bg.rows;
        const beam = Math.exp(-Math.pow((u - 0.15 - w * 0.55) * 4.2, 2)) * (1 - w * 0.5);
        const level = v * (0.35 + beam * 0.9);
        if (level < 0.26) continue;
        ctx.globalAlpha = fade * clamp((level - 0.26) * (dark ? 0.9 : 0.6), 0, 0.45);
        ctx.fillText(BG_RAMP[clamp(Math.floor(level * BG_RAMP.length), 1, BG_RAMP.length - 1)], S.x + c * bg.w, S.y + r * bg.h);
      }
    }
    ctx.globalAlpha = 1;

    // Floating dust motes.
    ctx.fillStyle = dark ? "rgba(255,255,255,0.35)" : "rgba(0,0,0,0.2)";
    for (const d of dust) {
      const x = S.x + ((d.x + t * 0.004 * d.s) % 1) * S.w;
      const y = S.y + ((d.y - t * 0.006 * d.s + 1) % 1) * S.h + Math.sin(t * 0.5 + d.p) * 8;
      ctx.fillRect(x, y, d.s * 1.8, d.s * 1.8);
    }
  }

  // Glow: a blurred copy of the frame added on top, so the white characters bloom
  // like a bright screen. Done at low resolution so it stays fast.
  const bloom = document.createElement("canvas");
  const bctx = bloom.getContext("2d");
  function drawBloom(W, H) {
    const bw = Math.ceil(W / 3), bh = Math.ceil(H / 3);
    if (bloom.width !== bw || bloom.height !== bh) { bloom.width = bw; bloom.height = bh; }
    bctx.drawImage(canvas, 0, 0, bloom.width, bloom.height);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.6;
    ctx.filter = "blur(5px)";
    ctx.drawImage(bloom, 0, 0, W, H);
    ctx.restore();
  }

  // Finishing touches over the whole frame: vignette, film grain, fade from black.
  function drawLens(t, dark) {
    const S = stage, cx = S.x + S.w / 2, cy = S.y + S.h / 2;
    const vig = ctx.createRadialGradient(cx, cy, S.h * 0.45, cx, cy, S.w * 0.66);
    vig.addColorStop(0, "rgba(0,0,0,0)");
    vig.addColorStop(1, dark ? "rgba(0,0,0,0.6)" : "rgba(0,0,0,0.25)");
    ctx.fillStyle = vig;
    ctx.fillRect(S.x, S.y, S.w, S.h);

    if (grain) {
      ctx.save();
      ctx.globalAlpha = dark ? 0.05 : 0.06;
      ctx.globalCompositeOperation = "overlay";
      ctx.translate(Math.random() * 160, Math.random() * 160);
      ctx.fillStyle = grain;
      ctx.fillRect(S.x - 160, S.y - 160, S.w + 160, S.h + 160);
      ctx.restore();
    }

    const fadeIn = 1 - smooth(0, 1.2, t);
    if (fadeIn > 0) { ctx.fillStyle = `rgba(0,0,0,${fadeIn})`; ctx.fillRect(S.x, S.y, S.w, S.h); }
  }

  // ---------- Loading photos ----------
  function load(src, newSettings) {
    const img = new Image();
    img.onload = () => {
      image = img;
      if (newSettings) settings = newSettings;
      startTime = performance.now();
      build();
    };
    img.src = src;
  }

  // ---------- Celebration: Balloons, Confetti, Hearts & Sparkles (#fx-layer) ----------
  const fxCanvas = document.getElementById("fx-layer");
  const fxCtx = fxCanvas ? fxCanvas.getContext("2d") : null;
  const fxMotes = Array.from({ length: 36 }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: 1 + Math.random() * 2.2,
    vy: 0.00018 + Math.random() * 0.00035,
    phase: Math.random() * Math.PI * 2,
    heart: Math.random() < 0.3,
  }));
  const fxBursts = [];
  const fxBalloons = [];
  const fxConfetti = [];
  const PARTY_COLORS = ["#ff6b9d", "#ffd166", "#ff8fab", "#a0c4ff", "#cdb4db", "#80ed99", "#ffb703"];

  function spawnBalloon(xRatio, startY) {
    if (!fxCtx || reduceMotion) return;
    const W = window.innerWidth, H = window.innerHeight;
    const color = PARTY_COLORS[Math.floor(Math.random() * PARTY_COLORS.length)];
    fxBalloons.push({
      x: (xRatio !== undefined ? xRatio : 0.08 + Math.random() * 0.84) * W,
      y: startY !== undefined ? startY : H + 50 + Math.random() * 140,
      r: 18 + Math.random() * 14,
      vy: 0.85 + Math.random() * 1.15,
      swayAmp: 10 + Math.random() * 18,
      swaySpeed: 0.8 + Math.random() * 1.1,
      phase: Math.random() * Math.PI * 2,
      color,
      alpha: 0.86,
    });
  }

  function spawnConfettiBurst(count = 55) {
    if (!fxCtx || reduceMotion) return;
    const W = window.innerWidth, H = window.innerHeight;
    for (let i = 0; i < count; i++) {
      const fromLeft = i % 2 === 0;
      fxConfetti.push({
        x: fromLeft ? W * (0.12 + Math.random() * 0.25) : W * (0.63 + Math.random() * 0.25),
        y: H * (0.45 + Math.random() * 0.2),
        vx: (fromLeft ? 1 : -1) * (1.2 + Math.random() * 4.5) + (Math.random() - 0.5) * 3,
        vy: -(4.2 + Math.random() * 6.5),
        w: 6 + Math.random() * 6,
        h: 4 + Math.random() * 4,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.24,
        tilt: Math.random() * Math.PI * 2,
        vTilt: 0.08 + Math.random() * 0.12,
        color: PARTY_COLORS[Math.floor(Math.random() * PARTY_COLORS.length)],
        life: 1,
      });
    }
  }

  function spawnSparkleBurst(x, y, count = 18) {
    if (!fxCtx || reduceMotion) return;
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const sp = 1.4 + Math.random() * 3.4;
      fxBursts.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 0.9,
        life: 1,
        size: 3.2 + Math.random() * 3.8,
        heart: i % 3 === 0,
        color: PARTY_COLORS[i % PARTY_COLORS.length],
      });
    }
  }

  function drawMiniHeart(c, x, y, s, color, alpha) {
    c.save();
    c.translate(x, y);
    c.scale(s * 0.08, s * 0.08);
    c.globalAlpha = alpha;
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(0, 3);
    c.bezierCurveTo(0, -3, -8, -3, -8, 2);
    c.bezierCurveTo(-8, 6, 0, 10, 0, 13);
    c.bezierCurveTo(0, 10, 8, 6, 8, 2);
    c.bezierCurveTo(8, -3, 0, -3, 0, 3);
    c.fill();
    c.restore();
  }

  function drawBalloon(c, b, t) {
    const bx = b.x + Math.sin(t * b.swaySpeed + b.phase) * b.swayAmp;
    const by = b.y;
    const rx = b.r * 0.84, ry = b.r * 1.06;

    c.save();
    c.globalAlpha = b.alpha;

    // String
    c.strokeStyle = "rgba(255,255,255,0.42)";
    c.lineWidth = 1.1;
    c.beginPath();
    c.moveTo(bx, by + ry + 3);
    c.quadraticCurveTo(
      bx + Math.sin(t * 2 + b.phase) * 9,
      by + ry + 26,
      bx + Math.sin(t * 1.5 + b.phase) * 5,
      by + ry + 52
    );
    c.stroke();

    // Glossy balloon body
    const grad = c.createRadialGradient(bx - rx * 0.32, by - ry * 0.34, rx * 0.1, bx, by, ry * 1.1);
    grad.addColorStop(0, "rgba(255,255,255,0.92)");
    grad.addColorStop(0.28, b.color);
    grad.addColorStop(1, "rgba(20,10,30,0.45)");
    c.fillStyle = grad;
    c.beginPath();
    c.ellipse(bx, by, rx, ry, 0, 0, Math.PI * 2);
    c.fill();

    // Knot
    c.fillStyle = b.color;
    c.beginPath();
    c.moveTo(bx - 3.5, by + ry + 3);
    c.lineTo(bx + 3.5, by + ry + 3);
    c.lineTo(bx, by + ry - 2);
    c.closePath();
    c.fill();
    c.restore();
  }

  function stepFxLayer(now) {
    requestAnimationFrame(stepFxLayer);
    if (!fxCanvas || !fxCtx) return;
    const W = window.innerWidth, H = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (fxCanvas.width !== Math.round(W * dpr) || fxCanvas.height !== Math.round(H * dpr)) {
      fxCanvas.width = Math.round(W * dpr);
      fxCanvas.height = Math.round(H * dpr);
    }
    fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fxCtx.clearRect(0, 0, W, H);

    const vibe = document.body.getAttribute("data-vibe") || "rose";
    const isPaper = theme === "paper";
    const primary = isPaper ? "#b84b6b" : vibe === "starlight" ? "#b8d0ff" : "#ff8fb1";
    const secondary = isPaper ? "#8c5a3c" : vibe === "starlight" ? "#ffffff" : "#ffd6a5";
    const t = now * 0.001;

    // Gentle background motes & micro-hearts
    for (const m of fxMotes) {
      m.y -= m.vy * (reduceMotion ? 0.2 : 1);
      if (m.y < -0.05) { m.y = 1.05; m.x = Math.random(); }
      const px = m.x * W + Math.sin(t * 0.7 + m.phase) * 14;
      const py = m.y * H;
      const alpha = (0.14 + 0.14 * Math.sin(t * 1.4 + m.phase)) * (isPaper ? 0.8 : 1);
      if (m.heart && vibe !== "starlight") {
        drawMiniHeart(fxCtx, px, py, m.r * 2.2, primary, alpha);
      } else {
        fxCtx.globalAlpha = alpha;
        fxCtx.fillStyle = m.phase > 3.1 ? secondary : primary;
        fxCtx.beginPath();
        fxCtx.arc(px, py, m.r, 0, Math.PI * 2);
        fxCtx.fill();
      }
    }

    // Keep a few gentle balloons & shooting stars active during the scene
    if (!reduceMotion && scene && !scene.hidden && fxBalloons.length < 4 && Math.random() < 0.015) {
      spawnBalloon();
    }
    if (!reduceMotion && scene && !scene.hidden && Math.random() < 0.025) {
      fxBursts.push({
        x: Math.random() * W * 0.8,
        y: Math.random() * H * 0.35,
        vx: 7 + Math.random() * 6,
        vy: 2.5 + Math.random() * 2.5,
        life: 0.9,
        size: 5,
        heart: false,
        color: secondary,
      });
    }

    // Update & draw balloons
    for (let i = fxBalloons.length - 1; i >= 0; i--) {
      const b = fxBalloons[i];
      b.y -= b.vy;
      if (b.y < -b.r * 2 - 60) { fxBalloons.splice(i, 1); continue; }
      drawBalloon(fxCtx, b, t);
    }

    // Update & draw confetti
    for (let i = fxConfetti.length - 1; i >= 0; i--) {
      const c = fxConfetti[i];
      c.x += c.vx;
      c.y += c.vy;
      c.vy += 0.12;
      c.vx *= 0.99;
      c.rot += c.vRot;
      c.tilt += c.vTilt;
      c.life -= 0.0055;
      if (c.life <= 0 || c.y > H + 30) { fxConfetti.splice(i, 1); continue; }
      fxCtx.save();
      fxCtx.translate(c.x, c.y);
      fxCtx.rotate(c.rot);
      fxCtx.scale(1, Math.cos(c.tilt));
      fxCtx.globalAlpha = Math.min(1, c.life * 1.5);
      fxCtx.fillStyle = c.color;
      fxCtx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
      fxCtx.restore();
    }

    // Update & draw firework sparkles & hearts
    for (let i = fxBursts.length - 1; i >= 0; i--) {
      const b = fxBursts[i];
      b.x += b.vx;
      b.y += b.vy;
      b.vy += 0.04;
      b.life -= 0.02;
      if (b.life <= 0) { fxBursts.splice(i, 1); continue; }
      if (b.heart && vibe !== "starlight") {
        drawMiniHeart(fxCtx, b.x, b.y, b.size * 0.95, b.color || primary, b.life * 0.9);
      } else {
        fxCtx.globalAlpha = b.life * 0.95;
        fxCtx.fillStyle = b.color || secondary;
        fxCtx.beginPath();
        fxCtx.arc(b.x, b.y, b.size * 0.36, 0, Math.PI * 2);
        fxCtx.fill();
      }
    }
    fxCtx.globalAlpha = 1;

    // Live audio-reactive equalizer bars
    const eqEl = document.getElementById("eq-bars");
    if (eqEl && scene && !scene.hidden && soundOn) {
      if (eqEl.hidden) {
        eqEl.hidden = false;
        if (!eqEl.children.length) {
          for (let k = 0; k < 18; k++) eqEl.appendChild(document.createElement("span"));
        }
      }
      if (audioAnalyser && freqData) audioAnalyser.getByteFrequencyData(freqData);
      for (let k = 0; k < eqEl.children.length; k++) {
        const v = audioAnalyser && freqData
          ? freqData[k * 2] / 255
          : 0.25 + 0.5 * Math.abs(Math.sin(t * 4.5 + k * 0.6));
        eqEl.children[k].style.height = Math.round(4 + v * 14) + "px";
      }
    } else if (eqEl && !eqEl.hidden) {
      eqEl.hidden = true;
    }
  }
  if (fxCanvas) requestAnimationFrame(stepFxLayer);

  // ---------- Choosing a photo, name & message in the browser ----------
  // Nothing is uploaded anywhere: the photo is read and drawn right here on your computer.
  const welcome = document.getElementById("welcome");
  const codeIntro = document.getElementById("code-intro");
  const codeStream = document.getElementById("code-stream");
  const codeProgressBar = document.getElementById("code-progress-bar");
  const scene = document.getElementById("scene");
  const headerEyebrow = document.getElementById("header-eyebrow");
  const displayName = document.getElementById("display-name");
  const nameDivider = document.getElementById("name-divider");
  const displayMessage = document.getElementById("display-message");
  const frameWrapper = document.getElementById("frame-wrapper");
  const portraitFrame = document.getElementById("portrait-frame");
  const trendPanel = document.getElementById("trend-panel");
  const trendLinesEl = document.getElementById("trend-lines");
  const frameSignature = document.getElementById("frame-signature");
  const controlsBar = document.getElementById("controls");
  const dropZone = document.getElementById("drop-zone");
  const previewWrap = document.getElementById("preview-wrap");
  const dropPlaceholder = document.getElementById("drop-placeholder");
  const photoPreview = document.getElementById("photo-preview");
  const inputName = document.getElementById("input-name");
  const inputRelation = document.getElementById("input-relation");
  const inputFrom = document.getElementById("input-from");
  const inputMessage = document.getElementById("input-message");
  const btnStart = document.getElementById("btn-start");
  const formError = document.getElementById("form-error");
  const toast = document.getElementById("toast");
  const showToast = (html) => { toast.innerHTML = html; toast.hidden = !html; };

  let selectedSrc = "";
  let currentName = "";
  let currentRelation = "brother";
  let currentFrom = "";
  let currentMessage = "";
  let visibleTrendLines = [];
  let storyTimers = [];
  let vibeIndex = 0;
  const VIBES = [
    { theme: "dark", vibe: "rose" },
    { theme: "dark", vibe: "starlight" },
    { theme: "paper", vibe: "rose" },
  ];

  function buildTrendLines(rawName, relation) {
    const clean = (rawName || "Ramji").trim();
    const compact = clean.replace(/\s+/g, "");
    const len = compact.length;
    const p1 = compact.slice(0, 1) || "Y";
    const p2 = compact.slice(0, Math.min(2, len));
    const p3 = compact.slice(0, Math.min(3, len));
    const splitAt = Math.max(1, Math.ceil(len * 0.6));
    const p4 = len > 3 ? `${compact.slice(0, splitAt)}..${compact.slice(splitAt)}` : compact;

    const prefixes = [`${p1}💜`];
    if (len >= 2) prefixes.push(`${p2}🎀`);
    if (len >= 3) prefixes.push(`${p3}🌸`);
    prefixes.push(`${p4}🫶`);

    const templates = {
      brother: [
        `${clean} mere pyare bhaiya 🥹`,
        `${clean} my favourite brother 🎀 ${clean} I am so lucky to have you as my brother 🥺`,
        `Mera pyara bhaiya 🫶🌹`,
        `Hamesha khush rehna 💗`,
      ],
      sister: [
        `${clean} meri pyari behen 🥹`,
        `${clean} my favourite sister 🎀 ${clean} I am so lucky to have you as my sister 🥺`,
        `Meri pyari behen 🫶🌹`,
        `Hamesha khush rehna 💗`,
      ],
      friend: [
        `${clean} mere pyare dost 🥹`,
        `${clean} my favourite friend 🎀 ${clean} I am so lucky to have a dost like you 🥺`,
        `Mera sabse achha yaar 🫶🌹`,
        `Hamesha khush rehna 💗`,
      ],
      bestfriend: [
        `${clean} meri jaan bestie 🥹`,
        `${clean} my favourite best friend 🎀 ${clean} I am so lucky to have you in my life 🥺`,
        `Mera forever bestie 🫶🌹`,
        `Hamesha muskurate rehna 💗`,
      ],
      boyfriend: [
        `${clean} mere sabse special 🥹`,
        `${clean} my favourite person 🎀 ${clean} I am so lucky to have you in my life 🥺`,
        `Mere dil ke sabse kareeb 🫶🌹`,
        `Hamesha mere saath khush rehna 💗`,
      ],
      girlfriend: [
        `${clean} meri sabse pyari 🥹`,
        `${clean} my favourite person 🎀 ${clean} I am so lucky to have you in my life 🥺`,
        `Mere dil ki duniya 🫶🌹`,
        `Hamesha muskurati rehna 💗`,
      ],
      special: [
        `${clean} mere liye sabse khaas 🥹`,
        `${clean} my favourite person 🎀 ${clean} I am so lucky to have you 🥺`,
        `Dil se dua hai aapke liye 🫶🌹`,
        `Hamesha khush rehna 💗`,
      ],
    };

    const body = templates[relation] || templates.special;
    return [...prefixes, ...body];
  }

  function clearStoryTimers() {
    for (const id of storyTimers) clearTimeout(id);
    storyTimers = [];
  }

  function saveFramePng() {
    if (!image) return;
    const W = 1080, H = 1350;
    const out = document.createElement("canvas");
    out.width = W; out.height = H;
    const oc = out.getContext("2d");

    const isPaper = theme === "paper";
    const vibe = document.body.getAttribute("data-vibe") || "rose";
    const bgCol = isPaper ? "#f6f1ea" : vibe === "starlight" ? "#05060b" : "#07050a";
    const accent = isPaper ? "#b84b6b" : vibe === "starlight" ? "#b8d0ff" : "#ff8fb1";
    const accent2 = isPaper ? "#8c5a3c" : vibe === "starlight" ? "#ffffff" : "#ffd6a5";
    const textCol = isPaper ? "#22171b" : "#faf5f8";
    const mutedCol = isPaper ? "#6e555e" : "#c2b2be";

    oc.fillStyle = bgCol;
    oc.fillRect(0, 0, W, H);
    const aura = oc.createRadialGradient(W * 0.5, H * 0.25, 40, W * 0.5, H * 0.45, W * 0.65);
    aura.addColorStop(0, isPaper ? "rgba(184,75,107,0.10)" : vibe === "starlight" ? "rgba(150,190,255,0.16)" : "rgba(255,110,160,0.16)");
    aura.addColorStop(1, "rgba(0,0,0,0)");
    oc.fillStyle = aura;
    oc.fillRect(0, 0, W, H);

    oc.textAlign = "center";
    oc.fillStyle = accent;
    oc.font = "italic 22px Georgia, serif";
    oc.fillText("crafted just for you", W / 2, 82);

    oc.fillStyle = textCol;
    oc.font = "600 54px Georgia, serif";
    oc.fillText(currentName || "For You", W / 2, 146);

    oc.strokeStyle = accent;
    oc.globalAlpha = 0.65;
    oc.lineWidth = 1.5;
    oc.beginPath(); oc.moveTo(W / 2 - 110, 174); oc.lineTo(W / 2 - 18, 174); oc.stroke();
    oc.beginPath(); oc.moveTo(W / 2 + 18, 174); oc.lineTo(W / 2 + 110, 174); oc.stroke();
    oc.globalAlpha = 1;
    oc.fillStyle = accent;
    oc.font = "18px Georgia, serif";
    oc.fillText("♥", W / 2, 180);

    // Wrap message up to 2 lines
    let frameTop = 230;
    if (currentMessage) {
      oc.fillStyle = mutedCol;
      oc.font = "italic 24px Georgia, serif";
      const words = currentMessage.split(/\s+/);
      let line1 = "", line2 = "";
      for (const w of words) {
        if ((line1 + " " + w).trim().length <= 54 && !line2) line1 = (line1 + " " + w).trim();
        else line2 = (line2 + " " + w).trim();
      }
      oc.fillText(line1, W / 2, 224);
      if (line2) { oc.fillText(line2.slice(0, 56), W / 2, 258); frameTop = 286; }
      else frameTop = 256;
    }

    // Framed ASCII portrait
    const fw = 860, fh = Math.min(820, H - frameTop - 130);
    const fx = (W - fw) / 2, fy = frameTop;
    oc.fillStyle = isPaper ? "#f6f1ea" : "#08060c";
    oc.strokeStyle = isPaper ? "rgba(140,80,95,0.35)" : "rgba(255,175,200,0.35)";
    oc.lineWidth = 2;
    oc.beginPath(); oc.roundRect(fx, fy, fw, fh, 22); oc.fill(); oc.stroke();

    // Draw scaled portrait canvas inside frame
    const pad = 16;
    const iw = fw - pad * 2, ih = fh - pad * 2;
    const scale = Math.min(iw / Math.max(1, canvas.width), ih / Math.max(1, canvas.height));
    const dw = canvas.width * scale, dh = canvas.height * scale;
    oc.drawImage(canvas, fx + (fw - dw) / 2, fy + (fh - dh) / 2, dw, dh);

    // Corner brackets
    oc.strokeStyle = accent2;
    oc.lineWidth = 3;
    const cl = 26, cp = 14;
    const corners = [
      [fx + cp, fy + cp + cl, fx + cp, fy + cp, fx + cp + cl, fy + cp],
      [fx + fw - cp - cl, fy + cp, fx + fw - cp, fy + cp, fx + fw - cp, fy + cp + cl],
      [fx + cp, fy + fh - cp - cl, fx + cp, fy + fh - cp, fx + cp + cl, fy + fh - cp],
      [fx + fw - cp - cl, fy + fh - cp, fx + fw - cp, fy + fh - cp, fx + fw - cp, fy + fh - cp - cl],
    ];
    for (const [x1, y1, x2, y2, x3, y3] of corners) {
      oc.beginPath(); oc.moveTo(x1, y1); oc.lineTo(x2, y2); oc.lineTo(x3, y3); oc.stroke();
    }

    if (currentFrom) {
      oc.fillStyle = accent2;
      oc.font = "italic 24px Georgia, serif";
      oc.fillText(`— ${currentFrom} ♥`, W / 2, fy + fh + 44);
    }

    oc.fillStyle = mutedCol;
    oc.globalAlpha = 0.78;
    oc.font = "18px ui-monospace, monospace";
    oc.fillText("Developer: Ramji Patel", W / 2, H - 34);
    oc.globalAlpha = 1;

    const a = document.createElement("a");
    a.download = "made-for-you.png"; a.href = out.toDataURL("image/png"); a.click();
  }

  function spawnHeartShower() {
    const W = window.innerWidth, H = window.innerHeight;
    spawnConfettiBurst(85);
    for (let i = 0; i < 14; i++) {
      setTimeout(() => {
        spawnBalloon(0.06 + (i / 13) * 0.88, H + 40 + Math.random() * 120);
      }, i * 90);
    }
    for (let i = 0; i < 6; i++) {
      setTimeout(() => {
        spawnSparkleBurst(W * (0.15 + Math.random() * 0.7), H * (0.2 + Math.random() * 0.45), 24);
      }, i * 130);
    }
  }

  // Soft Web-Audio melodies OR custom/default MP3/MP4 song
  let audioCtx = null, soundTimer = null, soundOn = false;
  let customAudio = null, customAudioUrl = "", rawAudioArrayBuffer = null, decodedAudioBuffer = null, bufferSource = null;
  const audioPicker = document.getElementById("audio-picker");
  const audioNameEl = document.getElementById("audio-name");
  const soundPresetEl = document.getElementById("sound-preset");

  function ensureAudioGraph() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === "suspended") audioCtx.resume();
    if (!recAudioDest) recAudioDest = audioCtx.createMediaStreamDestination();
    if (!audioAnalyser) {
      audioAnalyser = audioCtx.createAnalyser();
      audioAnalyser.fftSize = 128;
      freqData = new Uint8Array(audioAnalyser.frequencyBinCount);
    }
    return true;
  }

  function stopBufferSource() {
    if (bufferSource) {
      try { bufferSource.onended = null; bufferSource.stop(); } catch (_) {}
      bufferSource = null;
    }
  }

  function setCustomAudioSource(url, label, autoStart, rawFile) {
    if (customAudio) { customAudio.pause(); customAudio = null; }
    stopBufferSource();
    rawAudioArrayBuffer = null;
    decodedAudioBuffer = null;
    clearInterval(soundTimer); soundTimer = null;

    const el = document.createElement("audio");
    el.src = url;
    el.loop = true;
    el.volume = 0.85;
    el.muted = false;
    el.preload = "auto";
    el.playsInline = true;
    el.addEventListener("error", () => {
      if (customAudio === el && !rawAudioArrayBuffer) {
        customAudio = null;
        if (audioNameEl) audioNameEl.textContent = "Using built-in melody (audio file unavailable)";
        if (soundOn) startSynthMelody();
      }
    });
    customAudio = el;
    if (audioNameEl) audioNameEl.textContent = label;
    if (audioPicker && audioPicker.parentElement) audioPicker.parentElement.classList.add("has-audio");

    // Pre-fetch ArrayBuffer so Web Audio AudioBufferSourceNode works reliably on Mobile + Recording
    if (rawFile && rawFile.arrayBuffer) {
      rawFile.arrayBuffer().then((buf) => { rawAudioArrayBuffer = buf; }).catch(() => {});
    } else if (window.location.protocol !== "file:") {
      fetch(url).then((r) => (r.ok ? r.arrayBuffer() : null)).then((buf) => {
        if (buf) rawAudioArrayBuffer = buf;
      }).catch(() => {});
    }

    if (autoStart) startSelectedAudio();
  }

  // If DEFAULT_SONG is configured in portrait.js, load it automatically
  if (window.DEFAULT_SONG) {
    const label = String(window.DEFAULT_SONG).split(/[\\/]/).pop() || "Default Song";
    setCustomAudioSource(window.DEFAULT_SONG, label + " (default)", false, null);
  }

  if (audioPicker) {
    audioPicker.addEventListener("change", () => {
      const file = audioPicker.files[0];
      if (!file || (!file.type.startsWith("audio/") && file.type !== "video/mp4" && !/\.mp4$/i.test(file.name))) return;
      if (customAudioUrl) URL.revokeObjectURL(customAudioUrl);
      customAudioUrl = URL.createObjectURL(file);
      const isInScene = scene && !scene.hidden;
      setCustomAudioSource(customAudioUrl, file.name, isInScene, file);
    });
  }

  const MELODY_PRESETS = {
    "music-box": {
      wave: "sine", gain: 0.038, decay: 2.1, stepMs: 2500, arpMs: 0.22,
      chords: [
        [523.25, 659.25, 783.99, 987.77],
        [440.00, 523.25, 659.25, 987.77],
        [349.23, 440.00, 523.25, 659.25],
        [392.00, 493.88, 587.33, 659.25],
      ],
    },
    "piano": {
      wave: "triangle", gain: 0.045, decay: 2.8, stepMs: 2800, arpMs: 0.28,
      chords: [
        [261.63, 329.63, 392.00, 493.88, 587.33],
        [220.00, 261.63, 329.63, 392.00, 493.88],
        [174.61, 220.00, 261.63, 329.63, 392.00],
        [196.00, 246.94, 293.66, 392.00, 440.00],
      ],
    },
    "starlight": {
      wave: "sine", gain: 0.032, decay: 3.0, stepMs: 2400, arpMs: 0.16,
      chords: [
        [659.25, 783.99, 987.77, 1174.66],
        [587.33, 739.99, 880.00, 1174.66],
        [523.25, 659.25, 783.99, 1046.50],
        [493.88, 659.25, 783.99, 987.77],
      ],
    },
    "guitar": {
      wave: "triangle", gain: 0.04, decay: 1.8, stepMs: 2200, arpMs: 0.14,
      chords: [
        [196.00, 246.94, 293.66, 392.00, 493.88],
        [164.81, 246.94, 329.63, 392.00, 493.88],
        [130.81, 196.00, 261.63, 329.63, 392.00],
        [146.83, 220.00, 293.66, 369.99, 440.00],
      ],
    },
  };
  let chordStep = 0;

  function playChimeNote(freq, delaySec, preset) {
    if (!audioCtx) return;
    const now = audioCtx.currentTime + delaySec;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = preset.wave;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(preset.gain, now + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + preset.decay);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    if (recAudioDest) gain.connect(recAudioDest);
    osc.start(now);
    osc.stop(now + preset.decay + 0.1);
  }

  function startSynthMelody() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === "suspended") audioCtx.resume();
    if (!recAudioDest) recAudioDest = audioCtx.createMediaStreamDestination();
    clearInterval(soundTimer);
    const key = soundPresetEl ? soundPresetEl.value : "music-box";
    const preset = MELODY_PRESETS[key] || MELODY_PRESETS["music-box"];
    soundOn = true;
    const btnSound = document.getElementById("btn-sound");
    if (btnSound) btnSound.classList.add("is-on");
    const triggerChord = () => {
      const notes = preset.chords[chordStep % preset.chords.length];
      chordStep++;
      notes.forEach((f, idx) => playChimeNote(f, idx * preset.arpMs, preset));
    };
    triggerChord();
    soundTimer = setInterval(triggerChord, preset.stepMs);
  }

  function playDecodedBuffer(loopFlag) {
    if (!decodedAudioBuffer || !ensureAudioGraph()) return false;
    stopBufferSource();
    const src = audioCtx.createBufferSource();
    src.buffer = decodedAudioBuffer;
    src.loop = loopFlag;
    src.connect(audioAnalyser);
    audioAnalyser.connect(audioCtx.destination);
    src.connect(recAudioDest);
    src.onended = () => {
      if (!src.loop && mediaRecorder && mediaRecorder.state === "recording") {
        stop4KRecording();
      }
    };
    src.start(0);
    bufferSource = src;
    soundOn = true;
    const btnSound = document.getElementById("btn-sound");
    if (btnSound) btnSound.classList.add("is-on");
    return true;
  }

  function startSelectedAudio() {
    const btnSound = document.getElementById("btn-sound");
    const isRec = !!(mediaRecorder && mediaRecorder.state === "recording") || autoRecord4K;

    if (rawAudioArrayBuffer && ensureAudioGraph()) {
      clearInterval(soundTimer); soundTimer = null;
      if (customAudio) customAudio.pause();
      if (decodedAudioBuffer) {
        playDecodedBuffer(!isRec);
        return;
      }
      audioCtx.decodeAudioData(rawAudioArrayBuffer.slice(0)).then((buf) => {
        decodedAudioBuffer = buf;
        playDecodedBuffer(!isRec);
      }).catch(() => {
        if (customAudio) {
          customAudio.muted = false; customAudio.volume = 0.85; customAudio.currentTime = 0;
          customAudio.play().then(() => { soundOn = true; if (btnSound) btnSound.classList.add("is-on"); }).catch(() => startSynthMelody());
        } else {
          startSynthMelody();
        }
      });
      return;
    }

    if (customAudio) {
      clearInterval(soundTimer);
      soundTimer = null;
      customAudio.muted = false;
      customAudio.volume = 0.85;
      customAudio.currentTime = 0;
      const p = customAudio.play();
      if (p && p.then) {
        p.then(() => {
          soundOn = true;
          if (btnSound) btnSound.classList.add("is-on");
        }).catch(() => {
          startSynthMelody();
        });
      }
    } else {
      startSynthMelody();
    }
  }

  function toggleAmbientSound() {
    const btnSound = document.getElementById("btn-sound");
    if (decodedAudioBuffer) {
      if (soundOn) {
        soundOn = false;
        stopBufferSource();
        if (btnSound) btnSound.classList.remove("is-on");
      } else {
        playDecodedBuffer(true);
      }
      return;
    }
    if (customAudio) {
      if (soundOn) {
        soundOn = false;
        customAudio.pause();
        if (btnSound) btnSound.classList.remove("is-on");
      } else {
        customAudio.play().then(() => {
          soundOn = true;
          if (btnSound) btnSound.classList.add("is-on");
        }).catch(() => {});
      }
      return;
    }
    if (soundOn) {
      soundOn = false;
      clearInterval(soundTimer);
      soundTimer = null;
      if (btnSound) btnSound.classList.remove("is-on");
      return;
    }
    startSynthMelody();
  }

  function highlightCodeLine(text) {
    const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return esc(text)
      .replace(/(\/\/.*)$/gm, '<span class="tok-cmt">$1</span>')
      .replace(/(".*?")/g, '<span class="tok-str">$1</span>')
      .replace(/\b(const|true)\b/g, '<span class="tok-kw">$1</span>')
      .replace(/\b(initHeart|compilePortrait|renderFrame)\b/g, '<span class="tok-fn">$1</span>')
      .replace(/\b(100)\b/g, '<span class="tok-num">$1</span>');
  }

  function playStorySequence(src, nameText, msgText, fromText, customSettings) {
    clearStoryTimers();
    if (welcome) welcome.hidden = true;
    if (scene) scene.hidden = true;
    if (codeIntro) {
      codeIntro.classList.remove("is-leaving");
      codeIntro.hidden = false;
    }
    if (codeStream) codeStream.innerHTML = "";
    if (codeProgressBar) codeProgressBar.style.width = "0%";

    if (headerEyebrow) headerEyebrow.classList.remove("is-visible");
    if (displayName) displayName.classList.remove("is-visible");
    if (nameDivider) nameDivider.classList.remove("is-visible");
    if (displayMessage) displayMessage.classList.remove("is-visible", "is-typing");
    if (frameWrapper) frameWrapper.classList.remove("is-visible");
    if (controlsBar) controlsBar.classList.remove("is-visible");

    const safeName = (nameText || "You").replace(/"/g, "");
    const codeLines = [
      `const dedicatedTo = "${safeName}";`,
      `const heart = initHeart({ warmth: 100, forever: true });`,
      `compilePortrait(dedicatedTo, heart);`,
      `// written with love ♥`
    ].join("\n");

    let codeIdx = 0;
    const codeStep = reduceMotion ? 6 : 2;
    const codeSpeed = reduceMotion ? 8 : 18;

    const revealMainScene = () => {
      if (codeIntro) codeIntro.classList.add("is-leaving");
      storyTimers.push(setTimeout(() => {
        if (codeIntro) codeIntro.hidden = true;
        if (scene) scene.hidden = false;

        displayName.textContent = nameText || "For You";
        displayMessage.textContent = "";
        if (frameSignature) {
          if (fromText) {
            frameSignature.textContent = `— ${fromText} ♥`;
            frameSignature.hidden = false;
          } else {
            frameSignature.hidden = true;
          }
        }

        // Stage 1: Eyebrow + Name + Divider
        storyTimers.push(setTimeout(() => {
          if (headerEyebrow) headerEyebrow.classList.add("is-visible");
          if (displayName) displayName.classList.add("is-visible");
          if (nameDivider) nameDivider.classList.add("is-visible");
        }, 120));

        // Stage 2: Message typewriter
        const msg = (msgText || "").trim();
        const charDelay = msg.length > 80 ? 18 : 26;
        const msgStartDelay = 900;

        storyTimers.push(setTimeout(() => {
          if (msg) {
            displayMessage.classList.add("is-visible", "is-typing");
            let idx = 0;
            const typeNext = () => {
              idx++;
              displayMessage.textContent = msg.slice(0, idx);
              if (idx < msg.length) {
                storyTimers.push(setTimeout(typeNext, charDelay));
              } else {
                displayMessage.classList.remove("is-typing");
              }
            };
            typeNext();
          }
        }, msgStartDelay));

        // Stage 3: Framed Animated ASCII Portrait + Side Trend Lines
        const frameDelay = msgStartDelay + (msg ? Math.min(2600, msg.length * charDelay + 350) : 250);
        if (trendLinesEl) trendLinesEl.innerHTML = "";
        if (trendPanel) trendPanel.hidden = true;
        visibleTrendLines = [];

        storyTimers.push(setTimeout(() => {
          frameWrapper.classList.add("is-visible");
          controlsBar.classList.add("is-visible");
          if (trendPanel) trendPanel.hidden = false;
          const trendHdr = document.getElementById("trend-header");
          if (trendHdr) trendHdr.textContent = `♥ Dedicated to ${nameText || "You"}`;
          spawnHeartShower();
          const base = window.PORTRAIT_SETTINGS || {};
          load(src, customSettings || { face: base.face || { x: 0.5, y: 0.42, w: 0.18, h: 0.28 }, wind: base.wind });

          const linesToType = buildTrendLines(nameText, currentRelation);
          const prefixCount = linesToType.length - 4;
          let lineIdx = 0;
          const typeTrendLine = () => {
            if (lineIdx >= linesToType.length) return;
            const chars = Array.from(linesToType[lineIdx]);
            const li = document.createElement("li");
            li.classList.add("is-typing", lineIdx < prefixCount ? "is-prefix" : "is-quote");
            if (trendLinesEl) trendLinesEl.appendChild(li);
            const rowIndex = visibleTrendLines.length;
            visibleTrendLines.push("");
            let chIdx = 0;
            const stepChar = () => {
              chIdx++;
              const partial = chars.slice(0, chIdx).join("");
              li.textContent = partial;
              visibleTrendLines[rowIndex] = partial;
              if (trendPanel) trendPanel.scrollTop = trendPanel.scrollHeight;
              if (chIdx < chars.length) {
                storyTimers.push(setTimeout(stepChar, 34));
              } else {
                li.classList.remove("is-typing");
                lineIdx++;
                storyTimers.push(setTimeout(typeTrendLine, 380));
              }
            };
            stepChar();
          };
          storyTimers.push(setTimeout(typeTrendLine, 500));
        }, frameDelay));
      }, 480));
    };

    const typeCode = () => {
      codeIdx = Math.min(codeLines.length, codeIdx + codeStep);
      if (codeStream) codeStream.innerHTML = highlightCodeLine(codeLines.slice(0, codeIdx));
      if (codeProgressBar) codeProgressBar.style.width = Math.round((codeIdx / codeLines.length) * 100) + "%";
      if (codeIdx < codeLines.length) {
        storyTimers.push(setTimeout(typeCode, codeSpeed));
      } else {
        storyTimers.push(setTimeout(revealMainScene, 520));
      }
    };
    typeCode();
  }

  function selectPhotoFile(file) {
    if (!file || !file.type.startsWith("image/")) {
      if (formError) { formError.textContent = "Please choose a valid image file (JPG, PNG, WEBP)."; formError.hidden = false; }
      return;
    }
    if (formError) formError.hidden = true;
    const reader = new FileReader();
    reader.onload = () => {
      selectedSrc = reader.result;
      if (photoPreview) photoPreview.src = selectedSrc;
      if (previewWrap) previewWrap.hidden = false;
      if (dropPlaceholder) dropPlaceholder.hidden = true;
      if (btnStart) btnStart.disabled = false;
      if (scene && !scene.hidden) {
        playStorySequence(selectedSrc, currentName, currentMessage, currentFrom);
      }
    };
    reader.readAsDataURL(file);
  }

  if (dropZone) {
    dropZone.addEventListener("dragover", (e) => { e.preventDefault(); dropZone.classList.add("drag-over"); });
    dropZone.addEventListener("dragleave", () => dropZone.classList.remove("drag-over"));
    dropZone.addEventListener("drop", (e) => {
      e.preventDefault();
      dropZone.classList.remove("drag-over");
      selectPhotoFile(e.dataTransfer.files[0]);
    });
  }
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    if (e.target.closest && e.target.closest("#drop-zone")) return;
    selectPhotoFile(e.dataTransfer.files[0]);
  });

  const picker = document.getElementById("picker");
  if (picker) picker.addEventListener("change", () => selectPhotoFile(picker.files[0]));

  if (btnStart) {
    btnStart.addEventListener("click", () => {
      if (!selectedSrc) {
        if (formError) { formError.textContent = "Please upload a photo first."; formError.hidden = false; }
        return;
      }
      currentName = (inputName ? inputName.value : "").trim();
      currentRelation = inputRelation ? inputRelation.value : "brother";
      currentFrom = (inputFrom ? inputFrom.value : "").trim();
      currentMessage = (inputMessage ? inputMessage.value : "").trim();
      if (autoRecord4K) start4KRecording();
      startSelectedAudio();
      playStorySequence(selectedSrc, currentName, currentMessage, currentFrom);
    });
  }

  // ---------- Auto 4K Video Recording (Yes / No, stops when song ends) ----------
  let autoRecord4K = false;
  let mediaRecorder = null;
  let recChunks = [];
  let recCanvas = null, recCtx = null, recRaf = 0, recTimer = 0, recStartMs = 0, recAutoStopTimer = 0;
  let recAudioDest = null, recKeepAliveOsc = null, audioAnalyser = null, freqData = null;
  const connectedMediaElements = new WeakMap();

  const recYesBtn = document.getElementById("rec-yes");
  const recNoBtn = document.getElementById("rec-no");
  const recIndicator = document.getElementById("rec-indicator");
  const recLabel = document.getElementById("rec-label");
  const btnStopRec = document.getElementById("btn-stop-rec");

  function setAutoRecChoice(yes) {
    autoRecord4K = !!yes;
    if (recYesBtn) {
      recYesBtn.classList.toggle("is-active", autoRecord4K);
      recYesBtn.setAttribute("aria-pressed", String(autoRecord4K));
    }
    if (recNoBtn) {
      recNoBtn.classList.toggle("is-active", !autoRecord4K);
      recNoBtn.setAttribute("aria-pressed", String(!autoRecord4K));
    }
  }
  if (recYesBtn) recYesBtn.addEventListener("click", () => setAutoRecChoice(true));
  if (recNoBtn) recNoBtn.addEventListener("click", () => setAutoRecChoice(false));

  function draw4KFrame() {
    if (!mediaRecorder || mediaRecorder.state !== "recording" || !recCtx || !recCanvas) return;
    recRaf = requestAnimationFrame(draw4KFrame);
    const W = 3840, H = 2160;
    recCtx.setTransform(0.5, 0, 0, 0.5, 0, 0);
    const isPaper = theme === "paper";
    const vibe = document.body.getAttribute("data-vibe") || "rose";
    const bgCol = isPaper ? "#f6f1ea" : vibe === "starlight" ? "#05060b" : "#07050a";
    const accent = isPaper ? "#b84b6b" : vibe === "starlight" ? "#b8d0ff" : "#ff8fb1";
    const accent2 = isPaper ? "#8c5a3c" : vibe === "starlight" ? "#ffffff" : "#ffd6a5";
    const textCol = isPaper ? "#22171b" : "#faf5f8";
    const mutedCol = isPaper ? "#6e555e" : "#c2b2be";

    recCtx.fillStyle = bgCol;
    recCtx.fillRect(0, 0, W, H);
    const aura = recCtx.createRadialGradient(W * 0.5, H * 0.2, 80, W * 0.5, H * 0.5, W * 0.6);
    aura.addColorStop(0, isPaper ? "rgba(184,75,107,0.12)" : vibe === "starlight" ? "rgba(150,190,255,0.18)" : "rgba(255,110,160,0.18)");
    aura.addColorStop(1, "rgba(0,0,0,0)");
    recCtx.fillStyle = aura;
    recCtx.fillRect(0, 0, W, H);

    // Draw FX layer (balloons, confetti, hearts, shooting stars) scaled to 4K
    if (fxCanvas && fxCanvas.width > 0) {
      recCtx.drawImage(fxCanvas, 0, 0, W, H);
    }

    if (codeIntro && !codeIntro.hidden && codeStream) {
      recCtx.fillStyle = "rgba(12, 9, 16, 0.9)";
      recCtx.strokeStyle = "rgba(255, 190, 210, 0.25)";
      recCtx.lineWidth = 4;
      recCtx.beginPath(); recCtx.roundRect(W * 0.26, H * 0.34, W * 0.48, H * 0.32, 36); recCtx.fill(); recCtx.stroke();
      recCtx.fillStyle = textCol;
      recCtx.font = "44px ui-monospace, Menlo, monospace";
      recCtx.textAlign = "left";
      const lines = (codeStream.textContent || "").split("\n");
      lines.forEach((ln, idx) => recCtx.fillText(ln, W * 0.29, H * 0.43 + idx * 68));
    } else if (scene && !scene.hidden) {
      recCtx.textAlign = "center";
      recCtx.fillStyle = accent;
      recCtx.font = "italic 40px Georgia, serif";
      recCtx.fillText("crafted just for you", W / 2, 130);

      recCtx.fillStyle = textCol;
      recCtx.font = "600 108px Georgia, serif";
      recCtx.fillText(displayName ? displayName.textContent : (currentName || "For You"), W / 2, 245);

      if (displayMessage && displayMessage.textContent) {
        recCtx.fillStyle = mutedCol;
        recCtx.font = "italic 46px Georgia, serif";
        recCtx.fillText(displayMessage.textContent.slice(0, 72), W / 2, 335);
      }

      // Framed ASCII Portrait + Side Trend Card in 4K
      if (frameWrapper && frameWrapper.classList.contains("is-visible") && canvas.width > 0) {
        const hasTrend = visibleTrendLines.length > 0;
        const fw = hasTrend ? 1340 : 1520, fh = 1280;
        const fx = hasTrend ? 360 : (W - fw) / 2, fy = 420;
        recCtx.fillStyle = isPaper ? "#f6f1ea" : "#08060c";
        recCtx.strokeStyle = accent;
        recCtx.lineWidth = 4;
        recCtx.beginPath(); recCtx.roundRect(fx, fy, fw, fh, 40); recCtx.fill(); recCtx.stroke();

        const pad = 28;
        const iw = fw - pad * 2, ih = fh - pad * 2;
        const scale = Math.min(iw / canvas.width, ih / canvas.height);
        const dw = canvas.width * scale, dh = canvas.height * scale;
        recCtx.drawImage(canvas, fx + (fw - dw) / 2, fy + (fh - dh) / 2, dw, dh);

        if (hasTrend) {
          const tx = fx + fw + 80, ty = fy, tw = 1660, th = fh;
          recCtx.fillStyle = isPaper ? "rgba(255,252,247,0.92)" : "rgba(20,14,24,0.88)";
          recCtx.strokeStyle = "rgba(255,190,210,0.28)";
          recCtx.lineWidth = 3;
          recCtx.beginPath(); recCtx.roundRect(tx, ty, tw, th, 36); recCtx.fill(); recCtx.stroke();
          recCtx.textAlign = "left";
          recCtx.fillStyle = accent;
          recCtx.font = "600 32px ui-monospace, monospace";
          recCtx.fillText(`♥ DEDICATED TO ${(currentName || "YOU").toUpperCase()}`, tx + 60, ty + 88);
          recCtx.strokeStyle = "rgba(255,255,255,0.12)";
          recCtx.beginPath(); recCtx.moveTo(tx + 60, ty + 114); recCtx.lineTo(tx + tw - 60, ty + 114); recCtx.stroke();

          let curY = ty + 190;
          const maxLineW = tw - 120;
          visibleTrendLines.forEach((ln, i) => {
            const isPrefix = i < 4;
            recCtx.fillStyle = isPrefix ? accent2 : textCol;
            recCtx.font = isPrefix ? "600 50px Georgia, serif" : "italic 42px Georgia, serif";
            const words = ln.split(" ");
            let row = "";
            for (const w of words) {
              const test = row ? row + " " + w : w;
              if (recCtx.measureText(test).width > maxLineW && row) {
                recCtx.fillText(row, tx + 60, curY);
                curY += 62;
                row = w;
              } else {
                row = test;
              }
            }
            if (row) {
              recCtx.fillText(row, tx + 60, curY);
              curY += isPrefix ? 82 : 76;
            }
          });
          recCtx.textAlign = "center";
        }
      }

      if (shayariEl && shayariEl.textContent) {
        recCtx.fillStyle = accent;
        recCtx.font = "italic 40px Georgia, serif";
        recCtx.fillText(shayariEl.textContent, W / 2, 1805);
      }

      // Trending Live Music Equalizer Bars in 4K
      if (audioAnalyser && freqData) {
        audioAnalyser.getByteFrequencyData(freqData);
        const bars = 24, bw = 12, gap = 8;
        const startX = W / 2 - ((bars * (bw + gap)) - gap) / 2;
        recCtx.fillStyle = accent;
        for (let b = 0; b < bars; b++) {
          const val = freqData[b * 2] / 255;
          const bh = 10 + val * 58;
          recCtx.globalAlpha = 0.45 + val * 0.5;
          recCtx.beginPath();
          recCtx.roundRect(startX + b * (bw + gap), 1920 - bh, bw, bh, 6);
          recCtx.fill();
        }
        recCtx.globalAlpha = 1;
      }

      if (currentFrom) {
        recCtx.fillStyle = accent2;
        recCtx.font = "italic 44px Georgia, serif";
        recCtx.fillText(`— ${currentFrom} ♥`, W / 2, 1985);
      }
    }

    recCtx.textAlign = "center";
    recCtx.fillStyle = mutedCol;
    recCtx.globalAlpha = 0.8;
    recCtx.font = "34px ui-monospace, monospace";
    recCtx.fillText("Developer: Ramji Patel", W / 2, H - 70);
    recCtx.globalAlpha = 1;
  }

  function stop4KRecording() {
    clearTimeout(recAutoStopTimer);
    clearInterval(recTimer);
    cancelAnimationFrame(recRaf);
    if (recKeepAliveOsc) {
      try { recKeepAliveOsc.stop(); } catch (_) {}
      recKeepAliveOsc = null;
    }
    if (customAudio) {
      customAudio.onended = null;
      customAudio.loop = true;
    }
    if (recIndicator) recIndicator.hidden = true;
    if (mediaRecorder && mediaRecorder.state === "recording") {
      mediaRecorder.stop();
    }
  }

  function start4KRecording() {
    if (typeof MediaRecorder === "undefined") {
      showToast("4K Recording is not supported in this browser.");
      return;
    }
    if (!recCanvas) {
      recCanvas = document.createElement("canvas");
      recCanvas.width = 1920;
      recCanvas.height = 1080;
      recCtx = recCanvas.getContext("2d");
    }

    const stream = recCanvas.captureStream(30);

    // Attach audio stream (works on http/https, blob: URLs, and built-in synth melodies)
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        if (!audioCtx) audioCtx = new AC();
        if (audioCtx.state === "suspended") audioCtx.resume();
        if (!recAudioDest) recAudioDest = audioCtx.createMediaStreamDestination();
        if (!audioAnalyser) {
          audioAnalyser = audioCtx.createAnalyser();
          audioAnalyser.fftSize = 128;
          freqData = new Uint8Array(audioAnalyser.frequencyBinCount);
        }

        // Keepalive silent signal so Chrome MediaRecorder never drops the audio track
        if (!recKeepAliveOsc) {
          recKeepAliveOsc = audioCtx.createOscillator();
          const silentGain = audioCtx.createGain();
          silentGain.gain.value = 0.00001;
          recKeepAliveOsc.connect(silentGain);
          silentGain.connect(recAudioDest);
          recKeepAliveOsc.start();
        }

        if (customAudio && !rawAudioArrayBuffer) {
          customAudio.loop = false; // play once and auto-stop when song ends
          customAudio.onended = () => stop4KRecording();
          const canCaptureMedia = window.location.protocol !== "file:" || customAudio.src.startsWith("blob:");
          if (canCaptureMedia) {
            let srcNode = connectedMediaElements.get(customAudio);
            if (!srcNode) {
              srcNode = audioCtx.createMediaElementSource(customAudio);
              srcNode.connect(audioAnalyser);
              audioAnalyser.connect(audioCtx.destination);
              srcNode.connect(recAudioDest);
              connectedMediaElements.set(customAudio, srcNode);
            }
          } else if (typeof customAudio.captureStream === "function") {
            const cStream = customAudio.captureStream();
            cStream.getAudioTracks().forEach((tr) => stream.addTrack(tr));
          }
        }
        recAudioDest.stream.getAudioTracks().forEach((tr) => {
          if (!stream.getAudioTracks().includes(tr)) stream.addTrack(tr);
        });
      }
    } catch (_) {
      // Fallback: video-only recording if browser blocks local file:// audio capture
    }

    if (window.location.protocol === "file:" && customAudio && !customAudio.src.startsWith("blob:") && stream.getAudioTracks().length === 0) {
      showToast("Tip: Use the live Vercel link or pick the MP3/MP4 via <b>Add Audio</b> so audio records into the video!");
      setTimeout(() => showToast(""), 6000);
    }

    // Prioritize universal MP4 format first so it opens everywhere (WhatsApp, Phone Gallery, iPhone, Android)
    const hasAudio = stream.getAudioTracks().length > 0;
    const MIME_CANDIDATES = hasAudio ? [
      "video/mp4;codecs=avc1.42001E,mp4a.40.2",
      "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
      "video/mp4;codecs=avc1,mp4a.40.2",
      "video/mp4;codecs=avc1,opus",
      "video/mp4",
      "video/webm;codecs=vp8,opus",
      "video/webm;codecs=vp9,opus",
      "video/webm",
    ] : [
      "video/mp4",
      "video/mp4;codecs=avc1",
      "video/webm;codecs=vp8",
      "video/webm",
    ];
    const mime = MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m)) || "video/mp4";
    const ext = mime.startsWith("video/mp4") ? "mp4" : "webm";

    recChunks = [];
    mediaRecorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8000000 });
    mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) recChunks.push(e.data); };
    mediaRecorder.onstop = () => {
      const blob = new Blob(recChunks, { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `made-for-you.${ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    };

    mediaRecorder.start(500);
    recStartMs = performance.now();
    if (recIndicator) recIndicator.hidden = false;
    recTimer = setInterval(() => {
      const sec = Math.floor((performance.now() - recStartMs) / 1000);
      const mm = String(Math.floor(sec / 60)).padStart(2, "0");
      const ss = String(sec % 60).padStart(2, "0");
      if (recLabel) recLabel.textContent = `REC 4K • ${mm}:${ss}`;
    }, 500);

    // If no custom MP3/MP4 song is set, auto-stop after 28s (full cycle of all animations)
    if (!customAudio) {
      recAutoStopTimer = setTimeout(() => stop4KRecording(), 28000);
    }
    draw4KFrame();
  }

  if (btnStopRec) btnStopRec.addEventListener("click", stop4KRecording);

  const btnHearts = document.getElementById("btn-hearts");
  const btnEffect = document.getElementById("btn-effect");
  const btnSound = document.getElementById("btn-sound");
  const btnAddAudio = document.getElementById("btn-add-audio");
  const btnReplay = document.getElementById("btn-replay");
  const btnTheme = document.getElementById("btn-theme");
  const btnSave = document.getElementById("btn-save");
  const btnEdit = document.getElementById("btn-edit");

  function cycleVibe() {
    vibeIndex = (vibeIndex + 1) % VIBES.length;
    const next = VIBES[vibeIndex];
    theme = next.theme;
    document.body.setAttribute("data-vibe", next.vibe);
    localStorage.setItem("ascii-theme", theme);
    applyTheme();
  }

  function nextAnimMode() {
    manualModeOffset = (manualModeOffset + 1) % ANIM_MODES.length;
    const nextIdx = (lastAutoModeIndex + manualModeOffset) % ANIM_MODES.length;
    if (btnEffect) btnEffect.title = `Effect: ${ANIM_MODES[Math.max(0, nextIdx)]} (M)`;
    if (nextIdx === 5) spawnHeartShower();
  }

  if (btnHearts) btnHearts.addEventListener("click", spawnHeartShower);
  if (btnEffect) btnEffect.addEventListener("click", nextAnimMode);
  if (btnSound) btnSound.addEventListener("click", toggleAmbientSound);
  if (btnAddAudio && audioPicker) btnAddAudio.addEventListener("click", () => audioPicker.click());
  if (btnReplay) btnReplay.addEventListener("click", () => {
    if (selectedSrc) playStorySequence(selectedSrc, currentName, currentMessage, currentFrom, settings);
  });
  if (btnTheme) btnTheme.addEventListener("click", cycleVibe);
  if (btnSave) btnSave.addEventListener("click", saveFramePng);
  if (btnEdit) btnEdit.addEventListener("click", () => {
    clearStoryTimers();
    if (codeIntro) codeIntro.hidden = true;
    if (scene) scene.hidden = true;
    if (welcome) welcome.hidden = false;
    if (calib) { calib = null; showToast(""); }
  });

  // ---------- Set-up mode (press C): click left eye, right eye, chin ----------
  let calib = null;
  const CALIB_STEPS = ["the centre of the eye on the <b>left</b> of the screen",
                       "the centre of the eye on the <b>right</b> of the screen",
                       "the <b>bottom of the chin</b>"];
  function startCalib() {
    if (!image) return;
    calib = { pts: [] };
    startTime = performance.now() - 60000;   // skip the intro so the camera stands still
    showToast(`Set-up 1/3: click ${CALIB_STEPS[0]}. <i>(Esc to cancel)</i>`);
  }
  function calibClick(x, y) {
    // The camera is still during set-up, so screen → photo is a simple mapping.
    calib.pts.push([(x - offsetX) / (cols * cellW), (y - offsetY) / (rows * cellH)]);
    const n = calib.pts.length;
    if (n < 3) { showToast(`Set-up ${n + 1}/3: click ${CALIB_STEPS[n]}.`); return; }
    const [[lx, ly], [rx, ry], [, chinY]] = calib.pts;
    const dx = Math.abs(rx - lx), eyeY = (ly + ry) / 2, aspect = image.width / image.height;
    const r3 = (v) => Math.round(v * 1000) / 1000;
    const ew = r3(dx * 0.45), eh = r3(dx * 0.45 * aspect * 0.42);
    const eyesSet = [{ x: r3(lx), y: r3(ly), w: ew, h: eh }, { x: r3(rx), y: r3(ry), w: ew, h: eh }];
    const faceSet = { x: r3((lx + rx) / 2), y: r3(eyeY + (chinY - eyeY) * 0.25), w: r3(dx), h: r3((chinY - eyeY) * 0.83) };
    settings = Object.assign({}, settings, { eyes: eyesSet, face: faceSet });
    calib = null;
    build();
    const code = `eyes: [\n    ${JSON.stringify(eyesSet[0])},\n    ${JSON.stringify(eyesSet[1])}\n  ],\n  face: ${JSON.stringify(faceSet)},`
      .replace(/"(\w+)":/g, "$1: ").replace(/,(?=\w)/g, ", ");
    if (navigator.clipboard) navigator.clipboard.writeText(code).catch(() => {});
    showToast(`Done! Blinking and eye-tracking are on. To keep these, paste into the settings in
      <b>my-portrait.js</b> (or portrait.js), replacing the eyes/face lines:<pre>${code}</pre>
      <i>Press D to check the green shapes. Click anywhere to close.</i>`);
    calib = { done: true };
  }

  // ---------- Interaction ----------
  const toCanvasPos = (clientX, clientY) => {
    const r = canvas.getBoundingClientRect();
    return [clientX - r.left, clientY - r.top];
  };
  const setMouse = (clientX, clientY) => {
    const [x, y] = toCanvasPos(clientX, clientY);
    if (!mouse.active && mouse.presence < 0.05) { mouse.sx = x; mouse.sy = y; }  // no swoop in from far away
    mouse.x = x; mouse.y = y; mouse.active = true;
  };
  window.addEventListener("pointermove", (e) => {
    setMouse(e.clientX, e.clientY);
    if (portraitFrame && !reduceMotion && scene && !scene.hidden) {
      const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      portraitFrame.style.transform = `rotateY(${(nx * 2.6).toFixed(2)}deg) rotateX(${(-ny * 2.2).toFixed(2)}deg)`;
    }
  });
  document.addEventListener("pointerleave", () => {
    mouse.active = false;
    if (portraitFrame) portraitFrame.style.transform = "";
  });
  window.addEventListener("blur", () => { mouse.active = false; });
  window.addEventListener("pointerdown", (e) => {
    if (e.target.closest && e.target.closest("#welcome, #controls, #toast pre")) return;
    if (calib && calib.done) { calib = null; showToast(""); return; }
    const [cx, cy] = toCanvasPos(e.clientX, e.clientY);
    if (calib) { calibClick(cx, cy); return; }
    setMouse(e.clientX, e.clientY);
    ripples.push({ x: cx, y: cy, t: (performance.now() - startTime) / 1000 });
    spawnSparkleBurst(e.clientX, e.clientY);
  });
  window.addEventListener("dblclick", (e) => {
    if (e.target.closest && e.target.closest("#welcome, #controls, #toast pre")) return;
    spawnHeartShower();
  });
  window.addEventListener("keydown", (e) => {
    if (e.target && e.target.matches && e.target.matches("input, textarea")) return;
    const k = e.key.toLowerCase();
    if (k === "t") cycleVibe();
    if (k === "m") nextAnimMode();
    if (k === "h") spawnHeartShower();
    if (k === "s") saveFramePng();
    if (k === "r") {
      if (selectedSrc && scene && !scene.hidden) playStorySequence(selectedSrc, currentName, currentMessage, currentFrom, settings);
      else startTime = performance.now();
    }
    if (k === "d") debug = !debug;
    if (k === "c") startCalib();
    if (k === "escape" && calib) { calib = null; showToast(""); }
  });
  let resizeTimer;
  window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(build, 150); });

  build();   // size the canvas right away, even before a photo is chosen
  if (window.PORTRAIT_SRC) {
    selectedSrc = window.PORTRAIT_SRC;
    if (scene) scene.hidden = false;
    if (frameWrapper) frameWrapper.classList.add("is-visible");
    if (controlsBar) controlsBar.classList.add("is-visible");
    load(window.PORTRAIT_SRC);
  }
  else if (welcome) welcome.hidden = false;   // no photo yet: show the "choose a photo" screen
  requestAnimationFrame(frame);
})();
