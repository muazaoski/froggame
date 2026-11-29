// HopRide passengers (Sidecar upgrade). A passenger job is a delivery job
// with kind 'ride': ride your scooter to where they wait, they hop into the
// sidecar, take them where they're going. They pay like a delivery (a bit
// more), and the tip follows how comfy the ride was: hard braking, big
// jumps and crashes all cost comfort. This file draws the passenger in the
// sidecar (the instanced frog rider, one slot) and makes the ride offers.
import * as THREE from 'three/webgpu';
import { RiderInstances, RIDER_COLORS, randomHelmet } from './RiderModel.js';

// Where the passenger sits, in the scooter mesh's frame (sidecar tub on the
// right, which is -x on a scooter facing +z).
export const SIDECAR = { x: -.92, z: -.3 };
const POSE = new THREE.Matrix4().compose(
    new THREE.Vector3(SIDECAR.x, .5, SIDECAR.z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(-.08, 0, 0)),
    new THREE.Vector3(.5, .5, .5));

const RIDE_LINES = {
    perfect: ['Smooth ride, terima kasih! 🐸', 'Best sidecar in the city.', 'I almost fell asleep, so comfy.'],
    ok: ['Thanks for the lift!', 'Got here in one piece. Ribbit.', 'Not bad, frog.'],
    rough: ['My tongue is still shaking 😵', 'Who taught you to brake?!', 'I left my lunch on the flyover.'],
    late: ['I could have hopped faster.', 'Late for my meeting, thanks a lot.'],
};
export const rideReview = (r) => {
    const pick = (l) => l[Math.floor(Math.random() * l.length)];
    return r.late ? pick(RIDE_LINES.late) : r.quality >= 92 ? pick(RIDE_LINES.perfect) : r.quality >= 60 ? pick(RIDE_LINES.ok) : pick(RIDE_LINES.rough);
};

export class Sidecar {
    constructor(world) {
        this.world = world;
        this.riders = new RiderInstances(world.scene, 1);
        this.m = new THREE.Matrix4();
        this.shown = false;
    }

    // Two passengers waiting near you who want to go somewhere.
    offers(p, customers, tripPay) {
        const city = this.world.city;
        if (!city || !p) return [];
        const places = [
            ...city.houses.map(h => ({ door: h.door, name: h.address?.split(',')[0] || 'a house', address: h.address || '' })),
            ...city.restaurants.filter(r => !r.kampung).map(r => ({ door: r.door, name: r.name[0] + r.name.slice(1).toLowerCase(), address: r.address || '' })),
        ];
        const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
        const out = [];
        for (let tries = 0; out.length < 2 && tries < 40; tries++) {
            const from = places[Math.floor(Math.random() * places.length)];
            const toShop = dist(from.door, p);
            if (toShop < 15 || toShop > 220) continue;
            const ends = places.filter(q => { const d = dist(q.door, from.door); return d > 90 && d < 420; });
            if (!ends.length) continue;
            const to = ends[Math.floor(Math.random() * ends.length)], trip = dist(from.door, to.door);
            const customer = customers[Math.floor(Math.random() * customers.length)];
            const pay = tripPay(trip);
            out.push({
                id: 'r' + Math.random().toString(36).slice(2), kind: 'ride', customer, note: null, special: null, items: null, qty: 1, item: '🧍 Passenger',
                restaurant: { name: customer, door: from.door, address: from.address, ride: true },
                house: { door: to.door, address: `${to.name}${to.address && to.address !== to.name ? ' · ' + to.address : ''}` },
                to: to.name, toShop, trip, ...pay, base: Math.round(pay.base * 1.3), pay: Math.round(pay.base * 1.3),
                color: RIDER_COLORS[Math.floor(Math.random() * RIDER_COLORS.length)], helmet: randomHelmet(),
            });
        }
        return out.sort((a, b) => a.toShop - b.toShop);
    }

    // Draw the passenger in the sidecar while a ride is on board.
    update() {
        const w = this.world, sc = w.myScooter, j = w.deliveries?.jobs?.find(x => x.kind === 'ride' && x.stage !== 'pickup');
        const on = !!(j && sc?.mesh && sc.look?.sidecar && sc.mesh.visible !== false);
        if (on) {
            sc.mesh.updateMatrixWorld();
            this.riders.set(0, sc.mesh.matrixWorld, j.color ?? RIDER_COLORS[0], j.helmet || null, POSE);
            this.riders.flush();
            this.shown = true;
        } else if (this.shown) {
            this.riders.hide(0); this.riders.flush();
            this.shown = false;
        }
    }
}
