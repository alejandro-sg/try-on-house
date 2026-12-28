/* The library sorted by furniture style, and by what a piece is for. A piece can belong to several styles.
 * In `sets` the first id of each list is the first choice; "Another mix" walks down the lists. */
export const STYLES = {
  midcentury: { label: 'Mid-century modern', about: 'walnut, tapered legs, low lines, brass, mustard, teal and rust', sets: {
    sofa: ['kit:mcm_sofa', 'sofa_leather_tufted', 'kit:mcm_loveseat', 'kit:mcm_sectional'], chair: ['kit:mcm_lounge', 'chair_lounge_frame', 'chair_barrel_swivel'], ottoman: ['kit:mcm_ottoman'], coffee: ['kit:mcm_coffee', 'coffee_table_organic'], side: ['kit:mcm_side', 'kit:mcm_nest'],
    dining: ['kit:mcm_dining', 'dining_table_marble_round', 'kit:mcm_tulip', 'kit:mcm_extend'], dchair: ['kit:mcm_dchair', 'dining_chair_shell'], stool: ['kit:mcm_barstool', 'stool_wood_saddle'], bed: ['kit:mcm_bed', 'bed_queen_wood', 'kit:mcm_king', 'kit:mcm_daybed'], night: ['kit:mcm_night'], dresser: ['kit:mcm_dresser', 'kit:mcm_highboy'],
    media: ['kit:mcm_credenza', 'tv_console_slat'], console: ['kit:mcm_credenza'], bookcase: ['kit:mcm_bookcase', 'record_storage'], wallshelf: ['kit:mcm_shelf', 'kit:shelf_vinyl', 'kit:shelf_small'], desk: ['kit:mcm_desk', 'desk_writing_wood'], deskchair: ['kit:mcm_deskchair', 'kit:mcm_dchair', 'dining_chair_shell'],
    rug: ['kit:mcm_rug', 'rug_arches_5x8'], floorlamp: ['floor_lamp_tripod', 'floor_lamp_arc'], tablelamp: ['table_lamp_mushroom', 'table_lamp_ceramic'], sconce: ['sconce_globe'], chandelier: ['kit:mcm_sputnik', 'chandelier_globe_cluster'],
    art: ['art_square_blocks', 'kit:art_sound', 'art_small_sunrise'], mirror: ['mirror_round_brass'], clock: ['kit:mcm_clock'], plant: ['kit:mcm_planter', 'plant_snake', 'plant_rubber'], decor: ['decor_vase_trio'],
    buffet: ['kit:mcm_buffet', 'kit:mcm_hutch'], barcart: ['kit:mcm_barcart'], bench: ['kit:mcm_bench'], wardrobe: ['kit:mcm_armoire'], vanity: ['kit:mcm_vanity'], barcabinet: ['kit:bar_cabinet'], file: ['kit:file_cabinet'], coat: ['kit:coat_tree'], screen: ['kit:screen_slat'], pouf: ['kit:pouf'] } },
  scandinavian: { label: 'Scandinavian', about: 'pale oak, white, linen, soft shapes, plain and light', sets: {
    sofa: ['sofa_linen_track', 'sofa_curved_boucle', 'kit:loveseat'], chair: ['chair_lounge_frame', 'chair_barrel_swivel'], ottoman: ['ottoman_round_tufted'], coffee: ['coffee_table_oak_rect', 'coffee_table_organic'], side: ['side_table_drum'],
    dining: ['dining_table_oak_rect', 'dining_table_oval'], dchair: ['dining_chair_windsor', 'dining_chair_shell'], stool: ['stool_wood_saddle'], bed: ['bed_queen_wood', 'kit:twin'], night: ['nightstand_open'], dresser: ['dresser_6drawer'],
    media: ['tv_console_white_low', 'kit:sideboard'], console: ['console_table_slim'], bookcase: ['bookcase_oak_open', 'bookcase_ladder'], wallshelf: ['wall_shelf_floating'], desk: ['desk_writing_wood'], deskchair: ['dining_chair_shell'],
    rug: ['rug_trellis_9x12', 'rug_stripe_5x8'], floorlamp: ['floor_lamp_tripod', 'floor_lamp_reading'], tablelamp: ['table_lamp_ceramic', 'table_lamp_mushroom'], sconce: ['sconce_swing_arm'], chandelier: ['pendant_drum_linen', 'kit:paper'],
    art: ['art_portrait_line', 'art_wide_dots'], mirror: ['mirror_arch_floor', 'mirror_round_brass'], clock: ['decor_clock_wall'], plant: ['plant_olive', 'plant_monstera'], decor: ['decor_books_stack'],
    buffet: ['kit:buffet_modern'], bench: ['kit:bench_storage', 'kit:mcm_bench'], wardrobe: ['kit:wardrobe_white'], shoes: ['kit:shoe_cabinet'], pouf: ['kit:pouf'], bunk: ['kit:bunk_bed'] } },
  modern: { label: 'Modern', about: 'clean lines, marble, black metal, soft neutrals', sets: {
    sofa: ['sofa_curved_boucle', 'sofa_linen_track'], chair: ['chair_barrel_swivel'], ottoman: ['ottoman_round_tufted'], coffee: ['coffee_table_marble', 'coffee_table_organic'], side: ['side_table_pedestal', 'side_table_drum'],
    dining: ['dining_table_marble_round', 'dining_table_oval'], dchair: ['dining_chair_uph', 'dining_chair_shell'], stool: ['stool_uph_swivel'], bed: ['bed_king_channel', 'bed_queen_arched'], night: ['nightstand_open'], dresser: ['dresser_6drawer'],
    media: ['tv_console_slat', 'tv_console_white_low'], console: ['console_table_slim'], bookcase: ['bookcase_ladder'], wallshelf: ['wall_shelf_floating'], desk: ['desk_black_trestle'], deskchair: ['office_chair_task'],
    rug: ['rug_trellis_9x12', 'rug_arches_5x8'], floorlamp: ['floor_lamp_arc', 'floor_lamp_reading'], tablelamp: ['table_lamp_mushroom'], sconce: ['sconce_globe'], chandelier: ['chandelier_globe_cluster', 'kit:linear'],
    art: ['art_large_field', 'art_wide_dots'], mirror: ['mirror_arch_floor', 'mirror_rect_black'], clock: ['decor_clock_wall'], plant: ['plant_fiddle_leaf', 'plant_rubber'], decor: ['decor_vase_branches'],
    buffet: ['kit:buffet_modern'], barcart: ['kit:barcart_black'], wardrobe: ['kit:wardrobe_white'], shoes: ['kit:shoe_cabinet'], bench: ['bench_upholstered'] } },
  industrial: { label: 'Industrial', about: 'black metal, worn leather, reclaimed wood', sets: {
    sofa: ['sofa_leather_tufted'], chair: ['armchair_club_leather'], ottoman: [], coffee: ['coffee_table_oak_rect'], side: ['side_table_pedestal'], dining: ['dining_table_oak_rect'], dchair: ['dining_chair_windsor'], stool: ['stool_metal_back'],
    bed: ['bed_queen_wood'], night: ['nightstand_drawers'], dresser: ['dresser_6drawer'], media: ['tv_console_slat'], console: ['console_table_slim'], bookcase: ['bookcase_ladder', 'record_storage'], wallshelf: ['wall_shelf_floating'], desk: ['desk_black_trestle'], deskchair: ['office_chair_task'],
    rug: ['rug_vintage_8x10'], floorlamp: ['floor_lamp_reading'], tablelamp: ['table_lamp_linen_brass'], sconce: ['sconce_swing_arm'], chandelier: ['pendant_dome_metal', 'pendant_island_glass'], art: ['art_portrait_line'], mirror: ['mirror_rect_black'], clock: ['decor_clock_wall'], plant: ['plant_rubber', 'plant_cactus_column'], decor: ['decor_books_stack'],
    buffet: ['kit:buffet_ind'], barcart: ['kit:barcart_black'], recliner: ['kit:recliner'] } },
  traditional: { label: 'Traditional and farmhouse', about: 'wingbacks, spindle backs, warm oak, patterned rugs', sets: {
    sofa: ['sofa_linen_track'], chair: ['armchair_wing', 'armchair_club_leather'], ottoman: ['ottoman_round_tufted'], coffee: ['coffee_table_oak_rect'], side: ['side_table_drum'], dining: ['dining_table_oak_rect'], dchair: ['dining_chair_windsor'], stool: ['stool_wood_saddle'],
    bed: ['bed_queen_arched'], night: ['nightstand_drawers'], dresser: ['dresser_6drawer'], media: ['kit:sideboard'], console: ['console_table_slim'], bookcase: ['bookcase_oak_open'], wallshelf: ['wall_shelf_floating'], desk: ['desk_writing_wood'], deskchair: ['dining_chair_uph'],
    rug: ['rug_vintage_8x10', 'rug_border_8x10'], floorlamp: ['floor_lamp_tripod'], tablelamp: ['table_lamp_linen_brass', 'table_lamp_ceramic'], sconce: ['sconce_swing_arm'], chandelier: ['chandelier_candle4', 'pendant_rattan_bell'], art: ['art_small_sunrise'], mirror: ['mirror_round_brass'], clock: ['decor_clock_wall'], plant: ['plant_fern_stand', 'plant_fiddle_leaf'], decor: ['decor_blanket_basket'],
    buffet: ['kit:buffet_farm', 'kit:hutch_farm'], bench: ['kit:bench_storage'], wardrobe: ['kit:wardrobe_white'], recliner: ['kit:recliner'], bunk: ['kit:bunk_bed'] } },
};
Object.setPrototypeOf(STYLES, null); for (const s of Object.values(STYLES)) Object.setPrototypeOf(s.sets, null); // style and role names come from outside
const members = Object.fromEntries(Object.entries(STYLES).map(([k, s]) => [k, new Set(Object.values(s.sets).flat())]));
Object.setPrototypeOf(members, null);
export const baseItem = (id) => String(id).split('*')[0];
export const inStyle = (id, style) => !!members[style] && members[style].has(baseItem(id));
/** first choices of a style before its alternatives */
export const rankIn = (id, style) => Math.min(999, ...Object.values((STYLES[style] || { sets: {} }).sets).map((l, k) => (l.includes(baseItem(id)) ? l.indexOf(baseItem(id)) * 100 + k : 999)));
export const stylesOf = (id) => Object.keys(STYLES).filter((k) => inStyle(id, k));

/** what a piece is for, which decides where it belongs in a room */
export function roleOf(id, def) {
  if (def.role) return def.role; // a built-in piece, or one made to replace it
  const t = `${def.label} ${baseItem(id)}`.toLowerCase(), c = def.kind || def.cat, a = def.attach, has = (r) => r.test(t);
  if (def.where === 'out') return 'yard';
  if (a === 'ceiling') return def.lamp ? (has(/fan/) ? 'fan' : 'chandelier') : 'hanging';
  if (a === 'surface') return def.lamp ? 'tablelamp' : 'decor';
  if (a === 'wall') return c === 'Window coverings' ? 'window' : has(/tv/) ? 'tv' : def.lamp ? 'sconce' : has(/clock/) ? 'clock' : has(/mirror/) ? 'mirror' : has(/shelf|shelves/) ? 'wallshelf' : c === 'Wall art and mirrors' ? 'art' : 'wallpanel';
  if (/^(st_|speaker|media_stand|mic_|piano)/.test(baseItem(id)) && !has(/desk,|chair/)) return 'gear';
  if (c === 'Rugs' || def.flat) return has(/runner/) ? 'runner' : 'rug';
  if (def.lamp) return 'floorlamp';
  if (c === 'Indoor plants') return 'plant';
  if (c === 'Beds') return 'bed';
  if (has(/task chair|office chair|desk chair/)) return 'deskchair';
  if (has(/buffet|china cabinet/)) return 'buffet';
  if (has(/bar cart/)) return 'barcart';
  if (has(/wardrobe|armoire/)) return 'wardrobe';
  if (has(/vanity|bar cabinet|filing|shoe cabinet/)) return 'cabinet';
  if (has(/coat tree/)) return 'floorlamp'; // stands in a corner or by a wall, like a lamp
  if (has(/ottoman|pouf/)) return 'ottoman';
  if (has(/bench/)) return 'bench';
  if (has(/stool/)) return 'stool';
  if (has(/dining chair|bistro/)) return 'dchair';
  if (has(/sofa|sectional|loveseat/)) return 'sofa';
  if (c === 'Seating') return 'chair';
  if (has(/coffee table/)) return 'coffee';
  if (has(/side table/)) return 'side';
  if (has(/nightstand/)) return 'night';
  if (has(/console table/)) return 'console';
  if (has(/tv console|media console|credenza|sideboard/)) return 'media';
  if (has(/dresser/)) return 'dresser';
  if (has(/desk/)) return 'desk';
  if (c === 'Tables') return 'dining';
  if (c === 'Storage') return 'bookcase';
  if (has(/mirror/)) return 'mirrorfloor';
  return 'other';
}
/** how a room is used, by its id. Filled from the house at start-up */
export const USE = Object.create(null);
export const usesOf = (rooms) => { for (const r of rooms) if (['living', 'dining', 'kitchen', 'bedroom', 'office', 'entry'].includes(r.use)) USE[r.slug] = r.use; };
