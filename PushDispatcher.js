/**
 * PushDispatcher.js
 *
 * Delivers narrative dispatches to the user. Handles:
 *   - Service worker registration and push permission
 *   - Standard push notifications (2-4 sentence dispatches)
 *   - Long-form reading view (attractor fires, epoch accomplishments)
 *   - Graceful fallback when push is denied
 *
 * Does NOT generate narrative — only delivers what NarrativeEngine produces.
 */

// ─── Dispatch Types ─────────────────────────────────────────────────────────

export const DISPATCH_TYPE = {
  DAYLIGHT:     'DAYLIGHT',
  DISCONNECTED: 'DISCONNECTED',
  QUEST:        'QUEST',
  LONG_FORM:    'LONG_FORM',
};

// Triggers that produce long-form output (must open reading view, not push)
const LONG_FORM_TRIGGERS = new Set([
  'ATTRACTOR_FIRES',
  'EPOCH_ACCOMPLISHMENT',
  'CONVERGENCE',
]);

// Icon paths per dispatch type
const ICONS = {
  [DISPATCH_TYPE.DAYLIGHT]:     '/assets/icons/daylight-192.png',
  [DISPATCH_TYPE.DISCONNECTED]: '/assets/icons/disconnected-192.png',
  [DISPATCH_TYPE.QUEST]:        '/assets/icons/quest-192.png',
  [DISPATCH_TYPE.LONG_FORM]:    '/assets/icons/longform-192.png',
};

// Badge (small monochrome icon shown in status bar on mobile)
const BADGES = {
  [DISPATCH_TYPE.DAYLIGHT]:     '/assets/icons/badge-daylight.png',
  [DISPATCH_TYPE.DISCONNECTED]: '/assets/icons/badge-disconnected.png',
  [DISPATCH_TYPE.QUEST]:        '/assets/icons/badge-quest.png',
  [DISPATCH_TYPE.LONG_FORM]:    '/assets/icons/badge-longform.png',
};

export class PushDispatcher {
  /**
   * @param {Object} worldState - WorldState instance (fallback storage)
   * @param {Object} opts
   * @param {string} opts.vapidPublicKey - VAPID public key from .env
   * @param {string} [opts.swPath] - Service worker path (default: '/sw.js')
   */
  constructor(worldState, { vapidPublicKey, swPath = '/sw.js' }) {
    this.worldState = worldState;
    this.vapidPublicKey = vapidPublicKey;
    this.swPath = swPath;

    this.swRegistration = null;
    this.permissionGranted = false;
    this.ready = false;

    // In-app reading view callback (set by PhaserApp or UI layer)
    this._onLongForm = null;

    // Undelivered dispatches (permission denied or errors)
    this.pendingDispatches = [];
  }

  /**
   * Initialize: register service worker, request notification permission.
   * Call once on app startup.
   */
  async init() {
    if (!('serviceWorker' in navigator)) {
      console.warn('[PushDispatcher] Service workers not supported.');
      return;
    }

    try {
      this.swRegistration = await navigator.serviceWorker.register(this.swPath);
      console.log('[PushDispatcher] Service worker registered.');
    } catch (err) {
      console.error('[PushDispatcher] SW registration failed:', err);
      return;
    }

    await this._requestPermission();
    this.ready = true;
    console.log(`[PushDispatcher] Ready. Permission: ${this.permissionGranted ? 'granted' : 'denied'}.`);
  }

  /**
   * Register a callback for long-form dispatches.
   * The UI layer calls this to receive long-form text for a reading view.
   * @param {Function} callback - Receives { title, body, trigger, timestamp }
   */
  onLongFormDispatch(callback) {
    this._onLongForm = callback;
  }

  /**
   * Dispatch a narrative to the user.
   * @param {Object} opts
   * @param {string} opts.body - The narrative text from NarrativeEngine
   * @param {string} opts.trigger - The trigger type that produced this dispatch
   * @param {string} [opts.type] - DISPATCH_TYPE override (auto-detected from trigger if omitted)
   */
  async send({ body, trigger, type }) {
    const dispatchType = type || this._inferType(trigger);
    const timestamp = new Date().toISOString();

    // Long-form dispatches go to the reading view, not push
    if (dispatchType === DISPATCH_TYPE.LONG_FORM) {
      this._deliverLongForm({ body, trigger, timestamp });
      return;
    }

    // Standard push notification
    const payload = {
      title: 'Ney',
      body,
      type: dispatchType,
      trigger,
      timestamp,
    };

    if (this.permissionGranted && this.swRegistration) {
      try {
        await this._showNotification(payload);
        return;
      } catch (err) {
        console.error('[PushDispatcher] Notification failed:', err);
        // Fall through to fallback
      }
    }

    // Fallback: store for in-app reading
    this._fallback(payload);
  }

  /**
   * Get all undelivered dispatches (for in-app display).
   * Clears the pending queue.
   */
  drainPending() {
    const dispatches = [...this.pendingDispatches];
    this.pendingDispatches = [];
    return dispatches;
  }

  // ─── Private ────────────────────────────────────────────────────────────────

  async _requestPermission() {
    if (!('Notification' in window)) {
      console.warn('[PushDispatcher] Notifications API not available.');
      this.permissionGranted = false;
      return;
    }

    if (Notification.permission === 'granted') {
      this.permissionGranted = true;
      return;
    }

    if (Notification.permission === 'denied') {
      console.log('[PushDispatcher] Notification permission previously denied.');
      this.permissionGranted = false;
      return;
    }

    // Permission is 'default' — ask the user
    try {
      const result = await Notification.requestPermission();
      this.permissionGranted = result === 'granted';
    } catch (err) {
      console.error('[PushDispatcher] Permission request failed:', err);
      this.permissionGranted = false;
    }
  }

  async _showNotification(payload) {
    const { title, body, type, trigger, timestamp } = payload;

    const options = {
      body,
      icon: ICONS[type] || ICONS[DISPATCH_TYPE.DAYLIGHT],
      badge: BADGES[type] || BADGES[DISPATCH_TYPE.DAYLIGHT],
      tag: `ney-${trigger}-${Date.now()}`,
      renotify: true,
      silent: type === DISPATCH_TYPE.DISCONNECTED, // Disconnected signals are quiet
      data: { trigger, timestamp, type },
      // Vibration pattern: short pulse for most, nothing for disconnected
      vibrate: type === DISPATCH_TYPE.DISCONNECTED ? [] : [100, 50, 100],
    };

    await this.swRegistration.showNotification(title, options);
  }

  _deliverLongForm({ body, trigger, timestamp }) {
    const dispatch = {
      title: 'Ney',
      body,
      trigger,
      timestamp,
      type: DISPATCH_TYPE.LONG_FORM,
    };

    if (this._onLongForm) {
      this._onLongForm(dispatch);
    } else {
      // No reading view registered yet — store for later
      this._fallback(dispatch);
    }
  }

  _fallback(payload) {
    console.log(`[PushDispatcher] Fallback — storing dispatch (${payload.trigger}):`, payload.body.substring(0, 80));

    this.pendingDispatches.push(payload);

    // Also log to WorldState so it persists across sessions
    this.worldState.logEvent({
      type: 'undelivered_dispatch',
      trigger: payload.trigger,
      text: payload.body,
      dispatchType: payload.type,
    });
  }

  /**
   * Infer DISPATCH_TYPE from trigger name.
   */
  _inferType(trigger) {
    if (LONG_FORM_TRIGGERS.has(trigger)) {
      return DISPATCH_TYPE.LONG_FORM;
    }
    if (trigger === 'DISCONNECTED_OPEN' || trigger === 'DISCONNECTED_TRANSMISSION') {
      return DISPATCH_TYPE.DISCONNECTED;
    }
    if (trigger === 'QUEST_DEPARTURE') {
      return DISPATCH_TYPE.QUEST;
    }
    return DISPATCH_TYPE.DAYLIGHT;
  }
}
