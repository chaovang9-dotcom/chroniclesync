/**
 * PhaserApp.js
 *
 * Phaser 3 game instance for ChronicleSync.
 * Painterly pixel style — 384x216 internal resolution, portrait-first,
 * desaturated earth tones, pixel-perfect scaling.
 *
 * Reads WorldState for scene context. Listens to ModeController for
 * scene switching with 500ms camera fade transitions.
 *
 * Scenes are decoupled from narrative logic — they only visualize state.
 */

import Phaser from 'phaser';
import { HomeScene } from './HomeScene.js';
import { MODE } from './ModeController.js';
import { LOCATION_TYPE } from './WorldState.js';

// ─── Internal resolution (pixel art canvas) ─────────────────────────────────

const GAME_WIDTH = 384;
const GAME_HEIGHT = 216;
const FADE_MS = 500;

// ─── Palette ────────────────────────────────────────────────────────────────

export const PALETTE = {
  // Earth tones
  ochre:      0xb5945a,
  slate:      0x6b7b8d,
  ash:        0x8a8a7a,
  soil:       0x5c4a3a,
  clay:       0x9e7e5e,
  stone:      0x7a7a6e,
  darkStone:  0x4a4a40,

  // Sky
  skyDay:     0x8aabc4,
  skyDawn:    0xc4946e,
  skyDusk:    0x8a6a5a,
  skyNight:   0x1a1a2e,

  // Light
  amber:      0xd4a050,
  warmLight:  0xe8c080,
  candle:     0xf0c060,
  candleDim:  0xd0a040,

  // Vegetation
  grass:      0x6a7a4a,
  grassDark:  0x4a5a3a,
  moss:       0x5a6a3a,

  // Character
  neyCloak:   0x6e5a46,
  neySkin:    0xc4a080,
  neyHair:    0x3a3028,

  // UI
  black:      0x0a0a0f,
  outline:    0x1a1a14,
  white:      0xc4b99a,
};

export class PhaserApp {
  /**
   * @param {import('./ModeController.js').ModeController} modeController
   * @param {import('./WorldState.js').WorldState} worldState
   */
  constructor(modeController, worldState) {
    this.modeController = modeController;
    this.worldState = worldState;
    this.game = null;
    this.currentSceneKey = null;
  }

  /**
   * Create the Phaser game instance and mount to #game div.
   */
  create() {
    this.game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: 'game',
      width: GAME_WIDTH,
      height: GAME_HEIGHT,
      pixelArt: true,
      roundPixels: true,
      antialias: false,
      backgroundColor: PALETTE.black,
      scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH,
      },
      scene: [HomeScene],
    });

    // Pass references to all scenes via the registry
    this.game.registry.set('worldState', this.worldState);
    this.game.registry.set('modeController', this.modeController);
    this.game.registry.set('palette', PALETTE);

    // Start with HomeScene (default)
    this.currentSceneKey = 'HomeScene';

    // Listen for mode changes
    this.modeController.on('enter:DAYLIGHT', () => this._onModeChange(MODE.DAYLIGHT));
    this.modeController.on('enter:DISCONNECTED', () => this._onModeChange(MODE.DISCONNECTED));
    this.modeController.on('enter:QUEST', () => this._onModeChange(MODE.QUEST));

    // Handle window resize for full-window fit
    window.addEventListener('resize', () => {
      if (this.game) this.game.scale.refresh();
    });

    console.log(`[PhaserApp] Created. ${GAME_WIDTH}x${GAME_HEIGHT} pixel-perfect.`);
  }

  /**
   * Switch scene based on location type.
   */
  switchToLocation(locationType) {
    const sceneKey = this._sceneKeyForLocation(locationType);
    if (sceneKey === this.currentSceneKey) return;
    this._transitionTo(sceneKey);
  }

  // ─── Private ────────────────────────────────────────────────────────────────

  _onModeChange(mode) {
    const scene = this.game?.scene?.getScene(this.currentSceneKey);
    if (!scene) return;

    // Apply mode-specific tint via the scene's setModeTint method
    if (scene.setModeTint) {
      scene.setModeTint(mode);
    }
  }

  _transitionTo(sceneKey) {
    const currentScene = this.game?.scene?.getScene(this.currentSceneKey);
    if (!currentScene) return;

    // Fade out current scene
    currentScene.cameras.main.fadeOut(FADE_MS, 0x0a, 0x0a, 0x0f);

    currentScene.cameras.main.once('camerafadeoutcomplete', () => {
      this.game.scene.stop(this.currentSceneKey);
      this.game.scene.start(sceneKey);
      this.currentSceneKey = sceneKey;

      const newScene = this.game.scene.getScene(sceneKey);
      if (newScene) {
        newScene.cameras.main.fadeIn(FADE_MS, 0x0a, 0x0a, 0x0f);
      }
    });
  }

  _sceneKeyForLocation(locationType) {
    // For now, all locations use HomeScene as the base.
    // Additional scenes (MarketScene, TavernScene, etc.) will be
    // added and registered here as they're built.
    const map = {
      [LOCATION_TYPE.HOME]: 'HomeScene',
    };
    return map[locationType] || 'HomeScene';
  }

  destroy() {
    if (this.game) {
      this.game.destroy(true);
      this.game = null;
    }
  }
}
