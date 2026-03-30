/**
 * ModeController.js
 * 
 * The clock layer. Everything in ChronicleSync depends on this.
 * Manages the three mode states and fires callbacks on transition.
 * 
 * MODES:
 *   DAYLIGHT     — Midnight to 8pm. GPS mirrors Ney's world.
 *   DISCONNECTED — 8pm to midnight. He's autonomous. Sparse signals.
 *   QUEST        — User en route to fulfill a need. He's "away."
 */

export const MODE = {
  DAYLIGHT: 'DAYLIGHT',
  DISCONNECTED: 'DISCONNECTED',
  QUEST: 'QUEST',
};

const DISCONNECTED_START_HOUR = 20; // 8pm
const DISCONNECTED_END_HOUR = 0;    // midnight

export class ModeController {
  constructor() {
    this.currentMode = null;
    this.listeners = new Map();
    this.checkInterval = null;
    this.questActive = false;
  }

  /**
   * Start the clock. Checks mode every minute.
   */
  start() {
    this._evaluateMode();
    this.checkInterval = setInterval(() => this._evaluateMode(), 60_000);
    console.log('[ChronicleSync] ModeController started. Mode:', this.currentMode);
  }

  stop() {
    if (this.checkInterval) clearInterval(this.checkInterval);
  }

  /**
   * Register a callback for mode transitions.
   * @param {string} event - 'enter:DAYLIGHT' | 'enter:DISCONNECTED' | 'enter:QUEST' | 'exit:QUEST'
   * @param {Function} callback
   */
  on(event, callback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }
    this.listeners.get(event).push(callback);
  }

  /**
   * Begin quest mode. Overrides daylight.
   * @param {number} durationMs - How long the quest window is
   */
  beginQuest(durationMs) {
    if (this.currentMode === MODE.DISCONNECTED) return; // No quests during disconnect
    this.questActive = true;
    this._setMode(MODE.QUEST);

    // Auto-resolve quest after duration
    setTimeout(() => {
      this.resolveQuest();
    }, durationMs);
  }

  /**
   * Fulfill the quest. Return to daylight.
   */
  resolveQuest() {
    if (!this.questActive) return;
    this.questActive = false;
    this._emit('exit:QUEST', { resolvedAt: new Date() });
    this._evaluateMode(); // Re-evaluate clock state
  }

  getMode() {
    return this.currentMode;
  }

  isDisconnected() {
    return this.currentMode === MODE.DISCONNECTED;
  }

  isDaylight() {
    return this.currentMode === MODE.DAYLIGHT;
  }

  isQuest() {
    return this.currentMode === MODE.QUEST;
  }

  // ─── Private ────────────────────────────────────────────────────────────────

  _evaluateMode() {
    // Quest overrides clock
    if (this.questActive) {
      if (this.currentMode !== MODE.QUEST) this._setMode(MODE.QUEST);
      return;
    }

    const hour = new Date().getHours();
    const isDisconnectedWindow =
      hour >= DISCONNECTED_START_HOUR || hour < DISCONNECTED_END_HOUR;

    const targetMode = isDisconnectedWindow ? MODE.DISCONNECTED : MODE.DAYLIGHT;

    if (this.currentMode !== targetMode) {
      this._setMode(targetMode);
    }
  }

  _setMode(mode) {
    const previous = this.currentMode;
    this.currentMode = mode;

    console.log(`[ChronicleSync] Mode: ${previous} → ${mode}`);
    this._emit(`enter:${mode}`, { previous, timestamp: new Date() });
  }

  _emit(event, data) {
    const handlers = this.listeners.get(event) || [];
    handlers.forEach(fn => fn(data));
  }
}
