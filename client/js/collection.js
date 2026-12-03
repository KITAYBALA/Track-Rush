'use strict';

// Indices are part of the car look saved in profiles, replays and shared ghosts.
const RushCollection = (() => {
  const items = [
    // Comet, Brick, Dart and Bolt are the free starter cars. Every other car comes from the Body Pack.
    { id: 'car-mantis', kind: 'car', index: 4, name: 'Mantis', rarity: 'rare' },
    { id: 'car-kestrel', kind: 'car', index: 5, name: 'Kestrel', rarity: 'rare' },
    { id: 'car-typhoon', kind: 'car', index: 6, name: 'Typhoon', rarity: 'epic' },
    { id: 'car-sidewinder', kind: 'car', index: 7, name: 'Sidewinder', rarity: 'rare' },
    { id: 'car-pulsar', kind: 'car', index: 8, name: 'Pulsar', rarity: 'epic' },
    { id: 'car-nightjar', kind: 'car', index: 9, name: 'Nightjar', rarity: 'legendary' },

    { id: 'paint-matcha', kind: 'paint', index: 28, name: 'Matcha', front: '#a7c783', rarity: 'common', pack: false },
    { id: 'paint-powder-pink', kind: 'paint', index: 29, name: 'Powder Pink', front: '#f2b6cb', rarity: 'common', pack: false },
    { id: 'paint-petrol', kind: 'paint', index: 30, name: 'Petrol', front: '#176775', rarity: 'common', pack: false },
    { id: 'paint-tangerine', kind: 'paint', index: 31, name: 'Tangerine', front: '#ff972e', rarity: 'common', pack: false },
    { id: 'paint-oxblood', kind: 'paint', index: 32, name: 'Oxblood', front: '#852b3a', rarity: 'rare' },
    { id: 'paint-periwinkle', kind: 'paint', index: 33, name: 'Periwinkle', front: '#9194ec', rarity: 'common' },
    { id: 'paint-gunmetal', kind: 'paint', index: 34, name: 'Gunmetal', front: '#566978', rarity: 'common', pack: false },
    { id: 'paint-electric-lime', kind: 'paint', index: 35, name: 'Electric Lime', front: '#ddf54b', rarity: 'rare' },
    { id: 'paint-boardwalk', kind: 'paint', index: 36, name: 'Boardwalk', front: '#ffb37b', rear: '#199b9a', rarity: 'rare' },
    { id: 'paint-stormfront', kind: 'paint', index: 37, name: 'Stormfront', front: '#bcc5ee', rear: '#273e69', rarity: 'rare' },
    { id: 'paint-limelight', kind: 'paint', index: 38, name: 'Limelight', front: '#edff53', rear: '#158570', rarity: 'rare' },
    { id: 'paint-black-cherry', kind: 'paint', index: 39, name: 'Black Cherry', front: '#ef4c6b', rear: '#351533', rarity: 'epic' },
    { id: 'paint-blue-hour', kind: 'paint', index: 40, name: 'Blue Hour', front: '#5fcfff', rear: '#9a3fab', rarity: 'epic' },
    { id: 'paint-solar-flare', kind: 'paint', index: 41, name: 'Solar Flare', front: '#fff4ae', rear: '#dd3749', rarity: 'legendary' },
    // December 2026
    { id: 'paint-bubblegum', kind: 'paint', index: 42, name: 'Bubblegum', front: '#ff8fc8', rarity: 'common' },
    { id: 'paint-moss', kind: 'paint', index: 43, name: 'Moss', front: '#5b7f3a', rarity: 'common' },
    { id: 'paint-sandstone', kind: 'paint', index: 44, name: 'Sandstone', front: '#d8b27a', rarity: 'common' },
    { id: 'paint-cobalt', kind: 'paint', index: 45, name: 'Cobalt', front: '#1e4fd8', rarity: 'common' },
    { id: 'paint-cherry', kind: 'paint', index: 46, name: 'Cherry', front: '#c8102e', rarity: 'rare' },
    { id: 'paint-arctic', kind: 'paint', index: 47, name: 'Arctic', front: '#e6f6ff', rarity: 'rare' },
    { id: 'paint-copper-glow', kind: 'paint', index: 48, name: 'Copper Glow', front: '#c46a2b', rarity: 'rare' },
    { id: 'paint-ultraviolet', kind: 'paint', index: 49, name: 'Ultraviolet', front: '#5b2bd6', rarity: 'rare' },
    { id: 'paint-sunrise', kind: 'paint', index: 50, name: 'Sunrise', front: '#ffd36b', rear: '#ff5a5f', rarity: 'epic' },
    { id: 'paint-deep-sea', kind: 'paint', index: 51, name: 'Deep Sea', front: '#20c4d8', rear: '#0b2a6b', rarity: 'epic' },
    { id: 'paint-toxic', kind: 'paint', index: 52, name: 'Toxic', front: '#b6ff3b', rear: '#1f8f3a', rarity: 'epic' },
    { id: 'paint-lava', kind: 'paint', index: 53, name: 'Lava', front: '#ffb020', rear: '#8b1010', rarity: 'epic' },
    { id: 'paint-galaxy', kind: 'paint', index: 54, name: 'Galaxy', front: '#9a6bff', rear: '#101642', rarity: 'legendary' },
    { id: 'paint-candy', kind: 'paint', index: 55, name: 'Candy', front: '#ff7ad9', rear: '#6ad7ff', rarity: 'legendary' },
    { id: 'paint-tiger', kind: 'paint', index: 56, name: 'Tiger', front: '#ff8a1f', rear: '#1b1c20', rarity: 'legendary' },
    { id: 'paint-ghost', kind: 'paint', index: 57, name: 'Ghost', front: '#f4f6fb', rear: '#9aa3b5', rarity: 'rare' },

    { id: 'wheel-whitewall', kind: 'wheel', index: 7, name: 'Whitewall', rarity: 'common', rim: [.91,.88,.78], hub: [.39,.44,.48] },
    { id: 'wheel-turbofan', kind: 'wheel', index: 8, name: 'Turbofan', rarity: 'rare', rim: [.72,.8,.85], hub: [.22,.28,.35] },
    { id: 'wheel-mesh-gold', kind: 'wheel', index: 9, name: 'Mesh Gold', rarity: 'epic', rim: [.93,.70,.32], hub: [.42,.25,.13] },
    { id: 'wheel-carbon-disc', kind: 'wheel', index: 10, name: 'Carbon Disc', rarity: 'legendary', rim: [.24,.29,.32], hub: [.72,.82,.85] },
    { id: 'wheel-neon-blue', kind: 'wheel', index: 11, name: 'Neon Blue', rarity: 'rare', rim: [.3,.75,1], hub: [.1,.2,.35] },
    { id: 'wheel-rose-gold', kind: 'wheel', index: 12, name: 'Rose Gold', rarity: 'epic', rim: [.92,.68,.62], hub: [.45,.3,.28] },
    { id: 'wheel-matte-black', kind: 'wheel', index: 13, name: 'Matte Black', rarity: 'common', rim: [.08,.08,.09], hub: [.2,.2,.22] },
    { id: 'wheel-lime', kind: 'wheel', index: 14, name: 'Lime', rarity: 'common', rim: [.7,.95,.2], hub: [.2,.3,.1] },
    { id: 'wheel-chrome', kind: 'wheel', index: 15, name: 'Chrome', rarity: 'epic', rim: [.95,.96,.98], hub: [.6,.62,.66] },
    { id: 'wheel-ember', kind: 'wheel', index: 16, name: 'Ember', rarity: 'legendary', rim: [1,.45,.15], hub: [.35,.12,.05] },

    { id: 'stripe-teal', kind: 'accent', index: 9, name: 'Teal', color: '#18c8b4', rarity: 'common' },
    { id: 'stripe-purple', kind: 'accent', index: 10, name: 'Purple', color: '#8a4dff', rarity: 'common' },
    { id: 'stripe-sky', kind: 'accent', index: 11, name: 'Sky', color: '#7cc8ff', rarity: 'common' },
    { id: 'stripe-cream', kind: 'accent', index: 12, name: 'Cream', color: '#f3e6c4', rarity: 'rare' },
    { id: 'stripe-mint', kind: 'accent', index: 13, name: 'Mint', color: '#7dffb2', rarity: 'rare' },
    { id: 'stripe-crimson', kind: 'accent', index: 14, name: 'Crimson', color: '#b3122b', rarity: 'epic' },

    { id: 'tag-kerb-surfer', kind: 'tag', index: 3, name: 'Kerb Surfer', rarity: 'common' },
    { id: 'tag-night-shift', kind: 'tag', index: 4, name: 'Night Shift', rarity: 'common' },
    { id: 'tag-slipstream', kind: 'tag', index: 5, name: 'Slipstream', rarity: 'rare' },
    { id: 'tag-photo-finish', kind: 'tag', index: 6, name: 'Photo Finish', rarity: 'rare' },
    { id: 'tag-pole-sitter', kind: 'tag', index: 7, name: 'Pole Sitter', rarity: 'epic' },
    { id: 'tag-lap-legend', kind: 'tag', index: 8, name: 'Lap Legend', rarity: 'legendary' },
    { id: 'tag-rookie', kind: 'tag', index: 9, name: 'Rookie', rarity: 'common' },
    { id: 'tag-sunday-driver', kind: 'tag', index: 10, name: 'Sunday Driver', rarity: 'common' },
    { id: 'tag-night-owl', kind: 'tag', index: 11, name: 'Night Owl', rarity: 'common' },
    { id: 'tag-full-send', kind: 'tag', index: 12, name: 'Full Send', rarity: 'rare' },
    { id: 'tag-speed-freak', kind: 'tag', index: 13, name: 'Speed Freak', rarity: 'rare' },
    { id: 'tag-ice-cold', kind: 'tag', index: 14, name: 'Ice Cold', rarity: 'rare' },
    { id: 'tag-drift-lord', kind: 'tag', index: 15, name: 'Drift Lord', rarity: 'epic' },
    { id: 'tag-endless', kind: 'tag', index: 16, name: 'Endless', rarity: 'legendary' },

    { id: 'ink-ice', kind: 'tagColor', index: 1, name: 'Ice', color: '#a5eaff', rarity: 'common' },
    { id: 'ink-apricot', kind: 'tagColor', index: 2, name: 'Apricot', color: '#ffb88b', rarity: 'common' },
    { id: 'ink-lilac', kind: 'tagColor', index: 3, name: 'Lilac', color: '#d9b6ff', rarity: 'rare' },
    { id: 'ink-seafoam', kind: 'tagColor', index: 4, name: 'Seafoam', color: '#85e7bc', rarity: 'rare' },
    { id: 'ink-podium-gold', kind: 'tagColor', index: 5, name: 'Podium Gold', color: '#ffda70', rarity: 'epic' },
    { id: 'ink-rose', kind: 'tagColor', index: 6, name: 'Rose', color: '#ff8fb1', rarity: 'common' },
    { id: 'ink-lemon', kind: 'tagColor', index: 7, name: 'Lemon', color: '#fff27a', rarity: 'common' },
    { id: 'ink-sky', kind: 'tagColor', index: 8, name: 'Sky', color: '#8fd3ff', rarity: 'rare' },
    { id: 'ink-lava', kind: 'tagColor', index: 9, name: 'Lava', color: '#ff6a3d', rarity: 'rare' },
    { id: 'ink-emerald', kind: 'tagColor', index: 10, name: 'Emerald', color: '#3ddc84', rarity: 'epic' },
    { id: 'ink-platinum', kind: 'tagColor', index: 11, name: 'Platinum', color: '#e5e4e2', rarity: 'legendary' },
  ].map(Object.freeze);
  const packs = [
    // Cars only come from the Body Pack. Items marked pack: false are sold in the shop only.
    { id: 'garage', name: 'Garage Pack', price: 50, kinds: ['paint', 'wheel', 'accent', 'tag', 'tagColor'], weights: { common: 50, rare: 32, epic: 14, legendary: 4 } },
    { id: 'body', name: 'Body Pack', price: 125, kinds: ['car'], weights: { rare: 60, epic: 30, legendary: 10 } },
  ];
  const inks = new Map(items.filter(item => item.kind === 'tagColor').map(item => [item.id, item.color]));
  // Indices must run on from the built-in lists with no gaps (paints from 28, wheels from 7, stripes from 9).
  for (const [kind, first] of [['paint', 28], ['wheel', 7], ['accent', 9], ['car', 4]]) {
    items.filter(item => item.kind === kind).sort((a, b) => a.index - b.index)
      .forEach((item, k) => { if (item.index !== first + k) throw new Error('Collection index gap in ' + kind + ' at ' + item.id); });
  }
  return Object.freeze({ items: Object.freeze(items), packs: Object.freeze(packs), ofKind: kind => items.filter(item => item.kind === kind),
    colorFor: id => inks.get(id) || '' });
})();
window.RushCollection = RushCollection;
