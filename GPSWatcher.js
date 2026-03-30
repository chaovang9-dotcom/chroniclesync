/**
 * GPSWatcher.js
 *
 * The location layer. Passively polls the browser Geolocation API
 * at the battery-conscious interval defined in CLAUDE.md (5 min).
 *
 * Emits location updates to registered listeners. Does NOT interpret
 * what a location means — that's PlaceClassifier's job.
 *
 * During DISCONNECTED mode, polling pauses entirely.
 */

const GPS_POLL_INTERVAL = 300_000; // 5 minutes in ms

const GEO_OPTIONS = {
  enableHighAccuracy: false, // battery-conscious
  timeout: 30_000,
  maximumAge: 120_000,       // accept a cached position up to 2 min old
};

export class GPSWatcher {
  constructor(modeController) {
    this.modeController = modeController;
    this.pollTimer = null;
    this.listeners = [];
    this.lastPosition = null;
    this.watching = false;
  }

  /**
   * Start passive GPS polling.
   * Hooks into ModeController to pause during DISCONNECTED.
   */
  start() {
    if (!('geolocation' in navigator)) {
      console.warn('[GPSWatcher] Geolocation not available.');
      return;
    }

    this.watching = true;

    // Initial reading
    this._poll();

    // Begin interval
    this._startPolling();

    // Pause polling when disconnected, resume on daylight
    this.modeController.on('enter:DISCONNECTED', () => this._stopPolling());
    this.modeController.on('enter:DAYLIGHT', () => {
      if (this.watching) this._startPolling();
    });

    console.log(`[GPSWatcher] Started. Polling every ${GPS_POLL_INTERVAL / 1000}s.`);
  }

  stop() {
    this.watching = false;
    this._stopPolling();
    console.log('[GPSWatcher] Stopped.');
  }

  /**
   * Register a callback for location updates.
   * @param {Function} callback - Receives { lat, lng, accuracy, timestamp }
   */
  onLocationUpdate(callback) {
    this.listeners.push(callback);
  }

  /**
   * Get the last known position, or null.
   */
  getLastPosition() {
    return this.lastPosition;
  }

  /**
   * Calculate distance in meters between two { lat, lng } points.
   * Uses the Haversine formula.
   */
  static distanceBetween(a, b) {
    const R = 6_371_000; // Earth radius in meters
    const toRad = (deg) => (deg * Math.PI) / 180;

    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);

    const sinLat = Math.sin(dLat / 2);
    const sinLng = Math.sin(dLng / 2);

    const h =
      sinLat * sinLat +
      Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;

    return 2 * R * Math.asin(Math.sqrt(h));
  }

  // ─── Private ────────────────────────────────────────────────────────────────

  _startPolling() {
    this._stopPolling(); // clear any existing timer
    this.pollTimer = setInterval(() => this._poll(), GPS_POLL_INTERVAL);
  }

  _stopPolling() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  _poll() {
    navigator.geolocation.getCurrentPosition(
      (pos) => this._onPosition(pos),
      (err) => this._onError(err),
      GEO_OPTIONS,
    );
  }

  _onPosition(pos) {
    const location = {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      accuracy: pos.coords.accuracy,
      timestamp: pos.timestamp,
    };

    // Skip if position hasn't meaningfully changed (< 50m)
    if (this.lastPosition) {
      const moved = GPSWatcher.distanceBetween(this.lastPosition, location);
      if (moved < 50) {
        return; // no meaningful movement — save battery and API calls
      }
    }

    this.lastPosition = location;
    this._emit(location);
  }

  _onError(err) {
    // Geolocation errors are non-fatal. Log and carry on.
    console.warn(`[GPSWatcher] Geolocation error (${err.code}): ${err.message}`);
  }

  _emit(location) {
    for (const fn of this.listeners) {
      try {
        fn(location);
      } catch (e) {
        console.error('[GPSWatcher] Listener error:', e);
      }
    }
  }
}
