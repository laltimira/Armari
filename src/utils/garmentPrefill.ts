import type { CategoryKey, FormalityLevel, OccasionKey, Season, SubcategoryKey } from '../types/wardrobe.ts';

export interface StyleOption {
  value: string;
  labelEs: string;
  labelCa: string;
}

export const GARMENT_STYLE_OPTIONS: StyleOption[] = [
  { value: 'Minimalista', labelEs: 'Minimalista', labelCa: 'Minimalista' },
  { value: 'Clásico', labelEs: 'Clásico', labelCa: 'Clàssic' },
  { value: 'Sastrería', labelEs: 'Sastrería', labelCa: 'Sastreria' },
  { value: 'Casual', labelEs: 'Casual', labelCa: 'Casual' },
  { value: 'Elegante', labelEs: 'Elegante', labelCa: 'Elegant' },
  { value: 'Romántico', labelEs: 'Romántico', labelCa: 'Romàntic' },
  { value: 'Bohemio', labelEs: 'Bohemio', labelCa: 'Bohemi' },
  { value: 'Urbano', labelEs: 'Moderno / Urbano', labelCa: 'Modern / Urbà' },
  { value: 'Deportivo', labelEs: 'Deportivo', labelCa: 'Esportiu' },
];

export function getAllAvailableStyles(
  preferences?: {
    predominantStyle?: string;
    exploreStyles?: string[];
    customStyles?: string[];
  } | null,
  garments?: Array<{ style?: string | string[] }>
): StyleOption[] {
  const byLower = new Map<string, StyleOption>();
  for (const opt of GARMENT_STYLE_OPTIONS) {
    byLower.set(opt.value.toLowerCase(), opt);
  }

  const registerExtra = (raw?: string | null) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    const low = clean.toLowerCase();
    if (low === 'atemporal' || low === 'preppy' || low === 'all') return;
    const canonicalMatch = GARMENT_STYLE_OPTIONS.find(
      (opt) =>
        opt.value.toLowerCase() === low ||
        opt.labelCa.toLowerCase() === low ||
        opt.labelEs.toLowerCase() === low
    );
    if (canonicalMatch || byLower.has(low)) return;
    byLower.set(low, { value: clean, labelEs: clean, labelCa: clean });
  };

  if (preferences?.predominantStyle) {
    String(preferences.predominantStyle)
      .split(/[,;]+/)
      .forEach((s) => registerExtra(s));
  }
  (preferences?.customStyles || []).forEach((s) => registerExtra(s));
  (preferences?.exploreStyles || []).forEach((s) => registerExtra(s));
  (garments || []).forEach((g) => {
    const list = Array.isArray(g.style) ? g.style : [g.style || ''];
    list.flatMap((s) => String(s || '').split(/[,;]+/)).forEach((s) => registerExtra(s));
  });

  return Array.from(byLower.values());
}

export interface OccasionOption {
  value: OccasionKey;
  label: OccasionKey;
  descriptionCa: string;
}

export const OCCASION_OPTIONS: OccasionOption[] = [
  {
    value: 'Diari',
    label: 'Diari',
    descriptionCa: 'Rutina, compres, passejos i activitats quotidianes.',
  },
  {
    value: 'Casual social',
    label: 'Casual social',
    descriptionCa: 'Cafès, dinars, trobades amb amistats i plans informals.',
  },
  {
    value: 'Elegant / Formal',
    label: 'Elegant / Formal',
    descriptionCa: 'Sopars elegants, actes i situacions que requereixen una vestimenta sofisticada.',
  },
  {
    value: 'Sortir',
    label: 'Sortir',
    descriptionCa: 'Cites, copes, sopars informals i plans nocturns.',
  },
  {
    value: 'Esdeveniments',
    label: 'Esdeveniments',
    descriptionCa: 'Celebracions, aniversaris, batejos, comunions i altres ocasions especials.',
  },
  {
    value: 'Esport / Activitat',
    label: 'Esport / Activitat',
    descriptionCa: 'Gimnàs, caminades i activitats esportives.',
  },
  {
    value: 'Viatge / Relax',
    label: 'Viatge / Relax',
    descriptionCa: 'Escapades, vacances i caps de setmana.',
  },
];

export interface FormalityOption {
  value: FormalityLevel;
  level: 1 | 2 | 3 | 4;
  label: FormalityLevel;
  descriptionCa: string;
}

export const FORMALITY_OPTIONS: FormalityOption[] = [
  {
    value: 'Esportiu',
    level: 1,
    label: 'Esportiu',
    descriptionCa: 'Peces tècniques, xandall, dessuadores o calçat d’esport.',
  },
  {
    value: 'Informal',
    level: 2,
    label: 'Informal',
    descriptionCa: 'Texans, samarretes, punt relaxat i peces quotidianes.',
  },
  {
    value: 'Smart casual',
    level: 3,
    label: 'Smart casual',
    descriptionCa: 'Blazers, camises, mocassins o peces polides però còmodes.',
  },
  {
    value: 'Formal',
    level: 4,
    label: 'Formal',
    descriptionCa: 'Sastreria de vestir, vestits sofisticats, talons o complements de cerimònia.',
  },
];

export function normalizeStylesList(style?: string | string[] | null): string[] {
  if (!style) return [];
  const rawList = (Array.isArray(style) ? style : [style])
    .flatMap((entry) => String(entry || '').split(/[,;]+/))
    .map((s) => s.trim())
    .filter(Boolean);

  const mapped: string[] = [];
  for (const raw of rawList) {
    const low = raw.toLowerCase().trim();
    if (!low || low === 'atemporal' || low === 'preppy') continue;
    const match = GARMENT_STYLE_OPTIONS.find(
      (opt) =>
        opt.value.toLowerCase() === low ||
        opt.labelEs.toLowerCase() === low ||
        opt.labelCa.toLowerCase() === low ||
        low.includes(opt.value.toLowerCase()) ||
        low.includes(opt.labelCa.toLowerCase()) ||
        (opt.value === 'Casual' && low.includes('casual')) ||
        (opt.value === 'Urbano' && (low.includes('modern') || low.includes('urb'))) ||
        (opt.value === 'Deportivo' && (low.includes('esport') || low.includes('deport'))) ||
        (opt.value === 'Clásico' && low.includes('clàssic')) ||
        (opt.value === 'Sastrería' && low.includes('sastrer')) ||
        (opt.value === 'Elegante' && low.includes('elegant')) ||
        (opt.value === 'Romántico' && low.includes('romàntic')) ||
        (opt.value === 'Bohemio' && low.includes('bohem'))
    );
    const canonical = match
      ? match.value
      : raw.replace(/\batemporal\b|\bpreppy\b/gi, '').trim();
    if (canonical && !mapped.some((m) => m.toLowerCase() === canonical.toLowerCase())) {
      mapped.push(canonical);
    }
  }
  return mapped;
}

export function normalizeOccasionsList(occasions?: unknown): OccasionKey[] {
  if (!Array.isArray(occasions)) return [];
  const result: OccasionKey[] = [];
  for (const raw of occasions) {
    const low = String(raw || '').toLowerCase().trim();
    if (!low) continue;
    const match = OCCASION_OPTIONS.find(
      (opt) =>
        opt.value.toLowerCase() === low ||
        (opt.value === 'Diari' && /\b(diari|diario|daily)\b/.test(low)) ||
        (opt.value === 'Casual social' && /casual\s*social|trobades|caf[eè]/.test(low)) ||
        (opt.value === 'Elegant / Formal' && /elegant.*formal|sopar.*elegant|formal/.test(low)) ||
        (opt.value === 'Sortir' && /\b(sortir|salir|nit|nocturn|copes|cites)\b/.test(low)) ||
        (opt.value === 'Esdeveniments' && /esdeveniment|evento|celebraci|boda|bateig/.test(low)) ||
        (opt.value === 'Esport / Activitat' && /esport|deport|gimn[aà]s|activitat/.test(low)) ||
        (opt.value === 'Viatge / Relax' && /viatge|viaje|relax|escapada|cap de setmana/.test(low))
    );
    if (match && !result.includes(match.value)) {
      result.push(match.value);
    }
  }
  return result;
}

const FORMALITY_ORDER: FormalityLevel[] = ['Esportiu', 'Informal', 'Smart casual', 'Formal'];

function mapSingleFormalityToken(rawToken: unknown): FormalityLevel | undefined {
  if (typeof rawToken !== 'string') return undefined;
  const low = rawToken.toLowerCase().trim();
  if (!low) return undefined;
  const exact = FORMALITY_OPTIONS.find((opt) => opt.value.toLowerCase() === low);
  if (exact) return exact.value;
  if (/esport|deport|sport/.test(low)) return 'Esportiu';
  if (/smart/.test(low)) return 'Smart casual';
  if (/formal/.test(low) && !/informal/.test(low)) return 'Formal';
  if (/informal|casual/.test(low)) return 'Informal';
  return undefined;
}

export function normalizeFormalityLevels(raw?: unknown): FormalityLevel[] {
  if (!raw) return [];
  const rawTokens = Array.isArray(raw)
    ? raw.flatMap((entry) => (typeof entry === 'string' ? entry.split(/[,;]+/) : []))
    : typeof raw === 'string'
      ? raw.split(/[,;]+/)
      : [];

  const seen = new Set<FormalityLevel>();
  for (const token of rawTokens) {
    const mapped = mapSingleFormalityToken(token);
    if (mapped) seen.add(mapped);
  }
  return FORMALITY_ORDER.filter((level) => seen.has(level));
}

export function normalizeFormalityLevel(raw?: unknown): FormalityLevel | undefined {
  const levels = normalizeFormalityLevels(raw);
  return levels[0];
}

export function formatFormalityLabel(raw?: unknown): string {
  return normalizeFormalityLevels(raw).join(', ');
}

const ALL_REAL_SEASONS: Season[] = ['primavera', 'estiu', 'tardor', 'hivern'];

export function mapSeasonsFromAi(seasons?: string[]): Season[] {
  if (!Array.isArray(seasons) || seasons.length === 0) return [...ALL_REAL_SEASONS];
  const result = new Set<Season>();
  for (const raw of seasons) {
    const s = String(raw).toLowerCase();
    if (s.includes('primavera') || s.includes('spring')) result.add('primavera');
    if (s.includes('estiu') || s.includes('verano') || s.includes('summer')) result.add('estiu');
    if (s.includes('tardor') || s.includes('otoño') || s.includes('autumn') || s.includes('fall')) {
      result.add('tardor');
    }
    if (s.includes('hivern') || s.includes('invierno') || s.includes('winter')) result.add('hivern');
    if (s.includes('atemporal') || s.includes('todo') || s.includes('all') || s.includes('tot')) {
      ALL_REAL_SEASONS.forEach((realSeason) => result.add(realSeason));
    }
  }
  return result.size > 0 ? Array.from(result) : [...ALL_REAL_SEASONS];
}

export interface PieceTypeDefault {
  styles: string[];
  season: Season[];
}

const PIECE_TYPE_DEFAULTS: Record<SubcategoryKey, PieceTypeDefault> = {
  // Tops
  t_shirt: { styles: ['Minimalista', 'Casual'], season: ALL_REAL_SEASONS },
  shirt: { styles: ['Clásico', 'Minimalista'], season: ALL_REAL_SEASONS },
  blouse: { styles: ['Elegante', 'Romántico'], season: ['primavera', 'estiu', 'tardor'] },
  shirt_blouse: { styles: ['Clásico', 'Elegante'], season: ALL_REAL_SEASONS },
  top: { styles: ['Minimalista', 'Casual'], season: ['primavera', 'estiu'] },
  sweater: { styles: ['Minimalista', 'Clásico'], season: ['tardor', 'hivern'] },
  cardigan: { styles: ['Clásico', 'Minimalista'], season: ['primavera', 'tardor', 'hivern'] },
  vest: { styles: ['Sastrería', 'Minimalista'], season: ['primavera', 'tardor'] },
  sweatshirt: { styles: ['Casual', 'Deportivo'], season: ['tardor', 'hivern', 'primavera'] },
  // Bottoms
  trousers: { styles: ['Sastrería', 'Minimalista'], season: ALL_REAL_SEASONS },
  jeans: { styles: ['Casual', 'Clásico'], season: ALL_REAL_SEASONS },
  skirt: { styles: ['Elegante', 'Clásico'], season: ['primavera', 'estiu', 'tardor'] },
  shorts: { styles: ['Casual', 'Minimalista'], season: ['primavera', 'estiu'] },
  // One piece
  dress: { styles: ['Elegante', 'Minimalista'], season: ['primavera', 'estiu'] },
  jumpsuit: { styles: ['Minimalista', 'Elegante'], season: ['primavera', 'estiu', 'tardor'] },
  two_piece: { styles: ['Minimalista', 'Sastrería'], season: ALL_REAL_SEASONS },
  // Outerwear
  coat: { styles: ['Clásico', 'Minimalista'], season: ['tardor', 'hivern'] },
  trench: { styles: ['Clásico', 'Minimalista'], season: ['primavera', 'tardor'] },
  blazer: { styles: ['Sastrería', 'Clásico'], season: ALL_REAL_SEASONS },
  jacket: { styles: ['Urbano', 'Casual'], season: ['primavera', 'tardor'] },
  overshirt: { styles: ['Casual', 'Urbano'], season: ['primavera', 'tardor'] },
  // Footwear
  sneakers: { styles: ['Casual', 'Deportivo'], season: ALL_REAL_SEASONS },
  loafers: { styles: ['Clásico', 'Sastrería'], season: ['primavera', 'tardor'] },
  ballerinas: { styles: ['Clásico', 'Romántico'], season: ['primavera', 'estiu', 'tardor'] },
  flats: { styles: ['Clásico', 'Minimalista'], season: ['primavera', 'estiu', 'tardor'] },
  heels: { styles: ['Elegante', 'Clásico'], season: ALL_REAL_SEASONS },
  ankle_boots: { styles: ['Clásico', 'Urbano'], season: ['tardor', 'hivern'] },
  boots: { styles: ['Clásico', 'Minimalista'], season: ['tardor', 'hivern'] },
  sandals: { styles: ['Minimalista', 'Casual'], season: ['primavera', 'estiu'] },
  // Bags
  handbag: { styles: ['Clásico', 'Minimalista'], season: ALL_REAL_SEASONS },
  crossbody: { styles: ['Minimalista', 'Casual'], season: ALL_REAL_SEASONS },
  tote_bag: { styles: ['Minimalista', 'Casual'], season: ALL_REAL_SEASONS },
  mini_bag: { styles: ['Elegante', 'Minimalista'], season: ALL_REAL_SEASONS },
  backpack: { styles: ['Casual', 'Urbano'], season: ALL_REAL_SEASONS },
  raffia_bag: { styles: ['Bohemio', 'Casual'], season: ['primavera', 'estiu'] },
  // Accessories
  belt: { styles: ['Clásico', 'Minimalista'], season: ALL_REAL_SEASONS },
  scarf: { styles: ['Clásico', 'Elegante'], season: ['primavera', 'estiu', 'tardor'] },
  winter_scarf: { styles: ['Clásico', 'Minimalista'], season: ['tardor', 'hivern'] },
  jewellery: { styles: ['Minimalista', 'Elegante'], season: ALL_REAL_SEASONS },
  sunglasses: { styles: ['Minimalista', 'Clásico'], season: ['primavera', 'estiu'] },
  hat: { styles: ['Casual', 'Bohemio'], season: ['primavera', 'estiu'] },
  socks: { styles: ['Casual', 'Minimalista'], season: ALL_REAL_SEASONS },
  tights: { styles: ['Clásico', 'Minimalista'], season: ['tardor', 'hivern'] },
};

const CATEGORY_FALLBACK_DEFAULTS: Record<CategoryKey, PieceTypeDefault> = {
  tops: { styles: ['Minimalista', 'Casual'], season: ALL_REAL_SEASONS },
  bottoms: { styles: ['Minimalista', 'Casual'], season: ALL_REAL_SEASONS },
  one_piece: { styles: ['Elegante', 'Minimalista'], season: ['primavera', 'estiu'] },
  outerwear: { styles: ['Clásico', 'Minimalista'], season: ['tardor', 'hivern'] },
  footwear: { styles: ['Clásico', 'Minimalista'], season: ALL_REAL_SEASONS },
  bags: { styles: ['Minimalista', 'Clásico'], season: ALL_REAL_SEASONS },
  accessories: { styles: ['Minimalista', 'Clásico'], season: ALL_REAL_SEASONS },
};

export function inferDefaultsFromPieceType(
  category: CategoryKey,
  subcategory?: SubcategoryKey
): PieceTypeDefault {
  if (subcategory && PIECE_TYPE_DEFAULTS[subcategory]) {
    return PIECE_TYPE_DEFAULTS[subcategory];
  }
  return CATEGORY_FALLBACK_DEFAULTS[category] || { styles: ['Minimalista'], season: [...ALL_REAL_SEASONS] };
}

export interface InferredGarmentFields {
  category?: CategoryKey;
  subcategory?: SubcategoryKey;
  primaryColor?: string;
  material?: string;
  pattern?: string;
  styles?: string[];
  season?: Season[];
}

const SUBCATEGORY_KEYWORDS: Array<{
  patterns: RegExp[];
  category: CategoryKey;
  subcategory: SubcategoryKey;
}> = [
  // Outerwear first (avoid "sobrecamisa" matching "camisa")
  { patterns: [/\bsobrecamisa\b/i, /\bovershirt\b/i], category: 'outerwear', subcategory: 'overshirt' },
  { patterns: [/\bgabardina\b/i, /\bgavardina\b/i, /\btrench\b/i], category: 'outerwear', subcategory: 'trench' },
  { patterns: [/\bblazer\b/i, /\bamericana\b/i], category: 'outerwear', subcategory: 'blazer' },
  { patterns: [/\babric\b/i, /\babrigo\b/i, /\bparka\b/i, /\bplumífer/i, /\bcoat\b/i], category: 'outerwear', subcategory: 'coat' },
  { patterns: [/\bjaqueta\b/i, /\bchaqueta\b/i, /\bcaçadora\b/i, /\bcazadora\b/i, /\bbiker\b/i, /\bjacket\b/i], category: 'outerwear', subcategory: 'jacket' },
  // Tops
  { patterns: [/\bsamarreta\b/i, /\bcamiseta\b/i, /\bt-?shirt\b/i], category: 'tops', subcategory: 't_shirt' },
  { patterns: [/\bblusa\b/i, /\bblouse\b/i], category: 'tops', subcategory: 'blouse' },
  { patterns: [/\bcamisa\b/i, /\bshirt\b/i], category: 'tops', subcategory: 'shirt' },
  { patterns: [/\bcàrdigan\b/i, /\bcardigan\b/i, /\brebeca\b/i], category: 'tops', subcategory: 'cardigan' },
  { patterns: [/\bjersei\b/i, /\bjersey\b/i, /\bsu[ée]ter\b/i, /\bpullover\b/i, /\bsweater\b/i, /\bjumper\b/i], category: 'tops', subcategory: 'sweater' },
  { patterns: [/\barmilla\b/i, /\bchaleco\b/i, /\bwaistcoat\b/i, /\bvest\b/i], category: 'tops', subcategory: 'vest' },
  { patterns: [/\bdessuadora\b/i, /\bsudadera\b/i, /\bhoodie\b/i, /\bsweatshirt\b/i], category: 'tops', subcategory: 'sweatshirt' },
  { patterns: [/\btop\b/i, /\bcos\b/i], category: 'tops', subcategory: 'top' },
  // Bottoms
  { patterns: [/\btexans\b/i, /\bvaqueros?\b/i, /\bjeans\b/i, /\bdenim\b/i], category: 'bottoms', subcategory: 'jeans' },
  { patterns: [/\bshorts?\b/i, /\bpantal[oó]n?s? c[uo]rts?\b/i, /\bbermudas?\b/i], category: 'bottoms', subcategory: 'shorts' },
  { patterns: [/\bpantal[oó]n?s?\b/i, /\btrousers?\b/i], category: 'bottoms', subcategory: 'trousers' },
  { patterns: [/\bfaldilla\b/i, /\bfalda\b/i, /\bskirt\b/i], category: 'bottoms', subcategory: 'skirt' },
  // One piece
  { patterns: [/\bvestit\b/i, /\bvestido\b/i, /\bdress\b/i], category: 'one_piece', subcategory: 'dress' },
  { patterns: [/\bmono\b/i, /\bgranota\b/i, /\bjumpsuit\b/i], category: 'one_piece', subcategory: 'jumpsuit' },
  { patterns: [/\bconjunt\b/i, /\bconjunto\b/i], category: 'one_piece', subcategory: 'two_piece' },
  // Footwear
  { patterns: [/\bsabatilles\b/i, /\bzapatillas\b/i, /\bsneakers\b/i, /\btenis\b/i], category: 'footwear', subcategory: 'sneakers' },
  { patterns: [/\bmocassins?\b/i, /\bmocas[íi]n(?:es)?\b/i, /\bloafers?\b/i], category: 'footwear', subcategory: 'loafers' },
  { patterns: [/\bballarines\b/i, /\bbailarinas\b/i, /\bmerceditas\b/i, /\bballerinas?\b/i], category: 'footwear', subcategory: 'ballerinas' },
  { patterns: [/\bbotins\b/i, /\bbotines\b/i, /\bankle boots?\b/i], category: 'footwear', subcategory: 'ankle_boots' },
  { patterns: [/\bbotes\b/i, /\bbotas\b/i, /\bboots?\b/i], category: 'footwear', subcategory: 'boots' },
  { patterns: [/\bsand[àa]lies\b/i, /\bsandalias\b/i, /\bsandals?\b/i], category: 'footwear', subcategory: 'sandals' },
  { patterns: [/\btal[oó]n?s?\b/i, /\bsalones\b/i, /\bstiletto/i, /\bheels?\b/i], category: 'footwear', subcategory: 'heels' },
  { patterns: [/\bsabates planes\b/i, /\bzapatos planos\b/i], category: 'footwear', subcategory: 'flats' },
  // Bags
  { patterns: [/\btote\b/i, /\bshopper\b/i, /\bcapaç\b/i, /\bcapazo\b/i], category: 'bags', subcategory: 'tote_bag' },
  { patterns: [/\bbandolera\b/i, /\bcrossbody\b/i], category: 'bags', subcategory: 'crossbody' },
  { patterns: [/\br[àa]fia\b/i, /\bmimbre\b/i, /\braffia\b/i], category: 'bags', subcategory: 'raffia_bag' },
  { patterns: [/\bmotxilla\b/i, /\bmochila\b/i, /\bbackpack\b/i], category: 'bags', subcategory: 'backpack' },
  { patterns: [/\bmini\b.*\b(bossa|bolso|bag)\b/i, /\bclutch\b/i, /\bsobre\b/i], category: 'bags', subcategory: 'mini_bag' },
  { patterns: [/\bbossa\b/i, /\bbolso\b/i, /\bhandbag\b/i], category: 'bags', subcategory: 'handbag' },
  // Accessories
  { patterns: [/\bcintur[oó]n?\b/i, /\bbelt\b/i], category: 'accessories', subcategory: 'belt' },
  { patterns: [/\bbufanda\b/i], category: 'accessories', subcategory: 'winter_scarf' },
  { patterns: [/\bmocador\b/i, /\bpañuelo\b/i, /\bfoulard\b/i, /\bscarf\b/i], category: 'accessories', subcategory: 'scarf' },
  { patterns: [/\bulleres\b/i, /\bgafas\b/i, /\bsunglasses\b/i], category: 'accessories', subcategory: 'sunglasses' },
  { patterns: [/\bbarret\b/i, /\bsombrero\b/i, /\bgorra\b/i, /\bhat\b/i], category: 'accessories', subcategory: 'hat' },
  { patterns: [/\bjoia\b/i, /\bjoya\b/i, /\bcollaret\b/i, /\bcollar\b/i, /\barr?acades\b/i, /\bpendientes\b/i, /\banell\b/i, /\banillo\b/i], category: 'accessories', subcategory: 'jewellery' },
  { patterns: [/\bmitges\b/i, /\bmedias\b/i, /\bpant[iy]e?s?\b/i, /\bleotardos?\b/i, /\btights\b/i], category: 'accessories', subcategory: 'tights' },
  { patterns: [/\bmitj[oó]n?s?\b/i, /\bcalcet[íi]n(?:es)?\b/i, /\bsocks?\b/i], category: 'accessories', subcategory: 'socks' },
];

const COLOR_KEYWORDS: Array<{ regex: RegExp; color: string }> = [
  { regex: /\bblanc trencat\b|\bblanco roto\b|\boff-?white\b|\bmarfil\b|\bivori\b|\bivory\b/i, color: 'Blanc trencat' },
  { regex: /\bblanc\b|\bblanco\b|\bblanca\b|\bwhite\b/i, color: 'Blanc' },
  { regex: /\bnegre\b|\bnegro\b|\bnegra\b|\bblack\b/i, color: 'Negre' },
  { regex: /\bbeix\b|\bbeige\b/i, color: 'Beix' },
  { regex: /\bsorra\b|\barena\b|\bsand\b/i, color: 'Sorra' },
  { regex: /\bcamell?\b|\btorrat\b|\btostado\b/i, color: 'Camel' },
  { regex: /\bgris pedra\b|\bgris piedra\b|\bgris clar\b|\bgris claro\b/i, color: 'Gris clar' },
  { regex: /\bgris marengo\b|\bantracita\b|\bcharcoal\b|\bgris fosc\b|\bgris oscuro\b/i, color: 'Gris marengo' },
  { regex: /\bgris\b|\bgr[ae]y\b/i, color: 'Gris' },
  { regex: /\bblau mar[íi]\b|\bazul marino\b|\bnavy\b/i, color: 'Blau marí' },
  { regex: /\bblau cel\b|\bazul cielo\b|\bceleste\b/i, color: 'Blau cel' },
  { regex: /\bblau\b|\bazul\b|\bblue\b/i, color: 'Blau' },
  { regex: /\bverd oliva\b|\bverde oliva\b|\boliva\b|\bolive\b/i, color: 'Verd oliva' },
  { regex: /\bcaqui\b|\bkaki\b|\bkhaki\b/i, color: 'Caqui' },
  { regex: /\bverd\b|\bverde\b|\bgreen\b/i, color: 'Verd' },
  { regex: /\bbordeus\b|\bburdeos\b|\bgranate\b|\bburgundy\b/i, color: 'Bordeus' },
  { regex: /\bvermell\b|\brojo\b|\broja\b|\bred\b/i, color: 'Vermell' },
  { regex: /\bxocolata\b|\bchocolate\b|\bespresso\b|\bcacao\b|\bmarr[oó]n?\s*(fosc|oscuro)\b/i, color: 'Marró xocolata' },
  { regex: /\bcognac\b|\bconyac\b|\bcuir\b|\bcuero\b|\btabac\b|\btabaco\b|\bcaramel\b|\bcaramelo\b/i, color: 'Cognac' },
  { regex: /\bcastany\b|\bcasta[ñn]o\b|\bavellana\b|\bmoca\b|\bmocha\b/i, color: 'Castany' },
  { regex: /\bcaoba\b|\bmahogany\b/i, color: 'Caoba' },
  { regex: /\bmarr[oó]n?\s*(clar|claro)\b|\bcaf[eè] amb llet\b|\blatte\b|\bcanyella\b|\bcanela\b/i, color: 'Marró clar' },
  { regex: /\btaupe\b|\btopo\b|\btalp\b|\bvis[oó]n?\b/i, color: 'Talp' },
  { regex: /\bmarr[oó]n?\b|\bbrown\b/i, color: 'Marró' },
  { regex: /\bcrema\b|\bcrudo\b|\bcru\b|\becru\b|\bcream\b/i, color: 'Crema' },
  { regex: /\brosa\s*(suau|suave|pal|palo|clar|claro)\b|\bblush\b/i, color: 'Rosa suau' },
  { regex: /\brosa\b|\bpink\b/i, color: 'Rosa' },
  { regex: /\bterracota\b|\bteula\b/i, color: 'Terracota' },
  { regex: /\bdaurat\b|\bdorado\b|\bgold\b/i, color: 'Daurat' },
  { regex: /\bplatejat\b|\bplateado\b|\bsilver\b/i, color: 'Platejat' },
];

const MATERIAL_KEYWORDS: Array<{ regex: RegExp; material: string; season?: Season[] }> = [
  { regex: /\bcaixmir\b|\bcachemir\b|\bcashmere\b/i, material: 'Caixmir', season: ['tardor', 'hivern'] },
  { regex: /\balpaca\b/i, material: 'Alpaca', season: ['tardor', 'hivern'] },
  { regex: /\bllana\b|\blana\b|\bmerino\b|\bwool\b/i, material: 'Llana', season: ['tardor', 'hivern'] },
  { regex: /\blli\b|\blino\b|\blinen\b/i, material: 'Lli', season: ['primavera', 'estiu'] },
  { regex: /\bpopel[íi]n?\b|\bpoplin\b/i, material: 'Cotó popelín' },
  { regex: /\bcot[oó]n?\b|\balgod[oó]n\b|\bcotton\b/i, material: 'Cotó' },
  { regex: /\bseda\b|\bsilk\b/i, material: 'Seda' },
  { regex: /\bset[íi]\b|\bsat[ée]n\b|\bsatin/i, material: 'Setí' },
  { regex: /\bpell\b|\bpiel\b|\bcuero\b|\bleather\b/i, material: 'Pell' },
  { regex: /\bant\b|\bante\b|\bserraje\b|\bsuede\b/i, material: 'Ant' },
  { regex: /\btweed\b/i, material: 'Tweed', season: ['tardor', 'hivern'] },
  { regex: /\bvellut\b|\bterciopelo\b|\bvelvet\b/i, material: 'Vellut', season: ['tardor', 'hivern'] },
  { regex: /\bpunt\b|\bpunto\b|\bknit\b/i, material: 'Punt' },
  { regex: /\bdenim\b|\btexà\b|\bvaquero\b/i, material: 'Denim' },
  { regex: /\bviscosa\b|\blyocell\b|\btencel\b|\bviscose\b/i, material: 'Lyocell / Viscosa' },
  { regex: /\br[àa]fia\b|\braffia\b/i, material: 'Ràfia', season: ['primavera', 'estiu'] },
];

const PATTERN_KEYWORDS: Array<{ regex: RegExp; pattern: string }> = [
  { regex: /\bratlles\b|\brayas\b|\bmarinera\b/i, pattern: 'Ratlles' },
  { regex: /\bquadres\b|\bcuadros\b|\bvichy\b|\btart[áa]n\b/i, pattern: 'Quadres' },
  { regex: /\bllunars\b|\blunares\b|\btopos\b/i, pattern: 'Llunars' },
  { regex: /\bflors\b|\bflores\b|\bfloral\b/i, pattern: 'Floral' },
  { regex: /\banimal\b|\bleopard\b/i, pattern: 'Animal print' },
  { regex: /\bllis\b|\bliso\b|\blisa\b/i, pattern: 'Llis' },
];

export function inferGarmentFromName(nameInput: string): InferredGarmentFields {
  const name = nameInput.trim();
  if (!name) return {};

  const out: InferredGarmentFields = {};
  const styleSet = new Set<string>();

  for (const entry of SUBCATEGORY_KEYWORDS) {
    if (entry.patterns.some((p) => p.test(name))) {
      out.category = entry.category;
      out.subcategory = entry.subcategory;
      const typeDefaults = inferDefaultsFromPieceType(entry.category, entry.subcategory);
      typeDefaults.styles.forEach((st) => styleSet.add(st));
      out.season = typeDefaults.season;
      break;
    }
  }

  for (const c of COLOR_KEYWORDS) {
    if (c.regex.test(name)) {
      out.primaryColor = c.color;
      break;
    }
  }

  for (const m of MATERIAL_KEYWORDS) {
    if (m.regex.test(name)) {
      out.material = m.material;
      if (m.season) out.season = m.season;
      break;
    }
  }

  for (const p of PATTERN_KEYWORDS) {
    if (p.regex.test(name)) {
      out.pattern = p.pattern;
      break;
    }
  }

  if (/\bminimal\b/i.test(name)) styleSet.add('Minimalista');
  if (/\bb[àa]sic/i.test(name)) styleSet.add('Minimalista');
  if (/\bcl[àa]ss?ic/i.test(name)) styleSet.add('Clásico');
  if (/\belegant/i.test(name) || /\bfesta\b/i.test(name) || /\bfiesta\b/i.test(name)) {
    styleSet.add('Elegante');
  }
  if (/\bsastre/i.test(name) || /\bpin[çz]a/i.test(name)) styleSet.add('Sastrería');
  if (/\bcasual\b/i.test(name)) styleSet.add('Casual');
  if (/\bbohemi/i.test(name) || /\bboho\b/i.test(name)) styleSet.add('Bohemio');
  if (/\brom[àa]ntic/i.test(name)) styleSet.add('Romántico');
  if (/\besport/i.test(name) || /\bdeport/i.test(name)) styleSet.add('Deportivo');
  if (/\burb[àa]n?/i.test(name) || /\bmodern/i.test(name)) styleSet.add('Urbano');

  if (styleSet.size > 0) {
    out.styles = Array.from(styleSet);
  }

  return out;
}

/**
 * Combined auto-detection that considers garment type (category + subcategory),
 * descriptive name, and material together.
 */
export function inferGarmentFields(params: {
  name?: string;
  category: CategoryKey;
  subcategory?: SubcategoryKey;
  material?: string;
}): { styles: string[]; season: Season[]; materialSeason?: Season[] } {
  const typeDefaults = inferDefaultsFromPieceType(params.category, params.subcategory);
  const fromName = inferGarmentFromName(params.name || '');

  const styleSet = new Set<string>(typeDefaults.styles);
  (fromName.styles || []).forEach((s) => styleSet.add(s));

  let materialSeason: Season[] | undefined;
  const matText = (params.material || '').trim();
  if (matText) {
    for (const m of MATERIAL_KEYWORDS) {
      if (m.regex.test(matText) && m.season) {
        materialSeason = m.season;
        break;
      }
    }
  }

  const season = materialSeason || fromName.season || typeDefaults.season;
  return {
    styles: Array.from(styleSet),
    season,
    materialSeason,
  };
}
