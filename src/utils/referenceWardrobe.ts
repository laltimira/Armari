import {
  Garment,
  OccasionKey,
  ReferenceCategoryKey,
  ReferencePieceRole,
  ReferenceWardrobeEntry,
  ReferenceWardrobeProfile,
  Season,
  StylePreferences,
} from '../types/wardrobe';
import {
  getAllAvailableStyles,
  normalizeFormalityLevels as normalizeFormalityLevelsForRef,
  normalizeStylesList,
} from './garmentPrefill';
import {
  areSameColorSwatch,
  getItemColorToneDescriptor,
  getUnifiedColorKeysForText,
  isDenimGarment,
} from './outfitRules';

export const DEFAULT_BASE_STYLE_HEADLINE =
  "Minimalisme contemporani amb barreja d'estils";

export const REFERENCE_CATEGORY_LABELS: Record<ReferenceCategoryKey, string> = {
  tops: 'Part superior',
  bottoms: 'Part inferior',
  one_piece: 'Peces completes',
  outerwear: 'Abrics i jaquetes',
  footwear: 'Calçat',
  bags: 'Bosses',
  accessories: 'Accessoris',
  sportswear: 'Roba esportiva',
  underwear: 'Roba interior i descans',
};

export const REFERENCE_CATEGORY_ORDER: ReferenceCategoryKey[] = [
  'tops',
  'bottoms',
  'one_piece',
  'outerwear',
  'footwear',
  'bags',
  'accessories',
  'sportswear',
  'underwear',
];

export const REFERENCE_ROLE_LABELS: Record<ReferencePieceRole, string> = {
  basic: 'Bàsica',
  versatile: 'Versàtil',
  special: 'Especial',
  experimental: 'Experimental',
};

export const BASE_REFERENCE_STYLES: string[] = [
  'Minimalista',
  'Casual',
  'Elegant',
  'Urbà',
  'Clàssic',
  'Sofisticat',
  'Bohemi',
  'Esportiu',
  'Sastreria',
  'Romàntic',
];

export const BASE_REFERENCE_OCCASIONS: string[] = [
  'Diari',
  'Feina',
  'Informal',
  'Formal',
  'Esdeveniments',
  'Esport',
  'Descans',
  'Vacances',
];

export interface ReferenceColorOption {
  label: string;
  hex: string;
  unifiedKey: string;
}

export const REFERENCE_COLOR_OPTIONS: ReferenceColorOption[] = [
  { label: 'Negre', hex: '#1E1D1B', unifiedKey: 'negre' },
  { label: 'Blanc', hex: '#FFFFFF', unifiedKey: 'blanc' },
  { label: 'Blanc trencat', hex: '#F4F1EA', unifiedKey: 'blanc' },
  { label: 'Beix / Cru', hex: '#E5D9C3', unifiedKey: 'beix_cru' },
  { label: 'Camel', hex: '#C19A6B', unifiedKey: 'camel' },
  { label: 'Marró xocolata', hex: '#5B3A29', unifiedKey: 'marro' },
  { label: 'Gris', hex: '#8E9299', unifiedKey: 'gris' },
  { label: 'Blau marí', hex: '#1B2A4A', unifiedKey: 'blau_mari' },
  { label: 'Blau texà', hex: '#4B6D94', unifiedKey: 'blau' },
  { label: 'Blau cel', hex: '#9EC2DF', unifiedKey: 'blau' },
  { label: 'Verd oliva', hex: '#646D48', unifiedKey: 'verd' },
  { label: 'Caqui', hex: '#8A7E57', unifiedKey: 'verd' },
  { label: 'Bordeus', hex: '#6D2332', unifiedKey: 'bordeus' },
  { label: 'Vermell', hex: '#B9382C', unifiedKey: 'vermell' },
  { label: 'Terracota', hex: '#C86442', unifiedKey: 'terracota_taronja' },
  { label: 'Rosa suau', hex: '#DFABB3', unifiedKey: 'rosa' },
  { label: 'Daurat / Platejat', hex: '#C9B37E', unifiedKey: 'metallic' },
  { label: 'Multicolor / Estampat', hex: '#C8BEB0', unifiedKey: 'multicolor_neutre' },
];

export function getReferenceColorHex(colorLabel: string): string {
  const low = String(colorLabel || '').toLowerCase().trim();
  const exact = REFERENCE_COLOR_OPTIONS.find((c) => c.label.toLowerCase() === low);
  if (exact) return exact.hex;
  if (/negre|negro|black/.test(low)) return '#1E1D1B';
  if (/blanc trencat|off\s*white|ivori|marfil/.test(low)) return '#F4F1EA';
  if (/blanc|blanco|white/.test(low)) return '#FFFFFF';
  if (/beix|beige|cru|crudo|crema/.test(low)) return '#E5D9C3';
  if (/camel|torrat|tan/.test(low)) return '#C19A6B';
  if (/xocolata|marr[oó]|brown|cognac|cuir/.test(low)) return '#5B3A29';
  if (/gris|grey|gray|antracita/.test(low)) return '#8E9299';
  if (/mar[íi]|navy/.test(low)) return '#1B2A4A';
  if (/tex[àa]|denim|vaquer/.test(low)) return '#4B6D94';
  if (/cel|clar|light blue/.test(low)) return '#9EC2DF';
  if (/blau|azul|blue/.test(low)) return '#4A76A8';
  if (/oliva|caqui|verd|verde/.test(low)) return '#646D48';
  if (/bordeus|burdeos|granat/.test(low)) return '#6D2332';
  if (/vermell|rojo|red/.test(low)) return '#B9382C';
  if (/terracota|taronja|coral/.test(low)) return '#C86442';
  if (/rosa|pink/.test(low)) return '#DFABB3';
  if (/daurat|gold|platejat|silver/.test(low)) return '#C9B37E';
  return '#D6CFC4';
}

export const REFERENCE_SUBCATEGORY_SUGGESTIONS: Record<
  ReferenceCategoryKey,
  Array<{ value: string; label: string }>
> = {
  tops: [
    { value: 't_shirt', label: 'Samarretes' },
    { value: 'top', label: 'Tops' },
    { value: 'shirt', label: 'Camises' },
    { value: 'blouse', label: 'Bluses' },
    { value: 'sweater', label: 'Jerseis' },
    { value: 'cardigan', label: 'Càrdigans' },
    { value: 'vest', label: 'Armilles' },
    { value: 'sweatshirt', label: 'Dessuadores' },
  ],
  bottoms: [
    { value: 'trousers', label: 'Pantalons' },
    { value: 'jeans', label: 'Texans' },
    { value: 'skirt', label: 'Faldilles' },
    { value: 'shorts', label: 'Shorts' },
  ],
  one_piece: [
    { value: 'dress', label: 'Vestits' },
    { value: 'jumpsuit', label: 'Granotes i petos' },
    { value: 'two_piece', label: 'Conjunts de 2 peces' },
  ],
  outerwear: [
    { value: 'coat', label: 'Abrics' },
    { value: 'trench', label: 'Gavardines' },
    { value: 'blazer', label: 'Blazers' },
    { value: 'jacket', label: 'Jaquetes' },
    { value: 'overshirt', label: 'Sobrecamises' },
  ],
  footwear: [
    { value: 'sneakers', label: 'Vambes esportives' },
    { value: 'loafers', label: 'Mocassins' },
    { value: 'ballerinas', label: 'Ballarines' },
    { value: 'flats', label: 'Sabates planes' },
    { value: 'heels', label: 'Sabates de taló' },
    { value: 'ankle_boots', label: 'Botins' },
    { value: 'boots', label: 'Botes altes' },
    { value: 'sandals', label: 'Sandàlies' },
  ],
  bags: [
    { value: 'crossbody', label: 'Bosses bandolera' },
    { value: 'tote_bag', label: 'Tote bags' },
    { value: 'handbag', label: 'Bosses de mà' },
    { value: 'mini_bag', label: 'Bosses petites' },
    { value: 'backpack', label: 'Motxilles' },
    { value: 'raffia_bag', label: 'Bosses de ràfia' },
  ],
  accessories: [
    { value: 'belt', label: 'Cinturons' },
    { value: 'scarf', label: 'Mocadors' },
    { value: 'winter_scarf', label: 'Bufandes' },
    { value: 'jewellery', label: 'Joies' },
    { value: 'sunglasses', label: 'Ulleres' },
    { value: 'hat', label: 'Barrets / Gorres' },
    { value: 'socks', label: 'Mitjons' },
    { value: 'tights', label: 'Mitges' },
  ],
  sportswear: [
    { value: 'sportswear_top', label: 'Samarretes i tops esportius' },
    { value: 'sportswear_bottom', label: 'Malles, leggings o shorts esportius' },
    { value: 'sportswear_outer', label: 'Dessuadores o jaquetes tècniques' },
    { value: 'sportswear_shoes', label: 'Calçat esportiu actiu' },
  ],
  underwear: [
    { value: 'underwear_basics', label: 'Roba interior essencial' },
    { value: 'underwear_homewear', label: 'Pijames i peces de descans' },
    { value: 'socks', label: 'Mitjons i bàsics tèrmics' },
  ],
};

const SUBCATEGORY_DEFAULT_IMAGE_MAP: Record<string, string> = {
  t_shirt: '/reference/tshirt_short.jpg',
  top: '/reference/top_knit.jpg',
  shirt: '/reference/shirt_poplin.jpg',
  shirt_blouse: '/reference/shirt_poplin.jpg',
  blouse: '/reference/blouse_fluid.jpg',
  sweater: '/reference/sweater_fine.jpg',
  cardigan: '/reference/cardigan_knit.jpg',
  vest: '/reference/vest_tailored.jpg',
  sweatshirt: '/reference/sweatshirt_urban.jpg',
  trousers: '/reference/trousers_tailored.jpg',
  jeans: '/reference/jeans_straight.jpg',
  skirt: '/reference/skirt_midi.jpg',
  shorts: '/reference/shorts_summer.jpg',
  dress: '/reference/dress_day.jpg',
  jumpsuit: '/reference/jumpsuit_denim.jpg',
  two_piece: '/reference/trousers_tailored.jpg',
  blazer: '/reference/blazer_tailored.jpg',
  coat: '/reference/coat_wool.jpg',
  trench: '/reference/trench_coat.jpg',
  jacket: '/reference/jacket_leather.jpg',
  overshirt: '/reference/overshirt_layer.jpg',
  sneakers: '/reference/sneakers_urban.jpg',
  loafers: '/reference/loafers_polished.jpg',
  ballerinas: '/reference/loafers_polished.jpg',
  flats: '/reference/loafers_polished.jpg',
  ankle_boots: '/reference/boots_leather.jpg',
  boots: '/reference/boots_leather.jpg',
  sandals: '/reference/sandals_heels.jpg',
  heels: '/reference/sandals_heels.jpg',
  crossbody: '/reference/bags_everyday.jpg',
  tote_bag: '/reference/bags_everyday.jpg',
  backpack: '/reference/bags_everyday.jpg',
  handbag: '/reference/bags_special.jpg',
  mini_bag: '/reference/bags_special.jpg',
  raffia_bag: '/reference/bags_special.jpg',
  belt: '/reference/accessories_capsule.jpg',
  jewellery: '/reference/accessories_capsule.jpg',
  scarf: '/reference/accessories_capsule.jpg',
  winter_scarf: '/reference/accessories_capsule.jpg',
  sunglasses: '/reference/accessories_capsule.jpg',
  hat: '/reference/accessories_capsule.jpg',
  socks: '/reference/accessories_capsule.jpg',
  tights: '/reference/accessories_capsule.jpg',
  sportswear_set: '/reference/sportswear_set.jpg',
  sportswear_top: '/reference/sportswear_set.jpg',
  sportswear_bottom: '/reference/sportswear_set.jpg',
  sportswear_outer: '/reference/sportswear_set.jpg',
  sportswear_shoes: '/reference/sneakers_urban.jpg',
  underwear_basics: '/reference/tshirt_short.jpg',
  underwear_homewear: '/reference/tshirt_long.jpg',
};

export function getDefaultReferenceImageForSubcategory(
  category: ReferenceCategoryKey,
  subcategory: string
): string {
  if (SUBCATEGORY_DEFAULT_IMAGE_MAP[subcategory]) {
    return SUBCATEGORY_DEFAULT_IMAGE_MAP[subcategory];
  }
  if (category === 'tops') return '/reference/tshirt_short.jpg';
  if (category === 'bottoms') return '/reference/trousers_tailored.jpg';
  if (category === 'one_piece') return '/reference/dress_day.jpg';
  if (category === 'outerwear') return '/reference/blazer_tailored.jpg';
  if (category === 'footwear') return '/reference/sneakers_urban.jpg';
  if (category === 'bags') return '/reference/bags_everyday.jpg';
  if (category === 'accessories') return '/reference/accessories_capsule.jpg';
  if (category === 'sportswear') return '/reference/sportswear_set.jpg';
  return '/reference/tshirt_short.jpg';
}

export function getDefaultReferenceColorsForSubcategory(
  category: ReferenceCategoryKey,
  subcategory: string
): string[] {
  if (subcategory === 'jeans') return ['Blau texà', 'Negre'];
  if (subcategory === 'trench') return ['Beix / Cru', 'Camel'];
  if (subcategory === 'sneakers') return ['Blanc', 'Negre'];
  if (subcategory === 'raffia_bag') return ['Beix / Cru'];
  if (subcategory === 'jewellery') return ['Daurat / Platejat'];
  if (category === 'outerwear') return ['Negre', 'Camel'];
  if (category === 'footwear' || category === 'bags') return ['Negre', 'Camel', 'Marró xocolata'];
  return ['Negre', 'Blanc trencat', 'Beix / Cru'];
}

export const OLD_V1_STARTER_IDS = new Set<string>([
  'ref_tshirt_basic',
  'ref_top_versatile',
  'ref_shirt_versatile',
  'ref_blouse_special',
  'ref_sweater_knit',
  'ref_cardigan',
  'ref_vest',
  'ref_sweatshirt',
  'ref_trousers',
  'ref_jeans',
  'ref_skirt',
  'ref_shorts',
  'ref_dress',
  'ref_jumpsuit',
  'ref_blazer',
  'ref_coat',
  'ref_trench',
  'ref_jacket',
  'ref_overshirt',
  'ref_sneakers',
  'ref_loafers',
  'ref_ankle_boots',
  'ref_boots',
  'ref_sandals',
  'ref_heels',
  'ref_crossbody',
  'ref_tote',
  'ref_handbag',
  'ref_raffia_bag',
  'ref_belt',
  'ref_jewellery',
  'ref_scarf',
  'ref_sunglasses',
  'ref_sportswear',
  'ref_underwear',
]);

export function createDefaultReferenceWardrobeProfile(): ReferenceWardrobeProfile {
  const now = new Date().toISOString();
  const entries: ReferenceWardrobeEntry[] = [
    // TOPS
    {
      id: 'ref_tshirt_short',
      category: 'tops',
      subcategory: 't_shirt',
      label: 'Samarreta bàsica de màniga curta (cotó o canalé)',
      fitOrCut: 'Tall recte o entallat net, coll rodó o bec',
      recommendedColors: ['Blanc', 'Negre', 'Gris', 'Beix / Cru'],
      matchKeywords: ['maniga curta', 'manga corta', 'short sleeve', 'tirants', 'cotó', 'algod'],
      referenceImageUrl: '/reference/tshirt_short.jpg',
      targetQuantity: 3,
      styles: ['Minimalista', 'Casual', 'Urbà'],
      occasions: ['Diari', 'Informal', 'Feina', 'Vacances'],
      seasons: ['primavera', 'estiu', 'atemporal'],
      role: 'basic',
    },
    {
      id: 'ref_tshirt_long',
      category: 'tops',
      subcategory: 't_shirt',
      label: 'Samarreta de màniga llarga o coll alt fi',
      fitOrCut: 'Entallada o canalé fi per fer capes d’entretemps i hivern',
      recommendedColors: ['Negre', 'Blanc trencat', 'Gris'],
      matchKeywords: ['maniga llarga', 'manga larga', 'long sleeve', 'coll alt', 'cuello alto', 'turtleneck', 'canale'],
      referenceImageUrl: '/reference/tshirt_long.jpg',
      targetQuantity: 2,
      styles: ['Minimalista', 'Clàssic', 'Urbà'],
      occasions: ['Diari', 'Feina', 'Informal'],
      seasons: ['tardor', 'hivern', 'primavera'],
      role: 'basic',
    },
    {
      id: 'ref_top_knit',
      category: 'tops',
      subcategory: 'top',
      label: 'Top de punt fi o silueta especial sense mànigues',
      fitOrCut: 'Escot quadrat, halter o asimètric amb contrast de teixit',
      recommendedColors: ['Negre', 'Blanc trencat', 'Camel', 'Beix / Cru'],
      matchKeywords: ['top', 'punt', 'halter', 'tirants', 'setinat', 'canal'],
      referenceImageUrl: '/reference/top_knit.jpg',
      targetQuantity: 3,
      styles: ['Minimalista', 'Sofisticat', 'Elegant', 'Urbà'],
      occasions: ['Diari', 'Informal', 'Formal', 'Esdeveniments'],
      seasons: ['primavera', 'estiu', 'atemporal'],
      role: 'versatile',
    },
    {
      id: 'ref_shirt_poplin',
      category: 'tops',
      subcategory: 'shirt',
      label: 'Camisa recta o oversize de popelín / lli',
      fitOrCut: 'Tall masculí relaxat o entallat net, llisa o de ratlles fines',
      recommendedColors: ['Blanc', 'Blau cel', 'Beix / Cru'],
      matchKeywords: ['popelin', 'lli', 'lino', 'cotó', 'ratll', 'raya', 'oversize', 'oxford'],
      referenceImageUrl: '/reference/shirt_poplin.jpg',
      targetQuantity: 3,
      styles: ['Minimalista', 'Clàssic', 'Sofisticat'],
      occasions: ['Feina', 'Diari', 'Informal'],
      seasons: ['primavera', 'estiu', 'tardor', 'atemporal'],
      role: 'versatile',
    },
    {
      id: 'ref_shirt_denim',
      category: 'tops',
      subcategory: 'shirt',
      label: 'Camisa texana (d’ús individual o com a sobrecamisa)',
      fitOrCut: 'Denim de gruix mitjà apta per portar oberta o cordada',
      recommendedColors: ['Blau texà', 'Negre'],
      matchKeywords: ['texan', 'denim', 'chambray', 'vaquer'],
      referenceImageUrl: '/reference/shirt_denim.jpg',
      targetQuantity: 1,
      styles: ['Casual', 'Urbà', 'Minimalista'],
      occasions: ['Diari', 'Informal', 'Vacances'],
      seasons: ['primavera', 'tardor', 'atemporal'],
      role: 'versatile',
    },
    {
      id: 'ref_blouse_special',
      category: 'tops',
      subcategory: 'blouse',
      label: 'Blusa fluida amb caiguda, textura o estampat personal',
      fitOrCut: 'Viscosa, seda o cotó lleuger amb detall singular',
      recommendedColors: ['Blanc trencat', 'Bordeus', 'Verd oliva', 'Multicolor / Estampat'],
      matchKeywords: ['blusa', 'seda', 'setinat', 'estampat', 'bohem', 'fluida'],
      referenceImageUrl: '/reference/blouse_fluid.jpg',
      targetQuantity: 3,
      styles: ['Elegant', 'Bohemi', 'Sofisticat', 'Romàntic'],
      occasions: ['Feina', 'Formal', 'Esdeveniments'],
      seasons: ['primavera', 'estiu', 'tardor'],
      role: 'special',
    },
    {
      id: 'ref_sweater_fine',
      category: 'tops',
      subcategory: 'sweater',
      label: 'Jersei de punt fi (merino, caixmir o cotó lleuger)',
      fitOrCut: 'Coll rodó o en V per portar sota blazers o abrics',
      recommendedColors: ['Negre', 'Camel', 'Gris', 'Blau marí'],
      matchKeywords: ['punt fi', 'fino', 'caixmir', 'cashmere', 'merino', 'lleuger', 'bec', 'pico'],
      referenceImageUrl: '/reference/sweater_fine.jpg',
      targetQuantity: 3,
      styles: ['Minimalista', 'Clàssic', 'Sofisticat'],
      occasions: ['Diari', 'Feina', 'Informal'],
      seasons: ['tardor', 'hivern', 'primavera'],
      role: 'basic',
    },
    {
      id: 'ref_sweater_chunky',
      category: 'tops',
      subcategory: 'sweater',
      label: 'Jersei gruixut amb textura, vuitenes o silueta oversize',
      fitOrCut: 'Punt gruixut protagonista amb relleu',
      recommendedColors: ['Blanc trencat', 'Marró xocolata', 'Gris'],
      matchKeywords: ['gruixut', 'gordo', 'chunky', 'trenat', 'ocho', 'oversize', 'llana', 'mohair'],
      referenceImageUrl: '/reference/sweater_chunky.jpg',
      targetQuantity: 2,
      styles: ['Casual', 'Minimalista', 'Bohemi'],
      occasions: ['Diari', 'Informal', 'Descans'],
      seasons: ['tardor', 'hivern'],
      role: 'versatile',
    },
    {
      id: 'ref_cardigan',
      category: 'tops',
      subcategory: 'cardigan',
      label: 'Càrdigan o jaqueta de punt per jugar amb capes',
      fitOrCut: 'Tall recte o curt botonat, llis o de punt amb relleu',
      recommendedColors: ['Beix / Cru', 'Negre', 'Bordeus'],
      matchKeywords: ['cardigan', 'càrdigan', 'rebequ', 'punt'],
      referenceImageUrl: '/reference/cardigan_knit.jpg',
      targetQuantity: 2,
      styles: ['Minimalista', 'Casual', 'Bohemi'],
      occasions: ['Diari', 'Informal', 'Feina'],
      seasons: ['primavera', 'tardor', 'hivern'],
      role: 'versatile',
    },
    {
      id: 'ref_vest',
      category: 'tops',
      subcategory: 'vest',
      label: 'Armilla sastre o de punt per donar dimensió',
      fitOrCut: 'Estructurada de sastreria o de punt sense mànigues',
      recommendedColors: ['Negre', 'Beix / Cru', 'Gris'],
      matchKeywords: ['armilla', 'chaleco', 'vest', 'sastre'],
      referenceImageUrl: '/reference/vest_tailored.jpg',
      targetQuantity: 2,
      styles: ['Sofisticat', 'Minimalista', 'Urbà', 'Sastreria'],
      occasions: ['Feina', 'Informal', 'Formal'],
      seasons: ['primavera', 'tardor', 'atemporal'],
      role: 'experimental',
    },
    {
      id: 'ref_sweatshirt',
      category: 'tops',
      subcategory: 'sweatshirt',
      label: 'Dessuadora urbana minimalista',
      fitOrCut: 'Cotó gruixut de tall net sense grans estampats',
      recommendedColors: ['Gris', 'Negre', 'Blanc trencat'],
      matchKeywords: ['dessuadora', 'sudadera', 'sweatshirt', 'hoodie'],
      referenceImageUrl: '/reference/sweatshirt_urban.jpg',
      targetQuantity: 2,
      styles: ['Casual', 'Urbà', 'Esportiu'],
      occasions: ['Diari', 'Informal', 'Descans', 'Vacances'],
      seasons: ['tardor', 'hivern', 'primavera'],
      role: 'versatile',
    },

    // BOTTOMS
    {
      id: 'ref_trousers_tailored',
      category: 'bottoms',
      subcategory: 'trousers',
      label: 'Pantaló de pinces recte o wide leg (sastreria)',
      fitOrCut: 'Cintura alta amb caiguda fluida i plecs nets',
      recommendedColors: ['Negre', 'Beix / Cru', 'Camel', 'Gris'],
      matchKeywords: ['pinces', 'pinzas', 'sastre', 'wide', 'recte', 'vestir', 'llana'],
      referenceImageUrl: '/reference/trousers_tailored.jpg',
      targetQuantity: 3,
      styles: ['Minimalista', 'Sofisticat', 'Clàssic', 'Elegant', 'Sastreria'],
      occasions: ['Feina', 'Formal', 'Diari', 'Esdeveniments'],
      seasons: ['primavera', 'tardor', 'hivern', 'atemporal'],
      role: 'versatile',
    },
    {
      id: 'ref_trousers_relaxed',
      category: 'bottoms',
      subcategory: 'trousers',
      label: 'Pantaló fluid de lli o cotó per a calor i entretemps',
      fitOrCut: 'Cintura còmoda o cordó relaxat en teixit transpirable',
      recommendedColors: ['Blanc trencat', 'Verd oliva', 'Caqui'],
      matchKeywords: ['lli', 'lino', 'coto', 'cargo', 'chino', 'estiu', 'culotte'],
      referenceImageUrl: '/reference/trousers_tailored.jpg',
      targetQuantity: 1,
      styles: ['Casual', 'Minimalista', 'Bohemi'],
      occasions: ['Diari', 'Informal', 'Vacances'],
      seasons: ['primavera', 'estiu'],
      role: 'versatile',
    },
    {
      id: 'ref_jeans_blue',
      category: 'bottoms',
      subcategory: 'jeans',
      label: 'Texans blaus atemporals (rectes o wide leg)',
      fitOrCut: 'Tir mitjà-alt, rentat blau mitjà o indi sense estrips',
      recommendedColors: ['Blau texà'],
      matchKeywords: ['blau', 'azul', 'indigo', 'recte', 'wide', 'rentat', 'texa'],
      referenceImageUrl: '/reference/jeans_straight.jpg',
      targetQuantity: 2,
      styles: ['Casual', 'Urbà', 'Minimalista'],
      occasions: ['Diari', 'Informal', 'Vacances'],
      seasons: ['primavera', 'tardor', 'hivern', 'atemporal'],
      role: 'basic',
    },
    {
      id: 'ref_jeans_alt',
      category: 'bottoms',
      subcategory: 'jeans',
      label: 'Texans alternatius (negre, gris rentat o cru)',
      fitOrCut: 'Silueta recta o barrel per variar del denim blau clàssic',
      recommendedColors: ['Negre', 'Blanc trencat', 'Gris'],
      matchKeywords: ['negre', 'negro', 'blanc', 'blanco', 'cru', 'gris', 'ecru'],
      referenceImageUrl: '/reference/jeans_straight.jpg',
      targetQuantity: 1,
      styles: ['Urbà', 'Minimalista', 'Casual'],
      occasions: ['Diari', 'Informal', 'Feina'],
      seasons: ['primavera', 'tardor', 'hivern', 'atemporal'],
      role: 'versatile',
    },
    {
      id: 'ref_skirt_midi',
      category: 'bottoms',
      subcategory: 'skirt',
      label: 'Faldilla midi fluida, setinada o prisada',
      fitOrCut: 'Tall al biaix o prisat amb moviment',
      recommendedColors: ['Negre', 'Beix / Cru', 'Verd oliva', 'Multicolor / Estampat'],
      matchKeywords: ['midi', 'setinat', 'satin', 'prisat', 'plis', 'llarga'],
      referenceImageUrl: '/reference/skirt_midi.jpg',
      targetQuantity: 3,
      styles: ['Elegant', 'Sofisticat', 'Bohemi', 'Minimalista'],
      occasions: ['Informal', 'Feina', 'Formal', 'Esdeveniments'],
      seasons: ['primavera', 'estiu', 'tardor'],
      role: 'special',
    },
    {
      id: 'ref_shorts',
      category: 'bottoms',
      subcategory: 'shorts',
      label: 'Shorts estructurats de lli o denim d’estiu',
      fitOrCut: 'Bermuda de pinces o short denim recte',
      recommendedColors: ['Beix / Cru', 'Blanc', 'Blau texà'],
      matchKeywords: ['short', 'bermuda', 'lli', 'denim'],
      referenceImageUrl: '/reference/shorts_summer.jpg',
      targetQuantity: 2,
      styles: ['Casual', 'Minimalista', 'Urbà'],
      occasions: ['Diari', 'Informal', 'Vacances'],
      seasons: ['estiu'],
      role: 'versatile',
    },

    // ONE PIECE
    {
      id: 'ref_dress_day',
      category: 'one_piece',
      subcategory: 'dress',
      label: 'Vestit de dia casual (lli, cotó o punt)',
      fitOrCut: 'Tall midi o evasé fàcil de portar amb vambes o sandàlies',
      recommendedColors: ['Negre', 'Verd oliva', 'Beix / Cru'],
      matchKeywords: ['dia', 'casual', 'lli', 'lino', 'cotó', 'punt', 'camiser'],
      referenceImageUrl: '/reference/dress_day.jpg',
      targetQuantity: 2,
      styles: ['Minimalista', 'Casual', 'Bohemi'],
      occasions: ['Diari', 'Informal', 'Vacances'],
      seasons: ['primavera', 'estiu', 'tardor'],
      role: 'versatile',
    },
    {
      id: 'ref_dress_special',
      category: 'one_piece',
      subcategory: 'dress',
      label: 'Vestit especial per a vespre o esdeveniments',
      fitOrCut: 'Teixit setinat, fluid o detall arquitectònic',
      recommendedColors: ['Bordeus', 'Negre', 'Multicolor / Estampat'],
      matchKeywords: ['festa', 'esdeveniment', 'formal', 'seda', 'setinat', 'satin', 'nit', 'slip'],
      referenceImageUrl: '/reference/dress_special.jpg',
      targetQuantity: 1,
      styles: ['Elegant', 'Sofisticat', 'Romàntic'],
      occasions: ['Formal', 'Esdeveniments'],
      seasons: ['primavera', 'estiu', 'tardor', 'atemporal'],
      role: 'special',
    },
    {
      id: 'ref_jumpsuit',
      category: 'one_piece',
      subcategory: 'jumpsuit',
      label: 'Peto texà o granota completa (sempre amb top sota el peto)',
      fitOrCut: 'Tall relaxat amb personalitat urbana',
      recommendedColors: ['Blau texà', 'Negre'],
      matchKeywords: ['peto', 'pichi', 'granota', 'mono', 'jumpsuit'],
      referenceImageUrl: '/reference/jumpsuit_denim.jpg',
      targetQuantity: 1,
      styles: ['Urbà', 'Sofisticat', 'Minimalista'],
      occasions: ['Informal', 'Diari', 'Esdeveniments'],
      seasons: ['primavera', 'estiu', 'tardor'],
      role: 'experimental',
    },

    // OUTERWEAR
    {
      id: 'ref_blazer_tailored',
      category: 'outerwear',
      subcategory: 'blazer',
      label: 'Blazer estructurada o relaxada',
      fitOrCut: 'Solapa neta per elevar samarretes i texans',
      recommendedColors: ['Negre', 'Camel', 'Gris', 'Blau marí'],
      matchKeywords: ['blazer', 'americana', 'sastre'],
      referenceImageUrl: '/reference/blazer_tailored.jpg',
      targetQuantity: 2,
      styles: ['Minimalista', 'Sofisticat', 'Clàssic', 'Elegant', 'Sastreria'],
      occasions: ['Feina', 'Formal', 'Informal', 'Esdeveniments'],
      seasons: ['primavera', 'tardor', 'atemporal'],
      role: 'versatile',
    },
    {
      id: 'ref_coat_wool',
      category: 'outerwear',
      subcategory: 'coat',
      label: 'Abric llarg de llana de tall net',
      fitOrCut: 'Llargada per sota del genoll, recta o creuada',
      recommendedColors: ['Camel', 'Negre', 'Gris'],
      matchKeywords: ['abric', 'abrigo', 'llana', 'lana', 'llarg'],
      referenceImageUrl: '/reference/coat_wool.jpg',
      targetQuantity: 2,
      styles: ['Minimalista', 'Clàssic', 'Elegant', 'Sofisticat'],
      occasions: ['Diari', 'Feina', 'Formal'],
      seasons: ['hivern', 'tardor'],
      role: 'basic',
    },
    {
      id: 'ref_trench',
      category: 'outerwear',
      subcategory: 'trench',
      label: 'Gavardina clàssica d’entretemps',
      fitOrCut: 'Cotó gabardina fluida amb cinturó',
      recommendedColors: ['Beix / Cru', 'Camel', 'Caqui'],
      matchKeywords: ['gavardina', 'trench', 'gabardina'],
      referenceImageUrl: '/reference/trench_coat.jpg',
      targetQuantity: 1,
      styles: ['Clàssic', 'Minimalista', 'Urbà'],
      occasions: ['Diari', 'Feina', 'Informal'],
      seasons: ['primavera', 'tardor'],
      role: 'versatile',
    },
    {
      id: 'ref_jacket_leather',
      category: 'outerwear',
      subcategory: 'jacket',
      label: 'Jaqueta de pell / biker o bomber urbana',
      fitOrCut: 'Tall curt o recte que aporta contrast sobre peces fluides',
      recommendedColors: ['Negre', 'Marró xocolata'],
      matchKeywords: ['pell', 'cuir', 'piel', 'biker', 'bomber', 'ante', 'davant'],
      referenceImageUrl: '/reference/jacket_leather.jpg',
      targetQuantity: 1,
      styles: ['Urbà', 'Sofisticat', 'Casual'],
      occasions: ['Diari', 'Informal', 'Sortir'],
      seasons: ['primavera', 'tardor'],
      role: 'special',
    },
    {
      id: 'ref_jacket_denim',
      category: 'outerwear',
      subcategory: 'jacket',
      label: 'Jaqueta texana o de cotó estructurat',
      fitOrCut: 'Tall recte o lleugerament boxy',
      recommendedColors: ['Blau texà', 'Blanc trencat', 'Negre'],
      matchKeywords: ['texan', 'denim', 'vaquer'],
      referenceImageUrl: '/reference/jacket_denim.jpg',
      targetQuantity: 1,
      styles: ['Casual', 'Urbà', 'Minimalista'],
      occasions: ['Diari', 'Informal', 'Vacances'],
      seasons: ['primavera', 'tardor'],
      role: 'versatile',
    },
    {
      id: 'ref_overshirt',
      category: 'outerwear',
      subcategory: 'overshirt',
      label: 'Sobrecamisa d’entretemps (compatible sota abric)',
      fitOrCut: 'Sarja, llana lleugera o pana per a superposicions',
      recommendedColors: ['Verd oliva', 'Camel', 'Blau marí'],
      matchKeywords: ['sobrecamisa', 'overshirt', 'shacket'],
      referenceImageUrl: '/reference/overshirt_layer.jpg',
      targetQuantity: 2,
      styles: ['Casual', 'Urbà', 'Minimalista'],
      occasions: ['Diari', 'Informal'],
      seasons: ['primavera', 'tardor'],
      role: 'versatile',
    },

    // FOOTWEAR
    {
      id: 'ref_sneakers',
      category: 'footwear',
      subcategory: 'sneakers',
      label: 'Vambes urbanes minimalistes',
      fitOrCut: 'Pell neta o retro de perfil baix',
      recommendedColors: ['Blanc', 'Blanc trencat', 'Gris', 'Negre'],
      matchKeywords: ['vambes', 'bamba', 'sneaker', 'esportiv'],
      referenceImageUrl: '/reference/sneakers_urban.jpg',
      targetQuantity: 2,
      styles: ['Casual', 'Urbà', 'Minimalista', 'Esportiu'],
      occasions: ['Diari', 'Informal', 'Vacances', 'Esport'],
      seasons: ['primavera', 'estiu', 'tardor', 'atemporal'],
      role: 'basic',
    },
    {
      id: 'ref_loafers',
      category: 'footwear',
      subcategory: 'loafers',
      label: 'Mocassins o sabata plana polida',
      fitOrCut: 'Pell llisa amb sola mitjana',
      recommendedColors: ['Negre', 'Bordeus', 'Marró xocolata'],
      matchKeywords: ['mocassi', 'mocasin', 'loafer', 'ballarina', 'plana'],
      referenceImageUrl: '/reference/loafers_polished.jpg',
      targetQuantity: 2,
      styles: ['Clàssic', 'Minimalista', 'Sofisticat'],
      occasions: ['Feina', 'Diari', 'Informal'],
      seasons: ['primavera', 'tardor', 'atemporal'],
      role: 'versatile',
    },
    {
      id: 'ref_ankle_boots',
      category: 'footwear',
      subcategory: 'ankle_boots',
      label: 'Botins de pell o davant per al dia a dia',
      fitOrCut: 'Punta arrodonida o ametllada, taló còmode',
      recommendedColors: ['Negre', 'Marró xocolata', 'Camel'],
      matchKeywords: ['boti', 'botin', 'ankle'],
      referenceImageUrl: '/reference/boots_leather.jpg',
      targetQuantity: 2,
      styles: ['Minimalista', 'Urbà', 'Bohemi'],
      occasions: ['Diari', 'Feina', 'Informal'],
      seasons: ['tardor', 'hivern'],
      role: 'basic',
    },
    {
      id: 'ref_boots',
      category: 'footwear',
      subcategory: 'boots',
      label: 'Botes altes per a faldilles i vestits d’hivern',
      fitOrCut: 'Canya neta fins al genoll',
      recommendedColors: ['Negre', 'Marró xocolata'],
      matchKeywords: ['bota alta', 'botes', 'alta'],
      referenceImageUrl: '/reference/boots_leather.jpg',
      targetQuantity: 1,
      styles: ['Elegant', 'Sofisticat', 'Clàssic'],
      occasions: ['Feina', 'Formal', 'Informal'],
      seasons: ['tardor', 'hivern'],
      role: 'special',
    },
    {
      id: 'ref_sandals',
      category: 'footwear',
      subcategory: 'sandals',
      label: 'Sandàlies planes i de taló còmode',
      fitOrCut: 'Tires minimalistes de pell natural o metàl·liques',
      recommendedColors: ['Camel', 'Negre', 'Daurat / Platejat'],
      matchKeywords: ['sandal', 'sandàl'],
      referenceImageUrl: '/reference/sandals_heels.jpg',
      targetQuantity: 2,
      styles: ['Minimalista', 'Casual', 'Bohemi', 'Elegant'],
      occasions: ['Diari', 'Informal', 'Vacances', 'Esdeveniments'],
      seasons: ['estiu', 'primavera'],
      role: 'versatile',
    },
    {
      id: 'ref_heels',
      category: 'footwear',
      subcategory: 'heels',
      label: 'Sabates de taló per a ocasions especials',
      fitOrCut: 'Saló o sandàlia de taló net',
      recommendedColors: ['Negre', 'Daurat / Platejat', 'Bordeus'],
      matchKeywords: ['talo', 'tacón', 'heel', 'saló'],
      referenceImageUrl: '/reference/sandals_heels.jpg',
      targetQuantity: 1,
      styles: ['Elegant', 'Sofisticat'],
      occasions: ['Formal', 'Esdeveniments'],
      seasons: ['atemporal', 'primavera', 'estiu', 'tardor'],
      role: 'special',
    },

    // BAGS
    {
      id: 'ref_crossbody',
      category: 'bags',
      subcategory: 'crossbody',
      label: 'Bossa bandolera funcional de pell',
      fitOrCut: 'Mida mitjana amb corretja regulable',
      recommendedColors: ['Negre', 'Camel', 'Marró xocolata'],
      matchKeywords: ['bandolera', 'crossbody'],
      referenceImageUrl: '/reference/bags_everyday.jpg',
      targetQuantity: 2,
      styles: ['Minimalista', 'Casual', 'Urbà'],
      occasions: ['Diari', 'Informal', 'Vacances'],
      seasons: ['atemporal'],
      role: 'basic',
    },
    {
      id: 'ref_tote',
      category: 'bags',
      subcategory: 'tote_bag',
      label: 'Tote bag estructurada per a jornada completa o feina',
      fitOrCut: 'Pell o lona gruixuda amb capacitat per a portàtil',
      recommendedColors: ['Negre', 'Marró xocolata', 'Beix / Cru'],
      matchKeywords: ['tote', 'shopper'],
      referenceImageUrl: '/reference/bags_everyday.jpg',
      targetQuantity: 1,
      styles: ['Minimalista', 'Clàssic', 'Sofisticat'],
      occasions: ['Feina', 'Diari', 'Vacances'],
      seasons: ['atemporal'],
      role: 'versatile',
    },
    {
      id: 'ref_handbag',
      category: 'bags',
      subcategory: 'handbag',
      label: 'Bossa especial de mà o silueta singular',
      fitOrCut: 'Disseny escultural o color d’accent per elevar el conjunt',
      recommendedColors: ['Bordeus', 'Negre', 'Daurat / Platejat'],
      matchKeywords: ['handbag', 'mà', 'mano', 'mini', 'festa'],
      referenceImageUrl: '/reference/bags_special.jpg',
      targetQuantity: 2,
      styles: ['Sofisticat', 'Elegant', 'Urbà'],
      occasions: ['Informal', 'Formal', 'Esdeveniments'],
      seasons: ['atemporal'],
      role: 'special',
    },
    {
      id: 'ref_raffia_bag',
      category: 'bags',
      subcategory: 'raffia_bag',
      label: 'Bossa de ràfia o fibres naturals d’estiu',
      fitOrCut: 'Trenada natural amb nanses de pell',
      recommendedColors: ['Beix / Cru'],
      matchKeywords: ['rafia', 'ràfia', 'cistella', 'capazo'],
      referenceImageUrl: '/reference/bags_special.jpg',
      targetQuantity: 1,
      styles: ['Bohemi', 'Casual', 'Minimalista'],
      occasions: ['Informal', 'Vacances'],
      seasons: ['estiu', 'primavera'],
      role: 'special',
    },

    // ACCESSORIES
    {
      id: 'ref_belt',
      category: 'accessories',
      subcategory: 'belt',
      label: 'Cinturons de pell (minimalista i sivella protagonista)',
      fitOrCut: 'Pell llisa amb sivella metàl·lica neta',
      recommendedColors: ['Negre', 'Marró xocolata'],
      matchKeywords: ['cintur', 'belt'],
      referenceImageUrl: '/reference/accessories_capsule.jpg',
      targetQuantity: 2,
      styles: ['Minimalista', 'Clàssic', 'Sofisticat'],
      occasions: ['Diari', 'Feina', 'Informal'],
      seasons: ['atemporal'],
      role: 'versatile',
    },
    {
      id: 'ref_jewellery',
      category: 'accessories',
      subcategory: 'jewellery',
      label: 'Joies i peces escultòriques per transformar bàsics',
      fitOrCut: 'Arracades, collarets o braçalets atemporals',
      recommendedColors: ['Daurat / Platejat'],
      matchKeywords: ['joia', 'arracad', 'collar', 'anell', 'polsera'],
      referenceImageUrl: '/reference/accessories_capsule.jpg',
      targetQuantity: 3,
      styles: ['Minimalista', 'Sofisticat', 'Bohemi', 'Elegant'],
      occasions: ['Diari', 'Feina', 'Formal', 'Esdeveniments'],
      seasons: ['atemporal'],
      role: 'special',
    },
    {
      id: 'ref_scarf',
      category: 'accessories',
      subcategory: 'scarf',
      label: 'Mocadors de seda o bufandes de llana',
      fitOrCut: 'Punt de contrast cromàtic o calidesa d’hivern',
      recommendedColors: ['Multicolor / Estampat', 'Beix / Cru', 'Gris'],
      matchKeywords: ['mocador', 'bufanda', 'fular', 'scarf'],
      referenceImageUrl: '/reference/accessories_capsule.jpg',
      targetQuantity: 2,
      styles: ['Minimalista', 'Clàssic', 'Bohemi'],
      occasions: ['Diari', 'Feina', 'Informal'],
      seasons: ['primavera', 'tardor', 'hivern'],
      role: 'versatile',
    },
    {
      id: 'ref_sunglasses',
      category: 'accessories',
      subcategory: 'sunglasses',
      label: 'Ulleres de sol atemporals',
      fitOrCut: 'Muntura neta en acetat fosc o carei',
      recommendedColors: ['Negre', 'Marró xocolata'],
      matchKeywords: ['uller', 'gafas', 'sunglass'],
      referenceImageUrl: '/reference/accessories_capsule.jpg',
      targetQuantity: 1,
      styles: ['Minimalista', 'Urbà', 'Sofisticat'],
      occasions: ['Diari', 'Informal', 'Vacances'],
      seasons: ['atemporal', 'primavera', 'estiu'],
      role: 'basic',
    },

    // SPORTSWEAR (optional/adaptable)
    {
      id: 'ref_sportswear',
      category: 'sportswear',
      subcategory: 'sportswear_set',
      label: 'Peces esportives funcionals (malles, tops i capa activa)',
      fitOrCut: 'Teixits tècnics transpirables en tons neutres',
      recommendedColors: ['Negre', 'Gris', 'Blau marí'],
      matchKeywords: ['esport', 'malles', 'legging', 'tècnic'],
      referenceImageUrl: '/reference/sportswear_set.jpg',
      targetQuantity: 2,
      styles: ['Esportiu', 'Casual'],
      occasions: ['Esport', 'Descans'],
      seasons: ['atemporal'],
      role: 'basic',
      notes: 'Només s’avalua com a mancança opcional si no digitalitzes roba esportiva.',
    },

    // UNDERWEAR & HOMEWEAR (optional/adaptable)
    {
      id: 'ref_underwear',
      category: 'underwear',
      subcategory: 'underwear_basics',
      label: 'Roba interior essencial i homewear de descans',
      fitOrCut: 'Cotó suau o modal còmode',
      recommendedColors: ['Negre', 'Beix / Cru', 'Blanc'],
      matchKeywords: ['interior', 'pijama', 'homewear', 'mitjons'],
      referenceImageUrl: '/reference/tshirt_short.jpg',
      targetQuantity: 2,
      styles: ['Minimalista', 'Casual'],
      occasions: ['Descans', 'Diari'],
      seasons: ['atemporal'],
      role: 'basic',
      notes: 'Peces íntimes o de descans (opcional si no les digitalitzes a l’inventari).',
    },
  ];

  return {
    id: 'reference_wardrobe',
    baseStyleHeadline: DEFAULT_BASE_STYLE_HEADLINE,
    customStyles: ['Sofisticat'],
    customOccasions: [],
    entries,
    updatedAt: now,
  };
}

export function migrateAndEnrichReferenceProfile(
  profile: Partial<ReferenceWardrobeProfile> | null | undefined
): ReferenceWardrobeProfile {
  const fresh = createDefaultReferenceWardrobeProfile();
  if (!profile || !Array.isArray(profile.entries) || profile.entries.length === 0) {
    return fresh;
  }

  const hasV1StarterEntriesWithoutDetails = profile.entries.some(
    (e) =>
      OLD_V1_STARTER_IDS.has(e.id) &&
      (!Array.isArray(e.recommendedColors) || e.recommendedColors.length === 0)
  );

  // If user still had the broad v1 starter template, seamlessly upgrade starter entries to v2 granular piece types
  // while preserving customStyles, customOccasions, headline, and any user-added custom entries.
  if (hasV1StarterEntriesWithoutDetails) {
    const customUserEntries = profile.entries
      .filter((e) => !OLD_V1_STARTER_IDS.has(e.id))
      .map((e) => enrichEntryVisualDefaults(e));
    return {
      id: 'reference_wardrobe',
      baseStyleHeadline: profile.baseStyleHeadline || fresh.baseStyleHeadline,
      customStyles: Array.from(
        new Set([...(fresh.customStyles || []), ...(profile.customStyles || [])])
      ),
      customOccasions: Array.isArray(profile.customOccasions) ? profile.customOccasions : [],
      entries: [...customUserEntries, ...fresh.entries],
      updatedAt: profile.updatedAt || fresh.updatedAt,
    };
  }

  const starterById = new Map(fresh.entries.map((e) => [e.id, e]));
  return {
    id: 'reference_wardrobe',
    baseStyleHeadline: profile.baseStyleHeadline || fresh.baseStyleHeadline,
    customStyles: Array.isArray(profile.customStyles) ? profile.customStyles : [],
    customOccasions: Array.isArray(profile.customOccasions) ? profile.customOccasions : [],
    entries: profile.entries.map((e) => enrichEntryVisualDefaults(e, starterById.get(e.id))),
    updatedAt: profile.updatedAt || fresh.updatedAt,
  };
}

function enrichEntryVisualDefaults(
  entry: ReferenceWardrobeEntry,
  starterTemplate?: ReferenceWardrobeEntry
): ReferenceWardrobeEntry {
  const recommendedColors =
    Array.isArray(entry.recommendedColors) && entry.recommendedColors.length > 0
      ? entry.recommendedColors
      : starterTemplate?.recommendedColors ||
        getDefaultReferenceColorsForSubcategory(entry.category, entry.subcategory);

  const referenceImageUrl =
    entry.referenceImageUrl ||
    starterTemplate?.referenceImageUrl ||
    getDefaultReferenceImageForSubcategory(entry.category, entry.subcategory);

  const fitOrCut = entry.fitOrCut || starterTemplate?.fitOrCut;
  const matchKeywords =
    Array.isArray(entry.matchKeywords) && entry.matchKeywords.length > 0
      ? entry.matchKeywords
      : starterTemplate?.matchKeywords;

  return {
    ...entry,
    recommendedColors,
    referenceImageUrl,
    ...(fitOrCut ? { fitOrCut } : {}),
    ...(matchKeywords ? { matchKeywords } : {}),
  };
}

export function normalizeReferenceStyleLabel(raw: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  const low = clean.toLowerCase();
  if (low === 'moderno / urbano' || low === 'modern / urbà' || low === 'urbano' || low === 'urbà') {
    return 'Urbà';
  }
  if (low === 'clásico' || low === 'clàssic') return 'Clàssic';
  if (low === 'bohemio' || low === 'bohemi') return 'Bohemi';
  if (low === 'deportivo' || low === 'esportiu') return 'Esportiu';
  if (low === 'romántico' || low === 'romàntic') return 'Romàntic';
  if (low === 'sastrería' || low === 'sastreria') return 'Sastreria';
  if (low === 'elegante' || low === 'elegant') return 'Elegant';
  if (low === 'sofisticado' || low === 'sofisticat') return 'Sofisticat';
  if (low === 'minimalista') return 'Minimalista';
  if (low === 'casual') return 'Casual';
  return clean;
}

export function getGarmentNormalizedStyles(garment: Garment): string[] {
  const rawList = (Array.isArray(garment.style) ? garment.style : [garment.style || ''])
    .flatMap((s) => String(s || '').split(/[,;]+/))
    .map((s) => s.trim())
    .filter(Boolean);
  if (rawList.length === 0) return [];
  const canonical = normalizeStylesList(rawList).map(normalizeReferenceStyleLabel);
  const custom = rawList
    .filter((r) => {
      const low = r.toLowerCase();
      return low !== 'atemporal' && low !== 'preppy';
    })
    .map(normalizeReferenceStyleLabel);
  const merged = new Set<string>([...canonical, ...custom].filter(Boolean));
  return Array.from(merged);
}

export function getAllReferenceStyles(
  profile: ReferenceWardrobeProfile,
  garments: Garment[],
  preferences?: StylePreferences
): string[] {
  const seen = new Map<string, string>();
  const register = (s: string) => {
    const norm = normalizeReferenceStyleLabel(s);
    if (!norm) return;
    const key = norm.toLowerCase();
    if (key === 'atemporal' || key === 'all') return;
    if (!seen.has(key)) seen.set(key, norm);
  };

  BASE_REFERENCE_STYLES.forEach(register);
  (profile.customStyles || []).forEach(register);
  profile.entries.forEach((e) => (e.styles || []).forEach(register));
  getAllAvailableStyles(preferences, garments).forEach((opt) => register(opt.labelCa));
  garments.forEach((g) => getGarmentNormalizedStyles(g).forEach(register));

  return Array.from(seen.values());
}

export function getAllReferenceOccasions(
  profile: ReferenceWardrobeProfile,
  garments: Garment[]
): string[] {
  const seen = new Map<string, string>();
  const register = (o: string) => {
    const clean = String(o || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) seen.set(key, clean);
  };

  BASE_REFERENCE_OCCASIONS.forEach(register);
  (profile.customOccasions || []).forEach(register);
  profile.entries.forEach((e) => (e.occasions || []).forEach(register));
  garments.forEach((g) => {
    (g.occasions || []).forEach((occ) => {
      const mapped = mapCanonicalOccasionToReferenceLabels(occ);
      mapped.forEach(register);
    });
  });

  return Array.from(seen.values());
}

export function mapCanonicalOccasionToReferenceLabels(occ: OccasionKey | string): string[] {
  const low = String(occ || '').toLowerCase().trim();
  if (!low) return [];
  if (low === 'diari') return ['Diari'];
  if (low === 'casual social' || low === 'sortir') return ['Informal'];
  if (low === 'elegant / formal') return ['Formal'];
  if (low === 'esdeveniments') return ['Esdeveniments'];
  if (low === 'esport / activitat') return ['Esport'];
  if (low === 'viatge / relax') return ['Descans', 'Vacances'];
  return [String(occ).trim()];
}

export function getGarmentReferenceOccasions(garment: Garment): string[] {
  const result = new Set<string>();
  const occList = Array.isArray(garment.occasions) ? garment.occasions : [];

  for (const occ of occList) {
    mapCanonicalOccasionToReferenceLabels(occ).forEach((label) => result.add(label));
  }

  const textBlob = `${garment.name || ''} ${garment.notes || ''} ${(garment.tags || []).join(' ')}`.toLowerCase();
  const isWorkSubcategory = ['blazer', 'shirt', 'blouse', 'trousers', 'loafers', 'tote_bag'].includes(
    garment.subcategory
  );
  const formLevels = normalizeFormalityLevelsForRef(garment.formality);
  const hasSmartOrFormal =
    formLevels.includes('Smart casual') || formLevels.includes('Formal');
  if (
    /\b(feina|oficina|treball|work|office|reuni[óo])\b/i.test(textBlob) ||
    (hasSmartOrFormal &&
      (occList.includes('Diari') || occList.includes('Elegant / Formal') || isWorkSubcategory))
  ) {
    if (occList.length > 0 || hasSmartOrFormal) {
      result.add('Feina');
    }
  }

  if (/\b(vacances|platja|estiuenc|viatge|resort)\b/i.test(textBlob)) {
    result.add('Vacances');
  }
  if (/\b(casa|descans|homewear|pijama|relax)\b/i.test(textBlob)) {
    result.add('Descans');
  }
  if (formLevels.includes('Esportiu')) {
    result.add('Esport');
  }

  return Array.from(result);
}

export function garmentMatchesReferenceOccasion(
  garment: Garment,
  targetOccasion: string
): boolean {
  const targetLow = targetOccasion.toLowerCase().trim();
  if (!targetLow || targetLow === 'all') return true;
  const garmentOccs = getGarmentReferenceOccasions(garment);
  if (garmentOccs.some((o) => o.toLowerCase() === targetLow)) return true;

  const rawOccs = (garment.occasions || []).map((o) => o.toLowerCase());
  if (rawOccs.includes(targetLow)) return true;
  const textBlob = `${garment.name || ''} ${garment.notes || ''} ${(garment.tags || []).join(' ')}`.toLowerCase();
  return textBlob.includes(targetLow);
}

export function isSportswearGarment(garment: Garment): boolean {
  const textBlob = `${garment.name || ''} ${garment.notes || ''} ${(garment.tags || []).join(' ')}`.toLowerCase();
  const styles = getGarmentNormalizedStyles(garment).map((s) => s.toLowerCase());
  const formLevels = normalizeFormalityLevelsForRef(garment.formality);
  return (
    (formLevels.length === 1 && formLevels[0] === 'Esportiu') ||
    Boolean(garment.occasions?.includes('Esport / Activitat')) ||
    styles.includes('esportiu') ||
    /\b(esport|esportiva|gym|gimn[àa]s|running|ioga|yoga|malles|leggings? esport|xandall|t[èe]cnic)\b/i.test(
      textBlob
    )
  );
}

export function isUnderwearOrHomewearGarment(garment: Garment): boolean {
  const textBlob = `${garment.name || ''} ${garment.notes || ''} ${(garment.tags || []).join(' ')}`.toLowerCase();
  return (
    garment.subcategory === 'socks' ||
    /\b(roba interior|sostenidor|calceta|calcetes|calçotets|pijama|homewear|bata|camis[óo]|llenceria|íntim)\b/i.test(
      textBlob
    )
  );
}

export function doesGarmentMatchReferenceColor(
  garment: Garment,
  refColorLabel: string
): boolean {
  const targetLow = String(refColorLabel || '').toLowerCase().trim();
  if (!targetLow) return false;

  if (targetLow.includes('multicolor') || targetLow.includes('estampat')) {
    const pat = String(garment.pattern || '').toLowerCase();
    const col = String(garment.primaryColor || '').toLowerCase();
    return (
      (pat !== '' && pat !== 'liso' && pat !== 'llis' && pat !== 'solid') ||
      col.includes('multicolor') ||
      col.includes('estampat')
    );
  }

  if (targetLow.includes('texà') || targetLow.includes('texa') || targetLow.includes('denim')) {
    if (isDenimGarment(garment)) {
      const tone = getItemColorToneDescriptor(garment);
      // Black/white/grey denim maps better to Negre / Blanc trencat / Gris than Blau texà
      if (tone && (tone.family === 'black' || tone.family === 'white' || tone.family === 'grey')) {
        return false;
      }
      return true;
    }
    return false;
  }

  const gColor = String(garment.primaryColor || '').trim();
  if (!gColor) return false;
  if (areSameColorSwatch(gColor, refColorLabel)) return true;

  const targetKeys = getUnifiedColorKeysForText(refColorLabel);
  const gKeys = getUnifiedColorKeysForText(gColor);
  if (targetKeys.length > 0 && gKeys.some((k) => targetKeys.includes(k))) {
    // Keep Blau marí distinct from Blau cel / Blau texà
    if (targetKeys.includes('blau_mari') !== gKeys.includes('blau_mari')) return false;
    return true;
  }
  return false;
}

export function normalizeGarmentColorLabelForStats(garment: Garment): string {
  const raw = String(garment.primaryColor || '').trim();
  if (!raw) return 'Sense color';
  const tone = getItemColorToneDescriptor(garment);
  if (isDenimGarment(garment) && (!tone || tone.family === 'blue')) {
    return 'Blau texà';
  }
  if (tone) {
    if (tone.family === 'black') return 'Negre';
    if (tone.exactTone === 'off_white') return 'Blanc trencat';
    if (tone.family === 'white') return 'Blanc';
    if (tone.family === 'cream_beige') return 'Beix / Cru';
    if (tone.exactTone === 'camel_tan') return 'Camel';
    if (tone.family === 'brown') return 'Marró xocolata';
    if (tone.family === 'grey') return 'Gris';
    if (tone.family === 'navy') return 'Blau marí';
    if (tone.exactTone === 'light_blue') return 'Blau cel';
    if (tone.exactTone === 'denim_blue') return 'Blau texà';
    if (tone.family === 'blue') return 'Blau';
    if (tone.exactTone === 'olive') return 'Verd oliva';
    if (tone.exactTone === 'khaki') return 'Caqui';
    if (tone.family === 'green') return 'Verd';
    if (tone.family === 'burgundy') return 'Bordeus';
    if (tone.family === 'red') return 'Vermell';
    if (tone.family === 'terracotta_orange') return 'Terracota';
    if (tone.family === 'pink') return 'Rosa suau';
    if (tone.family === 'yellow') return 'Groc / Mostassa';
    if (tone.family === 'purple') return 'Lila / Morat';
  }
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function getGarmentSearchBlob(garment: Garment): string {
  return `${garment.name || ''} ${garment.material || ''} ${garment.pattern || ''} ${
    garment.notes || ''
  } ${(garment.tags || []).join(' ')}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Scores how well a garment matches a specific ReferenceWardrobeEntry (-1 = incompatible).
 * Handles granular piece-type disambiguation (denim shirt vs poplin, leather jacket vs denim jacket,
 * short-sleeve vs long-sleeve tee, fine vs chunky sweater, blue jeans vs alt jeans, day vs formal dress).
 */
export function scoreGarmentAgainstReferenceEntry(
  garment: Garment,
  entry: ReferenceWardrobeEntry
): number {
  const explicitRefTag = `ref:${entry.id}`;
  if (Array.isArray(garment.tags) && garment.tags.includes(explicitRefTag)) {
    return 1000;
  }

  if (entry.category === 'sportswear') {
    return isSportswearGarment(garment) ? 90 : -1;
  }
  if (entry.category === 'underwear') {
    return isUnderwearOrHomewearGarment(garment) ? 90 : -1;
  }
  if (garment.category !== entry.category) return -1;

  const entrySub = String(entry.subcategory || '').toLowerCase().trim();
  const garmentSub = String(garment.subcategory || '').toLowerCase().trim();

  if (entrySub && entrySub !== 'all') {
    const exactSub = garmentSub === entrySub;
    const legacyShirtBlouse =
      (garmentSub === 'shirt_blouse' && (entrySub === 'shirt' || entrySub === 'blouse')) ||
      (entrySub === 'shirt_blouse' && (garmentSub === 'shirt' || garmentSub === 'blouse'));
    if (!exactSub && !legacyShirtBlouse) {
      return -1;
    }
  }

  let score = entrySub && entrySub !== 'all' ? 100 : 60;
  const blob = getGarmentSearchBlob(garment);
  const entryLabelNorm = `${entry.label || ''} ${entry.fitOrCut || ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const entryId = entry.id || '';

  // Specific piece-type disambiguation rules
  if (entryId === 'ref_shirt_denim' || (entrySub === 'shirt' && /\b(texan|denim)\b/.test(entryLabelNorm))) {
    if (!isDenimGarment(garment)) return -1;
    score += 70;
  } else if (entryId === 'ref_shirt_poplin' || (entrySub === 'shirt' && /popel|lli|rect/.test(entryLabelNorm))) {
    if (isDenimGarment(garment)) return -1;
    score += 45;
  }

  if (entryId === 'ref_jacket_denim' || (entrySub === 'jacket' && /\b(texan|denim)\b/.test(entryLabelNorm))) {
    if (!isDenimGarment(garment)) return -1;
    score += 70;
  } else if (
    entryId === 'ref_jacket_leather' ||
    (entrySub === 'jacket' && /\b(pell|biker|cuir|bomber)\b/.test(entryLabelNorm))
  ) {
    if (isDenimGarment(garment)) return -1;
    score += /\b(pell|cuir|piel|biker|bomber|ante|davant)\b/.test(blob) ? 70 : 35;
  }

  if (entryId === 'ref_tshirt_long' || (entrySub === 't_shirt' && /maniga llarga|coll alt/.test(entryLabelNorm))) {
    const hasShortRx = /\b(maniga curta|manga corta|short sleeve|tirants|sense manigues)\b/;
    const hasLongRx = /\b(maniga llarga|manga larga|long sleeve|coll alt|cuello alto|cigne|turtleneck|termic)\b/;
    if (hasShortRx.test(blob)) return -1;
    if (hasLongRx.test(blob)) score += 70;
    else if (
      (garment.season || []).includes('hivern') &&
      !(garment.season || []).includes('estiu')
    ) {
      score += 35;
    } else {
      score += 5;
    }
  } else if (
    entryId === 'ref_tshirt_short' ||
    (entrySub === 't_shirt' && /maniga curta/.test(entryLabelNorm))
  ) {
    const hasLongRx = /\b(maniga llarga|manga larga|long sleeve|coll alt|cuello alto|cigne|turtleneck|termic)\b/;
    if (hasLongRx.test(blob)) return -1;
    score += /\b(maniga curta|manga corta|short sleeve|tirants|sense manigues)\b/.test(blob)
      ? 70
      : 25;
  }

  if (entryId === 'ref_sweater_chunky' || (entrySub === 'sweater' && /gruixut|chunky/.test(entryLabelNorm))) {
    const isFine = /\b(punt fi|fino|caixmir|cashmere|merino|lleuger|bec|pico)\b/.test(blob);
    const isChunky = /\b(gruixut|gordo|chunky|trenat|ocho|oversize|mohair|alpaca)\b/.test(blob);
    if (isFine) return -1;
    score += isChunky ? 70 : 10;
  } else if (
    entryId === 'ref_sweater_fine' ||
    (entrySub === 'sweater' && /punt fi|caixmir|merino/.test(entryLabelNorm))
  ) {
    const isChunky = /\b(gruixut|gordo|chunky|trenat|ocho|mohair)\b/.test(blob);
    if (isChunky) return -1;
    score += /\b(punt fi|fino|caixmir|cashmere|merino|lleuger|bec|pico)\b/.test(blob) ? 70 : 25;
  }

  if (entryId === 'ref_trousers_relaxed' || (entrySub === 'trousers' && /lli|calor/.test(entryLabelNorm))) {
    const isSummerLinen =
      /\b(lli|lino|cargo|estiu|estiuenc|cot[oó] lleuger)\b/.test(blob) ||
      ((garment.season || []).includes('estiu') && !(garment.season || []).includes('hivern'));
    score += isSummerLinen ? 60 : 5;
  } else if (entryId === 'ref_trousers_tailored') {
    const formLevels = normalizeFormalityLevelsForRef(garment.formality);
    const isFormalOrPinces =
      /\b(pinces|pinzas|sastre|llana|vestir|wide|recte)\b/.test(blob) ||
      formLevels.includes('Smart casual') ||
      formLevels.includes('Formal');
    score += isFormalOrPinces ? 55 : 25;
  }

  if (entryId === 'ref_jeans_alt' || (entrySub === 'jeans' && /alternati|negre|cru/.test(entryLabelNorm))) {
    const tone = getItemColorToneDescriptor(garment);
    const isAltColor =
      tone && (tone.family === 'black' || tone.family === 'white' || tone.family === 'grey' || tone.family === 'cream_beige');
    if (!isAltColor) return -1;
    score += 70;
  } else if (entryId === 'ref_jeans_blue' || (entrySub === 'jeans' && /\bblau/.test(entryLabelNorm))) {
    const tone = getItemColorToneDescriptor(garment);
    if (tone && (tone.family === 'black' || tone.family === 'white' || tone.family === 'grey')) {
      return -1;
    }
    score += 65;
  }

  if (entryId === 'ref_dress_special' || (entrySub === 'dress' && /especial|vespre|esdeveniment/.test(entryLabelNorm))) {
    const formLevels = normalizeFormalityLevelsForRef(garment.formality);
    const isSpecial =
      formLevels.includes('Formal') ||
      Boolean(garment.occasions?.includes('Esdeveniments')) ||
      Boolean(garment.occasions?.includes('Elegant / Formal')) ||
      /\b(festa|fiesta|esdeveniment|seda|setinat|satin|nit|noche|cerimonia|boda)\b/.test(blob);
    score += isSpecial ? 70 : 5;
  } else if (entryId === 'ref_dress_day') {
    const formLevels = normalizeFormalityLevelsForRef(garment.formality);
    const isSpecialOnly =
      formLevels.includes('Formal') &&
      !formLevels.includes('Informal') &&
      !formLevels.includes('Smart casual') &&
      !garment.occasions?.includes('Diari') &&
      !garment.occasions?.includes('Casual social');
    score += isSpecialOnly ? 5 : 45;
  }

  // Generic keyword boosts from matchKeywords
  if (Array.isArray(entry.matchKeywords) && entry.matchKeywords.length > 0) {
    let kwHits = 0;
    for (const kw of entry.matchKeywords) {
      const cleanKw = String(kw || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();
      if (cleanKw && blob.includes(cleanKw)) {
        kwHits += 1;
      }
    }
    score += Math.min(30, kwHits * 10);
  }

  // Slight tie-breaker if garment color matches entry recommendedColors
  if (
    Array.isArray(entry.recommendedColors) &&
    entry.recommendedColors.some((rc) => doesGarmentMatchReferenceColor(garment, rc))
  ) {
    score += 8;
  }

  return score;
}

/**
 * Deterministic 1-to-1 best-fit assignment of owned garments to ReferenceWardrobeEntries.
 * Prevents double-counting garments across sibling subtype entries (e.g., denim shirt vs poplin shirt).
 */
export function assignGarmentsToReferenceEntries(
  garments: Garment[],
  entries: ReferenceWardrobeEntry[]
): {
  garmentsByEntryId: Map<string, Garment[]>;
  unmatchedGarments: Garment[];
} {
  const garmentsByEntryId = new Map<string, Garment[]>();
  entries.forEach((e) => garmentsByEntryId.set(e.id, []));
  const unmatchedGarments: Garment[] = [];

  for (const g of garments) {
    let bestEntry: ReferenceWardrobeEntry | null = null;
    let bestScore = -1;
    for (const entry of entries) {
      const s = scoreGarmentAgainstReferenceEntry(g, entry);
      if (s > bestScore) {
        bestScore = s;
        bestEntry = entry;
      }
    }
    if (bestEntry && bestScore >= 0) {
      const list = garmentsByEntryId.get(bestEntry.id) || [];
      list.push(g);
      garmentsByEntryId.set(bestEntry.id, list);
    } else {
      unmatchedGarments.push(g);
    }
  }

  return { garmentsByEntryId, unmatchedGarments };
}

export function garmentMatchesReferenceEntry(
  garment: Garment,
  entry: ReferenceWardrobeEntry
): boolean {
  return scoreGarmentAgainstReferenceEntry(garment, entry) >= 0;
}

export function getReferenceCategoryLabel(cat: ReferenceCategoryKey): string {
  return REFERENCE_CATEGORY_LABELS[cat] || cat;
}

export function getSubcategoryLabelCa(sub: string): string {
  const all = Object.values(REFERENCE_SUBCATEGORY_SUGGESTIONS).flat();
  const found = all.find((s) => s.value === sub);
  if (found) return found.label;
  if (sub === 'shirt_blouse') return 'Camises i bluses';
  if (sub === 'sportswear_set') return 'Conjunt / peces esportives';
  return sub;
}
