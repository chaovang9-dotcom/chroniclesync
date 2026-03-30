/**
 * WorldState.js
 * 
 * In-memory model of Ney's world state.
 * Single source of truth during a session.
 * Syncs to/from Firebase via ChronicleStore.
 */

export const RESOURCE = {
  FOOD: 'food',
  KNOWLEDGE: 'knowledge',
  MATERIALS: 'materials',
  REST: 'rest',
};

export const LOCATION_TYPE = {
  HOME: 'home',
  MARKET: 'market',
  TAVERN: 'tavern',
  WILD: 'wild',
  TRAVEL: 'travel',
  TRAINING: 'training',
  FEAST: 'feast',
  KNOWLEDGE: 'knowledge',
  SUPPLY: 'supply',
  UNKNOWN: 'unknown', // First visit
  WORK: 'work',
};

// Maps Google Places types → game location types
export const PLACE_TYPE_MAP = {
  grocery_or_supermarket: LOCATION_TYPE.MARKET,
  supermarket: LOCATION_TYPE.MARKET,
  food: LOCATION_TYPE.MARKET,
  cafe: LOCATION_TYPE.TAVERN,
  coffee: LOCATION_TYPE.TAVERN,
  bar: LOCATION_TYPE.TAVERN,
  restaurant: LOCATION_TYPE.FEAST,
  park: LOCATION_TYPE.WILD,
  natural_feature: LOCATION_TYPE.WILD,
  gym: LOCATION_TYPE.TRAINING,
  library: LOCATION_TYPE.KNOWLEDGE,
  book_store: LOCATION_TYPE.KNOWLEDGE,
  hardware_store: LOCATION_TYPE.SUPPLY,
  home: LOCATION_TYPE.HOME,
  work: LOCATION_TYPE.WORK,
};

export class WorldState {
  constructor() {
    this.reset();
  }

  reset() {
    // Clock
    this.epoch = 1;
    this.epochTitle = 'What the Ground Remembers';
    this.epochStatus = 'Beginning';
    this.daysConnected = 0;

    // Location
    this.currentLocationType = null;
    this.previousLocationType = null;
    this.currentPlaceId = null;
    this.locationEnteredAt = null;

    // Resources (0.0 → 1.0)
    this.resources = {
      [RESOURCE.FOOD]: 1.0,
      [RESOURCE.KNOWLEDGE]: 0.8,
      [RESOURCE.MATERIALS]: 0.7,
      [RESOURCE.REST]: 1.0,
    };

    // Relationships
    this.relationships = {}; // { npcName: { standing, history[] } }

    // World
    this.discoveries = new Set();   // Place IDs visited
    this.namedThings = [];          // { type, name, namedAt }
    this.outstanding = [];          // Open threads

    // Active attractor
    this.activeAttractor = 'ATTRACTOR_A'; // Staying

    // Chronicle log (last 20 events for context)
    this.recentLog = [];

    // Boost tracking
    this.visitCounts = {};          // { placeId: count }
    this.lastVisitDates = {};       // { placeId: timestamp }
    this.sessionStartLocation = null;
    this.sessionStartTime = null;

    // Disconnected window
    this.disconnectedTransmissions = [];
  }

  // ─── Location ───────────────────────────────────────────────────────────────

  setLocation(locationType, placeId) {
    this.previousLocationType = this.currentLocationType;
    this.currentLocationType = locationType;
    this.currentPlaceId = placeId;
    this.locationEnteredAt = Date.now();

    // Track visits
    if (placeId) {
      this.visitCounts[placeId] = (this.visitCounts[placeId] || 0) + 1;
      this.lastVisitDates[placeId] = Date.now();

      if (!this.discoveries.has(placeId)) {
        this.discoveries.add(placeId);
        return { isFirstVisit: true };
      }
    }
    return { isFirstVisit: false };
  }

  getTimeAtCurrentLocation() {
    if (!this.locationEnteredAt) return 0;
    return Date.now() - this.locationEnteredAt;
  }

  isFirstVisit(placeId) {
    return !this.discoveries.has(placeId);
  }

  getVisitCount(placeId) {
    return this.visitCounts[placeId] || 0;
  }

  // ─── Resources ──────────────────────────────────────────────────────────────

  depleteResource(type, amount) {
    this.resources[type] = Math.max(0, this.resources[type] - amount);
  }

  restoreResource(type, amount = 1.0) {
    this.resources[type] = Math.min(1.0, this.resources[type] + amount);
  }

  getLowResources() {
    return Object.entries(this.resources)
      .filter(([, val]) => val <= 0.3)
      .map(([key, val]) => ({ type: key, level: val, critical: val <= 0.1 }));
  }

  // ─── Chronicle Log ──────────────────────────────────────────────────────────

  logEvent(event) {
    const entry = {
      timestamp: new Date().toISOString(),
      ...event,
    };
    this.recentLog.unshift(entry);
    if (this.recentLog.length > 20) this.recentLog.pop();
    return entry;
  }

  getRecentDispatchTexts(count = 5) {
    return this.recentLog
      .filter(e => e.type === 'dispatch')
      .slice(0, count)
      .map(e => e.text);
  }

  // ─── Serialization ──────────────────────────────────────────────────────────

  toFirestore() {
    return {
      epoch: this.epoch,
      epochTitle: this.epochTitle,
      epochStatus: this.epochStatus,
      daysConnected: this.daysConnected,
      resources: this.resources,
      relationships: this.relationships,
      discoveries: [...this.discoveries],
      namedThings: this.namedThings,
      outstanding: this.outstanding,
      activeAttractor: this.activeAttractor,
      recentLog: this.recentLog,
      visitCounts: this.visitCounts,
      lastVisitDates: this.lastVisitDates,
    };
  }

  fromFirestore(data) {
    Object.assign(this, data);
    this.discoveries = new Set(data.discoveries || []);
  }
}
