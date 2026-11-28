// GTA-style heat: witnesses who report a crime (or attacks on officers)
// raise the wanted level (0-5 stars). While police can see you the stars
// stay solid; out of sight they flash ("searching") and if you stay hidden
// long enough you lose them.
export class WantedSystem {
    constructor() {
        this.level = 0;
        this.lastSeen = 0;
        this.seen = false;
        this.reportedEvents = new Set();
        this.listeners = [];
        this.build();
    }

    onChange(fn) { this.listeners.push(fn); }
    emit(kind) { for (const fn of this.listeners) fn(kind, this.level); }

    build() {
        if (typeof document === 'undefined') return;
        this.el = document.createElement('div');
        this.el.id = 'wanted-stars';
        this.el.setAttribute('role', 'status');
        this.el.setAttribute('aria-label', 'Wanted level 0');
        this.el.innerHTML = Array.from({ length: 5 }, () => '<span class="star">★</span>').join('') + '<div class="arrest"><span></span></div>';
        document.body.appendChild(this.el);
        this.arrestBar = this.el.querySelector('.arrest');
        this.render();
    }

    // One report per crime event counts; severity scales the jump.
    report(eventId, severity = 1) {
        if (this.reportedEvents.has(eventId)) return;
        this.reportedEvents.add(eventId);
        if (this.reportedEvents.size > 200) this.reportedEvents.clear();
        const before = Math.ceil(this.level);
        this.level = Math.min(5, this.level + severity);
        this.lastSeen = performance.now(); // the report tells the police where you are
        this.render(Math.ceil(this.level) > before);
        if (Math.ceil(this.level) > before) this.emit('raised');
    }

    setSeen(seen) {
        this.seen = seen;
        if (seen) this.lastSeen = performance.now();
    }

    evadeMs() { return (10 + Math.ceil(this.level) * 4) * 1000; }

    update() {
        if (this.level <= 0) return;
        const searching = !this.seen;
        this.el?.classList.toggle('searching', searching);
        if (searching && performance.now() - this.lastSeen > this.evadeMs()) this.clear('evaded');
    }

    clear(reason) {
        if (this.level <= 0) return;
        this.level = 0;
        this.setArrest(0);
        this.el?.classList.remove('searching');
        this.render();
        this.emit(reason);
    }

    setArrest(progress) {
        if (!this.arrestBar) return;
        this.arrestBar.classList.toggle('show', progress > 0.02);
        this.arrestBar.firstElementChild.style.width = Math.min(100, progress * 100) + '%';
    }

    render(flash = false) {
        if (!this.el) return;
        const stars = this.el.querySelectorAll('.star');
        stars.forEach((star, i) => star.classList.toggle('on', i < Math.ceil(this.level)));
        this.el.classList.toggle('active', this.level > 0);
        this.el.setAttribute('aria-label', `Wanted level ${Math.ceil(this.level)}`);
        if (flash) { this.el.classList.remove('flash'); void this.el.offsetWidth; this.el.classList.add('flash'); }
    }
}
