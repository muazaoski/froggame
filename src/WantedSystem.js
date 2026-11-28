// GTA-style heat: witnesses who report a crime raise the wanted level (0-5
// stars). With no new reports it cools off one star at a time.
export class WantedSystem {
    constructor() {
        this.level = 0;
        this.lastReport = 0;
        this.reportedEvents = new Set();
        this.build();
    }

    build() {
        if (typeof document === 'undefined') return;
        this.el = document.createElement('div');
        this.el.id = 'wanted-stars';
        this.el.setAttribute('role', 'status');
        this.el.setAttribute('aria-label', 'Wanted level 0');
        this.el.innerHTML = Array.from({ length: 5 }, () => '<span class="star">★</span>').join('');
        document.body.appendChild(this.el);
        this.render();
    }

    // One report per crime event counts; extra witnesses to the same event
    // don't stack, but a nastier crime (severity) adds more.
    report(eventId, severity = 1) {
        if (this.reportedEvents.has(eventId)) return;
        this.reportedEvents.add(eventId);
        if (this.reportedEvents.size > 200) this.reportedEvents.clear();
        this.level = Math.min(5, this.level + severity);
        this.lastReport = performance.now();
        this.render(true);
    }

    update() {
        if (this.level <= 0) return;
        // Cool down: one star every 25 s without a new report.
        if (performance.now() - this.lastReport > 25000) {
            this.level = Math.max(0, this.level - 1);
            this.lastReport = performance.now();
            this.render();
        }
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
