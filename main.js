/**
 * main.js
 *
 * App entry point. Wires the full ChronicleSync pipeline:
 *
 *   Clock → GPS → PlaceClassifier → TriggerDetector + BoostDetector
 *                                         ↓
 *                                   NarrativeEngine → PushDispatcher
 *                                         ↓
 *                                     WorldState ↔ ChronicleStore (Firestore)
 *
 * Build order per CLAUDE.md:
 *   1. Clock (ModeController)
 *   2. GPS (GPSWatcher)
 *   3. PlaceClassifier
 *   4. State (WorldState + ChronicleStore)
 *   5. NarrativeEngine
 *   6. PushDispatcher
 *   7. TriggerDetector + BoostDetector
 *   8. Phaser (deferred — decoupled from narrative)
 */

import { ModeController } from './ModeController.js';
import { GPSWatcher } from './GPSWatcher.js';
import { PlaceClassifier } from './PlaceClassifier.js';
import { WorldState } from './WorldState.js';
import { ChronicleStore } from './ChronicleStore.js';
import { NarrativeEngine } from './NarrativeEngine.js';
import { PushDispatcher } from './PushDispatcher.js';
import { TriggerDetector } from './TriggerDetector.js';
import { BoostDetector } from './BoostDetector.js';
import { PhaserApp } from './PhaserApp.js';
import { Panel } from './Panel.js';

// ─── Config from environment ────────────────────────────────────────────────

const FIREBASE_CONFIG = {
  apiKey:            import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain:        import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId:         import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket:     import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId:             import.meta.env.VITE_FIREBASE_APP_ID,
};

const ANTHROPIC_API_KEY    = import.meta.env.VITE_ANTHROPIC_API_KEY;
const GOOGLE_MAPS_API_KEY  = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
const OPENWEATHER_API_KEY  = import.meta.env.VITE_OPENWEATHER_API_KEY;
const VAPID_PUBLIC_KEY     = import.meta.env.VITE_VAPID_PUBLIC_KEY;

// ─── Bootstrap ──────────────────────────────────────────────────────────────

async function boot() {
  console.log('[ChronicleSync] Booting...');

  // ── 1. State layer ──────────────────────────────────────────────────────
  const worldState = new WorldState();
  const store = new ChronicleStore(FIREBASE_CONFIG, worldState);

  // Load persisted state before anything else reads WorldState
  await store.load();
  store.start();

  // ── 2. Clock layer ──────────────────────────────────────────────────────
  const modeController = new ModeController();

  // ── 3. Location layer ───────────────────────────────────────────────────
  // Load Google Maps JS SDK (needed by PlaceClassifier)
  if (GOOGLE_MAPS_API_KEY && window.__loadGoogleMaps) {
    try {
      await window.__loadGoogleMaps(GOOGLE_MAPS_API_KEY);
      console.log('[ChronicleSync] Google Maps JS SDK loaded.');
    } catch (err) {
      console.warn('[ChronicleSync] Google Maps SDK failed to load:', err.message);
    }
  }

  const gpsWatcher = new GPSWatcher(modeController);
  const placeClassifier = new PlaceClassifier(GOOGLE_MAPS_API_KEY, worldState);

  // Set home/work if stored in WorldState from a previous session
  if (worldState.sessionStartLocation) {
    placeClassifier.setHome(
      worldState.sessionStartLocation.lat,
      worldState.sessionStartLocation.lng,
    );
  }

  // ── 4. Narrative layer ──────────────────────────────────────────────────
  const narrativeEngine = new NarrativeEngine(ANTHROPIC_API_KEY, worldState);

  // ── 5. Delivery layer ──────────────────────────────────────────────────
  const pushDispatcher = new PushDispatcher(worldState, {
    vapidPublicKey: VAPID_PUBLIC_KEY,
  });

  // Wire NarrativeEngine output → PushDispatcher
  const originalGenerate = narrativeEngine.generate.bind(narrativeEngine);
  narrativeEngine.generate = async function (trigger, context) {
    const text = await originalGenerate(trigger, context);
    if (text) {
      await pushDispatcher.send({ body: text, trigger });
    }
    return text;
  };

  // ── 6. Detection layer ─────────────────────────────────────────────────
  const boostDetector = new BoostDetector({
    gpsWatcher,
    placeClassifier,
    narrativeEngine,
    worldState,
    weatherApiKey: OPENWEATHER_API_KEY,
  });

  const triggerDetector = new TriggerDetector({
    modeController,
    gpsWatcher,
    placeClassifier,
    narrativeEngine,
    worldState,
    boostDetector,
  });

  // ── 7. Start everything (order matters) ────────────────────────────────
  //    Clock first — downstream listeners register before events fire.
  //    GPS last — its first poll triggers the cascade.
  modeController.start();
  await pushDispatcher.init();
  boostDetector.start();
  triggerDetector.start();
  gpsWatcher.start();

  // ── 8. Visual layer (Phaser) ─────────────────────────────────────────
  const phaserApp = new PhaserApp(modeController, worldState);
  phaserApp.create();

  // ── 9. UI overlay ──────────────────────────────────────────────────────
  const panel = new Panel();
  panel.init();

  console.log('[ChronicleSync] All systems online.');
  console.log(`[ChronicleSync] Mode: ${modeController.getMode()}`);
  console.log(`[ChronicleSync] Epoch: ${worldState.epoch} — ${worldState.epochTitle}`);

  // ── 8. Lifecycle hooks ─────────────────────────────────────────────────

  // Save state when app goes to background (mobile)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      store.save();
    }
  });

  // Final save on unload
  window.addEventListener('beforeunload', () => {
    store.save();
  });

  // ── 10. Expose for debugging ────────────────────────────────────────────
  window.__chronicle = {
    worldState,
    modeController,
    narrativeEngine,
    pushDispatcher,
    triggerDetector,
    boostDetector,
    store,
    gpsWatcher,
    placeClassifier,
    phaserApp,
  };
}

// ─── Launch ─────────────────────────────────────────────────────────────────

boot().catch((err) => {
  console.error('[ChronicleSync] Fatal boot error:', err);
});
