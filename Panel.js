/**
 * Panel.js
 *
 * Slide-up overlay panel — dark parchment aesthetic.
 * Reads all data from window.__chronicle.worldState.
 *
 * Behavior:
 *   - Hidden by default
 *   - Tap/click on game canvas → slides up 60vh
 *   - Swipe-down on panel or tap dim overlay → slides back down
 *   - World keeps running behind a dim overlay
 *
 * Tabs: Status | Log | World
 */

// ─── Attractor display names ────────────────────────────────────────────────

const ATTRACTOR_NAMES = {
  ATTRACTOR_A: 'Staying',
  ATTRACTOR_B: 'Known',
  ATTRACTOR_C: 'The Night Cost',
  ATTRACTOR_D: 'Named',
  ATTRACTOR_E: 'The Old Place',
};

// ─── Resource display config ────────────────────────────────────────────────

const RESOURCE_META = {
  food:       { label: 'Food & Herbs',  icon: '\u2022' },
  knowledge:  { label: 'Knowledge',     icon: '\u2022' },
  materials:  { label: 'Materials',     icon: '\u2022' },
  rest:       { label: 'Rest',          icon: '\u2022' },
};

export class Panel {
  constructor() {
    this.open = false;
    this.activeTab = 'status';
    this._touchStartY = 0;
    this._built = false;
  }

  /**
   * Build the DOM, inject styles, wire events.
   * Call once after DOM is ready.
   */
  init() {
    if (this._built) return;
    this._built = true;

    this._injectStyles();
    this._buildDOM();
    this._wireEvents();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  DOM Construction
  // ═══════════════════════════════════════════════════════════════════════════

  _buildDOM() {
    // Dim overlay behind panel
    this.overlay = document.createElement('div');
    this.overlay.className = 'cpanel-overlay';
    document.body.appendChild(this.overlay);

    // Panel container
    this.el = document.createElement('div');
    this.el.className = 'cpanel';
    this.el.innerHTML = `
      <div class="cpanel-handle"><span class="cpanel-handle-bar"></span></div>
      <nav class="cpanel-tabs">
        <button class="cpanel-tab active" data-tab="status">Status</button>
        <button class="cpanel-tab" data-tab="log">Log</button>
        <button class="cpanel-tab" data-tab="world">World</button>
      </nav>
      <div class="cpanel-body">
        <section class="cpanel-section" data-section="status"></section>
        <section class="cpanel-section" data-section="log" style="display:none"></section>
        <section class="cpanel-section" data-section="world" style="display:none"></section>
      </div>
    `;
    document.body.appendChild(this.el);

    // Cache section refs
    this.sections = {
      status: this.el.querySelector('[data-section="status"]'),
      log:    this.el.querySelector('[data-section="log"]'),
      world:  this.el.querySelector('[data-section="world"]'),
    };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  Events
  // ═══════════════════════════════════════════════════════════════════════════

  _wireEvents() {
    // Tap game canvas → open panel
    const gameEl = document.getElementById('game');
    if (gameEl) {
      gameEl.addEventListener('click', () => {
        if (!this.open) this.show();
      });
    }

    // Tap overlay → close panel
    this.overlay.addEventListener('click', () => this.hide());

    // Tab switching
    this.el.querySelectorAll('.cpanel-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        this._switchTab(btn.dataset.tab);
      });
    });

    // Swipe-down to close
    this.el.addEventListener('touchstart', (e) => {
      this._touchStartY = e.touches[0].clientY;
    }, { passive: true });

    this.el.addEventListener('touchend', (e) => {
      const dy = e.changedTouches[0].clientY - this._touchStartY;
      if (dy > 60) this.hide(); // swipe down threshold
    }, { passive: true });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  Show / Hide
  // ═══════════════════════════════════════════════════════════════════════════

  show() {
    this.open = true;
    this._refresh();
    this.el.classList.add('cpanel--open');
    this.overlay.classList.add('cpanel-overlay--visible');
  }

  hide() {
    this.open = false;
    this.el.classList.remove('cpanel--open');
    this.overlay.classList.remove('cpanel-overlay--visible');
  }

  _switchTab(tab) {
    this.activeTab = tab;

    this.el.querySelectorAll('.cpanel-tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });

    for (const [key, section] of Object.entries(this.sections)) {
      section.style.display = key === tab ? '' : 'none';
    }

    this._refresh();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  Refresh — reads from window.__chronicle.worldState
  // ═══════════════════════════════════════════════════════════════════════════

  _refresh() {
    const ws = window.__chronicle?.worldState;
    if (!ws) return;

    switch (this.activeTab) {
      case 'status': this._renderStatus(ws); break;
      case 'log':    this._renderLog(ws);    break;
      case 'world':  this._renderWorld(ws);  break;
    }
  }

  // ─── Status Tab ───────────────────────────────────────────────────────────

  _renderStatus(ws) {
    const mood = this._deriveMood(ws);
    const quest = ws.outstanding.length > 0 ? ws.outstanding[0] : null;
    const named = ws.namedThings || [];

    let html = `
      <div class="cpanel-mood">${mood}</div>
      <div class="cpanel-resources">
        ${this._renderResourceBars(ws.resources)}
      </div>
    `;

    if (quest) {
      html += `<div class="cpanel-quest"><span class="cpanel-label">Active thread</span><span class="cpanel-quest-text">${this._esc(quest)}</span></div>`;
    }

    if (named.length > 0) {
      html += `<div class="cpanel-inventory"><span class="cpanel-label">Named things</span><ul>${named.map(n => `<li><strong>${this._esc(n.name)}</strong> <span class="cpanel-dim">${this._esc(n.type)}</span></li>`).join('')}</ul></div>`;
    } else {
      html += `<div class="cpanel-inventory"><span class="cpanel-label">Named things</span><p class="cpanel-empty">Nothing has been named yet.</p></div>`;
    }

    this.sections.status.innerHTML = html;
  }

  _renderResourceBars(resources) {
    return Object.entries(resources).map(([type, val]) => {
      const meta = RESOURCE_META[type] || { label: type, icon: '\u2022' };
      const pct = Math.round(val * 100);
      const level = val <= 0.1 ? 'critical' : val <= 0.3 ? 'low' : val >= 0.8 ? 'high' : 'mid';
      return `
        <div class="cpanel-bar">
          <div class="cpanel-bar-label">${meta.label}</div>
          <div class="cpanel-bar-track">
            <div class="cpanel-bar-fill cpanel-bar--${level}" style="width:${pct}%"></div>
          </div>
          <div class="cpanel-bar-val">${pct}%</div>
        </div>
      `;
    }).join('');
  }

  _deriveMood(ws) {
    const last = ws.recentLog.find(e => e.type === 'dispatch');
    if (!last) return 'The world is quiet. Nothing has been written yet.';

    const text = (last.text || '').toLowerCase();
    if (text.includes('rain') || text.includes('storm'))  return 'The air is heavy. Something stirs.';
    if (text.includes('still') || text.includes('rest'))  return 'A rare stillness. He is present.';
    if (text.includes('travel') || text.includes('far'))  return 'Moving. The horizon pulls.';
    if (text.includes('night') || text.includes('dark'))  return 'The dark hours carry their own weight.';
    if (text.includes('new') || text.includes('discover'))return 'The world has grown slightly larger.';
    if (text.includes('familiar') || text.includes('return')) return 'There is comfort in the known.';
    return 'The day unfolds as it must.';
  }

  // ─── Log Tab ──────────────────────────────────────────────────────────────

  _renderLog(ws) {
    const entries = ws.recentLog || [];

    if (entries.length === 0) {
      this.sections.log.innerHTML = '<p class="cpanel-empty">The chronicle is empty. The story has not yet begun.</p>';
      return;
    }

    const html = entries.map(e => {
      const isMilestone = e.trigger === 'ATTRACTOR_FIRES'
        || e.trigger === 'EPOCH_ACCOMPLISHMENT'
        || e.trigger === 'CONVERGENCE'
        || e.type === 'convergence';
      const cls = isMilestone ? 'cpanel-log-entry cpanel-log--milestone' : 'cpanel-log-entry';
      const time = this._formatTime(e.timestamp);
      const trigger = e.trigger ? `<span class="cpanel-log-trigger">${e.trigger.replace(/_/g, ' ').toLowerCase()}</span>` : '';
      const text = e.text ? this._esc(e.text) : `<em class="cpanel-dim">${this._esc(e.type || 'event')}</em>`;
      return `<div class="${cls}"><div class="cpanel-log-meta">${time} ${trigger}</div><div class="cpanel-log-text">${text}</div></div>`;
    }).join('');

    this.sections.log.innerHTML = `<div class="cpanel-log-scroll">${html}</div>`;
  }

  // ─── World Tab ────────────────────────────────────────────────────────────

  _renderWorld(ws) {
    // Relationships
    const relEntries = Object.entries(ws.relationships || {});
    const relHtml = relEntries.length > 0
      ? relEntries.map(([name, r]) =>
          `<div class="cpanel-rel"><strong>${this._esc(name)}</strong><span class="cpanel-dim">${this._esc(r.standing || 'unknown')}</span></div>`
        ).join('')
      : '<p class="cpanel-empty">No one has entered his world yet.</p>';

    const attractorName = ATTRACTOR_NAMES[ws.activeAttractor] || ws.activeAttractor;
    const discoveries = ws.discoveries instanceof Set ? ws.discoveries.size : 0;

    this.sections.world.innerHTML = `
      <div class="cpanel-world-block">
        <span class="cpanel-label">Epoch</span>
        <div class="cpanel-world-value">${ws.epoch} &mdash; ${this._esc(ws.epochTitle)}</div>
        <div class="cpanel-dim">${this._esc(ws.epochStatus)}</div>
      </div>
      <div class="cpanel-world-block">
        <span class="cpanel-label">Active attractor</span>
        <div class="cpanel-world-value">${this._esc(attractorName)}</div>
      </div>
      <div class="cpanel-world-block">
        <span class="cpanel-label">Days connected</span>
        <div class="cpanel-world-value">${ws.daysConnected}</div>
      </div>
      <div class="cpanel-world-block">
        <span class="cpanel-label">Places discovered</span>
        <div class="cpanel-world-value">${discoveries}</div>
      </div>
      <div class="cpanel-world-block">
        <span class="cpanel-label">Relationships</span>
        ${relHtml}
      </div>
    `;
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────

  _formatTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const h = d.getHours();
    const m = String(d.getMinutes()).padStart(2, '0');
    const period = h >= 12 ? 'pm' : 'am';
    const hour = h % 12 || 12;
    return `${hour}:${m}${period}`;
  }

  _esc(str) {
    if (!str) return '';
    const el = document.createElement('span');
    el.textContent = str;
    return el.innerHTML;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  Styles — injected once
  // ═══════════════════════════════════════════════════════════════════════════

  _injectStyles() {
    if (document.getElementById('cpanel-styles')) return;

    const style = document.createElement('style');
    style.id = 'cpanel-styles';
    style.textContent = `
/* ── Overlay ──────────────────────────────────────────────────────────────── */

.cpanel-overlay {
  position: fixed; inset: 0;
  background: rgba(0,0,0,0.4);
  z-index: 90;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.35s ease;
}
.cpanel-overlay--visible {
  opacity: 1;
  pointer-events: auto;
}

/* ── Panel ────────────────────────────────────────────────────────────────── */

.cpanel {
  position: fixed;
  bottom: 0; left: 0; right: 0;
  height: 60vh;
  z-index: 100;
  transform: translateY(100%);
  transition: transform 0.4s cubic-bezier(0.22, 1, 0.36, 1);

  background: #12110e;
  border-top: 1px solid #3a3428;
  border-radius: 14px 14px 0 0;
  display: flex;
  flex-direction: column;
  font-family: 'Georgia', 'Times New Roman', serif;
  color: #c4b99a;
  overflow: hidden;
}
.cpanel--open {
  transform: translateY(0);
}

/* ── Handle ───────────────────────────────────────────────────────────────── */

.cpanel-handle {
  display: flex;
  justify-content: center;
  padding: 10px 0 6px;
  cursor: grab;
}
.cpanel-handle-bar {
  display: block;
  width: 36px;
  height: 3px;
  border-radius: 2px;
  background: #4a4438;
}

/* ── Tabs ─────────────────────────────────────────────────────────────────── */

.cpanel-tabs {
  display: flex;
  gap: 0;
  border-bottom: 1px solid #2a2418;
  padding: 0 16px;
  flex-shrink: 0;
}
.cpanel-tab {
  flex: 1;
  background: none;
  border: none;
  color: #6a6050;
  font-family: inherit;
  font-size: 0.78rem;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  padding: 10px 0;
  cursor: pointer;
  border-bottom: 2px solid transparent;
  transition: color 0.2s, border-color 0.2s;
}
.cpanel-tab:hover {
  color: #b5a580;
}
.cpanel-tab.active {
  color: #d4a050;
  border-bottom-color: #d4a050;
}

/* ── Body ─────────────────────────────────────────────────────────────────── */

.cpanel-body {
  flex: 1;
  overflow-y: auto;
  padding: 16px;
  -webkit-overflow-scrolling: touch;
}

/* ── Shared ───────────────────────────────────────────────────────────────── */

.cpanel-label {
  display: block;
  font-size: 0.65rem;
  letter-spacing: 0.15em;
  text-transform: uppercase;
  color: #6a6050;
  margin-bottom: 4px;
}
.cpanel-dim {
  color: #5a5040;
  font-size: 0.82rem;
}
.cpanel-empty {
  color: #4a4438;
  font-style: italic;
  font-size: 0.82rem;
  margin: 4px 0;
}

/* ── Status: Mood ─────────────────────────────────────────────────────────── */

.cpanel-mood {
  font-size: 0.88rem;
  font-style: italic;
  color: #b5a580;
  margin-bottom: 18px;
  line-height: 1.5;
  border-left: 2px solid #3a3428;
  padding-left: 12px;
}

/* ── Status: Resource bars ────────────────────────────────────────────────── */

.cpanel-resources {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 18px;
}
.cpanel-bar {
  display: flex;
  align-items: center;
  gap: 8px;
}
.cpanel-bar-label {
  width: 90px;
  font-size: 0.72rem;
  letter-spacing: 0.08em;
  color: #8a7e68;
  flex-shrink: 0;
}
.cpanel-bar-track {
  flex: 1;
  height: 6px;
  background: #1e1c16;
  border-radius: 3px;
  border: 1px solid #2a2418;
  overflow: hidden;
}
.cpanel-bar-fill {
  height: 100%;
  border-radius: 2px;
  transition: width 0.5s ease;
}
.cpanel-bar--high  { background: #8a9a5a; }
.cpanel-bar--mid   { background: #b5945a; }
.cpanel-bar--low   { background: #c47a3a; }
.cpanel-bar--critical { background: #a04030; }
.cpanel-bar-val {
  width: 34px;
  text-align: right;
  font-size: 0.68rem;
  color: #6a6050;
  flex-shrink: 0;
}

/* ── Status: Quest ────────────────────────────────────────────────────────── */

.cpanel-quest {
  margin-bottom: 14px;
}
.cpanel-quest-text {
  display: block;
  font-size: 0.85rem;
  color: #d4a050;
  margin-top: 2px;
}

/* ── Status: Inventory ────────────────────────────────────────────────────── */

.cpanel-inventory {
  margin-bottom: 10px;
}
.cpanel-inventory ul {
  list-style: none;
  padding: 0;
  margin: 4px 0 0;
}
.cpanel-inventory li {
  font-size: 0.82rem;
  padding: 3px 0;
  border-bottom: 1px solid #1e1c16;
}
.cpanel-inventory li:last-child { border-bottom: none; }

/* ── Log ──────────────────────────────────────────────────────────────────── */

.cpanel-log-scroll {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.cpanel-log-entry {
  border-left: 2px solid #2a2418;
  padding-left: 10px;
}
.cpanel-log--milestone {
  border-left-color: #d4a050;
  background: rgba(212, 160, 80, 0.04);
  padding: 8px 10px;
  border-radius: 0 4px 4px 0;
}
.cpanel-log-meta {
  font-size: 0.65rem;
  color: #5a5040;
  margin-bottom: 3px;
  display: flex;
  gap: 8px;
  align-items: center;
}
.cpanel-log-trigger {
  background: #1e1c16;
  padding: 1px 6px;
  border-radius: 3px;
  font-size: 0.6rem;
  letter-spacing: 0.05em;
}
.cpanel-log-text {
  font-size: 0.82rem;
  line-height: 1.55;
  color: #b5a580;
}
.cpanel-log--milestone .cpanel-log-text {
  color: #d4b070;
}

/* ── World ────────────────────────────────────────────────────────────────── */

.cpanel-world-block {
  margin-bottom: 16px;
}
.cpanel-world-value {
  font-size: 0.9rem;
  color: #c4b99a;
}
.cpanel-rel {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  padding: 4px 0;
  border-bottom: 1px solid #1e1c16;
  font-size: 0.82rem;
}
.cpanel-rel:last-child { border-bottom: none; }

/* ── Scrollbar ────────────────────────────────────────────────────────────── */

.cpanel-body::-webkit-scrollbar { width: 4px; }
.cpanel-body::-webkit-scrollbar-track { background: transparent; }
.cpanel-body::-webkit-scrollbar-thumb { background: #2a2418; border-radius: 2px; }
    `;
    document.head.appendChild(style);
  }
}
