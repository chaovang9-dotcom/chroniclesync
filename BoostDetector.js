/**
 * BoostDetector.js
 *
 * Watches for real-world patterns that create exceptional narrative moments.
 * Runs alongside TriggerDetector — same interface into NarrativeEngine.
 *
 * Boost types:
 *   FAR_TRAVEL   — 80,000m+ from home. Once per day.
 *   RAIN         — Weather API shows rain/drizzle/thunderstorm. Once per rain event.
 *   REGULAR      — Same placeId visited 3+ times across 3+ different weeks.
 *   CONVERGENCE  — First visit + rain + 8pm-11pm + attractor near. Once ever.
 */

import { GPSWatcher } from './GPSWatcher.js';
import { TRIGGER } from './NarrativeEngine.js';

// ─── Constants (from CLAUDE.md) ──────────────────────────────────────────────

const FAR_TRAVEL_THRESHOLD = 80_000;    // meters (~50 miles)
const WEATHER_POLL_MS = 1_800_000;      // 30 minutes
const REGULAR_VISIT_MIN = 3;            // 3+ visits
const REGULAR_WEEKS_MIN = 3;            // across 3+ different weeks
const CONVERGENCE_HOUR_START = 20;      // 8pm
const CONVERGENCE_HOUR_END = 23;        // 11pm

// Rain-type weather condition IDs from OpenWeatherMap (2xx, 3xx, 5xx)
const RAIN_CONDITION_IDS = new Set([
  // Thunderstorm (2xx)
  200, 201, 202, 210, 211, 212, 221, 230, 231, 232,
  // Drizzle (3xx)
  300, 301, 302, 310, 311, 312, 313, 314, 321,
  // Rain (5xx)
  500, 501, 502, 503, 504, 511, 520, 521, 522, 531,
]);

export class BoostDetector {
  /**
   * @param {Object} opts
   * @param {import('./GPSWatcher.js').GPSWatcher} opts.gpsWatcher
   * @param {import('./PlaceClassifier.js').PlaceClassifier} opts.placeClassifier
   * @param {import('./NarrativeEngine.js').NarrativeEngine} opts.narrativeEngine
   * @param {import('./WorldState.js').WorldState} opts.worldState
   * @param {string} opts.weatherApiKey - OpenWeatherMap API key
   */
  constructor({ gpsWatcher, placeClassifier, narrativeEngine, worldState, weatherApiKey }) {
    this.gps = gpsWatcher;
    this.classifier = placeClassifier;
    this.engine = narrativeEngine;
    this.worldState = worldState;
    this.weatherApiKey = weatherApiKey;

    // ─── State ─────────────────────────────────────────────────────────────
    this.farTravelFiredToday = false;
    this.isRaining = false;             // Current rain state
    this.rainBoostFired = false;        // Fired for this rain event
    this.convergenceFiredEver = false;  // Once, ever

    // Weekly visit log: { placeId: Set<weekKey> }
    this.weeklyVisits = {};

    // Weather state
    this.lastWeather = null;            // Last API response
    this.weatherTimer = null;

    // Daily reset tracker
    this._lastResetDate = null;
  }

  /**
   * Start watching for boost patterns.
   */
  start() {
    // Listen to GPS for far travel + regular place + convergence checks
    this.gps.onLocationUpdate((position) => this._onGPS(position));

    // Start weather polling
    this._pollWeather();
    this.weatherTimer = setInterval(() => this._pollWeather(), WEATHER_POLL_MS);

    console.log('[BoostDetector] Started.');
  }

  stop() {
    if (this.weatherTimer) clearInterval(this.weatherTimer);
  }

  /**
   * Called by TriggerDetector after a location classification completes.
   * This is the hook for REGULAR_PLACE and CONVERGENCE checks which
   * need the classification result.
   *
   * @param {Object} classification - Result from PlaceClassifier.classify()
   * @param {{ lat: number, lng: number }} position - Current GPS position
   */
  onLocationClassified(classification, position) {
    const { placeId, locationType, isFirstVisit } = classification;

    if (placeId) {
      this._checkRegularPlace(placeId, locationType);
    }

    this._checkConvergence(classification, position);
  }

  // ─── GPS Handler ──────────────────────────────────────────────────────────────

  _onGPS(position) {
    this._resetDailyIfNeeded();
    this._checkFarTravel(position);
  }

  // ─── FAR TRAVEL ───────────────────────────────────────────────────────────────

  _checkFarTravel(position) {
    if (this.farTravelFiredToday) return;

    const home = this.classifier.homeLocation;
    if (!home) return; // No home set — can't measure distance

    const distance = GPSWatcher.distanceBetween(position, home);

    if (distance >= FAR_TRAVEL_THRESHOLD) {
      this.farTravelFiredToday = true;

      const distKm = Math.round(distance / 1000);
      const distMiles = Math.round(distance / 1609);

      this.engine.generate(TRIGGER.BOOST_FAR_TRAVEL, {
        distance: `~${distMiles} miles (${distKm} km)`,
        time: new Date().toLocaleTimeString(),
      });
    }
  }

  // ─── RAIN ─────────────────────────────────────────────────────────────────────

  async _pollWeather() {
    const position = this.gps.getLastPosition();
    if (!position) return;
    if (!this.weatherApiKey) return;

    try {
      const url = `https://api.openweathermap.org/data/2.5/weather?lat=${position.lat}&lon=${position.lng}&appid=${this.weatherApiKey}`;
      const res = await fetch(url);
      if (!res.ok) return;

      const data = await res.json();
      this.lastWeather = data;

      const weatherId = data.weather?.[0]?.id;
      const wasRaining = this.isRaining;
      this.isRaining = weatherId != null && RAIN_CONDITION_IDS.has(weatherId);

      // New rain event — reset the fired flag
      if (this.isRaining && !wasRaining) {
        this.rainBoostFired = false;
      }

      // Rain stopped — reset state
      if (!this.isRaining && wasRaining) {
        this.rainBoostFired = false;
      }

      // Fire if raining and not yet fired for this event
      if (this.isRaining && !this.rainBoostFired) {
        this.rainBoostFired = true;

        const description = data.weather?.[0]?.description || 'rain';
        this.engine.generate(TRIGGER.BOOST_RAIN, {
          rainDuration: 'Just began',
          time: new Date().toLocaleTimeString(),
          weatherDescription: description,
        });
      }
    } catch (err) {
      console.warn('[BoostDetector] Weather API error:', err.message);
    }
  }

  // ─── REGULAR PLACE ────────────────────────────────────────────────────────────

  _checkRegularPlace(placeId, locationType) {
    // Record this visit's week
    const weekKey = this._getWeekKey(new Date());

    if (!this.weeklyVisits[placeId]) {
      this.weeklyVisits[placeId] = new Set();
    }
    this.weeklyVisits[placeId].add(weekKey);

    const totalVisits = this.worldState.getVisitCount(placeId);
    const uniqueWeeks = this.weeklyVisits[placeId].size;

    if (totalVisits >= REGULAR_VISIT_MIN && uniqueWeeks >= REGULAR_WEEKS_MIN) {
      this.engine.generate(TRIGGER.BOOST_REGULAR, {
        locationType,
        visitCount: totalVisits,
        weekSpan: uniqueWeeks,
        dayTime: new Date().toLocaleString(),
      });
    }
  }

  // ─── CONVERGENCE (once ever) ──────────────────────────────────────────────────

  _checkConvergence(classification, position) {
    if (this.convergenceFiredEver) return;

    const { isFirstVisit, locationType } = classification;
    if (!isFirstVisit) return;
    if (!this.isRaining) return;

    const hour = new Date().getHours();
    if (hour < CONVERGENCE_HOUR_START || hour >= CONVERGENCE_HOUR_END) return;

    // Check attractor progress — must be 'near' or 'Approaching attractor'
    const status = (this.worldState.epochStatus || '').toLowerCase();
    const attractor = (this.worldState.activeAttractor || '').toLowerCase();
    const isNear = status.includes('approaching') || status.includes('near')
      || attractor.includes('near');
    if (!isNear) return;

    // All four conditions met. Fire once, ever.
    this.convergenceFiredEver = true;

    // Log permanently to WorldState
    this.worldState.logEvent({
      type: 'convergence',
      trigger: 'CONVERGENCE',
      locationType,
      weather: this.lastWeather?.weather?.[0]?.description || 'rain',
      time: new Date().toISOString(),
      hour,
    });

    const weatherDesc = this.lastWeather?.weather?.[0]?.description || 'rain';

    this.engine.generate(TRIGGER.CONVERGENCE, {
      locationType,
      weather: weatherDesc,
      time: new Date().toLocaleTimeString(),
      attractorState: this.worldState.activeAttractor,
      day: new Date().toLocaleDateString(),
    });
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────────

  /**
   * Get a week identifier string (ISO year + week number).
   */
  _getWeekKey(date) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil(((d - yearStart) / 86_400_000 + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  }

  /**
   * Reset daily flags at the start of a new calendar day.
   */
  _resetDailyIfNeeded() {
    const today = new Date().toDateString();
    if (this._lastResetDate !== today) {
      this._lastResetDate = today;
      this.farTravelFiredToday = false;
    }
  }
}
