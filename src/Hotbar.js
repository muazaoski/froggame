// Minecraft-style hotbar: nine slots along the bottom centre. Slot 1 is the
// tongue (selected by default). Keys 1-9 or Shift+wheel switch slots; the
// selected item decides what a left click does.
export const HOTBAR_ITEMS = [
    { id: 'tongue', name: 'Tongue', hint: 'Hold click: web-swing · grab frogs, ball, scooters', icon: '👅' },
    { id: 'fist', name: 'Kick', hint: 'Click: kick frogs and the ball', icon: '🦶' },
    { id: 'paint', name: 'Spray Paint', hint: 'Click: draw art to stick on walls', icon: '🎨' },
    { id: 'note', name: 'Sticky Note', hint: 'Click: write a note to stick on walls', icon: '📝' },
    null, null, null, null, null,
];

export class Hotbar {
    constructor(items = HOTBAR_ITEMS) {
        this.items = items;
        this.selected = 0;
        this.listeners = [];
        this.build();
    }

    get item() { return this.items[this.selected] || null; }
    get itemId() { return this.item?.id || 'empty'; }

    onChange(fn) { this.listeners.push(fn); }

    select(index, { announce = true } = {}) {
        const count = this.items.length;
        index = ((index % count) + count) % count;
        if (index === this.selected && this.root.querySelector('.slot.selected')) return;
        this.selected = index;
        this.slots.forEach((slot, i) => {
            slot.classList.toggle('selected', i === index);
            slot.setAttribute('aria-checked', String(i === index));
        });
        if (announce) this.announce();
        for (const fn of this.listeners) fn(this.item, index);
    }

    // Shift+wheel down = next slot.
    scroll(deltaY) {
        this.wheelAccum = (this.wheelAccum || 0) + deltaY;
        const step = Math.abs(this.wheelAccum) >= 40 ? Math.sign(this.wheelAccum) : 0;
        if (!step) return;
        this.wheelAccum = 0;
        this.select(this.selected + step);
    }

    announce() {
        const item = this.item;
        this.label.textContent = item ? item.name : 'Empty';
        this.label.title = item?.hint || '';
        this.label.classList.remove('show');
        void this.label.offsetWidth; // restart the fade animation
        this.label.classList.add('show');
    }

    build() {
        if (typeof document === 'undefined') return;
        this.root = document.createElement('div');
        this.root.id = 'hotbar';
        this.root.setAttribute('role', 'radiogroup');
        this.root.setAttribute('aria-label', 'Hotbar');
        this.label = document.createElement('div');
        this.label.id = 'hotbar-label';
        this.label.setAttribute('aria-live', 'polite');
        const row = document.createElement('div');
        row.className = 'slots';
        this.slots = this.items.map((item, i) => {
            const slot = document.createElement('button');
            slot.type = 'button';
            slot.className = 'slot' + (item ? '' : ' empty');
            slot.setAttribute('role', 'radio');
            slot.setAttribute('aria-label', `${i + 1}: ${item ? item.name : 'Empty'}`);
            if (item) slot.title = `${item.name} — ${item.hint}`;
            slot.innerHTML = `<span class="key">${i + 1}</span>${item ? `<span class="icon" aria-hidden="true">${item.icon}</span>` : ''}`;
            slot.addEventListener('click', (e) => { e.stopPropagation(); this.select(i); });
            row.appendChild(slot);
            return slot;
        });
        this.root.append(this.label, row);
        document.body.appendChild(this.root);
        this.select(0, { announce: false });
        this.root.hidden = true;
    }

    setVisible(visible) { if (this.root) this.root.hidden = !visible; }
}
