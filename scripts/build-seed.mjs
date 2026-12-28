// Builds the demo seed: derives distinct "observation photos" from 21 stock photos with Sharp, fingerprints them,
// plans 100 demo observations (with deliberate problems), and self-checks them with the real validation engine.
// Output: public/seed/obs/*.jpg and api/_lib/seed-data.js (consumed by api/seed.js).
import sharp from 'sharp';
import fs from 'node:fs';
import { analyzeImage, hamming } from '../api/_lib/hash.js';
import { evaluate, deriveStatus } from '../api/_lib/engine.js';
import { DEFAULT_RULES, mergeRules } from '../api/_lib/rules.js';

const NOW0 = new Date('2026-12-27T14:00:00Z');
const HOUR = 3600e3, DAY = 86400e3;
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rnd = mulberry32(20261227);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const between = (a, b) => a + rnd() * (b - a);
const rect = (x1, y1, x2, y2) => ({ type: 'Polygon', coordinates: [[[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]]] });
const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

// ---------------- reference data (demo) ----------------
const REGIONS = [
  { code: 'KING', name: 'King County', kind: 'county', polygon: rect(-122.46, 47.32, -121.06, 47.78) },
  { code: 'SNOHOMISH', name: 'Snohomish County', kind: 'county', polygon: rect(-122.46, 47.78, -121.06, 48.3) },
  { code: 'KITSAP', name: 'Kitsap County', kind: 'county', polygon: rect(-122.95, 47.28, -122.46, 47.85) },
  { code: 'PIERCE', name: 'Pierce County', kind: 'county', polygon: rect(-122.95, 46.7, -121.5, 47.32) },
];
const R4 = ['KING', 'SNOHOMISH', 'KITSAP', 'PIERCE'];
const SRC = 'FieldProof demo reference (illustrative, not an authoritative range map)';
const T = (id, key, sci, common, group, months, rarity, regions = R4, notes = '') => ({ id, key, scientific_name: sci, common_name: common, taxon_group: group, regions, active_months: months, rarity, notes, reference_source: SRC });
const TAXA = [
  T(1, 'heron', 'Ardea herodias', 'Great Blue Heron', 'Bird', ALL, 'common'),
  T(2, 'eagle', 'Haliaeetus leucocephalus', 'Bald Eagle', 'Bird', ALL, 'uncommon'),
  T(3, 'maple', 'Acer macrophyllum', 'Bigleaf Maple', 'Plant', [3, 4, 5, 6, 7, 8, 9, 10, 11], 'common'),
  T(4, 'slug', 'Ariolimax columbianus', 'Pacific Banana Slug', 'Mollusc', [10, 11, 12, 1, 2, 3, 4, 5, 6], 'common'),
  T(5, 'fern', 'Polystichum munitum', 'Western Sword Fern', 'Plant', ALL, 'common'),
  T(6, 'hummingbird', 'Calypte anna', "Anna's Hummingbird", 'Bird', ALL, 'common'),
  T(7, 'monarch', 'Danaus plexippus', 'Monarch Butterfly', 'Insect', [5, 6, 7, 8, 9], 'rare', R4, 'Very few confirmed records in the region; frequently confused with other orange butterflies.'),
  T(8, 'frog', 'Pseudacris regilla', 'Pacific Tree Frog', 'Amphibian', [2, 3, 4, 5, 6, 7, 8], 'common'),
  T(9, 'seal', 'Phoca vitulina', 'Harbor Seal', 'Mammal', ALL, 'common'),
  T(10, 'madrone', 'Arbutus menziesii', 'Pacific Madrone', 'Plant', ALL, 'uncommon'),
  T(11, 'amanita', 'Amanita muscaria', 'Fly Agaric', 'Fungus', [9, 10, 11, 12], 'common'),
  T(12, 'woodpecker', 'Dryocopus pileatus', 'Pileated Woodpecker', 'Bird', ALL, 'uncommon'),
  T(13, 'owl', 'Bubo scandiacus', 'Snowy Owl', 'Bird', [11, 12, 1, 2, 3], 'rare', R4, 'Irruptive winter visitor; summer records are exceptional.'),
  T(14, 'saguaro', 'Carnegiea gigantea', 'Saguaro', 'Plant', ALL, 'not_native', [], 'Sonoran Desert species; not expected anywhere in this project.'),
  T(15, 'squirrel', 'Sciurus carolinensis', 'Eastern Gray Squirrel', 'Mammal', ALL, 'common'),
  T(16, 'deer', 'Odocoileus hemionus columbianus', 'Columbian Black-tailed Deer', 'Mammal', ALL, 'common'),
  T(17, 'bumblebee', 'Bombus vosnesenskii', 'Yellow-faced Bumble Bee', 'Insect', [3, 4, 5, 6, 7, 8, 9, 10], 'common'),
  T(18, 'honeybee', 'Apis mellifera', 'Western Honey Bee', 'Insect', [3, 4, 5, 6, 7, 8, 9, 10], 'common'),
  T(19, 'paintedlady', 'Vanessa cardui', 'Painted Lady', 'Insect', [4, 5, 6, 7, 8, 9, 10], 'common'),
  T(20, 'swallowtail', 'Papilio rutulus', 'Western Tiger Swallowtail', 'Insect', [4, 5, 6, 7, 8, 9], 'common'),
  T(21, 'hoverfly', 'Toxomerus marginatus', 'Margined Calligrapher (hoverfly)', 'Insect', [4, 5, 6, 7, 8, 9, 10], 'common'),
];
const TK = Object.fromEntries(TAXA.map((t) => [t.key, t]));
const PHOTOG = { heron: 'Blair Damson', eagle: 'Tom Fisk', maple: 'Jelena Kazak', slug: 'Jędrzej Koralewski', fern: 'Kamil Čičila', hummingbird: 'Veronika Andrews', monarch: 'Erik Karits', frog: 'Chris F', seal: 'Robert So', madrone: 'Jasper Hunter', amanita: 'Diana', woodpecker: 'Quang Nguyen Vinh', owl: 'Wolfgang Krzemien', saguaro: 'Lindsey Willard', squirrel: 'Chris F', deer: 'Nicole Seidl', bumblebee: 'Ali Goode', honeybee: 'Sunny spring bean', paintedlady: 'Dmytro Koplyk', swallowtail: 'Veronica Arias', hoverfly: 'Yvan JANET' };

const PROJECTS = [
  {
    id: 'salish-watch', name: 'Salish Sea Shoreline & Woodland Watch', slug: 'salish-watch', steward: 'Community Science Collective (demo)',
    description: 'A neighbourhood-scale community project recording shoreline and woodland wildlife around central Puget Sound. Demo project with illustrative rules.',
    importance: 3, region_codes: ['KING', 'KITSAP'],
    boundary: { type: 'Polygon', coordinates: [[[-122.6, 47.5], [-122.3, 47.46], [-122.15, 47.52], [-122.15, 47.76], [-122.4, 47.8], [-122.6, 47.74], [-122.6, 47.5]]] },
    sampling_start: '2026-03-01T00:00:00Z', sampling_end: '2026-12-31T23:59:59Z',
    rules_v1: { location: { max_uncertainty_m: 1000 } }, rules_v2: { location: { max_uncertainty_m: 500 } },
  },
  {
    id: 'urban-pollinators', name: 'Seattle Urban Pollinator Transects', slug: 'urban-pollinators', steward: 'City pollinator pilot (demo)',
    description: 'A small, high-priority pilot monitoring pollinators along fixed urban transects during the growing season. Strict sampling window.',
    importance: 5, region_codes: ['KING'],
    boundary: { type: 'Polygon', coordinates: [[[-122.4, 47.56], [-122.26, 47.56], [-122.24, 47.66], [-122.26, 47.72], [-122.4, 47.72], [-122.4, 47.56]]] },
    sampling_start: '2026-04-01T00:00:00Z', sampling_end: '2026-10-31T23:59:59Z',
    rules_v1: { location: { max_uncertainty_m: 250 }, corroboration: { radius_m: 1000, window_days: 10 } }, rules_v2: { location: { max_uncertainty_m: 250 }, corroboration: { radius_m: 1000, window_days: 10 } },
  },
];

const PEOPLE = [
  { key: 'adm_priya', name: 'Priya Raman', role: 'admin', login: { email: 'admin@fieldproof.demo' } },
  { key: 'rev_maya', name: 'Dr. Maya Okafor', role: 'reviewer', login: { email: 'reviewer@fieldproof.demo' } },
  { key: 'rev_tomas', name: 'Tomás Reyes', role: 'reviewer' },
  { key: 'obs_ava', name: 'Ava Lindqvist', role: 'contributor', login: { email: 'observer@fieldproof.demo' } },
  { key: 'obs_ben', name: 'Ben Okoye', role: 'contributor' }, { key: 'obs_chloe', name: 'Chloe Marchetti', role: 'contributor' },
  { key: 'obs_dmitri', name: 'Dmitri Volkov', role: 'contributor' }, { key: 'obs_elena', name: 'Elena Park', role: 'contributor' },
  { key: 'obs_farid', name: 'Farid Haddad', role: 'contributor' }, { key: 'obs_grace', name: 'Grace Whitlock', role: 'contributor' },
  { key: 'obs_hiro', name: 'Hiro Tanabe', role: 'contributor' }, { key: 'obs_imani', name: 'Imani Brooks', role: 'contributor' },
  { key: 'obs_jonas', name: 'Jonas Eklund', role: 'contributor' },
];
const OBSERVERS = PEOPLE.filter((p) => p.key.startsWith('obs_')).map((p) => p.key);
const NAME = Object.fromEntries(PEOPLE.map((p) => [p.key, p.name]));

const SITES = {
  'salish-watch': [
    ['Discovery Park', 47.6605, -122.417], ['Carkeek Park', 47.7115, -122.379], ['Alki Beach', 47.576, -122.41], ['Lincoln Park', 47.531, -122.395],
    ['Seward Park', 47.55, -122.255], ['Washington Park Arboretum', 47.64, -122.295], ['Fay Bainbridge Park', 47.694, -122.514], ['Eagle Harbor', 47.625, -122.513], ['Golden Gardens', 47.691, -122.403],
  ],
  'urban-pollinators': [
    ['Fremont Canal', 47.651, -122.35], ['Green Lake', 47.68, -122.34], ['Cal Anderson Park', 47.617, -122.319], ['Arboretum Meadow', 47.64, -122.295],
    ['Magnuson Park', 47.683, -122.262], ['Beacon Hill', 47.575, -122.31], ['Ballard Commons', 47.67, -122.385],
  ],
};
const NOTES = {
  heron: ['Standing motionless at the water edge on a falling tide, then struck at something small.', 'Flew in low over the shallows and landed on the pilings.', 'Foraging in the kelp line, very patient.'],
  eagle: ['Adult perched at the top of a snag scanning the water.', 'Two birds calling from a Douglas-fir; one flew off over the bay.', 'Immature bird mobbed by crows.'],
  maple: ['Large trunk heavily covered in moss and licorice fern.', 'Leaves turning yellow, huge lobed leaves on the path.', 'Seedlings coming up under the parent tree.'],
  slug: ['On the path after rain, about 15 cm long.', 'Feeding on a fallen mushroom under sword ferns.', 'Dark yellow with black speckles, crossing the trail.'],
  fern: ['Dense stand on the north-facing slope.', 'Fronds with fresh spore sori underneath.', 'Big clump beside the creek.'],
  hummingbird: ['Male defending a flowering currant, iridescent rose-red crown.', 'Visiting a garden fuchsia, hovering at close range.', 'Perched on a bare twig between feeding bouts.'],
  monarch: ['One orange-and-black butterfly nectaring on a garden flower.', 'Large orange butterfly gliding over the meadow; could not tell it from a painted lady for certain.'],
  frog: ['Heard a chorus from the pond edge, saw one on a salmonberry leaf.', 'Small green frog with the dark eye stripe, about 3 cm.', 'Sitting on a cattail leaf near the water.'],
  seal: ['Hauled out on the rocks at low tide, three animals.', 'Single animal surfacing close to the shore, watching us.', 'Pup resting on the beach, we kept our distance.'],
  madrone: ['Peeling reddish bark on a leaning trunk at the bluff edge.', 'Leathery evergreen leaves, berries starting to colour.', 'Old tree with several broken limbs.'],
  amanita: ['Bright red cap with white warts, under conifers.', 'A ring of about eight caps at the edge of the trail.', 'Young button stage, still partly in the universal veil.'],
  woodpecker: ['Heard drumming, then saw it excavating a rectangular hole in a snag.', 'Large crow-sized bird with a red crest crossing the trail.', 'Working on a stump, wood chips everywhere.'],
  owl: ['White bird with dark barring on an exposed post, very still.', 'Large white owl at dusk on the jetty rocks.'],
  saguaro: ['A tall columnar cactus with arms, in a front garden.'],
  squirrel: ['Gray squirrel burying nuts in the lawn.', 'Running along the fence line with something in its mouth.', 'Chasing another squirrel up a trunk.'],
  deer: ['Doe and fawn browsing at the forest edge at dawn.', 'Buck in velvet standing on the trail.', 'Two deer crossing the road near the trailhead.'],
  bumblebee: ['Foraging on lavender, yellow face and black abdomen.', 'Queen visiting early crocus, quite sluggish.', 'Several workers on the borage patch.'],
  honeybee: ['Worker on a sunflower, pollen baskets full.', 'Dozens on the flowering blackberry.', 'Single bee on thyme, clearly carrying orange pollen.'],
  paintedlady: ['Basking on warm pavement near the transect start.', 'Nectaring on a purple aster.', 'Fresh individual on a zinnia.'],
  swallowtail: ['Large yellow-and-black swallowtail on buddleia.', 'Gliding through the meadow and settling briefly on a thistle.', 'Puddling at the damp edge of the path.'],
  hoverfly: ['Small striped fly hovering over Queen Anne\'s lace.', 'On a daisy, tiny and fast.', 'Feeding on a fennel umbel.'],
};

// ---------------- helpers ----------------
const specs = [];
const mk = (o) => { const s = { tags: [], review: [], ...o }; specs.push(s); return s; };
function obsTime(agoDays, hour) { const d = new Date(NOW0.getTime() - agoDays * DAY); d.setUTCHours(hour ?? Math.floor(between(15, 23)), Math.floor(between(0, 59)), 0, 0); return d; }
const agoH = (d) => Math.round(((NOW0 - d) / HOUR) * 10) / 10;
function pickAgo(project, taxon, recent = false) {
  for (let i = 0; i < 400; i++) {
    const ago = recent ? between(1, 24) : rnd() < 0.4 ? between(1, 24) : between(25, 285);
    const d = obsTime(ago);
    const m = d.getUTCMonth() + 1;
    const ok = project === 'urban-pollinators' ? d >= new Date('2026-04-02') && d <= new Date('2026-10-30') : d >= new Date('2026-03-02');
    if (ok && taxon.active_months.includes(m)) return d;
  }
  throw new Error('no date for ' + taxon.key);
}
const jit = (lat, lng, m) => [lat + ((rnd() - 0.5) * 2 * m) / 111320, lng + ((rnd() - 0.5) * 2 * m) / (111320 * Math.cos((lat * Math.PI) / 180))];
const clean = (project, taxonKey, site, date, observer, extra = {}) => {
  const [lat, lng] = jit(site[1], site[2], 450);
  const delay = between(0.3, 20);
  const notes = rnd() < 0.9 ? pick(NOTES[taxonKey]) : '';
  return mk({ project_id: project, taxon: taxonKey, site: site[0], lat: +lat.toFixed(5), lng: +lng.toFixed(5), unc: pick([5, 8, 10, 12, 15, 20, 30, 50, 75, 100, 150, 250]), observed: date, uploaded: new Date(Math.min(date.getTime() + delay * HOUR, NOW0.getTime() - 0.5 * HOUR)), observer, notes, img: { type: 'pool' }, ...extra });
};
const otherObserver = (o) => pick(OBSERVERS.filter((x) => x !== o));
function event(project, taxonKey, site, date, extra = {}) {
  const o1 = pick(OBSERVERS), o2 = otherObserver(o1);
  const a = clean(project, taxonKey, site, date, o1, extra);
  const d2 = new Date(date.getTime() + between(0.2, 4) * DAY);
  const b = clean(project, taxonKey, site, d2 > NOW0 ? new Date(NOW0.getTime() - 2 * HOUR) : d2, o2, extra);
  const [lat, lng] = jit(a.lat, a.lng, 250); b.lat = +lat.toFixed(5); b.lng = +lng.toFixed(5);
  a.partner = b; b.partner = a; a.tags.push('pair'); b.tags.push('pair');
  return [a, b];
}
const nearOf = (A, o = {}) => {
  const [lat, lng] = jit(A.lat, A.lng, o.m ?? 25);
  const obsAt = new Date(A.observed.getTime() + (o.dtH ?? between(2, 16)) * HOUR);
  const up = new Date(Math.max(A.uploaded.getTime() + HOUR, obsAt.getTime() + between(0.5, 5) * HOUR));
  return mk({ project_id: A.project_id, taxon: A.taxon, site: A.site, lat: +lat.toFixed(5), lng: +lng.toFixed(5), unc: A.unc, observed: obsAt, uploaded: up > NOW0 ? new Date(NOW0.getTime() - HOUR) : up, observer: o.observer || A.observer, notes: o.notes ?? 'Re-uploaded from my camera roll.', img: { type: o.exact ? 'exact' : 'near', of: A }, ...o.extra });
};
const byTaxon = (project) => TAXA.filter((t) => (project === 'salish-watch' ? ['heron', 'eagle', 'maple', 'slug', 'fern', 'hummingbird', 'frog', 'seal', 'madrone', 'amanita', 'woodpecker', 'squirrel', 'deer'] : ['bumblebee', 'honeybee', 'paintedlady', 'swallowtail', 'hoverfly']).includes(t.key));

// ---------------- PROJECT 1 ----------------
const P1 = 'salish-watch';
const S1 = SITES[P1];
const p1Weights = ['heron', 'heron', 'eagle', 'slug', 'slug', 'hummingbird', 'hummingbird', 'frog', 'seal', 'seal', 'amanita', 'amanita', 'woodpecker', 'squirrel', 'deer', 'maple', 'fern', 'madrone'];
const p1Events = [];
for (let i = 0; i < 13; i++) { const tk = TK[p1Weights[i % p1Weights.length]]; p1Events.push(event(P1, tk.key, pick(S1), pickAgo(P1, tk, i < 5 || i % 3 === 0))); }
const p1Singles = [];
for (let i = 0; i < 4; i++) { const tk = TK[pick(['deer', 'fern', 'madrone', 'squirrel', 'heron'])]; p1Singles.push(clean(P1, tk.key, pick(S1), pickAgo(P1, tk), pick(OBSERVERS), { tags: ['single'] })); }
// duplicates
const dupSame = [p1Events[7][0], p1Events[8][0], p1Events[9][0]].map((A, i) => { A.tags.push('dupA'); return nearOf(A, { extra: { tags: ['dup_same'] } }); });
const dupCross = [p1Events[10][0], p1Events[11][0]].map((A) => { A.tags.push('dupA'); const o = otherObserver(A.observer); return nearOf(A, { observer: o, dtH: between(26, 40), m: 150, notes: 'We were on a walk together and shared the picture afterwards.', extra: { tags: ['dup_cross'] } }); });
const dupExact = (() => { const A = p1Events[12][0]; A.tags.push('dupA'); return nearOf(A, { exact: true, dtH: 6, m: 10, notes: 'Uploaded again by mistake.', extra: { tags: ['dup_exact'] } }); })();
const dupMeta = (() => { const A = p1Singles[3]; A.tags.push('dupA'); const [lat, lng] = jit(A.lat, A.lng, 25); return mk({ project_id: P1, taxon: A.taxon, site: A.site, lat: +lat.toFixed(5), lng: +lng.toFixed(5), unc: A.unc, observed: new Date(A.observed.getTime() + 11 * 60000), uploaded: new Date(A.uploaded.getTime() + 15 * 60000), observer: A.observer, notes: 'Another angle of the same animal a few minutes later.', img: { type: 'pool' }, tags: ['dup_meta'] }); })();
// outside boundary
const outside = [
  ['heron', 47.2518, -122.4402, 20, 'Tacoma waterfront, heron on the marina docks.'],
  ['eagle', 47.9801, -122.2046, 30, 'Everett marina, eagle on a light pole.'],
  ['squirrel', 47.6102, -122.0501, 15, 'Bellevue backyard.'],
  ['deer', 47.5402, -122.6401, 50, 'Port Orchard ferry road.'],
  ['heron', 47.62, -122.1485, 400, 'On the east shore, phone GPS was poor under the trees.'],
].map(([k, lat, lng, unc, note], i) => { const tk = TK[k]; const s = clean(P1, k, S1[0], pickAgo(P1, tk), pick(OBSERVERS), { tags: [i === 4 ? 'straddle' : 'outside'] }); s.lat = lat; s.lng = lng; s.unc = unc; s.notes = note; return s; });
// invalid coordinates
const badCoord = [
  { lat: 0, lng: 0, note: 'Photo from my phone, location did not save.', tag: 'null_island' },
  { lat: -122.3321, lng: 47.6062, note: 'Typed the coordinates in the wrong order.', tag: 'swapped' },
].map((c) => { const tk = TK.heron; const s = clean(P1, 'heron', S1[0], pickAgo(P1, tk), pick(OBSERVERS), { tags: [c.tag] }); s.lat = c.lat; s.lng = c.lng; s.notes = c.note; return s; });
// uncertainty
const bigUnc = [2500, 5000, 1200].map((u, i) => { const k = ['seal', 'eagle', 'woodpecker'][i]; const s = clean(P1, k, pick(S1), pickAgo(P1, TK[k]), pick(OBSERVERS), { tags: ['big_unc'] }); s.unc = u; s.notes = 'Pinned the location from memory later that day.'; return s; });
const borderUnc = [600, 850].map((u, i) => { const k = ['heron', 'deer'][i]; const s = clean(P1, k, pick(S1), pickAgo(P1, TK[k]), pick(OBSERVERS), { tags: ['border_unc'] }); s.unc = u; return s; });
const noUnc = [0, 1].map(() => { const k = pick(['fern', 'squirrel']); const s = clean(P1, k, pick(S1), pickAgo(P1, TK[k]), pick(OBSERVERS), { tags: ['no_unc'] }); s.unc = null; return s; });
// season conflicts
const seasonal = [['slug', '2026-08-12'], ['amanita', '2026-06-20'], ['frog', '2026-11-08'], ['slug', '2026-07-03']].map(([k, d]) => { const date = new Date(`${d}T17:${String(Math.floor(between(10, 50)))}:00Z`); return clean(P1, k, pick(S1), date, pick(OBSERVERS), { tags: ['season'] }); });
// rare & unusual taxa
const rareSingle = clean(P1, 'monarch', S1[0], new Date('2026-07-19T19:20:00Z'), 'obs_dmitri', { tags: ['rare_single'] });
const monarchPair = event(P1, 'monarch', S1[4], new Date('2026-08-09T18:00:00Z')); monarchPair.forEach((s) => s.tags.push('rare_pair'));
const owlWinter = clean(P1, 'owl', S1[2], new Date('2026-12-21T00:40:00Z'), 'obs_grace', { tags: ['rare_winter'] });
const owlSummer = clean(P1, 'owl', S1[8], new Date('2026-07-06T18:30:00Z'), 'obs_hiro', { tags: ['rare_summer'] });
const saguaro = (() => { const s = clean(P1, 'saguaro', S1[4], new Date('2026-09-14T20:00:00Z'), 'obs_farid', { tags: ['saguaro'] }); return s; })();
const unknownTaxon = (() => { const s = clean(P1, 'heron', S1[1], new Date('2026-10-05T19:00:00Z'), 'obs_imani', { tags: ['unknown_taxon'] }); s.taxon = null; s.species_text = 'Possibly a rare warbler'; s.notes = 'Small yellow bird high in the alder, could not get a better view.'; s.img = { type: 'pool', key: 'hummingbird' }; return s; })();
// sampling / future / late
const outsideSampling = [['heron', '2026-02-11'], ['eagle', '2026-02-27']].map(([k, d]) => clean(P1, k, pick(S1), new Date(`${d}T18:30:00Z`), pick(OBSERVERS), { tags: ['sampling'] }));
const future = (() => { const s = clean(P1, 'seal', S1[3], new Date(NOW0.getTime() + 20 * DAY), pick(OBSERVERS), { tags: ['future'] }); s.uploaded = new Date(NOW0.getTime() - 0.7 * HOUR); s.notes = 'My camera clock was set to the wrong year, I think.'; return s; })();
const late = [150, 190, 230].map((a, i) => { const k = ['heron', 'madrone', 'fern'][i]; const d = obsTime(a + i * 7); const s = clean(P1, k, pick(S1), d, pick(OBSERVERS), { tags: ['late'] }); s.uploaded = new Date(NOW0.getTime() - (20 + i * 9) * DAY); return s; });
// evidence gaps
const noPhoto = [0, 1].map(() => { const k = pick(['deer', 'squirrel']); const s = clean(P1, k, pick(S1), pickAgo(P1, TK[k]), pick(OBSERVERS), { tags: ['no_photo'] }); s.img = { type: 'none' }; s.notes = 'Saw it but my phone was out of battery.'; return s; });
const lowRes = [0, 1].map(() => { const k = pick(['woodpecker', 'hummingbird']); const s = clean(P1, k, pick(S1), pickAgo(P1, TK[k]), pick(OBSERVERS), { tags: ['low_res'] }); s.img = { type: 'pool', lowres: true }; return s; });

// ---------------- PROJECT 2 ----------------
const P2 = 'urban-pollinators';
const S2 = SITES[P2];
const p2Pool = ['bumblebee', 'bumblebee', 'honeybee', 'honeybee', 'paintedlady', 'swallowtail', 'hoverfly', 'bumblebee', 'honeybee'];
const p2Events = [];
for (let i = 0; i < 9; i++) { const tk = TK[p2Pool[i]]; p2Events.push(event(P2, tk.key, pick(S2), pickAgo(P2, tk))); }
const p2Singles = [0, 1].map(() => { const tk = TK[pick(['swallowtail', 'hoverfly'])]; return clean(P2, tk.key, pick(S2), pickAgo(P2, tk), pick(OBSERVERS), { tags: ['single'] }); });
const p2Dup = (() => { const A = p2Events[2][0]; A.tags.push('dupA'); return nearOf(A, { extra: { tags: ['dup_same'] } }); })();
const p2Out = (() => { const s = clean(P2, 'honeybee', S2[0], pickAgo(P2, TK.honeybee), pick(OBSERVERS), { tags: ['outside'] }); s.lat = 47.611; s.lng = -122.181; s.notes = 'Bellevue community garden, not on a transect.'; return s; })();
const p2Season = clean(P2, 'bumblebee', S2[2], new Date('2026-12-12T20:10:00Z'), 'obs_elena', { tags: ['season'] });
const p2BigUnc = (() => { const s = clean(P2, 'paintedlady', S2[4], pickAgo(P2, TK.paintedlady), pick(OBSERVERS), { tags: ['big_unc'] }); s.unc = 600; return s; })();
const p2Sampling = clean(P2, 'honeybee', S2[5], new Date('2026-11-04T20:00:00Z'), 'obs_jonas', { tags: ['sampling'] });
const p2Rare = clean(P2, 'monarch', S2[3], new Date('2026-08-22T19:00:00Z'), 'obs_chloe', { tags: ['rare_single'] });
const p2Low = (() => { const s = clean(P2, 'hoverfly', S2[1], pickAgo(P2, TK.hoverfly), pick(OBSERVERS), { tags: ['low_res'] }); s.img = { type: 'pool', lowres: true }; return s; })();
const p2NoUnc = (() => { const s = clean(P2, 'swallowtail', S2[6], pickAgo(P2, TK.swallowtail), pick(OBSERVERS), { tags: ['no_unc'] }); s.unc = null; return s; })();

// ---------------- reviews plan ----------------
const R = (s, by, decision, text, gapH) => s.review.push({ by, decision, text, gapH });
const upAgoH = (s) => (NOW0 - s.uploaded) / HOUR;
const okForReview = (s) => upAgoH(s) > 40;
let nv = 0;
for (const [i, ev] of p1Events.entries()) {
  if (i > 6) break;
  for (const s of ev) if (okForReview(s) && !s.tags.includes('dupA')) { R(s, i % 2 ? 'rev_tomas' : 'rev_maya', 'verified', `Photo shows the field marks expected for the selected species, location and date are plausible for the site, and an independent observer recorded the same taxon nearby (${'${partner}'}).`, between(6, 90)); nv++; }
}
for (const s of p1Singles.slice(0, 2)) if (okForReview(s)) R(s, 'rev_tomas', 'verified', 'Clear photo with identifying features, precise location, common species for this habitat. No corroboration needed for a common species.', between(8, 60));
R(badCoord[0], 'rev_maya', 'rejected', 'Coordinates are exactly 0, 0 (a missing GPS fix) so the record cannot be placed. Observer asked to resubmit with a real location; this record is kept as evidence of the failed submission.', 20);
R(badCoord[1], 'rev_maya', 'rejected', 'Latitude and longitude are swapped (lat -122.33). A corrected record was requested; the raw entry is preserved unchanged.', 26);
R(saguaro, 'rev_tomas', 'rejected', 'The photo is of a saguaro in a desert landscape; the species is not found in this region and the image does not appear to be from the stated location. Likely a wrongly selected photo.', 18);
R(dupExact, 'rev_maya', 'rejected', 'Byte-identical file to the earlier record from the same observer; kept the first submission as canonical and rejected this one as a duplicate.', 12);
R(outside[0], 'rev_tomas', 'rejected', 'Tacoma is in Pierce County, outside this project. The observation is real but not in scope; observer pointed to a neighbouring project.', 30);
R(outside[4], 'rev_maya', 'verified', 'The point is within its stated 400 m uncertainty of the project boundary and the photo shows the shoreline trees on the east side; accepting as in scope.', 35);
R(dupMeta, 'rev_tomas', 'verified', 'Both photos are different angles of one encounter a few minutes apart. Keeping both as supporting images but they should not be counted as two independent sightings.', 22);
R(late[0], 'rev_maya', 'verified', 'Late upload, but the observer supplied the original file with an EXIF timestamp that matches the claimed date.', 48);
R(borderUnc[1], 'rev_maya', 'verified', 'Location uncertainty of 850 m is acceptable under the current 1 km project limit; photo is clear and the species is common here.', 30);
R(rareSingle, 'rev_maya', 'verified', 'Photo shows an orange butterfly with the vein pattern of a Monarch.', 60);
R(rareSingle, 'rev_tomas', 'rejected', 'Photo is soft; wing veins are not visible and a Painted Lady or Red Admiral cannot be ruled out. Not enough to accept a rare record.', 80);
R(seasonal[0], 'rev_maya', 'verified', 'Banana slugs are active after summer rain; photo shows moist substrate and a healthy animal.', 40);
R(seasonal[0], 'rev_tomas', 'rejected', 'August is outside the usual activity window and the photo background looks dry. Needs a second observer.', 62);
R(owlSummer, 'rev_maya', 'verified', 'The bird is plainly a white owl with dark barring.', 50);
R(owlSummer, 'rev_tomas', 'rejected', 'A Snowy Owl in July would be an exceptional out-of-season record and this photo looks like a captive bird at a wildlife centre background.', 70);
R(noPhoto[0], 'rev_maya', 'request_evidence', 'No photo attached. Asked the observer for a photo from the same day or a track/sign photo; leaving unresolved until it arrives.', 25);
R(lowRes[0], 'rev_tomas', 'unresolved', 'Image is too small to see the crest and bill clearly; woodpecker ID cannot be confirmed. Waiting for the original file.', 33);
R(unknownTaxon, 'rev_maya', 'request_evidence', 'The photo is a hummingbird, not a warbler as the note says. Asked the observer to re-select the taxon from the list.', 45);
R(bigUnc[0], 'rev_tomas', 'request_evidence', 'Seal is plausible but coordinates are 2.5 km uncertain. Asked for the beach name or a map pin.', 28);
for (const s of p2Events.slice(0, 4).flat()) if (okForReview(s) && !s.tags.includes('dupA')) R(s, 'rev_maya', 'verified', 'Pollinator clearly visible on a flower, transect location and date match the sampling plan, independently recorded by another volunteer nearby.', between(10, 70));
R(p2Out, 'rev_tomas', 'rejected', 'Location is in Bellevue, outside the urban transect network. Not usable for the pilot.', 20);
R(p2Sampling, 'rev_maya', 'unresolved', 'Observed after the sampling window closed. Could be useful as opportunistic data; waiting for the project lead to decide.', 20);

// ---------------- finalize: ids, images ----------------
specs.sort((a, b) => a.uploaded - b.uploaded);
specs.forEach((s, i) => { s.id = `OBS-${1001 + i}`; });
const total = specs.length;
console.log('observations:', total);

fs.mkdirSync('public/seed/obs', { recursive: true });
const poolCache = {};
async function render(buf, w = 900) { return sharp(buf).resize({ width: w }).jpeg({ quality: 78 }).toBuffer(); }
async function candidates(key) {
  const meta = await sharp(`public/seed/base/${key}.jpg`).metadata();
  const W = meta.width, H = meta.height;
  const out = [];
  const add = async (left, top, w, h, flip) => { const ww = Math.min(W, Math.floor(w)), hh = Math.min(H, Math.floor(h)); let p = sharp(`public/seed/base/${key}.jpg`).extract({ left: Math.max(0, Math.min(W - ww, Math.round(left))), top: Math.max(0, Math.min(H - hh, Math.round(top))), width: ww, height: hh }); if (flip) p = p.flop(); const buf = await render(await p.toBuffer()); const a = await analyzeImage(buf); out.push({ buf, a }); };
  for (const flip of [false, true]) {
    await add(0, 0, W, H, flip);
    for (const [s, n] of [[0.62, 3], [0.78, 2]]) {
      const w = W * s, h = H * s;
      for (let gy = 0; gy < n; gy++) for (let gx = 0; gx < n; gx++) await add(n === 1 ? 0 : (gx * (W - w)) / (n - 1), n === 1 ? 0 : (gy * (H - h)) / (n - 1), w, h, flip);
    }
  }
  return out;
}
async function poolFor(key, need) {
  if (!poolCache[key]) {
    const cands = await candidates(key);
    const picked = [cands[0]];
    while (picked.length < 12 && picked.length < cands.length) {
      let best = null, bestD = -1;
      for (const c of cands) { if (picked.includes(c)) continue; const d = Math.min(...picked.map((p) => hamming(p.a.phash, c.a.phash))); if (d > bestD) { bestD = d; best = c; } }
      picked.push(best); best.minD = bestD;
    }
    poolCache[key] = { items: picked, used: 0 };
  }
  const pool = poolCache[key];
  if (pool.used >= need.max) console.warn('pool exhausted', key);
  return pool.items[pool.used++ % pool.items.length];
}
const evidence = [];
const attribution = (k) => `Demo imagery: Pexels stock photo by ${PHOTOG[k]}, cropped. Not a real field observation.`;
const written = {};
for (const s of specs) {
  const key = s.img.key || s.taxon || (s.species_text ? 'heron' : 'heron');
  const need = { max: specs.filter((x) => (x.img.key || x.taxon) === key && x.img.type === 'pool').length };
  let rec = null;
  if (s.img.type === 'none') continue;
  if (s.img.type === 'exact') { const src = written[s.img.of.id]; rec = { ...src, id: s.id, url: src.url, shared: true }; }
  else if (s.img.type === 'near') {
    const srcBuf = fs.readFileSync(`public/seed/obs/${s.img.of.id}.jpg`);
    const buf = await sharp(srcBuf).resize({ width: 800 }).modulate({ brightness: 1.05 }).jpeg({ quality: 58 }).toBuffer();
    fs.writeFileSync(`public/seed/obs/${s.id}.jpg`, buf);
    const a = await analyzeImage(buf);
    rec = { a, url: `/seed/obs/${s.id}.jpg`, bytes: buf.length };
  } else {
    const item = await poolFor(key, need);
    let buf = item.buf; let a = item.a;
    if (s.img.lowres) { buf = await sharp(buf).resize({ width: 420 }).jpeg({ quality: 70 }).toBuffer(); a = await analyzeImage(buf); }
    fs.writeFileSync(`public/seed/obs/${s.id}.jpg`, buf);
    rec = { a, url: `/seed/obs/${s.id}.jpg`, bytes: buf.length };
  }
  written[s.id] = rec;
  evidence.push({ id: `EVD-${s.id.slice(4)}`, observation_id: s.id, project_id: s.project_id, kind: 'photo', url: rec.url, storage_path: null, mime: 'image/jpeg', width: rec.a.width, height: rec.a.height, bytes: rec.bytes ?? rec.a.bytes, original_bytes: rec.bytes ?? rec.a.bytes, client_resized: false, sha256: rec.a.sha256, phash: rec.a.phash, dhash: rec.a.dhash, source: 'demo_stock', caption: attribution(s.img.key || s.taxon || 'heron'), uploaded_ago_h: agoH(s.uploaded) });
}
for (const [k, p] of Object.entries(poolCache)) { const ds = []; for (let i = 0; i < p.items.length; i++) for (let j = i + 1; j < p.items.length; j++) ds.push(hamming(p.items[i].a.phash, p.items[j].a.phash)); console.log('pool', k, 'min pairwise phash distance', Math.min(...ds)); }

// ---------------- output data ----------------
const observations = specs.map((s) => ({
  id: s.id, project_id: s.project_id, observer_key: s.observer, observer_name: NAME[s.observer], taxon_id: s.taxon ? TK[s.taxon].id : null, species_text: s.species_text || null,
  lat: s.lat, lng: s.lng, uncertainty_m: s.unc, observed_ago_h: agoH(s.observed), uploaded_ago_h: agoH(s.uploaded), notes: s.notes || '', tags: s.tags,
}));
const idOf = (s) => s.id;
const reviews = [];
for (const s of specs) for (const r of s.review) {
  const text = r.text.replace('${partner}', s.partner ? idOf(s.partner) : 'a nearby record');
  const up = (NOW0 - s.uploaded) / HOUR;
  reviews.push({ observation_id: s.id, reviewer_key: r.by, decision: r.decision, explanation: text, ago_h: Math.max(26, Math.round((up - r.gapH) * 10) / 10) });
}
const data = {
  now0: NOW0.toISOString(),
  projects: PROJECTS, regions: REGIONS, people: PEOPLE, taxa: TAXA.map(({ key, ...t }) => t),
  observations, evidence, reviews,
};
fs.writeFileSync('api/_lib/seed-data.js', `// Generated by scripts/build-seed.mjs. Demo data only.\nexport default ${JSON.stringify(data)};\n`);

// ---------------- self-check with the real engine ----------------
const now = Date.now();
const ago = (h) => new Date(now - h * HOUR).toISOString();
const obsRows = observations.map((o) => ({ ...o, observer_handle: o.observer_key, observed_at: ago(o.observed_ago_h), uploaded_at: ago(o.uploaded_ago_h), status: 'pending' }));
const evBy = {}; for (const e of evidence) (evBy[e.observation_id] ||= []).push(e);
const taxaById = Object.fromEntries(data.taxa.map((t) => [t.id, t]));
const revBy = {}; for (const r of reviews) (revBy[r.observation_id] ||= []).push({ ...r, reviewer_id: r.reviewer_key, reviewer_role: r.reviewer_key.startsWith('adm') ? 'admin' : 'reviewer', created_at: ago(r.ago_h), flag_codes: [] });
function run(rulesOverrideByProject, useReviews) {
  const groups = {}, codes = {}, status = {};
  const results = {};
  for (const o of obsRows) {
    const proj = PROJECTS.find((p) => p.id === o.project_id);
    const ctxProject = { ...proj, region_codes: proj.region_codes };
    const rules = mergeRules(DEFAULT_RULES, rulesOverrideByProject[proj.id]);
    const evs = useReviews ? revBy[o.id] || [] : [];
    const st = deriveStatus(evs);
    const r = evaluate({ obs: { ...o, status: st }, evidence: evBy[o.id] || [], taxon: taxaById[o.taxon_id] || null, project: ctxProject, regions: REGIONS, others: obsRows.filter((x) => x.project_id === o.project_id), evidenceByObs: evBy, reviews: evs, rules, now });
    results[o.id] = r;
    groups[r.group_key] = (groups[r.group_key] || 0) + 1; status[st] = (status[st] || 0) + 1;
    for (const f of r.flags) if (f.severity !== 'info') codes[f.code] = (codes[f.code] || 0) + 1;
  }
  return { groups, codes, status, results };
}
const r1 = run({ 'salish-watch': PROJECTS[0].rules_v1, 'urban-pollinators': PROJECTS[1].rules_v1 }, false);
console.log('ROUND1 groups', r1.groups); console.log('ROUND1 codes', r1.codes);
const r2 = run({ 'salish-watch': PROJECTS[0].rules_v2, 'urban-pollinators': PROJECTS[1].rules_v2 }, true);
console.log('ROUND2 groups', r2.groups); console.log('ROUND2 status', r2.status); console.log('ROUND2 codes', r2.codes);
const stale = Object.entries(r2.results).filter(([, r]) => r.flags.some((f) => f.code === 'REVIEW_STALE')).map(([id]) => id);
console.log('stale (note: flag_codes empty in this offline check):', stale.length);
const dims = {}; for (const r of Object.values(r1.results)) for (const k of ['evidence_completeness', 'location_consistency', 'independent_corroboration']) { const s = r.dimensions[k].state; dims[`${k}:${s}`] = (dims[`${k}:${s}`] || 0) + 1; }
console.log(dims);
const nearD = []; for (const s of specs) if (s.img.type === 'near') nearD.push(hamming(written[s.id].a.phash, written[s.img.of.id].a.phash));
console.log('near-dup distances', nearD);
