# ChronicleSync — Claude Code Project Config

## What This Is
ChronicleSync is a living ambient narrative app. It mirrors the user's real-world 
GPS location into a mythological world where a character named Ney lives autonomously. 
The app runs silently, watches location, and sends push notifications written as 
narrative dispatches from Ney's world. The user only observes — never inputs.

## Character
- **Name:** Ney
- **Nature:** A seeker. Always chasing something he can't fully name.
- **World:** Original myth. Gods are silent. The world is unfinished.
- **Wound:** He built a home. It fell. He's been moving since.
- **Fear:** Being the reason something falls apart again.
- **Flaw:** Trusts the journey over the people in it.
- **Thematic question:** "Can you build something that lasts if you don't trust the people who would share it?"

## Project Documents
- `docs/NEY_CHRONICLE.md` — Living story bible. World state, epoch tracker, event log.
- `docs/NARRATIVE_PROMPT_SYSTEM.md` — All Claude API prompt templates.

## Stack
- **Frontend/Visual:** Phaser.js (renders Ney's world)
- **Location:** Browser Geolocation API (passive, every 3-5 min)
- **Place Classification:** Google Places API
- **Narrative:** Anthropic Claude API (claude-sonnet-4-20250514)
- **Push Notifications:** Web Push API (PWA)
- **Persistence:** Firebase Firestore
- **Weather Context:** OpenWeatherMap API
- **Runtime:** PWA — installable on mobile

## Project Structure
```
chroniclesync/
├── CLAUDE.md
├── docs/
│   ├── NEY_CHRONICLE.md
│   └── NARRATIVE_PROMPT_SYSTEM.md
├── public/
│   ├── index.html
│   ├── manifest.json
│   └── sw.js                  # Service worker for push + offline
├── src/
│   ├── main.js                # App entry point
│   ├── clock/
│   │   └── ModeController.js  # 8pm/midnight mode switcher
│   ├── location/
│   │   ├── GPSWatcher.js      # Passive polling
│   │   └── PlaceClassifier.js # Places API → location type
│   ├── narrative/
│   │   ├── NarrativeEngine.js # Assembles prompts, calls Claude API
│   │   ├── TriggerDetector.js # Detects which trigger fired
│   │   └── BoostDetector.js   # Pattern detection for boost events
│   ├── state/
│   │   ├── ChronicleStore.js  # Firebase read/write for world state
│   │   └── WorldState.js      # In-memory state model
│   ├── notifications/
│   │   └── PushDispatcher.js  # Sends push via Web Push API
│   ├── phaser/
│   │   ├── PhaserApp.js       # Phaser game instance
│   │   ├── scenes/
│   │   │   ├── DayScene.js    # Scene router for daytime
│   │   │   ├── NightScene.js  # Disconnected window visual
│   │   │   └── locations/
│   │   │       ├── HomeScene.js
│   │   │       ├── MarketScene.js
│   │   │       ├── TavernScene.js
│   │   │       ├── WildScene.js
│   │   │       └── TravelScene.js
│   │   └── assets/            # Sprites, tilesets, audio
│   └── config/
│       └── constants.js       # API keys (env), thresholds, mappings
├── functions/                 # Firebase Cloud Functions (optional)
│   └── sendPush.js
├── .env.example
├── package.json
└── vite.config.js
```

## Build Commands
```bash
npm run dev        # Local dev server
npm run build      # Production build
npm run deploy     # Firebase deploy
```

## Key Constants
```
DISCONNECTED_START    20:00  (8pm)
DISCONNECTED_END      00:00  (midnight)
GPS_POLL_INTERVAL     300000 (5 min in ms, battery-conscious)
BOOST_LONG_STAY       10800000 (3 hours in ms)
BOOST_FAR_TRAVEL      80000 (meters, ~50 miles)
BOOST_LATE_NIGHT      22:00  (10pm)
RESOURCE_LOW          0.3    (30% threshold)
RESOURCE_CRITICAL     0.1    (10% threshold)
```

## Location Type Mapping
```
home              → Base / Where he returns
grocery/market    → Trading quarter
coffee_shop       → Tavern / place of sitting
park/outdoor      → Open land / wild
restaurant        → Feast / communal
gym               → Training grounds
driving/transit   → Traveling between places
library/bookstore → Place of knowledge
hardware/supply   → Materials / workshop adjacent
new_place         → Unknown territory (first visit)
work              → Current project / what he's building
```

## Mode States
```
DAYLIGHT     Midnight → 8pm. GPS mirrors his world. Normal narrative cadence.
DISCONNECTED 8pm → Midnight. He's autonomous. Sparse signals only.
QUEST        User en route to fulfill a need. He's "away." Silence + fragments.
```

## Narrative Rules (for Claude Code to follow)
- Never write Ney's internal monologue directly
- Never summarize what was already dispatched
- Dispatches are 2-4 sentences (push) or 150-300 words (long-form)
- The Chronicle log is the source of truth — always read before writing
- World state updates happen AFTER the narrative is dispatched, not before

## API Cost Notes
- Narrative calls: Claude Sonnet (~2-4 per active hour during daylight)
- Places API: Cache aggressively — same location = no new call
- GPS polling: 5-min interval is the battery/cost balance point
- Firebase: Free tier handles this load comfortably

## Claude Code Instructions
When building in this project:
1. Always check `docs/NEY_CHRONICLE.md` for current world state before writing narrative logic
2. All prompt assembly lives in `src/narrative/NarrativeEngine.js`
3. Mode switching is the clock layer — everything downstream depends on it
4. Build order: Clock → GPS → PlaceClassifier → NarrativeEngine → PushDispatcher → Phaser
5. Keep Phaser scenes decoupled from narrative logic — they only read WorldState
