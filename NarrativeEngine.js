/**
 * NarrativeEngine.js
 *
 * Assembles prompts from the three-part system defined in
 * NARRATIVE_PROMPT_SYSTEM.md, calls the Claude API, and returns
 * narrative text. This is generation only — PushDispatcher handles delivery.
 *
 * Every call:
 *   1. Builds the system prompt (voice + rules)
 *   2. Injects chronicle context (world state, last 5 dispatches, open threads)
 *   3. Appends the trigger-specific prompt with real-world context
 *   4. Calls claude-sonnet-4-20250514
 *   5. Logs the dispatch to WorldState
 *
 * Rate limit: no two calls within 10 minutes (except DISCONNECTED_TRANSMISSION).
 */

import Anthropic from '@anthropic-ai/sdk';

// ─── Constants ────────────────────────────────────────────────────────────────

const MODEL = 'claude-sonnet-4-20250514';
const RATE_LIMIT_MS = 600_000; // 10 minutes
const MAX_TOKENS_SHORT = 200;  // push notifications (2-4 sentences)
const MAX_TOKENS_LONG = 600;   // long-form scenes (150-300 words)

// Triggers that produce long-form output
const LONG_FORM_TRIGGERS = new Set([
  'ATTRACTOR_FIRES',
  'EPOCH_ACCOMPLISHMENT',
  'CONVERGENCE',
]);

// ─── Trigger enum ─────────────────────────────────────────────────────────────

export const TRIGGER = {
  MORNING:                    'MORNING',
  LOCATION_CHANGE:            'LOCATION_CHANGE',
  BOOST_FIRST_VISIT:          'BOOST_FIRST_VISIT',
  BOOST_REGULAR:              'BOOST_REGULAR',
  BOOST_LONG_STAY:            'BOOST_LONG_STAY',
  BOOST_FAR_TRAVEL:           'BOOST_FAR_TRAVEL',
  BOOST_LATE_NIGHT:           'BOOST_LATE_NIGHT',
  BOOST_RAIN:                 'BOOST_RAIN',
  NEED_REQUEST:               'NEED_REQUEST',
  QUEST_DEPARTURE:            'QUEST_DEPARTURE',
  DISCONNECTED_OPEN:          'DISCONNECTED_OPEN',
  DISCONNECTED_TRANSMISSION:  'DISCONNECTED_TRANSMISSION',
  RECONNECTION:               'RECONNECTION',
  MORNING_AFTER:              'MORNING_AFTER',
  ATTRACTOR_APPROACHING:      'ATTRACTOR_APPROACHING',
  ATTRACTOR_FIRES:            'ATTRACTOR_FIRES',
  EPOCH_ACCOMPLISHMENT:       'EPOCH_ACCOMPLISHMENT',
  CONVERGENCE:                'CONVERGENCE',
};

// ─── System Prompt (Part 1) ───────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are the narrator of Ney's story.

Ney is a seeker in an original mythological world — ancient, unfinished,
the gods silent. He lost a home he built and has been moving ever since.
His fear is being the reason something falls apart again. His flaw is
trusting the journey over the people in it.

The thematic question underlying everything:
"Can you build something that lasts if you don't trust the people who would share it?"

YOUR VOICE:
- Spare and precise. No unnecessary words.
- Observational. You notice what Ney does, not what he feels.
  Feelings come through action and detail.
- Mythological weight without archaic language.
  This world is ancient but your voice is clear.
- Never explain. Trust the image.
- Never summarize what has already been said.
  Each dispatch is new ground.

YOUR RULES:
- 2-4 sentences maximum for push notifications.
- Long-form dispatches (epoch events, accomplishments) are
  150-300 words — a single scene, fully rendered.
- Ney does not know he is being observed.
  Write as if reporting from a great distance.
- The story accumulates. Each beat must be aware of what came before.
- Do not manufacture drama.
  Let the situation carry its own weight.
- When in doubt, write quieter than you think you should.`;

// ─── Class ────────────────────────────────────────────────────────────────────

export class NarrativeEngine {
  /**
   * @param {string} apiKey - Anthropic API key
   * @param {Object} worldState - WorldState instance
   */
  constructor(apiKey, worldState) {
    this.client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
    this.worldState = worldState;
    this.lastCallTime = 0;
  }

  /**
   * Generate a narrative dispatch.
   * @param {string} trigger - One of the TRIGGER values
   * @param {Object} context - Trigger-specific context data
   * @returns {Promise<string|null>} The narrative text, or null if rate-limited
   */
  async generate(trigger, context = {}) {
    // Rate limit check (DISCONNECTED_TRANSMISSION exempt)
    if (trigger !== TRIGGER.DISCONNECTED_TRANSMISSION) {
      const elapsed = Date.now() - this.lastCallTime;
      if (elapsed < RATE_LIMIT_MS) {
        console.log(`[NarrativeEngine] Rate limited. ${Math.round((RATE_LIMIT_MS - elapsed) / 1000)}s remaining.`);
        return null;
      }
    }

    const chronicleContext = this._buildChronicleContext();
    const triggerPrompt = this._buildTriggerPrompt(trigger, context);
    const userMessage = `${chronicleContext}\n\n---\n\n${triggerPrompt}`;

    const maxTokens = LONG_FORM_TRIGGERS.has(trigger) ? MAX_TOKENS_LONG : MAX_TOKENS_SHORT;

    try {
      const response = await this.client.messages.create({
        model: MODEL,
        max_tokens: maxTokens,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userMessage }],
      });

      const text = response.content[0].text.trim();

      // Update rate limit timestamp
      this.lastCallTime = Date.now();

      // Log to WorldState
      this.worldState.logEvent({
        type: 'dispatch',
        trigger,
        text,
      });

      console.log(`[NarrativeEngine] Dispatch (${trigger}): ${text.substring(0, 80)}...`);
      return text;
    } catch (err) {
      console.error(`[NarrativeEngine] API error on ${trigger}:`, err);
      return null;
    }
  }

  // ─── Chronicle Context (Part 2) ──────────────────────────────────────────────

  _buildChronicleContext() {
    const s = this.worldState;

    const recentDispatches = s.getRecentDispatchTexts(5);
    const dispatchBlock = recentDispatches.length > 0
      ? recentDispatches.map((t, i) => `${i + 1}. ${t}`).join('\n')
      : '[No dispatches yet — the story is just beginning]';

    const openThreads = s.outstanding.length > 0
      ? s.outstanding.map(t => `- ${t}`).join('\n')
      : '[None yet]';

    const resourceSummary = this._summarizeResources(s.resources);

    const namedThings = s.namedThings.length > 0
      ? s.namedThings.map(n => `- ${n.name} (${n.type})`).join('\n')
      : '[None. The naming will matter when it comes.]';

    const relationships = Object.keys(s.relationships).length > 0
      ? Object.entries(s.relationships)
          .map(([name, r]) => `- ${name}: ${r.standing}`)
          .join('\n')
      : '[None established yet]';

    return `CURRENT WORLD STATE:

Epoch: ${s.epoch} — ${s.epochTitle}
Epoch status: ${s.epochStatus}
Days connected: ${s.daysConnected}

Active attractor: ${s.activeAttractor}

Recent history (last 5 dispatches):
${dispatchBlock}

Open threads (unresolved):
${openThreads}

Current resources: ${resourceSummary}
Named things in his world:
${namedThings}

Significant relationships:
${relationships}`;
  }

  _summarizeResources(resources) {
    const entries = Object.entries(resources);
    const levels = entries.map(([type, val]) => {
      let label;
      if (val <= 0.1) label = 'Critical';
      else if (val <= 0.3) label = 'Low';
      else if (val >= 0.9) label = 'Abundant';
      else label = 'Baseline';
      return `${type}: ${label} (${Math.round(val * 100)}%)`;
    });
    return levels.join(', ');
  }

  // ─── Trigger Prompts (Part 3) ─────────────────────────────────────────────────

  _buildTriggerPrompt(trigger, ctx) {
    const builders = {
      [TRIGGER.MORNING]:                   this._promptMorning,
      [TRIGGER.LOCATION_CHANGE]:           this._promptLocationChange,
      [TRIGGER.BOOST_FIRST_VISIT]:         this._promptBoostFirstVisit,
      [TRIGGER.BOOST_REGULAR]:             this._promptBoostRegular,
      [TRIGGER.BOOST_LONG_STAY]:           this._promptBoostLongStay,
      [TRIGGER.BOOST_FAR_TRAVEL]:          this._promptBoostFarTravel,
      [TRIGGER.BOOST_LATE_NIGHT]:          this._promptBoostLateNight,
      [TRIGGER.BOOST_RAIN]:               this._promptBoostRain,
      [TRIGGER.NEED_REQUEST]:              this._promptNeedRequest,
      [TRIGGER.QUEST_DEPARTURE]:           this._promptQuestDeparture,
      [TRIGGER.DISCONNECTED_OPEN]:         this._promptDisconnectedOpen,
      [TRIGGER.DISCONNECTED_TRANSMISSION]: this._promptDisconnectedTransmission,
      [TRIGGER.RECONNECTION]:              this._promptReconnection,
      [TRIGGER.MORNING_AFTER]:             this._promptMorningAfter,
      [TRIGGER.ATTRACTOR_APPROACHING]:     this._promptAttractorApproaching,
      [TRIGGER.ATTRACTOR_FIRES]:           this._promptAttractorFires,
      [TRIGGER.EPOCH_ACCOMPLISHMENT]:      this._promptEpochAccomplishment,
      [TRIGGER.CONVERGENCE]:               this._promptConvergence,
    };

    const builder = builders[trigger];
    if (!builder) {
      throw new Error(`[NarrativeEngine] Unknown trigger: ${trigger}`);
    }
    return builder.call(this, ctx);
  }

  // ─── Individual Trigger Builders ──────────────────────────────────────────────

  _promptMorning(ctx) {
    return `The connection has restored. It is morning in Ney's world.

Real-world context:
- Day of week: ${ctx.day || 'Unknown'}
- Season: ${ctx.season || 'Unknown'}
- Weather IRL: ${ctx.weather || 'Unknown'}
- Yesterday summary: ${ctx.yesterdaySummary || 'No data from yesterday'}

Write a morning dispatch. 2-3 sentences. What is Ney doing at the start of this day? Let yesterday inform it without explaining it. Do not recap. Begin fresh but carry weight.`;
  }

  _promptLocationChange(ctx) {
    return `Ney's world has shifted.

Previous location type: ${ctx.previousLocationType || 'Unknown'}
Current location type: ${ctx.currentLocationType || 'Unknown'}
Time of day: ${ctx.timeOfDay || new Date().toLocaleTimeString()}
Duration at previous location: ${ctx.previousDuration || 'Unknown'}

Location type mappings:
  Home → His base. Where he returns to.
  Grocery/Market → The trading quarter. Supplies, goods, strangers.
  Coffee shop → A place of sitting. Tavern adjacent. Conversation happens here.
  Park/outdoor → Open land. Foraging, rest, weather exposure.
  Driving/transit → He is traveling. Between places.
  Gym/physical → Training. Effort with purpose.
  Restaurant → A feast of some kind. Communal eating. Significance varies.
  New place (first visit) → Unknown territory. The world expanding.
  Work → His current project. What he is building.

Write a location transition dispatch. 2-3 sentences. What is he moving toward? What does the new place ask of him? Do not announce the transition. Just be in the new place.`;
  }

  _promptBoostFirstVisit(ctx) {
    return `Ney has crossed into territory he has not entered before.
Location type: ${ctx.locationType || 'Unknown'}
Time: ${ctx.time || new Date().toLocaleTimeString()}

Write a discovery dispatch. Something new is encountered. The world is slightly larger now than it was this morning. Do not over-dramatize. Discovery is quiet here.`;
  }

  _promptBoostRegular(ctx) {
    return `Ney has returned to a familiar place for the ${ctx.visitCount || '?'}th time in ${ctx.weekSpan || '?'} weeks.
Location type: ${ctx.locationType || 'Unknown'}
Day/time: ${ctx.dayTime || new Date().toLocaleString()}

Regularity creates relationship. Write a dispatch about something or someone becoming familiar. A face. A habit. A rhythm that has formed without his noticing.`;
  }

  _promptBoostLongStay(ctx) {
    return `Ney has been still for ${ctx.duration || 'a long time'} — unusually long.
Location type: ${ctx.locationType || 'Unknown'}
Time: ${ctx.time || new Date().toLocaleTimeString()}

Deep rest or deep focus. Something can only happen in stillness. Write what occurs. Could be a realization, a visitor, a vision, a thing noticed that motion prevented.`;
  }

  _promptBoostFarTravel(ctx) {
    return `Ney has traveled far — farther than usual.
Estimated distance from home: ${ctx.distance || 'Unknown'}
Time: ${ctx.time || new Date().toLocaleTimeString()}

His world has expanded. Write a dispatch about what the distance reveals. New region energy. Something that does not exist where he normally moves.`;
  }

  _promptBoostLateNight(ctx) {
    return `It is late in Ney's world. Past the hours most people keep.
Time: ${ctx.time || new Date().toLocaleTimeString()}

Write what the dark hours contain. High texture. Not necessarily danger — but something that only exists when it is late and most people are asleep. Risk and reward both possible. Let the hour decide.`;
  }

  _promptBoostRain(ctx) {
    return `It is raining in Ney's world.
Duration of rain: ${ctx.rainDuration || 'Unknown'}
Time: ${ctx.time || new Date().toLocaleTimeString()}

Rain here means something, though no one fully agrees on what. Write what the rain changes. What it surfaces. What it makes possible that was not possible in dry weather. Certain things only happen in rain.`;
  }

  _promptNeedRequest(ctx) {
    return `Ney's world is running low on something.
Resource type: ${ctx.resourceType || 'Unknown'}
Severity: ${ctx.severity || 'Low'}
Days since last resupply: ${ctx.daysSinceResupply || 'Unknown'}

Resource to real-world mapping:
  Food/herbs → Grocery store visit needed
  Knowledge/texts → Library, bookstore, coffee shop
  Materials/tools → Hardware store, any supply-type location
  Rest → Extended time at home or park
  Rare/unknown → First visit to anywhere new

Write a request dispatch. Do NOT write a task list or instruction. Write it as Ney's world showing the need — a dwindling store, a comment from someone in the village, something he notices is missing that he used to take for granted.

The tone is not urgent. It is patient. He has been without before.`;
  }

  _promptQuestDeparture(ctx) {
    return `Ney is departing. He is crossing into territory that runs beyond the ordinary thread between his world and ours.

Quest type: ${ctx.questType || 'Unknown'}
Estimated duration: ${ctx.estimatedDuration || 'Unknown'}

Write a departure dispatch. 2 sentences maximum. He goes quiet from here. The last image before silence.`;
  }

  _promptDisconnectedOpen(ctx) {
    return `It is 8pm. The connection closes.
Current world state: ${ctx.stateSummary || 'Stable'}
Active threads: ${ctx.activeThreads || 'None open'}

Write the disconnection dispatch. One sentence. Clinical, brief, like a signal going quiet. Then silence until the fragmented transmissions begin.`;
  }

  _promptDisconnectedTransmission(ctx) {
    return `A fragment arrives from the disconnected hours.
Time: ${ctx.time || new Date().toLocaleTimeString()}
Current active attractor: ${this.worldState.activeAttractor}
Outstanding threads: ${this.worldState.outstanding.length > 0 ? this.worldState.outstanding.join('; ') : 'None'}

Write a fragmented transmission. 1-2 sentences maximum. Mid-thought. No context. No resolution. It is intercepted, not delivered. Use an em dash to cut it off if needed. The reader should feel they caught something not meant for them.`;
  }

  _promptReconnection(ctx) {
    return `The connection has restored. It is midnight.
Ney has been autonomous for ${ctx.autonomousDuration || '4 hours'}.
Active attractor state: ${ctx.attractorProgress || 'No visible change'}

Write the reconnection dispatch. 2-3 sentences. He is back, but changed in some degree by what the hours contained. We do not know exactly what happened. Write what we can see — the surface of him, after whatever occurred.`;
  }

  _promptMorningAfter(ctx) {
    return `It is morning. Last night's disconnected window contained:
${ctx.transmissionSummary || '[No transmissions captured]'}
Active attractor progress: ${ctx.attractorProgress || 'No visible movement'}

Write a morning dispatch that acknowledges the gap without explaining it. Something from last night shows in how this morning begins. Not narrated — implied.`;
  }

  _promptAttractorApproaching(ctx) {
    return `The story is approaching an attractor.
Active attractor: ${ctx.attractorDescription || this.worldState.activeAttractor}
What has accumulated: ${ctx.accumulatedEvents || 'Various events building'}
Current world state: ${ctx.stateSummary || 'Stable'}

Do not fire the attractor yet. Write a dispatch that carries weight — a signal that something is becoming inevitable. Ney may not feel it yet. The reader should.`;
  }

  _promptAttractorFires(ctx) {
    return `The attractor has arrived.
Attractor: ${ctx.attractorDescription || this.worldState.activeAttractor}
What built toward this: ${ctx.accumulatedHistory || 'The full weight of recent events'}
Character DNA: Wound — he built a home that fell. Fear — being the reason it falls again. Flaw — trusts the journey over the people in it. Nature — a seeker.
Thematic question: "Can you build something that lasts if you don't trust the people who would share it?"

Write a long-form scene. 150-250 words. A single moment, fully rendered. This is the dispatch that reads like the end of a chapter. The choice. The cost. The thing that happens and cannot unhappen. Do not resolve it cleanly. Let it land and stay.`;
  }

  _promptEpochAccomplishment(ctx) {
    return `Epoch One's accomplishment has been reached.
What happened: ${ctx.triggeringEvent || 'Unknown'}
Full epoch history: ${ctx.epochHistory || 'The chronicle log for this epoch'}
Character DNA: Name — Ney. Nature — a seeker. Wound — a home that fell. Fear — being the cause. Flaw — trusting the journey over the people. Core tension — terrified of losing people, guaranteed to by his flaw.

Write the accomplishment dispatch. 200-300 words. A full scene. The moment something gets finished for the first time since the old home fell. It is smaller than what he lost. It is real in a way that what he lost was not yet. The world notices. Something unnamed shifts.

End with: what he does immediately after. One action. Simple. True.`;
  }

  _promptConvergence(ctx) {
    return `CONVERGENCE EVENT.
This fires once and never repeats.

Conditions met:
- Location: ${ctx.locationType || 'Unknown'} (first visit)
- Weather: ${ctx.weather || 'rain'}
- Time: ${ctx.time || new Date().toLocaleTimeString()}
- Attractor state: ${ctx.attractorState || 'near'}
- Day: ${ctx.day || new Date().toLocaleDateString()}

Write a dispatch that is unlike any other. This is the thing that only happened once. The reader will not know why this moment is different. They will feel it. 150-200 words. No restraint on imagery. Let the world be strange here.`;
  }
}
