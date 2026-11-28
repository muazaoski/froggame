// What the townsfolk say. Built like a "bark" system (Valve's dynamic
// dialog / L4D2, GTA V ped speech):
//   - every frog has an archetype with its own lines and walking pace;
//   - contextual rules (weather, time, place, what the player is doing)
//     are checked first, the most specific match wins;
//   - lines are short, one idea each;
//   - a city-wide memory stops the same line repeating, and a bubble budget
//     keeps the street from turning into a wall of speech bubbles;
//   - two idle frogs can stop and have a short overheard conversation.

export const ARCHETYPES = {
    foodie: {
        weight: 3, speed: [1.2, 1.8],
        lines: ['I could eat a whole pizza', 'Nasi lemak, best breakfast', 'Satay smells amazing', 'Mmm, smells like curry', 'Dim sum after work?', 'Teh tarik kurang manis please', 'Lapar la...', 'Is it lunch yet?', 'Roti canai with extra dhal', 'I rate every noodle shop. 7/10 so far.'],
    },
    office: {
        weight: 3, speed: [1.8, 2.4],
        lines: ['Late for the meeting again...', 'This email could have been a ribbit.', 'Coffee. Need coffee.', 'Is it Friday yet?', 'My boss is a toad.', 'Five more minutes of sunshine.', 'Ugh, Monday energy.'],
    },
    tourist: {
        weight: 2, speed: [1.0, 1.5],
        lines: ['Which way to the beach?', 'So many tall buildings!', 'Is this the famous plaza?', 'Excuse me, where is the fountain?', 'Photo for my pond back home!', 'The food here is incredible.'],
    },
    skater: {
        weight: 2, speed: [2.2, 2.9],
        lines: ['Skate park is open!', 'Did you see my kickflip?', 'Sick rail over there.', 'Gonna hit the ramps later.', 'Hop, pop, land. Easy.'],
    },
    auntie: {
        weight: 2, speed: [0.9, 1.3],
        lines: ['Aiyo, so hot today.', 'Young frogs these days...', 'Have you eaten yet?', 'Pasar malam tonight!', 'My grandtadpoles never call.', 'Wear a jacket, you\'ll catch a cold.'],
    },
    student: {
        weight: 2, speed: [1.5, 2.1],
        lines: ['Exam tomorrow. Help.', 'Group project? I did all of it.', 'Boba run?', 'My tadpoles want boba', 'Free Wi-Fi at the plaza!', 'Skipping class... shh.'],
    },
    gym: {
        weight: 1, speed: [2.6, 3.3],
        lines: ['Leg day. Every day.', 'Hop squats, 50 reps!', 'Protein flies, best snack.', 'Did you even lift?', 'Cardio is just fast hopping.'],
    },
    grumpy: {
        weight: 1, speed: [1.2, 1.7],
        lines: ['Traffic is wild today', 'Too many delivery frogs lately.', 'Back in my day, we walked.', 'Hmph.', 'Everything costs too much.', 'Who parked there?!'],
    },
    fan: { // loves the delivery frogs
        weight: 1, speed: [1.6, 2.2],
        lines: ['Delivery frogs are heroes.', 'Order #42 is late AGAIN...', 'Where is my noodles order?!', 'I tip in flies.', 'Fast Frog delivers in 10 minutes!'],
    },
};
const ARCH_BAG = Object.entries(ARCHETYPES).flatMap(([k, a]) => Array(a.weight).fill(k));
export const pickArchetype = () => ARCH_BAG[Math.floor(Math.random() * ARCH_BAG.length)];

// Contextual barks: the highest-priority rule that matches gets a chance first.
const RULES = [
    { p: 9, when: c => c.storm > .5, lines: ['Did you hear that thunder?!', "Get inside, it's nasty out!", 'Is it safe to hop in this?', 'The sky is SO angry today.', 'My umbrella just flew away!'] },
    { p: 8, when: c => c.playerWanted, lines: ['Is that the frog the police want?', 'Uh oh, sirens...', 'Stay away from that one.', 'I didn\'t see anything!'] },
    { p: 8, when: c => c.copsNear, lines: ['Whoa, police everywhere.', 'What happened here?', 'Somebody\'s in trouble...'] },
    { p: 7, when: c => c.rain > .3, lines: ['Ugh, I forgot my umbrella!', 'Frogs LOVE rain, actually.', 'Puddle party!', 'My socks are soaked...', 'Perfect weather. Ribbit.', 'Rain makes the flies come out.'] },
    { p: 7, when: c => c.fog > .5, lines: ["I can't see a thing!", 'Spooky fog today...', 'Where did the city go?', 'Is that you, Kevin?'] },
    { p: 6, when: c => c.nearFood, lines: ['Ooh, that smells good.', 'Should I order or cook?', 'Their laksa is unreal.', 'Queue is too long...', 'Takeaway or dine in?'] },
    { p: 6, when: c => c.place === 'beach' || c.place === 'seaside', lines: ['Sea breeze, so nice.', 'Sand in my toes...', 'Look at the windmills!', 'Swim later?'] },
    { p: 5, when: c => c.place === 'skate', lines: ['Sick ramps.', 'Who\'s skating tonight?', 'That kid can really ollie.'] },
    { p: 5, when: c => c.place === 'park', lines: ['Love this park.', 'Picnic time!', 'Bird watching. Well, fly watching.'] },
    { p: 5, when: c => c.hour >= 22 || c.hour < 5, lines: ['Late-night snack run?', 'Who orders food at this hour?', "Can't sleep. Too many mosquitoes.", 'Night shift again...', 'The city looks pretty at night.'] },
    { p: 4, when: c => c.hour >= 18 && c.hour < 22, lines: ['Dinner plans?', 'Pasar malam is open!', 'Long day... going home.', 'Look at the sunset!'] },
    { p: 4, when: c => c.hour >= 6 && c.hour < 9, lines: ['Morning! Breakfast first.', 'Too early for this...', 'Kopi O, please.', 'Morning jog!'] },
    { p: 4, when: c => c.hour >= 12 && c.hour < 14, lines: ['Lunch rush!', 'Where should we eat?', 'Mamak again?'] },
];

// When the player hops up close.
const GREET = [
    { p: 9, when: c => c.playerWanted, lines: ['Uh... hi? Please go away.', 'Don\'t hurt me!', 'I\'m calling the cops...'] },
    { p: 8, when: c => c.playerHurt, lines: ['You okay? You look terrible.', 'Need a doctor, friend?', 'Yikes, what happened to you?'] },
    { p: 7, when: c => c.playerOnScooter, lines: ['Nice ride!', 'Slow down on the sidewalk!', 'Can I try your scooter?', 'Beep beep!'] },
    { p: 6, when: c => c.playerSwinging, lines: ['Whoa, Spider-Frog!', 'Show off!', 'How do you DO that?'] },
    { p: 3, when: c => c.hour >= 18 || c.hour < 5, lines: ['Evening!', 'Late delivery?', 'Night, delivery frog.'] },
    { p: 1, when: () => true, lines: ['Hey, delivery frog!', 'Got my food?', 'Nice tongue!', 'Hi there!', 'Selamat petang!', 'Ribbit! Hello!', 'Careful on the road!'] },
];
export const BUMPS = ['Oi! Watch it!', 'Hey!', 'Ouch, my toes', 'Excuse YOU', 'Rude!', 'Personal space!'];
export const WINDOW = {
    food: ['Ooh, the menu changed!', 'That looks so good...', 'Smells like heaven.', 'Should I...? Yes.', 'Their mee goreng though.'],
    shop: ['Window shopping only.', 'Ooh, cute!', 'Too expensive...', 'Is that on sale?', 'Hmm, maybe next payday.'],
};
export const PHONE = ['📱 ...', '📱 lol', '📱 On my way!', '📱 Where are you?', '📱 Order placed!', '📱 *scrolling*'];
export const BENCH = ['Ahh, rest time.', 'My legs...', 'Nice day to sit.', '*sigh*'];
export const CROSSING = ['Come on, green...', 'Look both ways!', 'Waiting...', 'Cars never stop here.'];

// Overheard two-frog conversations: [speaker 0/1, line] pairs.
const CONVERSATIONS = [
    { lines: [[0, 'Have you eaten?'], [1, 'Not yet, you?'], [0, 'Mamak later?'], [1, 'Always.']] },
    { lines: [[0, 'Did you see the frog swinging?!'], [1, 'Like a superhero!'], [0, 'Show-off, honestly.']] },
    { lines: [[0, 'My order is SO late.'], [1, 'Which app?'], [0, 'Fast Frog.'], [1, 'Ah. That explains it.']] },
    { lines: [[0, 'Nice weather today.'], [1, 'Too hot la.'], [0, 'You say that every day.']] },
    { lines: [[0, 'Beach this weekend?'], [1, 'Only if there\'s food.'], [0, 'There\'s always food.']] },
    { lines: [[0, 'Rent went up again.'], [1, 'Ribbit... same.'], [0, 'Pond life is expensive.']] },
    { lines: [[0, 'I lost my phone!'], [1, 'It\'s in your hand.'], [0, '...oh.']] },
    { lines: [[0, 'Did you hear?'], [1, 'Hear what?'], [0, 'Nothing, just checking.'], [1, 'Weirdo.']] },
    { when: c => c.rain > .3, lines: [[0, 'Share your umbrella?'], [1, 'We\'re frogs.'], [0, 'Fair point.']] },
    { when: c => c.storm > .5, lines: [[0, 'That thunder!'], [1, 'Let\'s get inside!'], [0, 'Race you!']] },
    { when: c => c.hour >= 20 || c.hour < 4, lines: [[0, 'Supper?'], [1, 'Roti canai?'], [0, 'You read my mind.']] },
    { when: c => c.playerWanted, lines: [[0, 'Police are chasing someone.'], [1, 'Probably that delivery frog.'], [0, 'Tsk tsk.']] },
    { when: c => c.nearFood, lines: [[0, 'Queue or no?'], [1, 'It\'s worth it.'], [0, 'Fine, fine.']] },
];

export function pickConversation(ctx) {
    const options = CONVERSATIONS.filter(c => !c.when || c.when(ctx));
    const special = options.filter(c => c.when);
    const pool = special.length && Math.random() < .6 ? special : options;
    return pool[Math.floor(Math.random() * pool.length)];
}

// City-wide memory: don't let any line repeat within this window.
const RECENT_MS = 120000;

export class Chatter {
    constructor() {
        this.recent = new Map(); // line -> time said
        this.budget = [];        // times of recent bubbles near the player
    }

    fresh(line, now) {
        const t = this.recent.get(line);
        return t === undefined || now - t > RECENT_MS;
    }

    // Pick a line nobody has said recently. If the whole group is used up,
    // `strict` returns null (so the caller moves on to another group);
    // otherwise the least recently said line is reused.
    choose(lines, now = performance.now(), strict = false) {
        const freshOnes = lines.filter(l => this.fresh(l, now));
        let line;
        if (freshOnes.length) line = freshOnes[Math.floor(Math.random() * freshOnes.length)];
        else if (strict) return null;
        else line = lines.reduce((a, b) => ((this.recent.get(a) ?? 0) <= (this.recent.get(b) ?? 0) ? a : b));
        this.recent.set(line, now);
        if (this.recent.size > 300) for (const [k, t] of this.recent) if (now - t > RECENT_MS) this.recent.delete(k);
        return line;
    }

    // Only a few bubbles may pop near the player at once.
    allow(near, now = performance.now()) {
        if (!near) return true;
        this.budget = this.budget.filter(t => now - t < 4000);
        if (this.budget.length >= 3) return false;
        this.budget.push(now);
        return true;
    }

    // Ambient line for a frog: contextual rule first (by priority), else its archetype.
    ambient(ctx, archetype) {
        const matches = RULES.filter(r => r.when(ctx)).sort((a, b) => b.p - a.p);
        for (const r of matches) {
            if (Math.random() > .55) continue;
            const line = this.choose(r.lines, undefined, true);
            if (line) return line;
        }
        return this.choose((ARCHETYPES[archetype] || ARCHETYPES.foodie).lines, undefined, true)
            || this.choose(ARCHETYPES[pickArchetype()].lines);
    }

    greet(ctx) {
        const matches = GREET.filter(r => r.when(ctx)).sort((a, b) => b.p - a.p);
        for (const r of matches) {
            if (Math.random() > .7 && r.p !== 1) continue;
            const line = this.choose(r.lines, undefined, r.p !== 1);
            if (line) return line;
        }
        return this.choose(GREET[GREET.length - 1].lines);
    }
}
