/**
 * TriggerDetector.js
 *
 * Listens to ModeController transitions and GPSWatcher location updates,
 * classifies them via PlaceClassifier, and decides which NarrativeEngine
 * trigger to fire. This is the decision layer — it does not generate
 * narrative, only selects triggers and passes context.
 *
 * Trigger rules:
 *   - Mode → DISCONNECTED:           DISCONNECTED_OPEN
 *   - Mode → DAYLIGHT from DISCON:   RECONNECTION, then MORNING_AFTER on next GPS
 *   - Location change:                LOCATION_CHANGE (or BOOST_FIRST_VISIT)
 *   - Same location 3+ hours:         BOOST_LONG_STAY
 *   - Time crosses 10pm in DAYLIGHT:  BOOST_LATE_NIGHT
 *   - First GPS after 6am:            MORNING
 *   - Low resource in WorldState:      NEED_REQUEST (max once/24hrs per resource)
 */

import { TRIGGER } from './NarrativeEngine.js';
import { MODE } from './ModeController.js';

// ─── Constants ────────────────────────────────────────────────────────────────

const LONG_STAY_MS = 10_800_000;        // 3 hours
const LATE_NIGHT_HOUR = 22;             // 10pm
const MORNING_EARLIEST_HOUR = 6;        // Don't fire MORNING before 6am
const NEED_COOLDOWN_MS = 86_400_000;    // 24 hours per resource
const LONG_STAY_CHECK_MS = 300_000;     // Check every 5 min (matches GPS interval)

export class TriggerDetector {
  /**
   * @param {Object} opts
   * @param {import('./ModeController.js').ModeController} opts.modeController
   * @param {import('./GPSWatcher.js').GPSWatcher} opts.gpsWatcher
   * @param {import('./PlaceClassifier.js').PlaceClassifier} opts.placeClassifier
   * @param {import('./NarrativeEngine.js').NarrativeEngine} opts.narrativeEngine
   * @param {import('./WorldState.js').WorldState} opts.worldState
   */
  constructor({ modeController, gpsWatcher, placeClassifier, narrativeEngine, worldState, boostDetector }) {
    this.mode = modeController;
    this.gps = gpsWatcher;
    this.classifier = placeClassifier;
    this.engine = narrativeEngine;
    this.worldState = worldState;
    this.boostDetector = boostDetector || null;

    // ─── Internal state ────────────────────────────────────────────────────
    this.morningFired = false;          // Reset at midnight
    this.lateNightFired = false;        // Reset at midnight
    this.pendingMorningAfter = false;   // Set on RECONNECTION, consumed on next GPS
    this.longStayFired = false;         // Reset on location change
    this.longStayTimer = null;

    // Track last NEED_REQUEST time per resource type
    this.lastNeedRequestTime = {};      // { resourceType: timestamp }
  }

  /**
   * Wire up all event listeners and start watching.
   */
  start() {
    // ─── Mode transitions ──────────────────────────────────────────────────
    this.mode.on('enter:DISCONNECTED', (data) => this._onDisconnected(data));
    this.mode.on('enter:DAYLIGHT', (data) => this._onDaylight(data));

    // ─── GPS updates ───────────────────────────────────────────────────────
    this.gps.onLocationUpdate((position) => this._onGPS(position));

    // ─── Long stay check (runs on GPS interval cadence) ────────────────────
    this.longStayTimer = setInterval(() => this._checkLongStay(), LONG_STAY_CHECK_MS);

    // ─── Late night check (check every minute, aligned with ModeController) ─
    this._lateNightTimer = setInterval(() => this._checkLateNight(), 60_000);

    // ─── Reset daily flags at midnight ─────────────────────────────────────
    this.mode.on('enter:DAYLIGHT', () => {
      // DAYLIGHT starts at midnight per ModeController
      // but MORNING should only fire after 6am, so just reset flags here
      this.morningFired = false;
      this.lateNightFired = false;
    });

    console.log('[TriggerDetector] Started.');
  }

  stop() {
    if (this.longStayTimer) clearInterval(this.longStayTimer);
    if (this._lateNightTimer) clearInterval(this._lateNightTimer);
  }

  // ─── Mode Handlers ────────────────────────────────────────────────────────────

  _onDisconnected(_data) {
    const threads = this.worldState.outstanding.length > 0
      ? this.worldState.outstanding.join('; ')
      : 'None open';

    this.engine.generate(TRIGGER.DISCONNECTED_OPEN, {
      stateSummary: `Epoch ${this.worldState.epoch}, ${this.worldState.epochStatus}`,
      activeThreads: threads,
    });
  }

  _onDaylight(data) {
    // Only fire RECONNECTION if coming from DISCONNECTED
    if (data.previous !== MODE.DISCONNECTED) return;

    const transmissions = this.worldState.disconnectedTransmissions;

    this.engine.generate(TRIGGER.RECONNECTION, {
      autonomousDuration: '4 hours',
      attractorProgress: transmissions.length > 0
        ? `${transmissions.length} transmissions intercepted`
        : 'No visible change',
    });

    // Queue MORNING_AFTER for the next GPS event
    this.pendingMorningAfter = true;
  }

  // ─── GPS Handler ──────────────────────────────────────────────────────────────

  async _onGPS(position) {
    // ─── MORNING check (first GPS after 6am) ─────────────────────────────
    if (!this.morningFired && this._isMorningWindow()) {
      this.morningFired = true;
      await this._fireMorning(position);
      // Morning takes priority; skip other triggers this cycle
      return;
    }

    // ─── MORNING_AFTER (queued from reconnection) ────────────────────────
    if (this.pendingMorningAfter) {
      this.pendingMorningAfter = false;
      const transmissions = this.worldState.disconnectedTransmissions;
      const summary = transmissions.length > 0
        ? transmissions.map(t => t.text || t).join(' / ')
        : '[No transmissions captured]';

      await this.engine.generate(TRIGGER.MORNING_AFTER, {
        transmissionSummary: summary,
        attractorProgress: 'No visible movement',
      });
      return;
    }

    // ─── Classify location ───────────────────────────────────────────────
    const classification = await this.classifier.classify(position);
    const { locationType, placeId, isFirstVisit, name } = classification;

    // Notify BoostDetector of every classification (for REGULAR, CONVERGENCE)
    if (this.boostDetector) {
      this.boostDetector.onLocationClassified(classification, position);
    }

    const previousType = this.worldState.currentLocationType;
    const previousDuration = this.worldState.getTimeAtCurrentLocation();
    const locationChanged = locationType !== previousType || placeId !== this.worldState.currentPlaceId;

    if (locationChanged) {
      // Update world state
      this.worldState.setLocation(locationType, placeId);

      // Reset long stay tracking
      this.longStayFired = false;

      // ─── BOOST_FIRST_VISIT takes priority over LOCATION_CHANGE ─────
      if (isFirstVisit && placeId) {
        await this.engine.generate(TRIGGER.BOOST_FIRST_VISIT, {
          locationType,
          time: new Date().toLocaleTimeString(),
          name,
        });
      } else {
        await this.engine.generate(TRIGGER.LOCATION_CHANGE, {
          previousLocationType: previousType || 'Unknown',
          currentLocationType: locationType,
          timeOfDay: new Date().toLocaleTimeString(),
          previousDuration: this._formatDuration(previousDuration),
          name,
        });
      }
    }

    // ─── NEED_REQUEST check (after location handling) ────────────────────
    this._checkNeedRequests();
  }

  // ─── Timed Checks ─────────────────────────────────────────────────────────────

  _checkLongStay() {
    if (this.longStayFired) return;
    if (this.mode.isDisconnected()) return;

    const dwellTime = this.worldState.getTimeAtCurrentLocation();
    if (dwellTime >= LONG_STAY_MS) {
      this.longStayFired = true;
      this.engine.generate(TRIGGER.BOOST_LONG_STAY, {
        duration: this._formatDuration(dwellTime),
        locationType: this.worldState.currentLocationType || 'Unknown',
        time: new Date().toLocaleTimeString(),
      });
    }
  }

  _checkLateNight() {
    if (this.lateNightFired) return;
    if (!this.mode.isDaylight()) return;

    const hour = new Date().getHours();
    if (hour >= LATE_NIGHT_HOUR) {
      this.lateNightFired = true;
      this.engine.generate(TRIGGER.BOOST_LATE_NIGHT, {
        time: new Date().toLocaleTimeString(),
      });
    }
  }

  _checkNeedRequests() {
    const lowResources = this.worldState.getLowResources();
    if (lowResources.length === 0) return;

    const now = Date.now();

    for (const resource of lowResources) {
      const lastFired = this.lastNeedRequestTime[resource.type] || 0;
      if (now - lastFired < NEED_COOLDOWN_MS) continue;

      this.lastNeedRequestTime[resource.type] = now;
      this.engine.generate(TRIGGER.NEED_REQUEST, {
        resourceType: resource.type,
        severity: resource.critical ? 'Critical' : 'Low',
        daysSinceResupply: 'Unknown',
      });

      // Only fire one NEED_REQUEST per GPS cycle to avoid spam
      break;
    }
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────────

  async _fireMorning(position) {
    const now = new Date();
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const month = now.getMonth();
    let season;
    if (month >= 2 && month <= 4) season = 'Spring';
    else if (month >= 5 && month <= 7) season = 'Summer';
    else if (month >= 8 && month <= 10) season = 'Autumn';
    else season = 'Winter';

    await this.engine.generate(TRIGGER.MORNING, {
      day: days[now.getDay()],
      season,
      weather: 'Unknown', // WeatherService integration point
      yesterdaySummary: this._buildYesterdaySummary(),
    });
  }

  _isMorningWindow() {
    const hour = new Date().getHours();
    return hour >= MORNING_EARLIEST_HOUR && hour < 12;
  }

  _buildYesterdaySummary() {
    const dispatches = this.worldState.getRecentDispatchTexts(3);
    if (dispatches.length === 0) return 'No data from yesterday';
    return dispatches.join(' | ');
  }

  _formatDuration(ms) {
    if (!ms || ms <= 0) return 'Unknown';
    const minutes = Math.floor(ms / 60_000);
    if (minutes < 60) return `${minutes} minutes`;
    const hours = Math.floor(minutes / 60);
    const remaining = minutes % 60;
    if (remaining === 0) return `${hours} hour${hours > 1 ? 's' : ''}`;
    return `${hours}h ${remaining}m`;
  }
}
