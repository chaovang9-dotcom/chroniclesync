/**
 * PlaceClassifier.js
 *
 * Takes a GPS coordinate and resolves it to a game location type
 * using the Google Places API (Nearby Search).
 *
 * Caches aggressively — same placeId = no new API call.
 * Falls back to UNKNOWN for unrecognized place types.
 */

import { PLACE_TYPE_MAP, LOCATION_TYPE } from './WorldState.js';

// Radius for nearby search (meters). Tight radius keeps results relevant.
const SEARCH_RADIUS = 100;

// How long a cached classification stays valid (1 hour)
const CACHE_TTL = 3_600_000;

export class PlaceClassifier {
  /**
   * @param {string} apiKey - Google Maps API key
   * @param {Object} worldState - WorldState instance for first-visit detection
   */
  constructor(apiKey, worldState) {
    this.apiKey = apiKey;
    this.worldState = worldState;

    // Cache: placeId → { locationType, name, placeId, cachedAt }
    this.cache = new Map();

    // Home location — set by the user or inferred from overnight stays.
    // { lat, lng } or null
    this.homeLocation = null;

    // Work location — similarly set or inferred.
    this.workLocation = null;

  }

  /**
   * Set the user's home coordinates. GPS readings within 150m
   * of this point are classified as HOME without an API call.
   */
  setHome(lat, lng) {
    this.homeLocation = { lat, lng };
  }

  /**
   * Set the user's work coordinates.
   */
  setWork(lat, lng) {
    this.workLocation = { lat, lng };
  }

  /**
   * Classify a GPS position into a game location type.
   * @param {{ lat: number, lng: number }} position
   * @returns {Promise<{ locationType: string, name: string|null, placeId: string|null, isFirstVisit: boolean }>}
   */
  async classify(position) {
    // 1. Check home/work proximity first (no API call needed)
    const knownLocation = this._checkKnownLocations(position);
    if (knownLocation) return knownLocation;

    // 2. Check if we've recently classified a place near this position
    const cached = this._findCachedNearby(position);
    if (cached) return cached;

    // 3. Hit the Google Places API
    try {
      const places = await this._nearbySearch(position.lat, position.lng);

      if (places.length === 0) {
        return this._result(LOCATION_TYPE.TRAVEL, null, null);
      }

      const place = places[0];
      const locationType = this._mapPlaceType(place.types || []);
      const placeId = place.id;
      const name = place.displayName;

      // Cache the result
      this.cache.set(placeId, {
        locationType,
        name,
        placeId,
        lat: position.lat,
        lng: position.lng,
        cachedAt: Date.now(),
      });

      const isFirstVisit = this.worldState.isFirstVisit(placeId);

      return {
        locationType: isFirstVisit ? LOCATION_TYPE.UNKNOWN : locationType,
        resolvedType: locationType, // the real type, even on first visit
        name,
        placeId,
        isFirstVisit,
      };
    } catch (err) {
      console.error('[PlaceClassifier] API error:', err);
      // On failure, assume travel rather than blocking the system
      return this._result(LOCATION_TYPE.TRAVEL, null, null);
    }
  }

  // ─── Private ────────────────────────────────────────────────────────────────

  /**
   * Check if position is near a known fixed location (home/work).
   */
  _checkKnownLocations(position) {
    if (this.homeLocation) {
      const dist = this._distance(position, this.homeLocation);
      if (dist < 150) {
        return this._result(LOCATION_TYPE.HOME, 'Home', 'home');
      }
    }

    if (this.workLocation) {
      const dist = this._distance(position, this.workLocation);
      if (dist < 150) {
        return this._result(LOCATION_TYPE.WORK, 'Work', 'work');
      }
    }

    return null;
  }

  /**
   * Look for a recently cached place within 100m of this position.
   */
  _findCachedNearby(position) {
    const now = Date.now();

    for (const [placeId, entry] of this.cache) {
      // Expire stale entries
      if (now - entry.cachedAt > CACHE_TTL) {
        this.cache.delete(placeId);
        continue;
      }

      const dist = this._distance(position, entry);
      if (dist < SEARCH_RADIUS) {
        const isFirstVisit = this.worldState.isFirstVisit(placeId);
        return {
          locationType: isFirstVisit ? LOCATION_TYPE.UNKNOWN : entry.locationType,
          resolvedType: entry.locationType,
          name: entry.name,
          placeId,
          isFirstVisit,
        };
      }
    }

    return null;
  }

  /**
   * Query Google Places Nearby Search via the new Place class API.
   * Uses google.maps.importLibrary('places') and Place.searchNearby().
   */
  async _nearbySearch(lat, lng) {
    const { Place } = await google.maps.importLibrary('places');
    const request = {
      fields: ['id', 'types', 'displayName'],
      locationRestriction: {
        center: { lat, lng },
        radius: SEARCH_RADIUS,
      },
      maxResultCount: 5,
    };
    const { places } = await Place.searchNearby(request);
    return places || [];
  }

  /**
   * Map an array of Google Place types to a single game LOCATION_TYPE.
   * First match wins (order of the map matters).
   */
  _mapPlaceType(types) {
    for (const type of types) {
      if (PLACE_TYPE_MAP[type]) {
        return PLACE_TYPE_MAP[type];
      }
    }
    return LOCATION_TYPE.UNKNOWN;
  }

  /**
   * Haversine distance in meters between two { lat, lng } points.
   */
  _distance(a, b) {
    const R = 6_371_000;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(b.lat - a.lat);
    const dLng = toRad(b.lng - a.lng);
    const sinLat = Math.sin(dLat / 2);
    const sinLng = Math.sin(dLng / 2);
    const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  /**
   * Build a standard classification result.
   */
  _result(locationType, name, placeId) {
    return {
      locationType,
      resolvedType: locationType,
      name,
      placeId,
      isFirstVisit: placeId ? this.worldState.isFirstVisit(placeId) : false,
    };
  }
}
