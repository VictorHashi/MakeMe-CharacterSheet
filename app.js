// D&D 5e Attributes
const ATTRIBUTES = [
    { id: 'str', name: 'STR', full: 'Strength' },
    { id: 'dex', name: 'DEX', full: 'Dexterity' },
    { id: 'con', name: 'CON', full: 'Constitution' },
    { id: 'int', name: 'INT', full: 'Intelligence' },
    { id: 'wis', name: 'WIS', full: 'Wisdom' },
    { id: 'cha', name: 'CHA', full: 'Charisma' }
];

// App State
let state = {
    identity: {
        name: 'Hero Name',
        race: 'Human',
        xp: 0
    },
    attributes: {
        str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10
    },
    combat: {
        speed: 30,
        hpCurrent: 10,
        hpMax: 10,
        hdUsed: 0
    },
    allocatedItems: [],     // Items equipped or in inventory
    allocatedAbilities: [], // Feats, class features
    allocatedSpells: [],    // Active spells in Spell Management
    availableItems: [],     // Non-spell items loaded from folder
    availableSpells: [],    // Spell items loaded from folder
    spellSlots: {
        1: { max: 0, used: 0 },
        2: { max: 0, used: 0 },
        3: { max: 0, used: 0 },
        4: { max: 0, used: 0 },
        5: { max: 0, used: 0 },
        6: { max: 0, used: 0 },
        7: { max: 0, used: 0 },
        8: { max: 0, used: 0 },
        9: { max: 0, used: 0 }
    }
};

// DOM Elements
const DOM = {
    attrContainer: document.getElementById('attributes-container'),
    acValue: document.getElementById('ac-value'),
    initValue: document.getElementById('initiative-value'),
    hpCurrent: document.getElementById('hp-current'),
    hpMax: document.getElementById('hp-max'),
    hpBar: document.getElementById('hp-bar'),
    hdCurrent: document.getElementById('hd-current'),
    hdMax: document.getElementById('hd-max'),
    hdType: document.getElementById('hd-type'),
    speed: document.getElementById('speed-value'),

    // Proficiencies section
    proficienciesList: document.getElementById('proficiencies-list'),

    // Sheet view zones
    allocatedZone: document.getElementById('allocated-zone'),
    allocatedList: document.getElementById('allocated-list'),
    allocatedCount: document.getElementById('allocated-count'),

    abilitiesZone: document.getElementById('abilities-zone'),
    abilitiesList: document.getElementById('abilities-list'),
    abilitiesCount: document.getElementById('abilities-count'),

    availableZone: document.getElementById('available-zone'),
    availableList: document.getElementById('available-list'),
    availableEmpty: document.getElementById('available-empty'),
    availableCount: document.getElementById('available-count'),

    // Spells view zones — drop zones are created dynamically per-level by buildLevelSection()
    spellsCount: document.getElementById('spells-count'),
    spellsSourceCount: document.getElementById('spells-source-count'),
    spellsSourceEmpty: document.getElementById('spells-source-empty'),
    spellSlotsTracker: document.getElementById('spell-slots-tracker'),

    // Inputs
    folderInput: document.getElementById('folder-input'),
    searchInput: document.getElementById('item-search'),
    spellSearchInput: document.getElementById('spell-search'),
    xpInput: document.getElementById('char-xp'),

    btnExport: document.getElementById('btn-export'),
    btnImport: document.getElementById('btn-import'),
    importInput: document.getElementById('import-input'),
    fileInput: document.getElementById('file-input')
};

// --- Initialization ---
function init() {
    renderAttributes();
    bindEvents();
    updateDerivedStats();
    renderLists();
}

// --- Logic: Calculations ---
function getModifier(score) {
    return Math.floor((score - 10) / 2);
}

function formatMod(mod) {
    return mod >= 0 ? `+${mod}` : `${mod}`;
}

function updateDerivedStats() {
    // Calculate Initiative (Dex Mod)
    const dexMod = getModifier(state.attributes.dex);
    DOM.initValue.textContent = formatMod(dexMod);

   
    // ARMOR CLASS CALCULATION

    let isWearingArmor = false;
    let isUsingShield = false;
    let flatBonuses = 0;

    // 1. Calculate Base AC candidates
    // Default base is always 10 + Dex
    let baseAcCandidates = [10 + dexMod];

    // Check equipped items for armor, shields, and flat bonuses
    state.allocatedItems.forEach(item => {
        if (!item.equipped) return;

        if (item.type === 'armor') {
            isWearingArmor = true;
            let itemAc = item.ac || 10;
            // E.g., Medium armor caps dex at +2. Heavy armor ignores dex (dexCaps = 0).
            let effectiveDex = (item.dexCaps !== undefined) ? Math.min(Math.max(0, dexMod), item.dexCaps) : dexMod;
            if (item.dexCaps === 0) effectiveDex = 0; // standard heavy armor rule
            baseAcCandidates.push(itemAc + effectiveDex);
        } else if (item.type === 'shield') {
            isUsingShield = true;
            flatBonuses += (item.acBonus || 2);
        } else if (item.acBonus) {
            flatBonuses += item.acBonus; // Rings, Cloaks of Protection
        }
    });

    // Check Abilities for alternative AC calculations (like Unarmored Defense)
    state.allocatedAbilities.forEach(feat => {
        if (feat.ac_calculation) {
            // Check restrictions
            if (feat.ac_calculation.requires_no_armor && isWearingArmor) return;
            if (feat.ac_calculation.requires_no_shield && isUsingShield) return;

            let calcBase = feat.ac_calculation.base || 10;
            let calcTotal = calcBase;

            // Add specified attributes to the base
            if (feat.ac_calculation.add_attributes) {
                feat.ac_calculation.add_attributes.forEach(attrStr => {
                    const attrVal = state.attributes[attrStr];
                    if (attrVal) calcTotal += getModifier(attrVal);
                });
            }
            baseAcCandidates.push(calcTotal);
        } else if (feat.acBonus) {
            // Passive flat bonuses from feats (e.g., Fighting Style: Defense)
            // In D&D 5e, Defense Style requires wearing armor. You can add a check here later if needed.
            flatBonuses += feat.acBonus;
        }
    });

    // 2. Pick the BEST base AC
    const bestBaseAc = Math.max(...baseAcCandidates);

    // 3. Add flat bonuses
    const finalAc = bestBaseAc + flatBonuses;

    DOM.acValue.textContent = finalAc;

    // ==========================================
    // HIT DICE & PROFICIENCIES CALCULATION
    // ==========================================
    let hdCount = 1;
    let hdType = 6;
    let proficiencies = new Set();

    // Check features for Hit Dice and Proficiencies
    state.allocatedAbilities.forEach(feat => {
        if (feat.hitDiceCount) hdCount += feat.hitDiceCount;
        if (feat.hitDiceType && feat.hitDiceType > hdType) hdType = feat.hitDiceType;
        if (feat.proficiencies && Array.isArray(feat.proficiencies)) {
            feat.proficiencies.forEach(p => proficiencies.add(p));
        }
    });

    // Update Hit Dice DOM
    DOM.hdMax.value = hdCount;
    DOM.hdType.textContent = `d${hdType}`;

    // Ensure hdUsed doesn't exceed new max
    if (state.combat.hdUsed > hdCount) state.combat.hdUsed = hdCount;
    DOM.hdCurrent.value = hdCount - state.combat.hdUsed;

    // Update Proficiencies DOM
    DOM.proficienciesList.innerHTML = '';
    if (proficiencies.size === 0) {
        DOM.proficienciesList.innerHTML = '<span class="empty-proficiencies">None</span>';
    } else {
        Array.from(proficiencies).sort().forEach(p => {
            const span = document.createElement('span');
            span.className = 'proficiency-tag';
            span.textContent = p;
            DOM.proficienciesList.appendChild(span);
        });
    }

    // ==========================================
    // MAX HP CALCULATION
    // ==========================================
    // Base HP from the first hit die (max value)
    let maxHp = hdType;

    // HP from subsequent hit dice (average rounded up)
    if (hdCount > 1) {
        let averageHp = Math.ceil(hdType / 2) + 1;
        maxHp += averageHp * (hdCount - 1);
    }

    // HP from Constitution Mod * hdCount
    const conMod = getModifier(state.attributes.con);
    maxHp += conMod * hdCount;

    // Flat HP Bonuses from feats/abilities
    state.allocatedAbilities.forEach(feat => {
        if (feat.hpBonus) {
            maxHp += feat.hpBonus;
        } else if (feat.hpBonusPerLevel) {
            maxHp += feat.hpBonusPerLevel * hdCount; // using hit dice count as level equivalent for things like Tough
        }
    });

    // Ensure HP isn't lower than 1
    maxHp = Math.max(1, maxHp);

    // Update State and DOM
    state.combat.hpMax = maxHp;
    DOM.hpMax.value = maxHp;

    if (state.combat.hpCurrent > maxHp) {
        state.combat.hpCurrent = maxHp;
    }
    DOM.hpCurrent.value = state.combat.hpCurrent;

    // Health Bar
    const hpPercent = Math.max(0, Math.min(100, (state.combat.hpCurrent / state.combat.hpMax) * 100));
    DOM.hpBar.style.width = `${hpPercent}%`;

    if (hpPercent < 25) DOM.hpBar.style.background = "linear-gradient(90deg, #991b1b, #ef4444)";
    else DOM.hpBar.style.background = "linear-gradient(90deg, var(--accent-red), #fb7185)";
}

// --- Rendering ---
function renderAttributes() {
    DOM.attrContainer.innerHTML = '';
    ATTRIBUTES.forEach(attr => {
        const score = state.attributes[attr.id];
        const mod = getModifier(score);
        const modClass = mod >= 0 ? 'positive' : 'negative';

        const html = `
            <div class="attr-card">
                <div class="attr-info">
                    <span class="attr-name">${attr.name}</span>
                    <span class="attr-sub">${attr.full}</span>
                </div>
                <div class="attr-controls">
                    <button class="attr-step-btn" data-attr="${attr.id}" data-delta="-1" aria-label="Decrease ${attr.full}">−</button>
                    <input type="number" class="attr-input" data-attr="${attr.id}" value="${score}" min="1" max="30">
                    <div class="attr-mod ${modClass}" id="mod-${attr.id}">${formatMod(mod)}</div>
                    <button class="attr-step-btn" data-attr="${attr.id}" data-delta="1" aria-label="Increase ${attr.full}">+</button>
                </div>
            </div>
        `;
        DOM.attrContainer.insertAdjacentHTML('beforeend', html);
    });

    // Bind attribute inputs
    document.querySelectorAll('.attr-input').forEach(input => {
        input.addEventListener('change', (e) => {
            const attr = e.target.dataset.attr;
            const val = parseInt(e.target.value) || 10;
            state.attributes[attr] = Math.min(30, Math.max(1, val));
            e.target.value = state.attributes[attr];

            // Update UI Mod
            const mod = getModifier(state.attributes[attr]);
            const modEl = document.getElementById(`mod-${attr}`);
            modEl.textContent = formatMod(mod);
            modEl.className = `attr-mod ${mod >= 0 ? 'positive' : 'negative'}`;

            updateDerivedStats();
        });
    });

    // Bind +/- stepper buttons
    document.querySelectorAll('.attr-step-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const attr = btn.dataset.attr;
            const delta = parseInt(btn.dataset.delta);
            const newVal = Math.min(30, Math.max(1, (state.attributes[attr] || 10) + delta));
            state.attributes[attr] = newVal;

            const input = document.querySelector(`.attr-input[data-attr="${attr}"]`);
            if (input) input.value = newVal;

            const mod = getModifier(newVal);
            const modEl = document.getElementById(`mod-${attr}`);
            modEl.textContent = formatMod(mod);
            modEl.className = `attr-mod ${mod >= 0 ? 'positive' : 'negative'}`;

            updateDerivedStats();
        });
    });
}

// Render Item Card HTML
function createItemCard(item, isAllocatedList) {
    const el = document.createElement('div');
    el.className = 'drag-item';
    el.draggable = true;
    el.dataset.id = item.id;
    el.dataset.source = isAllocatedList; // 'allocated', 'abilities' or 'available'

    // Icons
    let icon = 'fa-box';
    if (item.type === 'weapon') icon = 'fa-khanda';
    if (item.type === 'armor') icon = 'fa-shield-halved';
    if (item.type === 'potion') icon = 'fa-flask';
    if (item.type === 'ring') icon = 'fa-ring';
    if (item.type === 'feat') icon = 'fa-star';
    if (item.type === 'class_feature') icon = 'fa-bolt';
    if (item.type === 'spell') icon = 'fa-fire-flame-curved';
    if (item.type === 'spell_slot') icon = 'fa-wand-sparkles';

    // Stats string
    let statsHtml = '';
    if (item.damage) statsHtml += `<span class="item-stat-badge">${item.damage}</span>`;
    if (item.ac || item.acBonus) statsHtml += `<span class="item-stat-badge">AC ${item.ac || ('+' + item.acBonus)}</span>`;
    if (item.cost) statsHtml += `<span class="item-stat-badge cost-badge">${item.cost} XP</span>`;

    // Equip toggle button
    let equipBtn = '';
    let isEquipable = ['weapon', 'armor', 'shield'].includes(item.type) || item.ac !== undefined || item.acBonus !== undefined;

    if (isAllocatedList === 'allocated' && isEquipable) {
        let btnColor = item.equipped ? 'var(--accent-green)' : 'var(--text-secondary)';
        let iconClass = item.equipped ? 'fa-solid fa-circle-check' : 'fa-regular fa-circle';
        equipBtn = `<button class="icon-btn equip-btn" data-id="${item.id}" title="Toggle Equip" style="color: ${btnColor}">
            <i class="${iconClass}"></i>
        </button>`;
    }

    // Resource trackers (spells, class features channels) - show when in abilities or spells panel
    let resourceHtml = '';
    if ((isAllocatedList === 'abilities' || isAllocatedList === 'spells') && item.resources) {
        let bubbles = '';
        const max = item.resources.max || 0;
        const current = item.resources.current || 0;

        for (let i = 0; i < max; i++) {
            bubbles += `<div class="resource-bubble ${i < current ? 'filled' : ''}" data-idx="${i}"></div>`;
        }

        resourceHtml = `
            <div class="resource-tracker">
                <div class="resource-header">
                    <span>${item.resources.name}</span>
                    <span>${current} / ${max}</span>
                </div>
                <div class="resource-bubbles">
                    ${bubbles}
                </div>
            </div>
        `;
    }

    el.innerHTML = `
        <div class="drag-item-header">
            <div class="item-info">
                <div class="item-name">
                    <i class="fa-solid ${icon}" style="color: var(--accent-purple)"></i> 
                    ${item.name}
                </div>
                <div class="item-type type-${item.type}">${item.type.replace('_', ' ')}</div>
                <div class="item-stats">${statsHtml}</div>
            </div>
            <div class="item-actions">
                ${equipBtn}
            </div>
        </div>
        ${resourceHtml}
    `;

    // Drag events
    el.addEventListener('dragstart', (e) => {
        el.classList.add('dragging');
        e.dataTransfer.setData('text/plain', item.id);
        e.dataTransfer.setData('source', el.dataset.source);
        e.dataTransfer.effectAllowed = 'move';
        // Small delay so the ghost image captures the full card
        setTimeout(() => el.classList.add('drag-ghost'), 0);
    });

    el.addEventListener('dragend', () => {
        el.classList.remove('dragging');
        el.classList.remove('drag-ghost');
        // Remove any leftover insert indicators
        document.querySelectorAll('.drop-indicator').forEach(d => d.remove());
        document.querySelectorAll('.drop-zone').forEach(z => z.classList.remove('drag-over'));
        const mgmt = document.getElementById('spells-management-container');
        if (mgmt) mgmt.classList.remove('spell-mgmt-drag-over');
    });

    // Dragover on the card itself: show insert indicator above/below
    el.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const draggingSource = e.dataTransfer.types.includes('source')
            ? null  // can't read mid-drag in FF, we rely on data-source
            : null;

        // Remove any existing indicators inside the same list
        const parentList = el.parentElement;
        parentList.querySelectorAll('.drop-indicator').forEach(d => d.remove());

        // Determine insert position: top half → before, bottom half → after
        const rect = el.getBoundingClientRect();
        const mid = rect.top + rect.height / 2;
        const indicator = document.createElement('div');
        indicator.className = 'drop-indicator';
        if (e.clientY < mid) {
            el.insertAdjacentElement('beforebegin', indicator);
            el.dataset.dropBefore = 'true';
        } else {
            el.insertAdjacentElement('afterend', indicator);
            el.dataset.dropBefore = 'false';
        }
    });

    el.addEventListener('dragleave', () => {
        delete el.dataset.dropBefore;
    });

    // Drop ON a card (reorder within same list, or move to different list)
    el.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        document.querySelectorAll('.drop-indicator').forEach(d => d.remove());

        const draggedId = e.dataTransfer.getData('text/plain');
        const sourceList = e.dataTransfer.getData('source');
        const targetList = el.dataset.source;

        if (draggedId === item.id) return; // dropped on itself

        if (sourceList === targetList) {
            // ── Same list: reorder ────────────────────────────────────
            const arr = getArrayByName(sourceList);
            const fromIdx = arr.findIndex(i => i.id === draggedId);
            const toIdx = arr.findIndex(i => i.id === item.id);
            if (fromIdx === -1 || toIdx === -1) return;

            const insertBefore = el.dataset.dropBefore !== 'false';

            // Remove the dragged item
            const [moved] = arr.splice(fromIdx, 1);

            // Recalculate destination index after removal
            const newToIdx = arr.findIndex(i => i.id === item.id);
            const insertAt = insertBefore ? newToIdx : newToIdx + 1;
            arr.splice(insertAt, 0, moved);

            renderLists();
        } else {
            // ── Different list: standard move ─────────────────────────
            simulateDrop(draggedId, sourceList, targetList);
        }
        delete el.dataset.dropBefore;
    });

    // Touch drag-and-drop support
    let touchMoving = false;
    let touchClone = null;

    el.addEventListener('touchstart', (e) => {
        touchMoving = false;
    }, { passive: true });

    el.addEventListener('touchmove', (e) => {
        touchMoving = true;
        e.preventDefault();
        const touch = e.touches[0];

        if (!touchClone) {
            touchClone = el.cloneNode(true);
            touchClone.style.cssText = `
                position: fixed; opacity: 0.8; pointer-events: none;
                z-index: 9999; width: ${el.offsetWidth}px;
                box-shadow: 0 8px 24px rgba(0,0,0,0.5);
                border-color: var(--accent-purple);
                transform: scale(1.04);
            `;
            document.body.appendChild(touchClone);
            el.classList.add('dragging');
        }

        touchClone.style.left = (touch.clientX - touchClone.offsetWidth / 2) + 'px';
        touchClone.style.top = (touch.clientY - 30) + 'px';

        // Highlight drop zone under finger
        document.querySelectorAll('.drop-zone').forEach(z => z.classList.remove('drag-over'));
        const target = document.elementFromPoint(touch.clientX, touch.clientY);
        const zone = target && target.closest('.drop-zone');
        if (zone) zone.classList.add('drag-over');
    }, { passive: false });

    el.addEventListener('touchend', (e) => {
        if (touchClone) {
            touchClone.remove();
            touchClone = null;
        }
        el.classList.remove('dragging');
        document.querySelectorAll('.drop-zone').forEach(z => z.classList.remove('drag-over'));

        if (!touchMoving) return; // It was a tap, not a drag

        const touch = e.changedTouches[0];
        const target = document.elementFromPoint(touch.clientX, touch.clientY);
        const zone = target && target.closest('.drop-zone');

        if (zone) {
            // Determine target list name from zone id
            const zoneId = zone.id;
            let targetListName = '';
            if (zoneId === 'allocated-zone') targetListName = 'allocated';
            if (zoneId === 'abilities-zone') targetListName = 'abilities';
            if (zoneId === 'available-zone') targetListName = 'available';

            if (targetListName) {
                simulateDrop(item.id, el.dataset.source, targetListName);
            }
        }
    }, { passive: true });

    // Equip event
    if (isAllocatedList === 'allocated' && isEquipable) {
        const btn = el.querySelector('.equip-btn');
        btn.addEventListener('click', () => {
            const tgt = state.allocatedItems.find(i => i.id === item.id);
            if (tgt) {
                if (!tgt.equipped && tgt.type === 'armor') {
                    state.allocatedItems.forEach(i => {
                        if (i.type === 'armor' && i.id !== tgt.id) i.equipped = false;
                    });
                }
                tgt.equipped = !tgt.equipped;
                renderLists();
                updateDerivedStats();
            }
        });
    }

    // Resource clicking event
    if (isAllocatedList === 'abilities' && item.resources) {
        const bubbles = el.querySelectorAll('.resource-bubble');
        bubbles.forEach(bubble => {
            bubble.addEventListener('click', (e) => {
                const idx = parseInt(e.target.dataset.idx);
                // Toggle logic: clicking the first empty bubble fills it, clicking the last filled bubble un-fills it
                // A simpler logic is that clicking a bubble sets "current" to `idx + 1` if it's currently at `idx`, or toggles it off.
                // Let's just make it toggle based on current value.
                if (item.resources.current === idx + 1) {
                    item.resources.current = idx; // Decrease
                } else {
                    item.resources.current = idx + 1; // Increase up to this bubble
                }
                renderLists();
            });
        });
    }

    return el;
}

// ============================================================
// Spell Slots Renderer
// ============================================================
const SPELL_LEVEL_NAMES = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];

function renderSpellSlots() {
    const tracker = DOM.spellSlotsTracker;
    if (!tracker) return;
    tracker.innerHTML = '';

    for (let level = 1; level <= 9; level++) {
        const slot = state.spellSlots[level];
        const maxCapped = Math.min(slot.max, 9);
        const usedCapped = Math.min(slot.used, maxCapped);

        // Build checkboxes (max 9)
        let boxes = '';
        for (let i = 0; i < maxCapped; i++) {
            const isUsed = i < usedCapped;
            boxes += `<button class="slot-box ${isUsed ? 'used' : ''}" data-level="${level}" data-idx="${i}" title="${isUsed ? 'Used' : 'Available'}"></button>`;
        }

        tracker.insertAdjacentHTML('beforeend', `
            <div class="spell-slot-row" data-level="${level}">
                <div class="slot-label">
                    <span class="slot-level">${SPELL_LEVEL_NAMES[level]}</span>
                    <span class="slot-counter">${usedCapped}/${maxCapped}</span>
                </div>
                <div class="slot-boxes">${boxes || '<span class="slot-none">—</span>'}</div>
                <div class="slot-max-control">
                    <label>Max</label>
                    <input type="number" class="slot-max-input" data-level="${level}" value="${slot.max}" min="0" max="9">
                </div>
            </div>
        `);
    }

    // Bind checkbox toggles
    tracker.querySelectorAll('.slot-box').forEach(btn => {
        btn.addEventListener('click', () => {
            const level = parseInt(btn.dataset.level);
            const idx = parseInt(btn.dataset.idx);
            const slot = state.spellSlots[level];
            // Clicking a used slot at the boundary un-uses it; otherwise marks up to idx+1
            if (slot.used === idx + 1) {
                slot.used = idx;
            } else {
                slot.used = idx + 1;
            }
            renderSpellSlots();
        });
    });

    // Bind max inputs
    tracker.querySelectorAll('.slot-max-input').forEach(input => {
        input.addEventListener('change', () => {
            const level = parseInt(input.dataset.level);
            const newMax = Math.max(0, Math.min(9, parseInt(input.value) || 0));
            state.spellSlots[level].max = newMax;
            // Clamp used to new max
            state.spellSlots[level].used = Math.min(state.spellSlots[level].used, newMax);
            renderSpellSlots();
        });
    });
}

function renderLists() {
    // 1. Allocated (Inventory)
    DOM.allocatedList.innerHTML = '';
    if (state.allocatedItems.length === 0) {
        DOM.allocatedZone.querySelector('.empty-state').style.display = 'flex';
    } else {
        DOM.allocatedZone.querySelector('.empty-state').style.display = 'none';
        state.allocatedItems.forEach(item => {
            DOM.allocatedList.appendChild(createItemCard(item, 'allocated'));
        });
    }
    DOM.allocatedCount.textContent = `${state.allocatedItems.length} items`;

    // 2. Abilities
    DOM.abilitiesList.innerHTML = '';
    if (state.allocatedAbilities.length === 0) {
        DOM.abilitiesZone.querySelector('.empty-state').style.display = 'flex';
    } else {
        DOM.abilitiesZone.querySelector('.empty-state').style.display = 'none';
        state.allocatedAbilities.forEach(item => {
            DOM.abilitiesList.appendChild(createItemCard(item, 'abilities'));
        });
    }

    // 3. Spell panels — rendered by level grouping (replaces old flat spell list)
    renderSpellsByLevel();

    // 4. Available non-spell Items (Sheet Resources column)
    DOM.availableList.innerHTML = '';
    const searchTerm = DOM.searchInput ? DOM.searchInput.value.toLowerCase() : '';
    const filteredAvailable = state.availableItems.filter(item =>
        item.name.toLowerCase().includes(searchTerm) ||
        item.type.toLowerCase().includes(searchTerm)
    );
    if (state.availableItems.length === 0) {
        DOM.availableEmpty.style.display = 'flex';
        DOM.availableEmpty.innerHTML = `<i class="fa-solid fa-folder-plus"></i><p>Click "Load Items" to select a folder containing JSON items.</p>`;
    } else if (filteredAvailable.length === 0) {
        DOM.availableEmpty.style.display = 'flex';
        DOM.availableEmpty.innerHTML = `<i class="fa-solid fa-search"></i><p>No items match search.</p>`;
    } else {
        DOM.availableEmpty.style.display = 'none';
        filteredAvailable.forEach(item => {
            DOM.availableList.appendChild(createItemCard(item, 'available'));
        });
    }
    DOM.availableCount.textContent = `${state.availableItems.length} loaded`;

    // 5. Spell Slots Panel
    renderSpellSlots();

    // Update XP display
    DOM.xpInput.value = state.identity.xp;
}

// ============================================================
// Spells By Level Renderer (Available + Management panels)
// ============================================================
const CANTRIP_LABEL = 'Cantrip';

function groupByLevel(arr) {
    const groups = {};
    arr.forEach(item => {
        const lv = item.level !== undefined ? item.level : 0;
        if (!groups[lv]) groups[lv] = [];
        groups[lv].push(item);
    });
    return groups;
}

function renderSpellsByLevel() {
    const sourceContainer = document.getElementById('spells-source-container');
    const mgmtContainer = document.getElementById('spells-management-container');
    const sourceEmpty = document.getElementById('spells-source-empty');
    const mgmtEmpty = document.getElementById('spells-mgmt-empty');

    // ── Available Spells (left panel) ─────────────────────────────────────
    if (sourceContainer) {
        // Keep the empty-state div; clean other children
        [...sourceContainer.children].forEach(c => {
            if (!c.classList.contains('spell-empty-global')) c.remove();
        });

        const spellSearch = DOM.spellSearchInput ? DOM.spellSearchInput.value.toLowerCase() : '';
        const filtered = state.availableSpells.filter(item =>
            item.name.toLowerCase().includes(spellSearch) ||
            String(item.level || 0).includes(spellSearch)
        );

        if (DOM.spellsSourceCount)
            DOM.spellsSourceCount.textContent = `${state.availableSpells.length} loaded`;

        if (state.availableSpells.length === 0) {
            if (sourceEmpty) { sourceEmpty.style.display = 'flex'; sourceEmpty.innerHTML = `<i class="fa-solid fa-book-open"></i><p>Load spell JSON files to see them here.</p>`; }
        } else if (filtered.length === 0) {
            if (sourceEmpty) { sourceEmpty.style.display = 'flex'; sourceEmpty.innerHTML = `<i class="fa-solid fa-search"></i><p>No spells match search.</p>`; }
        } else {
            if (sourceEmpty) sourceEmpty.style.display = 'none';
            const groups = groupByLevel(filtered);
            Object.keys(groups).sort((a, b) => +a - +b).forEach(lv => {
                const label = +lv === 0 ? CANTRIP_LABEL : (SPELL_LEVEL_NAMES[+lv] || `Level ${lv}`);
                const section = buildLevelSection(lv, label, groups[lv], 'spell-source', false);
                sourceContainer.appendChild(section);
            });
        }
    }

    // ── Spell Management (center panel) ───────────────────────────────────
    if (mgmtContainer) {
        [...mgmtContainer.children].forEach(c => {
            if (!c.classList.contains('spell-empty-global')) c.remove();
        });

        const total = state.allocatedSpells.length;
        const countEl = document.getElementById('spells-count');
        if (countEl) countEl.textContent = `${total} spells`;

        if (total === 0) {
            if (mgmtEmpty) mgmtEmpty.style.display = 'flex';
        } else {
            if (mgmtEmpty) mgmtEmpty.style.display = 'none';
        }

        // Always render ALL 9 levels as potential drop targets (+ cantrip)
        const groups = groupByLevel(state.allocatedSpells);
        const allLevels = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
        allLevels.forEach(lv => {
            const label = lv === 0 ? CANTRIP_LABEL : (SPELL_LEVEL_NAMES[lv] || `Level ${lv}`);
            const items = groups[lv] || [];
            const section = buildLevelSection(lv, label, items, 'spells', true);
            mgmtContainer.appendChild(section);
        });

        // ── Global drop handler: accept spell dropped ANYWHERE in the center panel ──
        // This lets users drag from Available Spells without having to aim at a specific
        // level sub-zone; the spell is routed automatically by its own level property.
        mgmtContainer.addEventListener('dragover', (e) => {
            const srcList = e.dataTransfer.types.includes('source') ? null : null; // can't read mid-drag
            e.preventDefault();
            mgmtContainer.classList.add('spell-mgmt-drag-over');
        });
        mgmtContainer.addEventListener('dragleave', (e) => {
            if (!mgmtContainer.contains(e.relatedTarget)) {
                mgmtContainer.classList.remove('spell-mgmt-drag-over');
            }
        });
        mgmtContainer.addEventListener('drop', (e) => {
            // Let per-level zones handle drops that land directly on them (stopPropagation
            // is NOT called there, so this will also fire — guard against double-processing
            // by checking if a sub-zone already handled the drop via e.defaultPrevented).
            // Actually: since sub-zones call simulateDrop and return, we process here too.
            // Use a flag on the event to avoid double-drop.
            if (e._spellDropHandled) return;
            e._spellDropHandled = true;

            e.preventDefault();
            mgmtContainer.classList.remove('spell-mgmt-drag-over');
            document.querySelectorAll('.drop-indicator').forEach(d => d.remove());

            const itemId = e.dataTransfer.getData('text/plain');
            const sourceList = e.dataTransfer.getData('source');
            if (!itemId) return;

            const srcArr = getArrayByName(sourceList);
            const draggedItem = srcArr ? srcArr.find(i => i.id === itemId) : null;
            if (!draggedItem) return;

            const spellTypes = ['spell', 'spell_slot'];
            if (!spellTypes.includes(draggedItem.type)) return;

            // Route to allocatedSpells — renderSpellsByLevel groups by level automatically
            simulateDrop(itemId, sourceList, 'spells');
        });
    }
}


/**
 * Build a spell level section with header + optional drop-zone.
 * @param {number|string} level
 * @param {string} label
 * @param {Array} items
 * @param {string} listName - 'spell-source' or 'spells'
 * @param {boolean} isDropTarget - whether to make the zone a valid drop target
 */
function buildLevelSection(level, label, items, listName, isDropTarget) {
    const section = document.createElement('div');
    section.className = 'spell-level-section';
    section.dataset.level = level;

    const header = document.createElement('div');
    header.className = 'spell-level-header';
    header.innerHTML = `<span>${label}</span><span class="spell-level-count">${items.length}</span>`;
    section.appendChild(header);

    const zone = document.createElement('div');
    zone.className = 'drop-zone spell-level-zone' + (isDropTarget ? ' spell-drop-target' : '');
    zone.dataset.level = level;
    zone.dataset.listName = listName;

    const list = document.createElement('div');
    list.className = 'item-list';
    items.forEach(it => list.appendChild(createItemCard(it, listName)));
    zone.appendChild(list);

    // For management panel: always accepts drops of matching level
    if (isDropTarget) {
        zone.addEventListener('dragover', (e) => {
            e.preventDefault();
            zone.classList.add('drag-over');
        });
        zone.addEventListener('dragleave', (e) => {
            // Only remove if cursor truly left this zone (not just moved to a child)
            if (!zone.contains(e.relatedTarget)) {
                zone.classList.remove('drag-over');
            }
        });
        zone.addEventListener('drop', (e) => {
            e.preventDefault();
            zone.classList.remove('drag-over');
            document.querySelectorAll('.drop-indicator').forEach(d => d.remove());

            const itemId = e.dataTransfer.getData('text/plain');
            const sourceList = e.dataTransfer.getData('source');
            const targetLv = parseInt(zone.dataset.level);

            // Find the item to validate its level
            const srcArr = getArrayByName(sourceList);
            const draggedItem = srcArr.find(i => i.id === itemId);
            if (!draggedItem) return;

            const itemLevel = draggedItem.level !== undefined ? parseInt(draggedItem.level) : 0;
            if (itemLevel !== targetLv) {
                zone.style.borderColor = '#ef4444';
                setTimeout(() => zone.style.borderColor = '', 600);
                return;
            }

            simulateDrop(itemId, sourceList, listName);
        });
    }

    section.appendChild(zone);
    return section;
}

// --- Drag & Drop ---
function getArrayByName(name) {
    if (name === 'allocated') return state.allocatedItems;
    if (name === 'abilities') return state.allocatedAbilities;
    if (name === 'spells') return state.allocatedSpells;
    if (name === 'available') return state.availableItems;
    if (name === 'spell-source') return state.availableSpells;
    return [];
}

// Shared drop logic (used by mouse D&D and touch D&D)
function simulateDrop(itemId, sourceList, targetListName, insertBeforeId = null) {
    if (sourceList === targetListName && insertBeforeId === null) return;

    const sourceArray = getArrayByName(sourceList);
    let targetListFinal = targetListName;
    const targetArray = getArrayByName(targetListFinal);

    const itemIndex = sourceArray.findIndex(i => i.id === itemId);
    if (itemIndex === -1) return;

    const item = sourceArray[itemIndex];

    // Validation rules
    const abilitiesTypes = ['feat', 'class_feature'];
    const spellTypes = ['spell', 'spell_slot'];

    if (targetListName === 'allocated' && (abilitiesTypes.includes(item.type) || spellTypes.includes(item.type))) {
        return alert('Feats, Class Features and Spells cannot be dropped in the Inventory!');
    }
    if (targetListName === 'abilities' && (!abilitiesTypes.includes(item.type))) {
        return alert('Only Feats and Class Features can be dropped in the Active Abilities section!');
    }
    if (targetListName === 'spells' && (!spellTypes.includes(item.type))) {
        return alert('Only Spells and Spell Slots can be dropped in the Spell Management section!');
    }
    // spell-source is the return zone for spells — only allows spells back
    if (targetListName === 'spell-source' && !spellTypes.includes(item.type)) {
        return;
    }
    // available is the return zone for non-spell items — only allows non-spells back
    if (targetListName === 'available' && spellTypes.includes(item.type)) {
        // redirect back to spell-source instead
        targetListName = 'spell-source';
    }

    // XP Processing
    if (item.cost) {
        if (sourceList === 'available' && targetListName !== 'available') {
            if (state.identity.xp < item.cost) {
                return alert(`Not enough XP to acquire ${item.name}! Requires ${item.cost} XP.`);
            }
            state.identity.xp -= item.cost;
        } else if (sourceList !== 'available' && targetListName === 'available') {
            state.identity.xp += item.cost;
        }
    }

    sourceArray.splice(itemIndex, 1);

    if (targetListName === 'available') {
        item.equipped = false;
    } else if (targetListName === 'allocated') {
        item.equipped = ['weapon', 'armor', 'shield'].includes(item.type) || item.ac !== undefined || item.acBonus !== undefined;
    }

    if (sourceList === targetListName && insertBeforeId) {
        // Reorder within same array
        const targetArray2 = getArrayByName(targetListName);
        const insertIdx = targetArray2.findIndex(i => i.id === insertBeforeId);
        if (insertIdx === -1) {
            targetArray2.push(item);
        } else {
            targetArray2.splice(insertIdx, 0, item);
        }
    } else {
        const targetArray = getArrayByName(targetListName);
        targetArray.push(item);
    }

    renderLists();
    updateDerivedStats();
}

function bindDropZone(zoneElement, targetListName) {
    zoneElement.addEventListener('dragover', (e) => {
        e.preventDefault();
        zoneElement.classList.add('drag-over');
    });

    zoneElement.addEventListener('dragleave', (e) => {
        // Only remove the highlight when the cursor truly leaves this zone.
        // Without this check, moving over child elements causes rapid flicker.
        if (!zoneElement.contains(e.relatedTarget)) {
            zoneElement.classList.remove('drag-over');
        }
    });

    zoneElement.addEventListener('drop', (e) => {
        if (e._dropHandled) return;
        e._dropHandled = true;
        e.preventDefault();
        zoneElement.classList.remove('drag-over');

        const itemId = e.dataTransfer.getData('text/plain');
        const sourceList = e.dataTransfer.getData('source');

        simulateDrop(itemId, sourceList, targetListName);
    });
}


// --- Events ---
function bindEvents() {
    // Combat Stats
    DOM.speed.addEventListener('change', (e) => state.combat.speed = e.target.value);

    const updateHp = () => {
        state.combat.hpCurrent = parseInt(DOM.hpCurrent.value) || 0;
        // hpMax is now calculated automatically
        updateDerivedStats();
    };
    DOM.hpCurrent.addEventListener('change', updateHp);

    const updateHd = () => {
        const currentHd = parseInt(DOM.hdCurrent.value) || 0;
        const maxHd = parseInt(DOM.hdMax.value) || 1;
        // The value entered is the valid remaining hit dice
        // state tracks hdUsed
        let newUsed = maxHd - currentHd;
        state.combat.hdUsed = Math.max(0, Math.min(newUsed, maxHd));
        updateDerivedStats(); // this will clamp DOM.hdCurrent back to a valid value if needed
    };
    DOM.hdCurrent.addEventListener('change', updateHd);

    // Identity
    document.getElementById('char-name').addEventListener('change', e => state.identity.name = e.target.value);
    document.getElementById('char-race').addEventListener('change', e => state.identity.race = e.target.value);

    // XP Add
    DOM.xpInput.addEventListener('change', (e) => {
        state.identity.xp = parseInt(e.target.value) || 0;
        renderLists(); // Re-render to show correct limits if needed
    });

    // Filter
    DOM.searchInput.addEventListener('input', renderLists);

    // Drag and Drop — static zones
    bindDropZone(DOM.allocatedZone, 'allocated');
    bindDropZone(DOM.abilitiesZone, 'abilities');
    bindDropZone(DOM.availableZone, 'available');

    // Global drop handler for center sheet (routes items automatically)
    const panelSheet = document.getElementById('panel-sheet');
    if (panelSheet) {
        panelSheet.addEventListener('dragover', (e) => {
            e.preventDefault();
        });
        panelSheet.addEventListener('drop', (e) => {
            if (e._dropHandled) return;
            e._dropHandled = true;
            e.preventDefault();

            const itemId = e.dataTransfer.getData('text/plain');
            const sourceList = e.dataTransfer.getData('source');
            if (!itemId) return;

            const srcArr = getArrayByName(sourceList);
            const draggedItem = srcArr ? srcArr.find(i => i.id === itemId) : null;
            if (!draggedItem) return;

            const abilitiesTypes = ['feat', 'class_feature'];
            const spellTypes = ['spell', 'spell_slot'];

            if (abilitiesTypes.includes(draggedItem.type)) {
                simulateDrop(itemId, sourceList, 'abilities');
            } else if (spellTypes.includes(draggedItem.type)) {
                simulateDrop(itemId, sourceList, 'spells');
            } else {
                simulateDrop(itemId, sourceList, 'allocated');
            }
        });
    }
    // Note: Spell drop zones are bound dynamically per-level in buildLevelSection().
    // Note: spell-source return zone is also bound inside buildLevelSection().

    // Spell search
    if (DOM.spellSearchInput) DOM.spellSearchInput.addEventListener('input', renderLists);

    async function handleFileSelection(event) {
        const files = Array.from(event.target.files).filter(f => f.name.toLowerCase().endsWith('.json'));
        if (files.length === 0) {
            if (event.target.id === 'folder-input') {
                return alert('No .json files found in the selected folder.');
            }
            return; // Silent on individual file cancel or non-json select
        }

        const newItems = [];
        for (const file of files) {
            try {
                const text = await file.text();
                const json = JSON.parse(text);
                if (!json.id) json.id = 'item_' + Math.random().toString(36).substr(2, 9);
                newItems.push(json);
            } catch (err) {
                console.error(`Failed to parse ${file.name}`, err);
            }
        }

        if (newItems.length > 0) {
            const existingIds = new Set([
                ...state.availableItems.map(i => i.id),
                ...state.availableSpells.map(i => i.id),
                ...state.allocatedItems.map(i => i.id),
                ...state.allocatedAbilities.map(i => i.id),
                ...state.allocatedSpells.map(i => i.id)
            ]);

            const uniqueNew = newItems.filter(i => !existingIds.has(i.id));

            if (uniqueNew.length === 0) {
                alert('No new unique items were found (they might already be loaded).');
            } else {
                // Split: spells and spell_slots go to availableSpells; everything else to availableItems
                const spellTypes = ['spell', 'spell_slot'];
                uniqueNew.forEach(item => {
                    if (spellTypes.includes(item.type)) {
                        state.availableSpells.push(item);
                    } else {
                        state.availableItems.push(item);
                    }
                });
                renderLists();
                console.log(`Successfully loaded ${uniqueNew.length} items.`);
            }
        }
        // Reset inputs so the same folder/file can be re-selected if needed
        event.target.value = '';
    }

    DOM.folderInput.addEventListener('change', handleFileSelection);
    DOM.fileInput.addEventListener('change', handleFileSelection);

    // Export Logic
    DOM.btnExport.addEventListener('click', () => {
        const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(state, null, 2));
        const downloadAnchorNode = document.createElement('a');
        downloadAnchorNode.setAttribute("href", dataStr);
        downloadAnchorNode.setAttribute("download", `${state.identity.name.replace(/\s+/g, '_')}_sheet.json`);
        document.body.appendChild(downloadAnchorNode);
        downloadAnchorNode.click();
        downloadAnchorNode.remove();
    });

    // Import Logic
    DOM.btnImport.addEventListener('click', () => {
        DOM.importInput.click();
    });

    DOM.importInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const importedState = JSON.parse(event.target.result);

                // Extremely basic validation
                if (importedState.attributes && importedState.combat) {
                    state = importedState;

                    // Sync UI with imported state
                    document.getElementById('char-name').value = state.identity.name;
                    document.getElementById('char-race').value = state.identity.race;
                    DOM.xpInput.value = state.identity.xp || 0;

                    DOM.speed.value = state.combat.speed;
                    DOM.hpCurrent.value = state.combat.hpCurrent;
                    DOM.hpMax.value = state.combat.hpMax;

                    renderAttributes();
                    updateDerivedStats();
                    renderLists();
                } else {
                    alert('Invalid character sheet format.');
                }
            } catch (err) {
                alert('Error reading JSON file.');
            }
            DOM.importInput.value = ''; // Reset
        };
        reader.readAsText(file);
    });
}

// ============================================================
// Global Tab Navigation
// ============================================================

const MOBILE_BREAKPOINT = 768;

function isMobile() {
    return window.innerWidth <= MOBILE_BREAKPOINT;
}

function activateView(view) {
    const sheetView = document.getElementById('view-sheet');
    const spellsView = document.getElementById('view-spells');

    if (view === 'spells') {
        sheetView.style.display = 'none';
        spellsView.style.display = 'grid';
    } else {
        spellsView.style.display = 'none';
        sheetView.style.display = 'grid';
    }

    // Update active tab button state
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    const activeBtn = document.querySelector(`.tab-btn[data-view="${view}"]`);
    if (activeBtn) activeBtn.classList.add('active');
}

function initTabs() {
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            activateView(btn.dataset.view);
        });
    });

    // Show sheet view by default
    activateView('sheet');
}

// ============================================================
// Initialization
// ============================================================
function init() {
    renderAttributes();
    renderLists();
    updateDerivedStats();
    bindEvents();
    initTabs();
}

// Start
init();
