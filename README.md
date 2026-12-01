<div align="center">

# ✨ Animated ASCII Portrait — Made For You ♥

**Turn any photo, name, heartfelt message, and song into a living, glowing ASCII portrait inside a cinematic frame.**

Plain **HTML + CSS + JavaScript** — no frameworks, no build step, 100% private on your device.

[![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=for-the-badge&logo=html5&logoColor=white)](#)
[![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=for-the-badge&logo=css3&logoColor=white)](#)
[![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)](#)
[![License: MIT](https://img.shields.io/badge/License-MIT-ff8fb1?style=for-the-badge)](LICENSE)

**Developer: Ramji Patel**

</div>

---

## 🌟 Highlights & Features

- **Live Code Intro (`for_you.js`)** — Opens with a syntax-highlighted terminal typing personalized code (`dedicatedTo`, `initHeart`, `compilePortrait`) and a glowing progress bar before revealing the scene.
- **3-Stage Cinematic Reveal:**
  1. **Name Reveal** — Animated serif gradient typography with a subtle shimmer and heart divider.
  2. **Message Reveal** — Smooth italic typewriter animation.
  3. **Framed Animated ASCII Portrait** — A 3D-parallax-tilted luminous frame with corner brackets, breathing motion, swaying hair, blinking & cursor-tracking eyes, and a crisp photo under-layer for clear facial detail.
- **Celebration Effects (`#fx-layer`)** — Floating glossy balloons, tumbling confetti cannons, glowing firework/heart bursts, and click-triggered ripples & sparkles.
- **Built-in Sound & Custom Song Support:**
  - Choose from 4 offline Web-Audio melodies (**Romantic Music Box**, **Dreamy Soft Piano**, **Starlight Chimes**, **Warm Guitar Pluck**), **or** upload any MP3 / MP4 audio file from your device.
  - Supports a pre-configured `window.DEFAULT_SONG` in `portrait.js` (currently set to `audio.mp4`).
- **3 Visual Vibes (`T` / `Vibe`):** Cycle between **Midnight Rose**, **Starlight**, and **Warm Paper**.
- **Full Keepsake Card Export (`S` / `Save`):** Downloads a high-resolution `1080×1350` PNG keepsake card containing the Name, Message, Framed ASCII Portrait, Signature, and Developer credit.

---

## 🚀 Quick Start

1. **Clone or download** this repository:
   ```bash
   git clone https://github.com/ramjipatel-tech/animated-ascii-portrait-gift.git
   cd animated-ascii-portrait-gift
   ```
2. **Open `index.html`** in any modern browser (Chrome, Edge, Firefox, Safari).
3. **Upload a photo**, enter **Their Name**, optional **From**, **Your Message**, and pick a **Sound / MP3 / MP4**.
4. Click **Run & Reveal ♥** and enjoy the show!

---

## 🎵 Using Your Own Default Song

Place your audio file (e.g., `audio.mp4` or `song.mp3`) in the project folder and set it in `portrait.js`:

```js
window.DEFAULT_SONG = "audio.mp4";
```

You can also add or swap audio anytime in the browser using **`♫ Add Audio`** in the corner controls.

---

## ⌨️ Controls & Shortcuts

| Action / Key | Effect |
|---|---|
| **Move Mouse** | 3D parallax frame tilt, soft spotlight, and eye-tracking |
| **Click / Tap** | ASCII ripple + sparkle/heart burst |
| **Double-Click / `H`** | Trigger full celebration (balloons, confetti & fireworks) |
| **`R`** | Replay the full sequence from the live-code intro |
| **`T`** | Switch vibe (**Midnight Rose** → **Starlight** → **Warm Paper**) |
| **`S`** | Download the `1080×1350` Keepsake Card PNG |
| **`C`** | Eye & chin calibration (click left eye, right eye, chin) |
| **`D`** | Toggle debug overlay for eye/face calibration shapes |

---

## 📁 Project Structure

```text
├── index.html          # Main page, setup card, live-code terminal & scene layout
├── style.css           # Themes (Midnight Rose, Starlight, Paper) & animations
├── animated-ascii.js   # ASCII portrait engine, story sequence, audio & celebration FX
├── portrait.js         # Default portrait & audio configuration (DEFAULT_SONG)
├── audio.mp4           # Default audio track
├── tools/
│   └── embed-photo.js  # Optional Node.js helper to embed a permanent portrait
└── LICENSE             # MIT License
```

---

## 👨‍💻 Developer

Crafted with ♥ by **Ramji Patel**
