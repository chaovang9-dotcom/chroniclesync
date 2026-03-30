/**
 * HomeScene.js
 *
 * Ney's home — the stone dwelling at the base of the world.
 * Painterly pixel art rendered entirely with Phaser Graphics.
 *
 * Layers (back to front):
 *   1. Sky gradient bands (time-of-day tinted)
 *   2. Clouds (slow drift)
 *   3. Distant mountains
 *   4. Midground hills
 *   5. Stone dwelling with lit window
 *   6. Foreground rocks and grass tufts
 *   7. Ney (placeholder sprite, breathe + look-around)
 *
 * Ambient: candle flicker, cloud drift, grass sway
 * Time-of-day: amber dawn, bright midday, golden dusk, deep night
 */

import Phaser from 'phaser';

const W = 384;
const H = 216;

// ─── Palette (local shorthand) ──────────────────────────────────────────────

const C = {
  skyTop:     0x6e8eaa, skyMid:     0x8aabc4, skyLow:     0xb4c4c8,
  mountain:   0x5a6a6e, mountainLt: 0x6e7a7e,
  hillFar:    0x5a6a4a, hillNear:   0x4a5a3a,
  stone:      0x7a7a6e, stoneDk:    0x5a5a50, stoneVDk:   0x4a4a40,
  roof:       0x5c4a3a, roofLt:     0x6e5a46,
  window:     0xf0c060, windowDim:  0xd0a040,
  soil:       0x5c4a3a, soilLt:     0x6e5e4e,
  grass:      0x6a7a4a, grassDk:    0x4a5a3a, grassLt:    0x7a8a5a,
  rock:       0x6a6a5e, rockDk:     0x4a4a40,
  outline:    0x1a1a14,
  amber:      0xd4a050, warmLight:  0xe8c080,
  cloud:      0xc4c4b8, cloudDk:    0xa0a098,
  neyCloak:   0x6e5a46, neySkin:    0xc4a080, neyHair:    0x3a3028,
  neyBoot:    0x4a3a2e,
};

export class HomeScene extends Phaser.Scene {
  constructor() {
    super({ key: 'HomeScene' });
  }

  create() {
    this.palette = this.registry.get('palette') || {};

    // ─── Time of day ────────────────────────────────────────────────────
    this._timeOfDay = this._calcTimeOfDay();

    // ─── Layer containers ───────────────────────────────────────────────
    this._drawSky();
    this._drawClouds();
    this._drawMountains();
    this._drawHills();
    this._drawDwelling();
    this._drawForeground();
    this._drawNey();

    // ─── Ambient timers ─────────────────────────────────────────────────
    this._startAmbient();

    // ─── Time-of-day tint ───────────────────────────────────────────────
    this._applyTimeTint();
    this.time.addEvent({
      delay: 60_000,
      loop: true,
      callback: () => {
        this._timeOfDay = this._calcTimeOfDay();
        this._applyTimeTint();
      },
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  SKY — gradient bands
  // ═══════════════════════════════════════════════════════════════════════════

  _drawSky() {
    const g = this.add.graphics().setDepth(0);
    const bands = [
      { y: 0,   h: 40, color: C.skyTop },
      { y: 40,  h: 35, color: C.skyMid },
      { y: 75,  h: 25, color: C.skyLow },
    ];
    for (const b of bands) {
      g.fillStyle(b.color, 1);
      g.fillRect(0, b.y, W, b.h);
    }
    this.skyGfx = g;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  CLOUDS — slow drift
  // ═══════════════════════════════════════════════════════════════════════════

  _drawClouds() {
    this.clouds = [];
    const cloudData = [
      { x: 60,  y: 18, w: 50, h: 8 },
      { x: 200, y: 10, w: 65, h: 10 },
      { x: 320, y: 25, w: 40, h: 6 },
    ];

    for (const cd of cloudData) {
      const g = this.add.graphics().setDepth(1);
      g.fillStyle(C.cloud, 0.6);
      g.fillEllipse(cd.x, cd.y, cd.w, cd.h);
      g.fillStyle(C.cloudDk, 0.3);
      g.fillEllipse(cd.x + 4, cd.y + 2, cd.w * 0.7, cd.h * 0.6);
      this.clouds.push({ gfx: g, baseX: cd.x, y: cd.y, w: cd.w, h: cd.h, speed: 0.02 + Math.random() * 0.03 });
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  MOUNTAINS — distant silhouettes
  // ═══════════════════════════════════════════════════════════════════════════

  _drawMountains() {
    const g = this.add.graphics().setDepth(2);

    // Far range
    g.fillStyle(C.mountain, 1);
    g.beginPath();
    g.moveTo(0, 100);
    g.lineTo(40, 60); g.lineTo(80, 75); g.lineTo(130, 50);
    g.lineTo(180, 70); g.lineTo(220, 55); g.lineTo(270, 65);
    g.lineTo(320, 48); g.lineTo(360, 62); g.lineTo(W, 80);
    g.lineTo(W, 100);
    g.closePath();
    g.fillPath();

    // Highlights on peaks
    g.fillStyle(C.mountainLt, 0.5);
    g.beginPath();
    g.moveTo(125, 52); g.lineTo(130, 50); g.lineTo(145, 58); g.lineTo(135, 56);
    g.closePath();
    g.fillPath();
    g.beginPath();
    g.moveTo(315, 50); g.lineTo(320, 48); g.lineTo(335, 56); g.lineTo(325, 54);
    g.closePath();
    g.fillPath();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  HILLS — midground rolling shapes
  // ═══════════════════════════════════════════════════════════════════════════

  _drawHills() {
    const g = this.add.graphics().setDepth(3);

    // Far hill
    g.fillStyle(C.hillFar, 1);
    g.beginPath();
    g.moveTo(0, 110);
    g.lineTo(60, 90); g.lineTo(140, 95); g.lineTo(200, 85);
    g.lineTo(280, 92); g.lineTo(350, 88); g.lineTo(W, 95);
    g.lineTo(W, 110);
    g.closePath();
    g.fillPath();

    // Near hill
    g.fillStyle(C.hillNear, 1);
    g.beginPath();
    g.moveTo(0, 130);
    g.lineTo(50, 108); g.lineTo(120, 115); g.lineTo(190, 105);
    g.lineTo(260, 112); g.lineTo(340, 106); g.lineTo(W, 115);
    g.lineTo(W, 130);
    g.closePath();
    g.fillPath();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  DWELLING — stone house with lit window
  // ═══════════════════════════════════════════════════════════════════════════

  _drawDwelling() {
    const g = this.add.graphics().setDepth(5);
    const dx = 150; // dwelling x origin
    const dy = 115; // dwelling y origin (ground line)

    // ── Main walls ──────────────────────────────────────────────────────
    // 1px dark outline
    g.fillStyle(C.outline, 1);
    g.fillRect(dx - 1, dy - 41, 82, 42);

    // Stone body
    g.fillStyle(C.stone, 1);
    g.fillRect(dx, dy - 40, 80, 40);

    // Stone texture — darker blocks
    g.fillStyle(C.stoneDk, 0.6);
    const blocks = [
      [2, 4, 14, 8], [18, 2, 12, 10], [32, 5, 16, 7], [50, 3, 14, 9],
      [66, 6, 12, 6], [5, 16, 16, 8], [24, 14, 12, 10], [40, 18, 18, 6],
      [60, 15, 16, 8], [8, 28, 14, 8], [26, 30, 18, 6], [48, 26, 12, 10],
      [64, 28, 14, 8],
    ];
    for (const [bx, by, bw, bh] of blocks) {
      g.fillRect(dx + bx, dy - 40 + by, bw, bh);
    }

    // ── Roof ────────────────────────────────────────────────────────────
    g.fillStyle(C.outline, 1);
    g.beginPath();
    g.moveTo(dx - 4, dy - 40);
    g.lineTo(dx + 40, dy - 58);
    g.lineTo(dx + 84, dy - 40);
    g.closePath();
    g.fillPath();

    g.fillStyle(C.roof, 1);
    g.beginPath();
    g.moveTo(dx - 2, dy - 40);
    g.lineTo(dx + 40, dy - 56);
    g.lineTo(dx + 82, dy - 40);
    g.closePath();
    g.fillPath();

    // Roof highlight
    g.fillStyle(C.roofLt, 0.4);
    g.beginPath();
    g.moveTo(dx - 2, dy - 40);
    g.lineTo(dx + 40, dy - 56);
    g.lineTo(dx + 40, dy - 40);
    g.closePath();
    g.fillPath();

    // ── Door ────────────────────────────────────────────────────────────
    g.fillStyle(C.stoneVDk, 1);
    g.fillRect(dx + 34, dy - 22, 12, 22);
    g.fillStyle(C.soil, 1);
    g.fillRect(dx + 35, dy - 21, 10, 21);

    // ── Window (lit) ────────────────────────────────────────────────────
    g.fillStyle(C.outline, 1);
    g.fillRect(dx + 10, dy - 30, 14, 12);

    this.windowGfx = this.add.graphics().setDepth(5);
    this.windowGfx.fillStyle(C.window, 1);
    this.windowGfx.fillRect(dx + 11, dy - 29, 12, 10);
    // Window cross
    this.windowGfx.fillStyle(C.stoneDk, 1);
    this.windowGfx.fillRect(dx + 16, dy - 29, 1, 10);
    this.windowGfx.fillRect(dx + 11, dy - 25, 12, 1);

    // Store window pos for candle flicker
    this._windowRect = { x: dx + 11, y: dy - 29, w: 12, h: 10 };

    // ── Window glow (additive-style) ────────────────────────────────────
    this.glowGfx = this.add.graphics().setDepth(4);
    this._drawWindowGlow(1.0);

    // ── Ground line beneath dwelling ────────────────────────────────────
    g.fillStyle(C.soil, 1);
    g.fillRect(dx - 8, dy, 96, 4);
  }

  _drawWindowGlow(intensity) {
    this.glowGfx.clear();
    const r = this._windowRect;
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;

    for (let i = 5; i > 0; i--) {
      const alpha = (0.04 * intensity) * (6 - i);
      this.glowGfx.fillStyle(C.warmLight, alpha);
      this.glowGfx.fillEllipse(cx, cy + 4, r.w + i * 8, r.h + i * 6);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  FOREGROUND — rocks and grass tufts
  // ═══════════════════════════════════════════════════════════════════════════

  _drawForeground() {
    const g = this.add.graphics().setDepth(7);

    // Ground fill
    g.fillStyle(C.soil, 1);
    g.fillRect(0, 155, W, H - 155);
    g.fillStyle(C.soilLt, 0.3);
    g.fillRect(0, 155, W, 3);

    // ── Rocks ───────────────────────────────────────────────────────────
    const rocks = [
      { x: 30, y: 162, w: 18, h: 10 },
      { x: 100, y: 168, w: 12, h: 8 },
      { x: 290, y: 160, w: 22, h: 12 },
      { x: 350, y: 170, w: 14, h: 9 },
      { x: 60, y: 175, w: 10, h: 6 },
    ];
    for (const r of rocks) {
      // Outline
      g.fillStyle(C.outline, 1);
      g.fillEllipse(r.x, r.y, r.w + 2, r.h + 2);
      // Body
      g.fillStyle(C.rock, 1);
      g.fillEllipse(r.x, r.y, r.w, r.h);
      // Highlight
      g.fillStyle(C.rockDk, 0.4);
      g.fillEllipse(r.x + 1, r.y + 1, r.w * 0.6, r.h * 0.5);
    }

    // ── Grass tufts ─────────────────────────────────────────────────────
    this.grassTufts = [];
    const tufts = [
      20, 45, 75, 110, 140, 170, 210, 250, 270, 310, 340, 365,
    ];

    for (const tx of tufts) {
      const ty = 154 + Math.random() * 6;
      const tuft = this.add.graphics().setDepth(7);
      this._drawGrassTuft(tuft, tx, ty);
      this.grassTufts.push({ gfx: tuft, x: tx, y: ty, phase: Math.random() * Math.PI * 2 });
    }
  }

  _drawGrassTuft(g, x, y) {
    g.clear();
    const blades = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < blades; i++) {
      const bx = x - 4 + i * 3;
      const angle = -0.2 + Math.random() * 0.4;
      const h = 5 + Math.random() * 4;
      const color = i % 2 === 0 ? C.grass : C.grassLt;
      g.fillStyle(color, 1);
      g.fillRect(bx + Math.round(angle * 2), y - h, 1, h);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  NEY — 32x48 placeholder sprite with breathe + look-around
  // ═══════════════════════════════════════════════════════════════════════════

  _drawNey() {
    // Ney stands near the dwelling entrance
    this.neyX = 260;
    this.neyY = 152;
    this.neyContainer = this.add.container(this.neyX, this.neyY).setDepth(6);

    this.neyGfx = this.add.graphics();
    this._renderNey(0, 0); // facing forward
    this.neyContainer.add(this.neyGfx);

    // Animation state
    this.neyBreathPhase = 0;
    this.neyLookTimer = 0;
    this.neyLookDir = 0; // -1 left, 0 center, 1 right
  }

  _renderNey(breathOffset, lookDir) {
    const g = this.neyGfx;
    g.clear();

    const bx = 0;
    const by = breathOffset;

    // ── Boots ───────────────────────────────────────────────────────────
    g.fillStyle(C.outline, 1);
    g.fillRect(bx - 5, -3, 5, 4);
    g.fillRect(bx + 1, -3, 5, 4);
    g.fillStyle(C.neyBoot, 1);
    g.fillRect(bx - 4, -2, 3, 3);
    g.fillRect(bx + 2, -2, 3, 3);

    // ── Legs ────────────────────────────────────────────────────────────
    g.fillStyle(C.neyCloak, 1);
    g.fillRect(bx - 4, -10 + by, 3, 8);
    g.fillRect(bx + 2, -10 + by, 3, 8);

    // ── Body / cloak ────────────────────────────────────────────────────
    g.fillStyle(C.outline, 1);
    g.fillRect(bx - 7, -28 + by, 15, 19);
    g.fillStyle(C.neyCloak, 1);
    g.fillRect(bx - 6, -27 + by, 13, 17);

    // Cloak detail — lighter fold
    g.fillStyle(C.clay, 0.3);
    g.fillRect(bx - 2, -25 + by, 2, 14);

    // ── Arms ────────────────────────────────────────────────────────────
    g.fillStyle(C.neyCloak, 1);
    g.fillRect(bx - 8, -25 + by, 2, 10);
    g.fillRect(bx + 7, -25 + by, 2, 10);

    // Hands
    g.fillStyle(C.neySkin, 1);
    g.fillRect(bx - 8, -15 + by, 2, 3);
    g.fillRect(bx + 7, -15 + by, 2, 3);

    // ── Head ────────────────────────────────────────────────────────────
    const headX = bx + lookDir;
    g.fillStyle(C.outline, 1);
    g.fillRect(headX - 5, -36 + by, 11, 10);
    g.fillStyle(C.neySkin, 1);
    g.fillRect(headX - 4, -35 + by, 9, 8);

    // Hair
    g.fillStyle(C.neyHair, 1);
    g.fillRect(headX - 4, -36 + by, 9, 3);
    g.fillRect(headX - 5, -35 + by, 2, 5);

    // Eyes (two dark pixels)
    g.fillStyle(C.outline, 1);
    g.fillRect(headX - 2, -32 + by, 1, 1);
    g.fillRect(headX + 2, -32 + by, 1, 1);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  AMBIENT — candle flicker, cloud drift, grass sway, breathe
  // ═══════════════════════════════════════════════════════════════════════════

  _startAmbient() {
    // Master update loop
    this.time.addEvent({
      delay: 50, // 20fps for ambient — saves CPU
      loop: true,
      callback: () => this._ambientTick(),
    });
  }

  _ambientTick() {
    const t = this.time.now;

    // ── Cloud drift ─────────────────────────────────────────────────────
    for (const cloud of this.clouds) {
      const offset = (t * cloud.speed * 0.001) % (W + cloud.w * 2);
      cloud.gfx.clear();
      const cx = -cloud.w + offset;
      cloud.gfx.fillStyle(C.cloud, 0.5);
      cloud.gfx.fillEllipse(cx, cloud.y, cloud.w, cloud.h);
      cloud.gfx.fillStyle(C.cloudDk, 0.25);
      cloud.gfx.fillEllipse(cx + 4, cloud.y + 2, cloud.w * 0.7, cloud.h * 0.6);
    }

    // ── Candle flicker ──────────────────────────────────────────────────
    const flicker = 0.7 + Math.sin(t * 0.008) * 0.15 + Math.sin(t * 0.023) * 0.1 + Math.random() * 0.05;
    const wr = this._windowRect;
    this.windowGfx.clear();
    const windowColor = Phaser.Display.Color.Interpolate.ColorWithColor(
      Phaser.Display.Color.ValueToColor(C.windowDim),
      Phaser.Display.Color.ValueToColor(C.window),
      100,
      Math.round(flicker * 100)
    );
    this.windowGfx.fillStyle(Phaser.Display.Color.GetColor(windowColor.r, windowColor.g, windowColor.b), 1);
    this.windowGfx.fillRect(wr.x, wr.y, wr.w, wr.h);
    this.windowGfx.fillStyle(C.stoneDk, 1);
    this.windowGfx.fillRect(wr.x + 5, wr.y, 1, wr.h);
    this.windowGfx.fillRect(wr.x, wr.y + 4, wr.w, 1);

    this._drawWindowGlow(flicker);

    // ── Grass sway ──────────────────────────────────────────────────────
    for (const tuft of this.grassTufts) {
      const sway = Math.sin(t * 0.002 + tuft.phase) * 1.5;
      tuft.gfx.clear();
      this._drawGrassTuftSway(tuft.gfx, tuft.x, tuft.y, sway);
    }

    // ── Ney breathe + look-around ───────────────────────────────────────
    this.neyBreathPhase += 0.04;
    const breathOffset = Math.round(Math.sin(this.neyBreathPhase) * 0.8);

    this.neyLookTimer++;
    if (this.neyLookTimer > 120 + Math.random() * 200) {
      this.neyLookTimer = 0;
      const dirs = [-1, 0, 0, 0, 1]; // mostly center
      this.neyLookDir = dirs[Math.floor(Math.random() * dirs.length)];
    }

    this._renderNey(breathOffset, this.neyLookDir);
  }

  _drawGrassTuftSway(g, x, y, sway) {
    const blades = 4;
    for (let i = 0; i < blades; i++) {
      const bx = x - 4 + i * 3;
      const h = 5 + (i % 2) * 3;
      const tipX = Math.round(bx + sway * (h / 8));
      const color = i % 2 === 0 ? C.grass : C.grassLt;
      g.fillStyle(color, 1);
      // Simple 1px blade from base to tip
      g.fillRect(tipX, y - h, 1, h);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  TIME-OF-DAY TINT
  // ═══════════════════════════════════════════════════════════════════════════

  _calcTimeOfDay() {
    const h = new Date().getHours();
    const m = new Date().getMinutes();
    const t = h + m / 60;

    if (t >= 5 && t < 7)   return { phase: 'dawn',    blend: (t - 5) / 2 };
    if (t >= 7 && t < 11)  return { phase: 'morning', blend: (t - 7) / 4 };
    if (t >= 11 && t < 15) return { phase: 'midday',  blend: 1 };
    if (t >= 15 && t < 18) return { phase: 'afternoon', blend: 1 - (t - 15) / 3 };
    if (t >= 18 && t < 20) return { phase: 'dusk',    blend: (t - 18) / 2 };
    if (t >= 20 || t < 5)  return { phase: 'night',   blend: 1 };
    return { phase: 'midday', blend: 1 };
  }

  _applyTimeTint() {
    const tod = this._timeOfDay;
    let tint;

    switch (tod.phase) {
      case 'dawn':
        tint = { r: 255, g: 200, b: 150 }; // amber
        break;
      case 'morning':
        tint = { r: 245, g: 230, b: 210 }; // warm white
        break;
      case 'midday':
        tint = { r: 255, g: 255, b: 250 }; // bright, slight warm
        break;
      case 'afternoon':
        tint = { r: 250, g: 230, b: 200 }; // golden
        break;
      case 'dusk':
        tint = { r: 220, g: 170, b: 130 }; // deep golden
        break;
      case 'night':
        tint = { r: 80, g: 90, b: 130 };   // cool dark blue
        break;
      default:
        tint = { r: 255, g: 255, b: 255 };
    }

    const tintHex = Phaser.Display.Color.GetColor(tint.r, tint.g, tint.b);

    // Apply tint to the camera as a light overlay
    if (this.tintOverlay) this.tintOverlay.destroy();

    const alpha = tod.phase === 'night' ? 0.35 : 0.12;
    this.tintOverlay = this.add.graphics().setDepth(10);
    this.tintOverlay.fillStyle(tintHex, alpha);
    this.tintOverlay.fillRect(0, 0, W, H);
  }

  /**
   * Called by PhaserApp when mode changes.
   */
  setModeTint(mode) {
    if (this.modeOverlay) this.modeOverlay.destroy();

    if (mode === 'DISCONNECTED') {
      // Deep blue-black overlay for autonomous hours
      this.modeOverlay = this.add.graphics().setDepth(11);
      this.modeOverlay.fillStyle(0x0a0a2e, 0.45);
      this.modeOverlay.fillRect(0, 0, W, H);
    } else if (mode === 'QUEST') {
      // Slight desaturation — he's "away"
      this.modeOverlay = this.add.graphics().setDepth(11);
      this.modeOverlay.fillStyle(0x2a2a2a, 0.2);
      this.modeOverlay.fillRect(0, 0, W, H);
    }
    // DAYLIGHT — no overlay (clear the mode overlay)
  }
}

// Color helper used in palette shorthand
const clay = 0x9e7e5e;
