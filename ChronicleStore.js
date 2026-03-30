/**
 * ChronicleStore.js
 *
 * Firebase Firestore sync layer.
 * Reads/writes WorldState to a single Firestore document.
 * Handles initial load, periodic saves, and event-driven saves.
 *
 * Document path: chronicles/{userId}
 *
 * The store is passive — it doesn't drive logic.
 * WorldState is the in-memory truth; Firestore is the durable copy.
 */

import { initializeApp } from 'firebase/app';
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  serverTimestamp,
} from 'firebase/firestore';

// Auto-save interval: every 5 minutes (aligned with GPS cadence)
const AUTO_SAVE_MS = 300_000;

export class ChronicleStore {
  /**
   * @param {Object} firebaseConfig - Firebase config object from .env
   * @param {import('./WorldState.js').WorldState} worldState
   * @param {string} userId - Unique user/device identifier
   */
  constructor(firebaseConfig, worldState, userId = 'default') {
    this.worldState = worldState;
    this.userId = userId;

    this.app = initializeApp(firebaseConfig);
    this.db = getFirestore(this.app);
    this.docRef = doc(this.db, 'chronicles', this.userId);

    this.autoSaveTimer = null;
    this.unsubscribeSnapshot = null;
    this.loaded = false;
    this.saving = false;
  }

  /**
   * Load world state from Firestore.
   * If no document exists, the current WorldState defaults are kept
   * and a new document is created on first save.
   */
  async load() {
    try {
      const snapshot = await getDoc(this.docRef);

      if (snapshot.exists()) {
        this.worldState.fromFirestore(snapshot.data());
        console.log('[ChronicleStore] World state loaded from Firestore.');
      } else {
        console.log('[ChronicleStore] No existing state — starting fresh.');
      }

      this.loaded = true;
    } catch (err) {
      console.error('[ChronicleStore] Load failed:', err);
      // Continue with default WorldState — the app works offline
      this.loaded = true;
    }
  }

  /**
   * Start auto-saving and optional real-time sync.
   */
  start() {
    // Periodic auto-save
    this.autoSaveTimer = setInterval(() => this.save(), AUTO_SAVE_MS);

    console.log(`[ChronicleStore] Auto-save every ${AUTO_SAVE_MS / 1000}s.`);
  }

  /**
   * Listen for real-time updates from Firestore.
   * Useful for multi-device sync (e.g., phone + desktop).
   * Call this separately — not all setups need it.
   */
  startRealtimeSync() {
    this.unsubscribeSnapshot = onSnapshot(
      this.docRef,
      (snapshot) => {
        if (!snapshot.exists()) return;
        // Don't overwrite during a save — avoid feedback loop
        if (this.saving) return;

        const data = snapshot.data();
        // Only apply remote updates if they're newer
        const remoteTimestamp = data._lastSaved?.toMillis?.() || 0;
        const localTimestamp = this._lastSaveTime || 0;

        if (remoteTimestamp > localTimestamp) {
          this.worldState.fromFirestore(data);
          console.log('[ChronicleStore] Real-time sync applied.');
        }
      },
      (err) => {
        console.warn('[ChronicleStore] Snapshot listener error:', err);
      },
    );
  }

  /**
   * Save current WorldState to Firestore.
   * Called automatically on interval, and can be called manually
   * after significant events.
   */
  async save() {
    if (!this.loaded) return; // Don't save before initial load
    if (this.saving) return;  // Prevent concurrent saves

    this.saving = true;

    try {
      const data = {
        ...this.worldState.toFirestore(),
        _lastSaved: serverTimestamp(),
        _userId: this.userId,
      };

      await setDoc(this.docRef, data, { merge: true });
      this._lastSaveTime = Date.now();
    } catch (err) {
      console.error('[ChronicleStore] Save failed:', err);
    } finally {
      this.saving = false;
    }
  }

  /**
   * Force-save and stop all background activity.
   * Call on app unload / visibility change.
   */
  async shutdown() {
    if (this.autoSaveTimer) clearInterval(this.autoSaveTimer);
    if (this.unsubscribeSnapshot) this.unsubscribeSnapshot();

    // Final save
    await this.save();
    console.log('[ChronicleStore] Shutdown complete.');
  }
}
