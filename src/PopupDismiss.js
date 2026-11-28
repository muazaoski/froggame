// One back action for the top visible popup; never click through into gameplay.
export function installPopupDismiss(entries, input, target = window) {
    let outsideGesture = false;
    const visible = entry => {
        const root = entry.root();
        return root && !root.hidden && root.getClientRects().length &&
            getComputedStyle(root).visibility !== 'hidden' && (!entry.active || entry.active(root));
    };
    const top = () => entries.filter(visible).map((entry, order) => ({entry, order,
        z: Number.parseInt(getComputedStyle(entry.root()).zIndex, 10) || 0
    })).sort((a,b) => b.z-a.z || b.order-a.order)[0]?.entry;
    const consume = event => { event.preventDefault(); event.stopImmediatePropagation(); };
    const close = entry => { input.releaseControls(); entry.close(); input.syncUIState(); };
    const keydown = event => {
        if (event.key !== 'Escape' && event.code !== 'Escape') return;
        const entry = top();
        if (!entry) return; // Existing placement/cursor Escape behavior remains.
        consume(event);
        if (!event.repeat) close(entry);
    };
    const pointerdown = event => {
        outsideGesture = false;
        if (event.button != null && event.button !== 0) return;
        const entry = top();
        if (!entry) return;
        const panel = entry.panel ? entry.root().querySelector(entry.panel) : entry.root();
        if (panel?.contains(event.target)) return;
        consume(event);
        close(entry); // Existing close-button callbacks may synchronously dispatch click.
        outsideGesture = true; // Swallow the user's remaining gesture, not that callback.
    };
    const remainder = event => {
        if (!outsideGesture) return;
        consume(event);
        if (event.type === 'click') outsideGesture = false;
    };
    target.addEventListener('keydown', keydown, true);
    target.addEventListener('pointerdown', pointerdown, true);
    const tails = ['pointerup','mousedown','mouseup','touchstart','touchend','click'];
    tails.forEach(type => target.addEventListener(type, remainder, {capture:true,passive:false}));
    return () => {
        target.removeEventListener('keydown', keydown, true);
        target.removeEventListener('pointerdown', pointerdown, true);
        tails.forEach(type => target.removeEventListener(type, remainder, true));
    };
}
