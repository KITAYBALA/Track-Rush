'use strict';

// Indices are part of the car look saved in profiles, replays and shared ghosts.
const RushCollection = (() => {
  const items = [
    { id: 'car-sidewinder', kind: 'car', index: 7, name: 'Sidewinder', rarity: 'rare' },
    { id: 'car-pulsar', kind: 'car', index: 8, name: 'Pulsar', rarity: 'epic' },
    { id: 'car-nightjar', kind: 'car', index: 9, name: 'Nightjar', rarity: 'legendary' },

    { id: 'paint-matcha', kind: 'paint', index: 28, name: 'Matcha', front: '#a7c783', rarity: 'common' },
    { id: 'paint-powder-pink', kind: 'paint', index: 29, name: 'Powder Pink', front: '#f2b6cb', rarity: 'common' },
    { id: 'paint-petrol', kind: 'paint', index: 30, name: 'Petrol', front: '#176775', rarity: 'common' },
    { id: 'paint-tangerine', kind: 'paint', index: 31, name: 'Tangerine', front: '#ff972e', rarity: 'common' },
    { id: 'paint-oxblood', kind: 'paint', index: 32, name: 'Oxblood', front: '#852b3a', rarity: 'rare' },
    { id: 'paint-periwinkle', kind: 'paint', index: 33, name: 'Periwinkle', front: '#9194ec', rarity: 'common' },
    { id: 'paint-gunmetal', kind: 'paint', index: 34, name: 'Gunmetal', front: '#566978', rarity: 'common' },
    { id: 'paint-electric-lime', kind: 'paint', index: 35, name: 'Electric Lime', front: '#ddf54b', rarity: 'rare' },
    { id: 'paint-boardwalk', kind: 'paint', index: 36, name: 'Boardwalk', front: '#ffb37b', rear: '#199b9a', rarity: 'rare' },
    { id: 'paint-stormfront', kind: 'paint', index: 37, name: 'Stormfront', front: '#bcc5ee', rear: '#273e69', rarity: 'rare' },
    { id: 'paint-limelight', kind: 'paint', index: 38, name: 'Limelight', front: '#edff53', rear: '#158570', rarity: 'rare' },
    { id: 'paint-black-cherry', kind: 'paint', index: 39, name: 'Black Cherry', front: '#ef4c6b', rear: '#351533', rarity: 'epic' },
    { id: 'paint-blue-hour', kind: 'paint', index: 40, name: 'Blue Hour', front: '#5fcfff', rear: '#9a3fab', rarity: 'epic' },
    { id: 'paint-solar-flare', kind: 'paint', index: 41, name: 'Solar Flare', front: '#fff4ae', rear: '#dd3749', rarity: 'legendary' },

    { id: 'wheel-whitewall', kind: 'wheel', index: 7, name: 'Whitewall', rarity: 'common', rim: [.91,.88,.78], hub: [.39,.44,.48] },
    { id: 'wheel-turbofan', kind: 'wheel', index: 8, name: 'Turbofan', rarity: 'rare', rim: [.72,.8,.85], hub: [.22,.28,.35] },
    { id: 'wheel-mesh-gold', kind: 'wheel', index: 9, name: 'Mesh Gold', rarity: 'epic', rim: [.93,.70,.32], hub: [.42,.25,.13] },
    { id: 'wheel-carbon-disc', kind: 'wheel', index: 10, name: 'Carbon Disc', rarity: 'legendary', rim: [.24,.29,.32], hub: [.72,.82,.85] },

    { id: 'tag-kerb-surfer', kind: 'tag', index: 3, name: 'Kerb Surfer', rarity: 'common' },
    { id: 'tag-night-shift', kind: 'tag', index: 4, name: 'Night Shift', rarity: 'common' },
    { id: 'tag-slipstream', kind: 'tag', index: 5, name: 'Slipstream', rarity: 'rare' },
    { id: 'tag-photo-finish', kind: 'tag', index: 6, name: 'Photo Finish', rarity: 'rare' },
    { id: 'tag-pole-sitter', kind: 'tag', index: 7, name: 'Pole Sitter', rarity: 'epic' },
    { id: 'tag-lap-legend', kind: 'tag', index: 8, name: 'Lap Legend', rarity: 'legendary' },

    { id: 'ink-ice', kind: 'tagColor', index: 1, name: 'Ice', color: '#a5eaff', rarity: 'common' },
    { id: 'ink-apricot', kind: 'tagColor', index: 2, name: 'Apricot', color: '#ffb88b', rarity: 'common' },
    { id: 'ink-lilac', kind: 'tagColor', index: 3, name: 'Lilac', color: '#d9b6ff', rarity: 'rare' },
    { id: 'ink-seafoam', kind: 'tagColor', index: 4, name: 'Seafoam', color: '#85e7bc', rarity: 'rare' },
    { id: 'ink-podium-gold', kind: 'tagColor', index: 5, name: 'Podium Gold', color: '#ffda70', rarity: 'epic' },
  ].map(Object.freeze);
  const packs = [
    { id: 'garage', name: 'Garage Pack', price: 50, weights: { common: 50, rare: 32, epic: 14, legendary: 4 } },
    { id: 'body', name: 'Body Pack', price: 125, kinds: ['car'], weights: { rare: 60, epic: 30, legendary: 10 } },
  ];
  const inks = new Map(items.filter(item => item.kind === 'tagColor').map(item => [item.id, item.color]));
  return Object.freeze({ items: Object.freeze(items), packs: Object.freeze(packs), ofKind: kind => items.filter(item => item.kind === kind),
    colorFor: id => inks.get(id) || '' });
})();
window.RushCollection = RushCollection;
