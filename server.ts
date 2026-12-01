import express from 'express';
import type { Request, Response } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import dns from 'dns/promises';
import net from 'net';
import {
  CANONICAL_OCCASIONS,
  DEFAULT_QUALITY_THRESHOLD,
  RECOMMENDATION_SCORE_WEIGHTS,
  STYLE_OCCASION_MATRIX,
  areFormalitiesCoherent,
  areTightsCompatibleWithOutfit,
  buildCoherentOutfits,
  buildLearnedFeedbackProfile,
  canCombineWithOutfit,
  doesItemMatchSelectedColors,
  expandSelectedSeasons,
  findCompatibleTights,
  generateOutfitStylingNotes,
  getOccasionStyleWeight,
  getOutfitColorMatchStats,
  getOutfitExactSignature,
  getOutfitPaletteSummary,
  hasAtemporalSeason,
  hasNavyBlackConflict,
  hasSameColorToneMismatch,
  hasSeasonalWeatherClash,
  hasTightsInOutfit,
  interleaveByColorFamily,
  isDenimGarment,
  isDressGarment,
  isGarmentForbiddenForOccasion,
  isGarmentSeasonEligible,
  isLightBaseTopForLayering,
  isOutfitInDislikedList,
  isOvershirtLayerGarment,
  isPatternedGarment,
  isPetoOrPichiGarment,
  isSkirtOrShortsGarment,
  isTightsGarment,
  isWinterFirstLayerGarment,
  isWinterOutfitMode,
  isWinterSecondLayerGarment,
  isWinterThirdLayerGarment,
  needsTightsForOutfit,
  normalizeCanonicalOccasion,
  normalizeCanonicalOccasions,
  normalizeCanonicalStyles,
  rankAndSelectCoherentOutfits,
  sanitizeOutfitAccessoryTights,
  scoreOutfitCoherence,
  scoreOutfitRecommendation,
  validateAnchorGarmentsCompatibility,
  validateContextualLayering,
  validateOutfitMandatoryRules,
} from './src/utils/outfitRules.ts';
import {
  canonicalizeColorKey,
  normalizePrefText,
  syncManualStylePreferencesIntoProfile,
} from './src/utils/personalPreferences.ts';
import {
  computeWardrobeCoverageDiagnostics,
  getGarmentRotationPriority0to100,
  selectStratifiedCandidatePool,
} from './src/utils/wardrobeRotation.ts';
import type {
  GarmentRotationStats,
  OutfitCreativityLevel,
  PersonalPreferencesProfile,
} from './src/types/wardrobe.ts';
import { inferGarmentFromName } from './src/utils/garmentPrefill.ts';
import { analyzeWardrobeDeterministically } from './src/utils/wardrobeAnalysis.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || '',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

function isGeminiQuotaOrTransientError(err: any): boolean {
  const status = err?.status || err?.code;
  const msg = String(err?.message || '');
  return (
    status === 429 ||
    status === 503 ||
    status === 504 ||
    status === 404 ||
    /RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(msg)
  );
}

async function callGeminiWithFallback(params: {
  contents: any;
  config?: any;
  timeoutMs?: number;
  totalTimeoutMs?: number;
  gemini4ThinkingLevel?: ThinkingLevel;
}) {
  const { timeoutMs = 16000, totalTimeoutMs = 24000, gemini4ThinkingLevel, ...rest } = params;
  const models = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  const startedAt = Date.now();
  let lastError: any = null;

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const elapsed = Date.now() - startedAt;
    const remainingBudget = totalTimeoutMs - elapsed;
    if (remainingBudget <= 1500) break;

    const perAttemptTimeout = Math.min(timeoutMs, remainingBudget);
    const effectiveConfig =
      gemini4ThinkingLevel && model.startsWith('gemini-4-')
        ? {
            ...(rest.config || {}),
            thinkingConfig: { thinkingLevel: gemini4ThinkingLevel },
          }
        : rest.config;

    try {
      const response = await Promise.race([
        ai.models.generateContent({
          ...rest,
          ...(effectiveConfig ? { config: effectiveConfig } : {}),
          model,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(Object.assign(new Error('Gemini request timeout'), { status: 504 })),
            perAttemptTimeout
          )
        ),
      ]);
      return response;
    } catch (err: any) {
      lastError = err;
      if (isGeminiQuotaOrTransientError(err)) {
        if (i < models.length - 1 && Date.now() - startedAt < totalTimeoutMs - 2000) {
          await new Promise((r) => setTimeout(r, 300));
          continue;
        }
        throw err;
      }
      throw err;
    }
  }
  throw lastError || Object.assign(new Error('Gemini request timeout'), { status: 504 });
}

async function resolveImageToBase64(
  input: string,
  providedMime: string = 'image/jpeg'
): Promise<{ data: string; mimeType: string }> {
  if (input.startsWith('http://') || input.startsWith('https://')) {
    const res = await fetch(input);
    if (!res.ok) {
      throw new Error(`Failed to fetch image from URL: ${res.statusText}`);
    }
    const buffer = await res.arrayBuffer();
    const data = Buffer.from(buffer).toString('base64');
    const mimeType = res.headers.get('content-type') || providedMime || 'image/jpeg';
    return { data, mimeType };
  }

  const match = input.match(/^data:([^;]+);base64,(.+)$/);
  if (match) {
    return {
      mimeType: match[1] || providedMime,
      data: match[2],
    };
  }

  return {
    mimeType: providedMime,
    data: input.trim(),
  };
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) {
      return true;
    }
  }
  return false;
}

async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Només es permeten URLs http o https.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (hostname === 'localhost' || hostname.endsWith('.local')) {
    throw new Error('Host no permès.');
  }
  if (net.isIP(hostname) && isPrivateIp(hostname)) {
    throw new Error('Adreça IP privada no permesa.');
  }
  try {
    const resolved = await dns.lookup(hostname, { all: true });
    for (const addr of resolved) {
      if (isPrivateIp(addr.address)) {
        throw new Error('Adreça de xarxa interna no permesa.');
      }
    }
  } catch (e: any) {
    if (e.message?.includes('no permes')) throw e;
  }
  return parsed;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function extractMetaTag(html: string, key: string): string | undefined {
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${key}["'][^>]+content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name|itemprop)=["']${key}["']`, 'i'),
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1]) return decodeHtmlEntities(m[1]);
  }
  return undefined;
}

function extractItempropText(html: string, prop: string): string | undefined {
  const re = new RegExp(
    `<[^>]+itemprop=["']${prop}["'][^>]*(?:content=["']([^"']+)["']|>([^<]+)<)`,
    'i'
  );
  const m = html.match(re);
  const val = m?.[1] || m?.[2];
  return val ? decodeHtmlEntities(val) : undefined;
}

function parseNumericPrice(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[^\d.,]/g, '').trim();
  if (!cleaned) return null;
  // Handle European comma decimal e.g. "49,95" or "1.299,00"
  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (cleaned.includes(',')) {
    const parts = cleaned.split(',');
    if (parts[parts.length - 1].length <= 2) {
      normalized = cleaned.replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  }
  const num = Number(normalized);
  return Number.isFinite(num) && num > 0 ? num : null;
}

const KNOWN_STORE_BRANDS: Array<{ match: RegExp; brand: string }> = [
  { match: /(?:^|\.)zara\.com$/i, brand: 'Zara' },
  { match: /(?:^|\.)mango\.com$/i, brand: 'Mango' },
  { match: /(?:^|\.)massimodutti\.com$/i, brand: 'Massimo Dutti' },
  { match: /(?:^|\.)asos\.com$/i, brand: 'ASOS' },
  { match: /(?:^|\.)cos\.com$/i, brand: 'COS' },
  { match: /(?:^|\.)arket\.com$/i, brand: 'Arket' },
  { match: /(?:^|\.)stories\.com$/i, brand: '& Other Stories' },
  { match: /(?:^|\.)hm\.com$/i, brand: 'H&M' },
  { match: /(?:^|\.)stradivarius\.com$/i, brand: 'Stradivarius' },
  { match: /(?:^|\.)pullandbear\.com$/i, brand: 'Pull&Bear' },
  { match: /(?:^|\.)bershka\.com$/i, brand: 'Bershka' },
  { match: /(?:^|\.)oysho\.com$/i, brand: 'Oysho' },
  { match: /(?:^|\.)uniqlo\.com$/i, brand: 'Uniqlo' },
  { match: /(?:^|\.)sezane\.com$/i, brand: 'Sézane' },
  { match: /(?:^|\.)bimbaylola\.com$/i, brand: 'Bimba y Lola' },
  { match: /(?:^|\.)eseoese\.com$/i, brand: 'eseOese' },
];

function detectKnownBrandFromHost(hostname: string): string {
  const cleanHost = hostname.replace(/^www\./i, '').toLowerCase();
  const hit = KNOWN_STORE_BRANDS.find((entry) => entry.match.test(cleanHost));
  return hit ? hit.brand : '';
}

function deriveBrandFromHostname(hostname: string): string {
  const known = detectKnownBrandFromHost(hostname);
  if (known) return known;
  const clean = hostname.replace(/^(?:www|shop|store|es|eu|uk|us)\./i, '').toLowerCase();
  const parts = clean.split('.').filter(Boolean);
  const core = parts.length >= 2 ? parts[parts.length - 2] : parts[0] || '';
  if (!core) return '';
  return core
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function cleanProductTitle(rawTitle: string, brand: string): string {
  let title = rawTitle.trim();
  if (!title) return '';
  title = title.replace(/\s*[|\-–—]\s*(?:Zara|Mango|Massimo Dutti|ASOS|COS|Arket|H&M|Stradivarius|Oysho|Uniqlo|Sézane).*$/i, '').trim();
  if (brand) {
    const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    title = title.replace(new RegExp(`\\s*[|\\-–—]\\s*${escaped}.*$`, 'i'), '').trim();
  }
  return title;
}

function findProductInJsonLd(node: any): any {
  if (!node) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findProductInJsonLd(item);
      if (found) return found;
    }
    return null;
  }
  if (typeof node === 'object') {
    const t = node['@type'];
    if (
      t === 'Product' ||
      t === 'ProductGroup' ||
      (Array.isArray(t) && (t.includes('Product') || t.includes('ProductGroup')))
    ) {
      return node;
    }
    if (node['@graph']) {
      return findProductInJsonLd(node['@graph']);
    }
  }
  return null;
}

function isInditexDomain(hostname: string): boolean {
  const clean = hostname.replace(/^www\./i, '').toLowerCase();
  return /(?:^|\.)(?:zara|massimodutti|stradivarius|pullandbear|bershka|oysho)\.com$/i.test(clean);
}

function sanitizeBotTitle(rawTitle?: string): string {
  if (!rawTitle) return '';
  const trimmed = rawTitle.replace(/\u00a0/g, ' ').trim();
  if (!trimmed) return '';
  if (
    /^(?:access denied|vercel security checkpoint|just a moment|attention required|robot or human|403 forbidden|404 not found|error)$/i.test(
      trimmed
    )
  ) {
    return '';
  }
  return trimmed;
}

function isBotChallengeHtml(html: string, status: number): boolean {
  if (status === 403 || status === 429 || status === 503) return true;
  if (
    /_sec\/verify|bm-verify|interstitial\/ic\.html|Vercel Security Checkpoint|cf-browser-verification|Attention Required!|<title>\s*(?:&nbsp;|\s|Access Denied)*<\/title>/i.test(
      html
    )
  ) {
    return true;
  }
  return false;
}

function pickInditexImage(mediaList: any[]): string {
  if (!Array.isArray(mediaList) || mediaList.length === 0) return '';
  const imageItems = mediaList.filter((m) => m && m.type === 'image');
  if (imageItems.length === 0) return '';
  const preferred =
    imageItems.find((m) => m.kind === 'plain') ||
    imageItems.find((m) => m.kind === 'full') ||
    imageItems[0];
  const raw =
    preferred?.extraInfo?.deliveryUrl ||
    (typeof preferred?.url === 'string'
      ? preferred.url.replace('{width}', '850')
      : '') ||
    '';
  return raw;
}

async function extractInditexAjaxProduct(parsedUrl: URL): Promise<{
  brand: string;
  name: string;
  price: number | null;
  currency: string;
  color: string;
  imageUrl: string;
  productId: string;
  availability: string;
  finalUrl: string;
} | null> {
  try {
    const ajaxUrl = new URL(parsedUrl.toString());
    ajaxUrl.searchParams.set('ajax', 'true');

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 9000);
    let data: any = null;
    let finalUrl = parsedUrl.toString();

    try {
      const response = await fetch(ajaxUrl.toString(), {
        signal: controller.signal,
        redirect: 'follow',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
          Accept: 'application/json, text/plain, */*',
          'Accept-Language': 'ca,es;q=0.9,en;q=0.8',
        },
      });
      if (!response.ok) return null;
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) return null;
      data = await response.json();
      if (response.url) {
        const cleanUrl = new URL(response.url);
        cleanUrl.searchParams.delete('ajax');
        finalUrl = cleanUrl.toString();
      }
    } finally {
      clearTimeout(timeoutId);
    }

    const product = data?.product;
    if (!product || typeof product !== 'object') return null;

    const colors: any[] = Array.isArray(product?.detail?.colors)
      ? product.detail.colors
      : Array.isArray(product?.colors)
      ? product.colors
      : [];

    const v1 = parsedUrl.searchParams.get('v1');
    const selectedColor =
      (v1 &&
        colors.find(
          (c) => String(c?.productId || '') === v1 || String(c?.id || '') === v1
        )) ||
      colors[0] ||
      null;

    const rawName = String(product.name || data?.analyticsData?.productName || '').trim();
    const colorName = String(selectedColor?.name || '').trim();

    let numericPrice: number | null = null;
    const rawCents =
      selectedColor?.price ??
      selectedColor?.sizes?.find((s: any) => typeof s?.price === 'number')?.price ??
      product?.price;

    if (typeof rawCents === 'number' && Number.isFinite(rawCents) && rawCents > 0) {
      numericPrice =
        Number.isInteger(rawCents) && rawCents >= 100
          ? Math.round(rawCents) / 100
          : rawCents;
    } else if (data?.analyticsData?.mainPrice) {
      numericPrice = parseNumericPrice(data.analyticsData.mainPrice);
    }

    const currency = String(data?.analyticsData?.page?.currency || 'EUR');
    const imageUrl =
      pickInditexImage(selectedColor?.xmedia) ||
      pickInditexImage(selectedColor?.mainImgs) ||
      pickInditexImage(product?.xmedia) ||
      '';

    const sizes: any[] = Array.isArray(selectedColor?.sizes) ? selectedColor.sizes : [];
    const availability =
      sizes.length > 0
        ? sizes.some((s) => s?.availability === 'in_stock' || s?.availability === 'low_on_stock')
          ? 'InStock'
          : 'OutOfStock'
        : '';

    const normalizedHost = parsedUrl.hostname.toLowerCase();
    const brand = detectKnownBrandFromHost(normalizedHost) || '';
    const productId = String(
      selectedColor?.productId || product.id || data?.analyticsData?.productRef || ''
    );

    if (!rawName && numericPrice === null && !imageUrl) return null;

    return {
      brand,
      name: rawName,
      price: numericPrice,
      currency,
      color: colorName,
      imageUrl,
      productId,
      availability,
      finalUrl,
    };
  } catch {
    return null;
  }
}

async function extractAsosProduct(parsedUrl: URL): Promise<{
  brand: string;
  name: string;
  price: number | null;
  currency: string;
  color: string;
  imageUrl: string;
  productId: string;
  availability: string;
  finalUrl: string;
} | null> {
  if (!/\.asos\.com$/i.test(parsedUrl.hostname)) return null;
  const prdMatch = parsedUrl.pathname.match(/\/prd\/(\d+)/i);
  if (!prdMatch?.[1]) return null;
  const productId = prdMatch[1];

  const pathSeg = parsedUrl.pathname.split('/').filter(Boolean)[0]?.toLowerCase() || 'es';
  const storeMap: Record<string, { store: string; lang: string; currency: string }> = {
    es: { store: 'ES', lang: 'es-ES', currency: 'EUR' },
    fr: { store: 'FR', lang: 'fr-FR', currency: 'EUR' },
    de: { store: 'DE', lang: 'de-DE', currency: 'EUR' },
    it: { store: 'IT', lang: 'it-IT', currency: 'EUR' },
    us: { store: 'US', lang: 'en-US', currency: 'USD' },
  };
  const cfg = storeMap[pathSeg] || { store: 'ES', lang: 'es-ES', currency: 'EUR' };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const apiUrl = `https://www.asos.com/api/product/search/v2/?q=${encodeURIComponent(
      productId
    )}&store=${cfg.store}&lang=${cfg.lang}&currency=${cfg.currency}`;
    const resp = await fetch(apiUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        Accept: 'application/json',
      },
    });
    if (!resp.ok) return null;
    const data: any = await resp.json();
    const products: any[] = Array.isArray(data?.products) ? data.products : [];
    const hit = products.find((p) => String(p?.id || '') === productId) || products[0];
    if (!hit) return null;

    const rawImg = String(hit?.imageUrl || '').trim();
    const imageUrl = rawImg
      ? rawImg.startsWith('http')
        ? rawImg
        : `https://${rawImg.replace(/^\/+/, '')}`
      : '';
    const price =
      typeof hit?.price?.current?.value === 'number' && Number.isFinite(hit.price.current.value)
        ? hit.price.current.value
        : null;

    return {
      brand: 'ASOS',
      name: String(hit?.name || '').trim(),
      price,
      currency: String(hit?.price?.currency || cfg.currency),
      color: String(hit?.colour || '').trim(),
      imageUrl,
      productId,
      availability: 'InStock',
      finalUrl: parsedUrl.toString(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function extractShopifyProduct(parsedUrl: URL): Promise<{
  brand: string;
  name: string;
  price: number | null;
  currency: string;
  color: string;
  imageUrl: string;
  productId: string;
  availability: string;
  finalUrl: string;
} | null> {
  const prodMatch = parsedUrl.pathname.match(/^(.*\/products\/[^/?#]+)/i);
  if (!prodMatch?.[1]) return null;

  const jsonUrl = `${parsedUrl.origin}${prodMatch[1].replace(/\.json$/i, '')}.json`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const resp = await fetch(jsonUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        Accept: 'application/json',
      },
    });
    if (!resp.ok) return null;
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('application/json')) return null;

    const data: any = await resp.json();
    const product = data?.product;
    if (!product || typeof product !== 'object') return null;

    const variants: any[] = Array.isArray(product.variants) ? product.variants : [];
    const variantParam = parsedUrl.searchParams.get('variant');
    const selectedVariant =
      (variantParam && variants.find((v) => String(v?.id || '') === variantParam)) ||
      variants[0] ||
      null;

    const options: any[] = Array.isArray(product.options) ? product.options : [];
    const colorOption = options.find((opt) =>
      /color|colour|colore|tono|shade/i.test(String(opt?.name || ''))
    );
    let color = '';
    if (colorOption && selectedVariant) {
      const pos = Number(colorOption.position || 1);
      color = String(selectedVariant[`option${pos}`] || '').trim();
    } else if (selectedVariant?.option1 && !/^(?:XXS|XS|S|M|L|XL|XXL|\d{2})$/i.test(String(selectedVariant.option1).trim())) {
      color = String(selectedVariant.option1).trim();
    }

    const images: any[] = Array.isArray(product.images) ? product.images : [];
    const variantImage =
      selectedVariant?.image_id
        ? images.find((img) => String(img?.id || '') === String(selectedVariant.image_id))
        : null;
    const imageUrl = String(
      variantImage?.src || product?.image?.src || images[0]?.src || ''
    ).trim();

    const price = parseNumericPrice(selectedVariant?.price);
    const currency = String(selectedVariant?.price_currency || 'EUR').trim();

    const hostBrand = deriveBrandFromHostname(parsedUrl.hostname);
    const rawVendor = String(product.vendor || '').trim();
    const looksLikeFactory =
      /\b(?:co\.?\s*ltd|s\.?l\.?u?|s\.?a\.?|gmbh|inc\.?|llc|technology|textil|manufacturing|factory)\b/i.test(
        rawVendor
      );
    const brand =
      !rawVendor || looksLikeFactory
        ? hostBrand
        : detectKnownBrandFromHost(parsedUrl.hostname) || rawVendor;

    return {
      brand: brand || hostBrand,
      name: String(product.title || '').trim(),
      price,
      currency: currency || 'EUR',
      color,
      imageUrl,
      productId: String(selectedVariant?.id || product.id || ''),
      availability: '',
      finalUrl: parsedUrl.toString(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function extractProductViaGeminiGrounding(targetUrl: string): Promise<{
  found: boolean;
  quotaLimited?: boolean;
  brand: string;
  name: string;
  price: number | null;
  currency: string;
  color: string;
  imageUrl: string;
  availability: string;
} | null> {
  if (!process.env.GEMINI_API_KEY) return null;

  const prompt = `
Accedeix i consulta la fitxa oficial del producte d'aquesta URL exacta:
${targetUrl}

Recull EXCLUSIVAMENT dades reals verificables d'aquest article concret (nom o títol de l'article, preu actual, color real de la variant, marca i URL oficial de la imatge si apareix als resultats).
PROHIBIT inventar, estimar o deduir preus, colors, títols o URLs d'imatges que no apareguin explícitament a la pàgina o resultats reals.

Retorna EXCLUSIVAMENT un JSON vàlid (sense text extra) amb aquest format:
{
  "found": true,
  "brand": "Nom de la marca o botiga o \"\"",
  "name": "Títol/nom real de l'article o \"\"",
  "price": 129.00,
  "currency": "EUR",
  "color": "Color real de l'article (p. ex. Cru, Negre, Camel) o \"\"",
  "imageUrl": "URL HTTPS real oficial de la foto si s'ha vist explícitament o \"\"",
  "availability": "InStock o OutOfStock o \"\""
}
Si no has pogut confirmar l'article real d'aquesta URL, posa "found": false i deixa els camps desconeguts buits o null.
`;

  const toolStrategies = [
    [{ urlContext: {} }],
    [{ googleSearch: {} }],
  ];
  let sawQuota = false;

  for (const tools of toolStrategies) {
    try {
      const resp = await callGeminiWithFallback({
        contents: prompt,
        config: { tools },
      });

      const rawText = (resp.text || '')
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const firstBrace = rawText.indexOf('{');
      const lastBrace = rawText.lastIndexOf('}');
      if (firstBrace < 0 || lastBrace <= firstBrace) continue;

      const parsed = JSON.parse(rawText.slice(firstBrace, lastBrace + 1));
      if (!parsed || typeof parsed !== 'object') continue;

      const name = sanitizeBotTitle(typeof parsed.name === 'string' ? parsed.name : '');
      const price = parseNumericPrice(parsed.price);
      const color = typeof parsed.color === 'string' ? parsed.color.trim() : '';
      const brand = typeof parsed.brand === 'string' ? parsed.brand.trim() : '';
      const currency =
        typeof parsed.currency === 'string' && parsed.currency.trim()
          ? parsed.currency.trim()
          : 'EUR';
      const rawImg = typeof parsed.imageUrl === 'string' ? parsed.imageUrl.trim() : '';
      let imageUrl = '';
      if (/^https:\/\/\S+\.(?:jpg|jpeg|png|webp|avif)(?:[?#]\S*)?$/i.test(rawImg)) {
        imageUrl = rawImg;
      } else if (/^https:\/\/\S+$/i.test(rawImg) && rawImg !== targetUrl) {
        try {
          const safeImgUrl = await assertSafeExternalUrl(rawImg);
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 2500);
          try {
            const headResp = await fetch(safeImgUrl.toString(), {
              method: 'HEAD',
              signal: ctrl.signal,
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
              },
            });
            const ct = (headResp.headers.get('content-type') || '').toLowerCase();
            if (headResp.ok && ct.startsWith('image/')) {
              imageUrl = safeImgUrl.toString();
            }
          } finally {
            clearTimeout(t);
          }
        } catch {
          imageUrl = '';
        }
      }
      const availability = typeof parsed.availability === 'string' ? parsed.availability.trim() : '';

      if (!parsed.found && !name && price === null && !color) continue;

      return {
        found: Boolean(parsed.found || name || price !== null),
        brand,
        name,
        price,
        currency,
        color,
        imageUrl,
        availability,
      };
    } catch (err: any) {
      if (isGeminiQuotaOrTransientError(err)) {
        sawQuota = true;
      }
    }
  }

  if (sawQuota) {
    return {
      found: false,
      quotaLimited: true,
      brand: '',
      name: '',
      price: null,
      currency: 'EUR',
      color: '',
      imageUrl: '',
      availability: '',
    };
  }
  return null;
}

/**
 * Health check endpoint
 */
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', hasGeminiKey: Boolean(process.env.GEMINI_API_KEY) });
});

/**
 * Real Store Product URL Extractor & Correspondence Validator
 * Strictly extracts real product metadata and real image from the page. Never fabricates data.
 */
app.post('/api/products/extract-from-url', async (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/json');
  try {
    const { productUrl, expectedBrand } = req.body;
    if (!productUrl || typeof productUrl !== 'string') {
      return res.status(400).json({ error: 'Cal una URL vàlida de producte.' });
    }

    const parsedUrl = await assertSafeExternalUrl(productUrl.trim());
    const normalizedHost = parsedUrl.hostname.toLowerCase();

    let extractedBrand = deriveBrandFromHostname(normalizedHost) || '';
    let extractedName = '';
    let parsedPrice: number | null = null;
    let extractedCurrency = 'EUR';
    let extractedColor = '';
    let resolvedImage = '';
    let extractedId = '';
    let extractedAvailability = '';
    let finalUrl = parsedUrl.toString();
    let method: 'store_json' | 'url_metadata' | 'url_grounding' = 'url_metadata';
    let blockedByStore = false;
    let lastHttpStatus = 200;

    // Layer 1A: Inditex (Zara, Massimo Dutti, Stradivarius, Pull&Bear, Bershka, Oysho) official JSON
    if (isInditexDomain(normalizedHost)) {
      const inditexData = await extractInditexAjaxProduct(parsedUrl);
      if (inditexData) {
        method = 'store_json';
        extractedBrand = inditexData.brand || extractedBrand;
        extractedName = inditexData.name;
        parsedPrice = inditexData.price;
        extractedCurrency = inditexData.currency || 'EUR';
        extractedColor = inditexData.color;
        resolvedImage = inditexData.imageUrl;
        extractedId = inditexData.productId;
        extractedAvailability = inditexData.availability;
        finalUrl = inditexData.finalUrl;
      }
    }

    // Layer 1B: ASOS official product search API
    if (!extractedName && /\.asos\.com$/i.test(normalizedHost)) {
      const asosData = await extractAsosProduct(parsedUrl);
      if (asosData) {
        method = 'store_json';
        extractedBrand = asosData.brand || extractedBrand;
        extractedName = asosData.name;
        parsedPrice = asosData.price;
        extractedCurrency = asosData.currency || 'EUR';
        extractedColor = asosData.color;
        resolvedImage = asosData.imageUrl;
        extractedId = asosData.productId;
        extractedAvailability = asosData.availability;
        finalUrl = asosData.finalUrl;
      }
    }

    // Layer 1C: Shopify universal product JSON (/products/<handle>.json — eseOese and any new Shopify brand)
    if (!extractedName && /\/products\/[^/]+/i.test(parsedUrl.pathname)) {
      const shopifyData = await extractShopifyProduct(parsedUrl);
      if (shopifyData) {
        method = 'store_json';
        extractedBrand = shopifyData.brand || extractedBrand;
        extractedName = shopifyData.name;
        parsedPrice = shopifyData.price;
        extractedCurrency = shopifyData.currency || 'EUR';
        extractedColor = shopifyData.color;
        resolvedImage = shopifyData.imageUrl;
        extractedId = shopifyData.productId;
        extractedAvailability = shopifyData.availability;
        finalUrl = shopifyData.finalUrl;
      }
    }

    // Layer 2: Direct HTML + JSON-LD + Meta tags (when Layer 1 didn't resolve everything)
    if (!extractedName || parsedPrice === null || !resolvedImage) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);

      let html = '';
      try {
        const response = await fetch(parsedUrl.toString(), {
          signal: controller.signal,
          redirect: 'follow',
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'ca,es;q=0.9,en;q=0.8',
          },
        });
        lastHttpStatus = response.status;
        if (response.url) finalUrl = response.url;

        if (!response.ok) {
          blockedByStore = response.status === 403 || response.status === 429;
        } else {
          html = await response.text();
          if (isBotChallengeHtml(html, response.status)) {
            blockedByStore = true;
          }
        }
      } catch {
        // Network / timeout error; continue to fallback
      } finally {
        clearTimeout(timeoutId);
      }

      if (html && !isBotChallengeHtml(html, lastHttpStatus)) {
        // Parse JSON-LD Product blocks
        let productLd: any = null;
        const ldMatches = html.matchAll(
          /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
        );
        for (const match of ldMatches) {
          try {
            const json = JSON.parse(match[1].trim());
            const found = findProductInJsonLd(json);
            if (found) {
              productLd = found;
              break;
            }
          } catch {
            // Ignore malformed JSON-LD block
          }
        }

        const ogTitle = extractMetaTag(html, 'og:title') || extractMetaTag(html, 'twitter:title');
        const ogImage =
          extractMetaTag(html, 'og:image:secure_url') ||
          extractMetaTag(html, 'og:image') ||
          extractMetaTag(html, 'twitter:image') ||
          extractMetaTag(html, 'twitter:image:src') ||
          extractItempropText(html, 'image');
        const ogPrice =
          extractMetaTag(html, 'product:price:amount') ||
          extractMetaTag(html, 'og:price:amount') ||
          extractItempropText(html, 'price');
        const ogCurrency =
          extractMetaTag(html, 'product:price:currency') ||
          extractMetaTag(html, 'og:price:currency') ||
          extractItempropText(html, 'priceCurrency');
        const ogAvailability =
          extractMetaTag(html, 'product:availability') ||
          extractMetaTag(html, 'og:availability') ||
          extractItempropText(html, 'availability');
        const ogBrand =
          extractMetaTag(html, 'product:brand') ||
          extractMetaTag(html, 'og:brand') ||
          extractItempropText(html, 'brand');
        const ogColor =
          extractMetaTag(html, 'product:color') ||
          extractMetaTag(html, 'og:color') ||
          extractItempropText(html, 'color');

        const titleTagMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
        const fallbackTitle = sanitizeBotTitle(
          titleTagMatch?.[1] ? decodeHtmlEntities(titleTagMatch[1]) : undefined
        );
        const h1Match = html.match(/<h1[^>]*>([^<]+)<\/h1>/i);
        const fallbackH1 = sanitizeBotTitle(
          h1Match?.[1] ? decodeHtmlEntities(h1Match[1]) : undefined
        );
        const itempropName = extractItempropText(html, 'name');

        const firstVariant = Array.isArray(productLd?.hasVariant) ? productLd.hasVariant[0] : undefined;

        if (!resolvedImage) {
          const rawImageCandidate = productLd?.image || firstVariant?.image || ogImage;
          const rawImage = Array.isArray(rawImageCandidate)
            ? typeof rawImageCandidate[0] === 'object'
              ? rawImageCandidate[0]?.url || rawImageCandidate[0]?.contentUrl
              : rawImageCandidate[0]
            : typeof rawImageCandidate === 'object'
            ? rawImageCandidate?.url || rawImageCandidate?.contentUrl
            : rawImageCandidate;

          if (rawImage && typeof rawImage === 'string') {
            try {
              resolvedImage = new URL(rawImage, finalUrl).toString();
            } catch {
              resolvedImage = '';
            }
          }
        }

        const rawOffers = productLd?.offers || firstVariant?.offers;
        const offers = Array.isArray(rawOffers) ? rawOffers[0] : rawOffers;

        if (parsedPrice === null) {
          const rawPrice =
            offers?.price ??
            offers?.lowPrice ??
            offers?.priceSpecification?.price ??
            ogPrice;
          parsedPrice = parseNumericPrice(rawPrice);
        }

        if (!extractedBrand) {
          const siteName = extractMetaTag(html, 'og:site_name');
          extractedBrand =
            (typeof productLd?.brand === 'string'
              ? productLd.brand
              : productLd?.brand?.name) ||
            ogBrand ||
            (siteName ? sanitizeBotTitle(siteName) : '') ||
            deriveBrandFromHostname(new URL(finalUrl).hostname.toLowerCase()) ||
            '';
        }

        if (!extractedName) {
          const rawName = sanitizeBotTitle(
            String(productLd?.name || itempropName || ogTitle || fallbackH1 || fallbackTitle || '')
          );
          extractedName = cleanProductTitle(rawName, extractedBrand);
        }

        if (!extractedId) {
          extractedId = productLd?.sku || productLd?.productID || productLd?.mpn || '';
        }

        if (!extractedColor) {
          const ldColor =
            typeof productLd?.color === 'string'
              ? productLd.color
              : typeof productLd?.color?.name === 'string'
              ? productLd.color.name
              : typeof firstVariant?.color === 'string'
              ? firstVariant.color
              : typeof firstVariant?.color?.name === 'string'
              ? firstVariant.color.name
              : '';
          const scriptColorMatch = html.match(/"colorName"\s*:\s*"([^"]{2,40})"/i);
          extractedColor =
            ldColor ||
            ogColor ||
            (scriptColorMatch?.[1] ? decodeHtmlEntities(scriptColorMatch[1]) : '') ||
            '';
        }

        if (!extractedAvailability) {
          extractedAvailability = offers?.availability || ogAvailability || '';
        }
        if (offers?.priceCurrency || ogCurrency) {
          extractedCurrency = offers?.priceCurrency || ogCurrency || extractedCurrency;
        }
      }
    }

    const preInferred = extractedName ? inferGarmentFromName(extractedName) : {};
    const preHasColor = Boolean(extractedColor || preInferred.primaryColor);
    let quotaLimited = false;

    // Layer 3: Gemini urlContext + googleSearch real-data fallback ONLY when Layer 1/2 still missed name, price, or color
    if (!extractedName || parsedPrice === null || !preHasColor) {
      const grounded = await extractProductViaGeminiGrounding(finalUrl);
      if (grounded?.quotaLimited) {
        quotaLimited = true;
      } else if (grounded) {
        if (method !== 'store_json') method = 'url_grounding';
        if (!extractedName && grounded.name) {
          extractedName = cleanProductTitle(grounded.name, extractedBrand || grounded.brand);
        }
        if (parsedPrice === null && grounded.price !== null) {
          parsedPrice = grounded.price;
        }
        if (!extractedColor && grounded.color) {
          extractedColor = grounded.color;
        }
        if (!extractedBrand && grounded.brand) {
          extractedBrand = grounded.brand;
        }
        if (!resolvedImage && grounded.imageUrl) {
          resolvedImage = grounded.imageUrl;
        }
        if (!extractedAvailability && grounded.availability) {
          extractedAvailability = grounded.availability;
        }
        if (grounded.currency) {
          extractedCurrency = grounded.currency;
        }
      }
    }

    // If completely blocked and nothing could be extracted, inform clearly while still returning detected brand
    if (!extractedName && parsedPrice === null && !resolvedImage) {
      return res.status(200).json({
        fetched: false,
        brand: extractedBrand || expectedBrand || '',
        productUrl: finalUrl,
        blockedByStore,
        httpStatus: lastHttpStatus,
        error: quotaLimited
          ? "La botiga bloqueja la lectura directa i s'ha assolit temporalment el límit de consultes externes de cerca. Pots introduir manualment el nom, preu i color reals visibles a la web oficial."
          : blockedByStore
          ? `La botiga (${extractedBrand || normalizedHost}) ha retornat una protecció automàtica (HTTP ${lastHttpStatus}) que impedeix llegir la fitxa. Pots introduir manualment el nom, preu i color reals visibles a la web oficial.`
          : "No s'ha pogut llegir automàticament la fitxa d'aquesta URL. Completa manualment les dades reals visibles a la botiga oficial.",
      });
    }

    const finalHost = new URL(finalUrl).hostname.toLowerCase();
    const expectedBrandNorm = (expectedBrand || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    const domainMatchesBrand = expectedBrandNorm
      ? finalHost.includes(expectedBrandNorm) ||
        extractedBrand.toLowerCase().replace(/[^a-z0-9]/g, '').includes(expectedBrandNorm)
      : true;

    // Classify only category/subcategory/color from real extracted title without fabricating text
    const inferredFromRealTitle = extractedName ? inferGarmentFromName(extractedName) : {};
    const finalColor = extractedColor || inferredFromRealTitle.primaryColor || '';

    const missingFields: string[] = [];
    if (!extractedName) missingFields.push('name');
    if (parsedPrice === null) missingFields.push('price');
    if (!finalColor) missingFields.push('color');
    if (!resolvedImage) missingFields.push('imageUrl');

    return res.json({
      fetched: true,
      productId: extractedId || undefined,
      brand: extractedBrand || expectedBrand || '',
      name: extractedName,
      price: parsedPrice,
      currency: extractedCurrency || 'EUR',
      color: finalColor,
      imageUrl: resolvedImage,
      productUrl: finalUrl,
      suggestedCategory: inferredFromRealTitle.category,
      suggestedSubcategory: inferredFromRealTitle.subcategory,
      availability: extractedAvailability
        ? String(extractedAvailability).replace('https://schema.org/', '')
        : undefined,
      verified: Boolean(extractedName && resolvedImage && domainMatchesBrand && parsedPrice !== null),
      verificationDetails: {
        domainMatchesBrand,
        imageBelongsToPage: Boolean(resolvedImage),
        missingFields,
        method,
      },
      checkedAt: new Date().toISOString().split('T')[0],
    });
  } catch (error: any) {
    return res.status(400).json({
      fetched: false,
      error: error.message || "No s'ha pogut verificar la URL del producte.",
    });
  }
});

/**
 * Multimodal Garment & Outfit Image Analysis (for Mi Armario)
 */
app.post('/api/gemini/analyze-image', async (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/json');

  try {
    const { imageBase64, mimeType = 'image/jpeg', existingInventory = [], language = 'ca' } = req.body;

    if (!imageBase64) {
      return res.status(400).json({ error: 'Cal adjuntar una imatge.' });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: 'GEMINI_API_KEY no està configurada al servidor.',
      });
    }

    const { data: cleanBase64, mimeType: finalMime } = await resolveImageToBase64(
      imageBase64,
      mimeType
    );

    const inventorySummary = (existingInventory || []).slice(0, 80).map((item: any) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      subcategory: item.subcategory,
      color: item.primaryColor,
    }));

    const langLabel = language === 'ca' ? 'català' : 'català';

    const promptText = `
Ets una estilista experta en moda femenina minimalista i atemporal.
Analitza aquesta imatge amb rigor visual. Respon sempre els textos descriptius en ${langLabel}.

Regles estrictes:
1. Detecta totes les peces de roba, calçat, bosses i accessoris visibles.
2. Si és un collage amb diversos looks, separa'ls amb detectedOutfitIndex (1, 2, 3...) i detectedOutfitsCount.
3. Categories i subcategories obligatòries:
   - tops: t_shirt, shirt (camisa), blouse (blusa), top, sweater, cardigan, vest, sweatshirt
   - bottoms: trousers, jeans, skirt, shorts
   - one_piece: dress, jumpsuit, two_piece
   - outerwear: coat, trench, blazer, jacket, overshirt
   - footwear: sneakers, loafers, ballerinas, flats, heels, ankle_boots, boots, sandals
   - bags: handbag, crossbody, tote_bag, mini_bag, backpack, raffia_bag
   - accessories: belt, scarf, winter_scarf, jewellery, sunglasses, hat, socks, tights
4. PROHIBIT inventar marques, models o materials que no siguin clarament identificables. Si el material no es veu amb claredat, retorna "No identificable". Si la marca no es llegeix, deixa-la buida.
5. Compara amb l'inventari existent i omple possibleDuplicateWithId si hi ha una peça molt semblant a l'armari de la usuària.
6. OBLIGATORIO PARA RECORTE INDIVIDUAL: Para cada prenda, zapato, bolso o accesorio detectado, devuelve "boundingBox": [ymin, xmin, ymax, xmax] con enteros de 0 a 1000 (0,0 esquina superior izquierda; 1000,1000 esquina inferior derecha) que encuadre EXCLUSIVAMENTE esa pieza individual dentro de la imagen, sin abarcar todo el collage ni el resto de prendas del look.
7. Para prellenar la ficha automáticamente, ten en cuenta TANTO el aspecto visual COMO el tipo de prenda (category/subcategory):
   - "seasonRecommended": usa exclusivamente claves de ["primavera", "estiu", "tardor", "hivern"] (NO uses "atemporal"; si una prenda es atemporal / apta para todo el año como camisas, vaqueros, blazers, zapatillas o bolsos básicos, devuelve las cuatro: ["primavera", "estiu", "tardor", "hivern"]). Por ejemplo: abrigos/botas/bufandas gruesas -> ["tardor", "hivern"]; sandalias/bolsos de rafia/tops ligeros -> ["primavera", "estiu"].
   - "style": devuelve 1 a 3 estilos separados por coma elegidos de ["Minimalista", "Clásico", "Sastrería", "Casual", "Elegante", "Romántico", "Bohemio", "Urbano", "Deportivo"], teniendo en cuenta tanto el diseño visual como el tipo de pieza (p. ej. blazer/pantalón de pinzas -> Sastrería, sudadera/zapatillas -> Casual, Deportivo; abrigo clásico/gabardina -> Clásico, Minimalista). No uses "Atemporal" ni "Preppy" como estilo.
8. Ocasiones y formalidad (SOLO cuando sea claramente deducible por el diseño visual o el tipo de prenda, nunca inventes sin justificación):
   - "occasions": subconjunto opcional de ["Diari", "Casual social", "Elegant / Formal", "Sortir", "Esdeveniments", "Esport / Activitat", "Viatge / Relax"]. Si no queda claro, devuelve [].
   - "formality": lista opcional de 1 o 2 niveles elegidos de ["Esportiu", "Informal", "Smart casual", "Formal"] solo si están justificados visualmente (si no es claro, devuelve []).
9. "objectiveTraits" (NOMÉS característiques objectives observables de la peça, MAI preferències personals ni regles de compatibilitat):
   - "colorTemperature": "warm" | "cool" | "neutral"
   - "luminosity": "light" | "medium" | "dark"
   - "saturation": "muted" | "medium" | "vivid"
   - "silhouette": "fitted" | "straight" | "relaxed" | "oversize" | "structured" | "fluid"
   - "volumeProportion": "slim" | "balanced" | "voluminous" | "cropped" | "longline"
   - "structureLevel": "unstructured" | "medium" | "structured"
   - "garmentWeight": "light" | "medium" | "heavy"
   - "primaryLayerRole": "first_layer" | "second_layer" | "third_layer" (només si és part superior/exterior; recorda: jersei/dessuadora/càrdigan MAI són "first_layer")
   - "alternativeLayerRoles": array opcional de rols alternatius (p. ex. càrdigan o americana poden tenir ["third_layer"] o ["second_layer"]).

Inventario existente:
${JSON.stringify(inventorySummary)}
`;

    const response = await callGeminiWithFallback({
      contents: [
        {
          inlineData: {
            mimeType: finalMime || 'image/jpeg',
            data: cleanBase64,
          },
        },
        {
          text: promptText,
        },
      ],
      timeoutMs: 11000,
      totalTimeoutMs: 20000,
      gemini4ThinkingLevel: ThinkingLevel.LOW,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            imageType: { type: Type.STRING },
            overallDescription: { type: Type.STRING },
            detectedOutfitsCount: { type: Type.INTEGER },
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  detectedOutfitIndex: { type: Type.INTEGER },
                  name: { type: Type.STRING },
                  category: { type: Type.STRING },
                  subcategory: { type: Type.STRING },
                  primaryColor: { type: Type.STRING },
                  secondaryColors: { type: Type.ARRAY, items: { type: Type.STRING } },
                  pattern: { type: Type.STRING },
                  materialApparent: { type: Type.STRING },
                  visibleBrand: { type: Type.STRING },
                  style: { type: Type.STRING },
                  seasonRecommended: { type: Type.ARRAY, items: { type: Type.STRING } },
                  occasions: { type: Type.ARRAY, items: { type: Type.STRING } },
                  formality: { type: Type.ARRAY, items: { type: Type.STRING } },
                  confidence: { type: Type.STRING },
                  confidenceReason: { type: Type.STRING },
                  possibleDuplicateWithId: { type: Type.STRING },
                  stylingTips: { type: Type.STRING },
                  objectiveTraits: {
                    type: Type.OBJECT,
                    properties: {
                      colorTemperature: { type: Type.STRING },
                      undertone: { type: Type.STRING },
                      luminosity: { type: Type.STRING },
                      saturation: { type: Type.STRING },
                      silhouette: { type: Type.STRING },
                      volumeProportion: { type: Type.STRING },
                      structureLevel: { type: Type.STRING },
                      garmentWeight: { type: Type.STRING },
                      primaryLayerRole: { type: Type.STRING },
                      alternativeLayerRoles: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                  },
                  boundingBox: {
                    type: Type.ARRAY,
                    items: { type: Type.INTEGER },
                    description: 'Coordenadas normalizadas [ymin, xmin, ymax, xmax] de 0 a 1000 que encuadran únicamente esta pieza individual.',
                  },
                },
                required: ['name', 'category', 'subcategory', 'primaryColor', 'confidence', 'boundingBox'],
              },
            },
          },
          required: ['imageType', 'overallDescription', 'items'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    return res.json(parsed);
  } catch (error: any) {
    console.error('Error analyzing garment image:', error);
    return res.status(500).json({
      error: error.message || 'Error processing garment image with Gemini',
    });
  }
});

/**
 * Inspiration Breakdown: Owned vs Missing vs Adapted Outfit from Real Wardrobe
 */
app.post('/api/gemini/analyze-inspiration', async (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/json');

  try {
    const {
      imageBase64,
      mimeType = 'image/jpeg',
      inventory = [],
      preferences = {},
      language = 'ca',
    } = req.body;

    if (!imageBase64) {
      return res.status(400).json({ error: 'Cal adjuntar una imatge.' });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: 'GEMINI_API_KEY no està configurada al servidor.',
      });
    }

    const { data: cleanBase64, mimeType: finalMime } = await resolveImageToBase64(
      imageBase64,
      mimeType
    );

    const ownedInventory = (inventory || []).filter(
      (i: any) => !i.status || i.status === 'owned'
    );
    const simplifiedInventory = ownedInventory.slice(0, 60).map((item: any) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      subcategory: item.subcategory,
      color: item.primaryColor,
      ...(item.material ? { material: item.material } : {}),
      style: item.style,
      season: item.season,
    }));

    const langLabel = 'català';

    const promptText = `
Eres una asesora personal de estilismo femenino atemporal y funcional.
Analiza esta imagen de inspiración (puede ser un look completo, una prenda o un collage de varios looks).
Responde siempre en ${langLabel}.

Compara la inspiración EXCLUSIVAMENTE con el armario real disponible:
${JSON.stringify(simplifiedInventory)}

Preferencias de la usuaria:
${JSON.stringify({
  predominantStyle: preferences?.predominantStyle,
  favoriteColors: preferences?.favoriteColors,
  avoidedColors: preferences?.avoidedColors,
})}

Debes generar con rigor 3 bloques claros:
1. PIEZAS QUE YA TENGO (en deconstructedPieces con hasEquivalentInWardrobe=true y matchedGarmentId real del inventario).
2. PIEZAS QUE ME FALTAN (en deconstructedPieces con hasEquivalentInWardrobe=false, y detalladas en missingPiecesShopping: qué carencia cubre, por qué se necesita, cuántos outfits nuevos aproximados desbloquea, qué IDs de inventario combinan con ella, y si existe alguna alternativa parcial ya en el armario en ownedAlternativeId / ownedAlternativeNote).
3. OUTFIT ADAPTADO A MI ARMARIO (en adaptedOutfits): construye 1 outfit completo (o 1 por cada look si es collage) usando EXCLUSIVAMENTE IDs reales de prendas del inventario (parte superior+inferior o prenda completa, abrigo/3ª pieza si aplica, calzado y bolso obligatorios si existen en inventario, y accesorios). Si falta calzado o bolso en el inventario, deja ese ID vacío y explícalo con honestidad.

5. REGLA ESTRICTA DE COLOR: ESTÁ PROHIBIDO combinar prendas de color azul marino (blau marí / navy) con prendas de color negro (negre / black) en el mismo outfit o como prendas compatibles, A EXCEPCIÓN de las prendas tejano/denim o de color texà/denim (el negro sí combina con el color texà).
6. NO inventes prendas que no estén en la imagen ni inventes IDs que no existan en el inventario proporcionado.
`;

    const response = await callGeminiWithFallback({
      contents: [
        {
          inlineData: {
            mimeType: finalMime || 'image/jpeg',
            data: cleanBase64,
          },
        },
        {
          text: promptText,
        },
      ],
      timeoutMs: 11000,
      totalTimeoutMs: 20000,
      gemini4ThinkingLevel: ThinkingLevel.LOW,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            lookTitle: { type: Type.STRING },
            aestheticStyle: { type: Type.STRING },
            stylingRule: { type: Type.STRING },
            detectedOutfitsCount: { type: Type.INTEGER },
            compatibilityScore: { type: Type.INTEGER },
            deconstructedPieces: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  detectedOutfitIndex: { type: Type.INTEGER },
                  role: { type: Type.STRING },
                  descriptionOriginal: { type: Type.STRING },
                  color: { type: Type.STRING },
                  hasEquivalentInWardrobe: { type: Type.BOOLEAN },
                  matchedGarmentId: { type: Type.STRING },
                  matchedGarmentName: { type: Type.STRING },
                  equivalenceNotes: { type: Type.STRING },
                },
                required: ['role', 'descriptionOriginal', 'hasEquivalentInWardrobe'],
              },
            },
            missingPiecesShopping: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  category: { type: Type.STRING },
                  subcategory: { type: Type.STRING },
                  recommendedColor: { type: Type.STRING },
                  keyFeatures: { type: Type.STRING },
                  priority: { type: Type.STRING },
                  whyNeeded: { type: Type.STRING },
                  gapCovered: { type: Type.STRING },
                  unlockedOutfitsEstimate: { type: Type.INTEGER },
                  compatibleGarmentIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                  ownedAlternativeId: { type: Type.STRING },
                  ownedAlternativeNote: { type: Type.STRING },
                },
                required: ['name', 'category', 'recommendedColor', 'priority', 'whyNeeded'],
              },
            },
            adaptedOutfits: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  detectedOutfitIndex: { type: Type.INTEGER },
                  title: { type: Type.STRING },
                  topId: { type: Type.STRING },
                  bottomId: { type: Type.STRING },
                  onePieceId: { type: Type.STRING },
                  outerwearId: { type: Type.STRING },
                  footwearId: { type: Type.STRING },
                  bagId: { type: Type.STRING },
                  accessoryIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                  explanation: { type: Type.STRING },
                },
                required: ['title', 'explanation'],
              },
            },
          },
          required: [
            'lookTitle',
            'aestheticStyle',
            'stylingRule',
            'deconstructedPieces',
            'missingPiecesShopping',
            'adaptedOutfits',
            'compatibilityScore',
          ],
        },
      },
    });

    const result = JSON.parse(response.text || '{}');

    const ownedMap = new Map<string, any>(ownedInventory.map((g: any) => [g.id, g]));
    if (Array.isArray(result.adaptedOutfits)) {
      result.adaptedOutfits = result.adaptedOutfits
        .map((o: any) => sanitizeOutfitNavyBlackRule(o, ownedInventory))
        .filter(Boolean);
    }
    if (Array.isArray(result.missingPiecesShopping)) {
      result.missingPiecesShopping = result.missingPiecesShopping.map((piece: any) => {
        if (!Array.isArray(piece.compatibleGarmentIds)) return piece;
        const missingCandidate = {
          name: piece.name,
          category: piece.category,
          subcategory: piece.subcategory,
          primaryColor: piece.recommendedColor,
        };
        return {
          ...piece,
          compatibleGarmentIds: piece.compatibleGarmentIds.filter((id: string) => {
            const g = ownedMap.get(id);
            return g ? canCombineWithOutfit(missingCandidate, [g]) : false;
          }),
        };
      });
    }

    return res.json(result);
  } catch (error: any) {
    console.error('Error analyzing inspiration:', error);
    return res.status(500).json({
      error: error.message || 'Error analyzing inspiration image with Gemini',
    });
  }
});

function sanitizeOutfitNavyBlackRule(
  outfit: any,
  ownedItems: any[],
  preserveWinterLayers = false,
  protectedIds?: Set<string>
) {
  const byId = new Map<string, any>(ownedItems.map((g: any) => [g.id, g]));
  const next = { ...outfit };
  const isProtected = (id?: string) => Boolean(id && protectedIds?.has(id));

  const resolveList = (o: any) =>
    [
      byId.get(o.topId),
      byId.get(o.bottomId),
      byId.get(o.onePieceId),
      byId.get(o.midLayerId),
      byId.get(o.outerwearId),
      byId.get(o.footwearId),
      byId.get(o.bagId),
      ...(Array.isArray(o.accessoryIds) ? o.accessoryIds.map((id: string) => byId.get(id)) : []),
    ].filter(Boolean);

  if (!hasNavyBlackConflict(resolveList(next)).conflict) {
    return next;
  }

  // 1. Drop conflicting non-protected accessories first
  if (Array.isArray(next.accessoryIds) && next.accessoryIds.length > 0) {
    const core = [
      byId.get(next.topId),
      byId.get(next.bottomId),
      byId.get(next.onePieceId),
      byId.get(next.midLayerId),
      byId.get(next.outerwearId),
      byId.get(next.footwearId),
      byId.get(next.bagId),
    ].filter(Boolean);
    next.accessoryIds = next.accessoryIds.filter(
      (id: string) => isProtected(id) || canCombineWithOutfit(byId.get(id), core)
    );
    if (!hasNavyBlackConflict(resolveList(next)).conflict) return next;
  }

  // 2. Swap or drop conflicting midLayer or outerwear (unless protected anchor)
  if (next.outerwearId && !isProtected(next.outerwearId)) {
    const withoutOuter = { ...next, outerwearId: undefined };
    const core = resolveList(withoutOuter);
    if (preserveWinterLayers) {
      const replacementOw = ownedItems.find(
        (g: any) =>
          g.id !== next.outerwearId &&
          g.id !== next.midLayerId &&
          isWinterThirdLayerGarment(g) &&
          canCombineWithOutfit(g, core) &&
          !hasNavyBlackConflict([...core, g]).conflict
      );
      if (replacementOw) {
        next.outerwearId = replacementOw.id;
        return next;
      }
    } else {
      if (!hasNavyBlackConflict(core).conflict) {
        return withoutOuter;
      }
      next.outerwearId = undefined;
    }
  }
  if (next.midLayerId && !isProtected(next.midLayerId)) {
    const withoutMid = { ...next, midLayerId: undefined };
    const core = resolveList(withoutMid);
    if (preserveWinterLayers) {
      const replacementMid = ownedItems.find(
        (g: any) =>
          g.id !== next.midLayerId &&
          g.id !== next.topId &&
          g.id !== next.outerwearId &&
          isWinterSecondLayerGarment(g) &&
          canCombineWithOutfit(g, core) &&
          !hasNavyBlackConflict([...core, g]).conflict
      );
      if (replacementMid) {
        next.midLayerId = replacementMid.id;
        return next;
      }
    } else {
      if (!hasNavyBlackConflict(core).conflict) {
        return withoutMid;
      }
      next.midLayerId = undefined;
    }
  }

  // 3. Swap conflicting bag (unless protected)
  if (next.bagId && !isProtected(next.bagId)) {
    const withoutBag = resolveList({ ...next, bagId: undefined });
    const replacementBag = ownedItems.find(
      (g: any) => g.category === 'bags' && canCombineWithOutfit(g, withoutBag)
    );
    if (replacementBag && !hasNavyBlackConflict([...withoutBag, replacementBag]).conflict) {
      next.bagId = replacementBag.id;
      return next;
    }
  }

  // 4. Swap conflicting footwear (unless protected)
  if (next.footwearId && !isProtected(next.footwearId)) {
    const withoutShoes = resolveList({ ...next, footwearId: undefined });
    const replacementShoe = ownedItems.find(
      (g: any) => g.category === 'footwear' && canCombineWithOutfit(g, withoutShoes)
    );
    if (replacementShoe && !hasNavyBlackConflict([...withoutShoes, replacementShoe]).conflict) {
      next.footwearId = replacementShoe.id;
      return next;
    }
  }

  // 5. Swap conflicting bottom (unless protected)
  if (next.bottomId && !isProtected(next.bottomId)) {
    const withoutBottom = resolveList({ ...next, bottomId: undefined });
    const replacementBottom = ownedItems.find(
      (g: any) => g.category === 'bottoms' && canCombineWithOutfit(g, withoutBottom)
    );
    if (replacementBottom && !hasNavyBlackConflict([...withoutBottom, replacementBottom]).conflict) {
      next.bottomId = replacementBottom.id;
      return next;
    }
  }

  return hasNavyBlackConflict(resolveList(next)).conflict ? null : next;
}

function resolveOutfitItemsFromIds(o: any, byId: Map<string, any>) {
  return [
    byId.get(o.topId),
    byId.get(o.bottomId),
    byId.get(o.onePieceId),
    byId.get(o.midLayerId),
    byId.get(o.outerwearId),
    byId.get(o.footwearId),
    byId.get(o.bagId),
    ...(Array.isArray(o.accessoryIds) ? o.accessoryIds.map((id: string) => byId.get(id)) : []),
  ].filter(Boolean);
}

function ensureOutfitMatchesSelectedColors(
  outfit: any,
  ownedItems: any[],
  selectedColors: string[],
  lockedOutfit?: any,
  swapSlot?: string | null,
  effectiveSeasons?: string[],
  protectedIds?: Set<string>
) {
  if (!outfit || selectedColors.length === 0) return outfit;
  const byId = new Map<string, any>(ownedItems.map((g: any) => [g.id, g]));
  const currentItems = resolveOutfitItemsFromIds(outfit, byId);
  const stats = getOutfitColorMatchStats(currentItems, selectedColors);
  if (stats.matchedItemsCount > 0) return outfit;

  const matchingPool = ownedItems.filter((g: any) =>
    doesItemMatchSelectedColors(g, selectedColors)
  );
  if (matchingPool.length === 0) return outfit;

  const lockedSlotId =
    lockedOutfit && swapSlot
      ? swapSlot === 'top'
        ? lockedOutfit.topId
        : swapSlot === 'bottom'
        ? lockedOutfit.bottomId
        : swapSlot === 'one_piece'
        ? lockedOutfit.onePieceId
        : swapSlot === 'mid_layer'
        ? lockedOutfit.midLayerId
        : swapSlot === 'outerwear'
        ? lockedOutfit.outerwearId
        : swapSlot === 'footwear'
        ? lockedOutfit.footwearId
        : swapSlot === 'bag'
        ? lockedOutfit.bagId
        : undefined
      : undefined;

  const isWinterMode = isWinterOutfitMode(effectiveSeasons);

  const trySwapCategory = (
    slotKey:
      | 'topId'
      | 'bottomId'
      | 'onePieceId'
      | 'midLayerId'
      | 'outerwearId'
      | 'footwearId'
      | 'bagId',
    cat: string,
    allowWhenEmpty: boolean
  ) => {
    if (outfit[slotKey] && protectedIds?.has(outfit[slotKey])) return null;
    if (!allowWhenEmpty && !outfit[slotKey]) return null;
    if (outfit[slotKey] === undefined && !allowWhenEmpty) return null;
    const withoutSlot = resolveOutfitItemsFromIds({ ...outfit, [slotKey]: undefined }, byId);
    const candidate = matchingPool.find(
      (g: any) =>
        g.category === cat &&
        g.id !== outfit[slotKey] &&
        g.id !== lockedSlotId &&
        (!isWinterMode || slotKey !== 'topId' || isWinterFirstLayerGarment(g)) &&
        (!isWinterMode || slotKey !== 'midLayerId' || (isWinterSecondLayerGarment(g) && g.id !== outfit.topId)) &&
        (!isWinterMode || slotKey !== 'outerwearId' || (isWinterThirdLayerGarment(g) && g.id !== outfit.midLayerId)) &&
        canCombineWithOutfit(g, withoutSlot)
    );
    if (!candidate) return null;
    return {
      ...outfit,
      [slotKey]: candidate.id,
      harmonyReason: outfit.harmonyReason
        ? `${outfit.harmonyReason} Incorpora ${candidate.name} (${candidate.primaryColor}) per respectar els colors seleccionats.`
        : `Combinació ajustada per incorporar ${candidate.name} (${candidate.primaryColor}).`,
    };
  };

  if (outfit.onePieceId) {
    const onePieceSwap = trySwapCategory('onePieceId', 'one_piece', false);
    if (onePieceSwap) return onePieceSwap;
  } else {
    const topSwap = trySwapCategory('topId', 'tops', false);
    if (topSwap) return topSwap;
    const bottomSwap = trySwapCategory('bottomId', 'bottoms', false);
    if (bottomSwap) return bottomSwap;
  }

  if (outfit.midLayerId) {
    const midSwap = trySwapCategory('midLayerId', 'tops', false);
    if (midSwap) return midSwap;
  }

  const outerSwap = trySwapCategory('outerwearId', 'outerwear', true);
  if (outerSwap) return outerSwap;

  const shoeSwap = trySwapCategory('footwearId', 'footwear', true);
  if (shoeSwap) return shoeSwap;

  const bagSwap = trySwapCategory('bagId', 'bags', true);
  if (bagSwap) return bagSwap;

  const accCandidate = matchingPool.find(
    (g: any) =>
      g.category === 'accessories' &&
      (!isTightsGarment(g) || areTightsCompatibleWithOutfit(g, currentItems, effectiveSeasons)) &&
      canCombineWithOutfit(g, currentItems)
  );
  if (accCandidate) {
    return {
      ...outfit,
      accessoryIds: Array.from(new Set([...(outfit.accessoryIds || []), accCandidate.id])),
    };
  }

  return outfit;
}

/**
 * Automatic AI Stylist Outfit Generator & Smart Slot Swap/Adaptation
 */
app.post('/api/gemini/suggest-outfits', async (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/json');

  try {
    const {
      inventory = [],
      preferences = {},
      personalPreferences: rawPersonalPreferences = null,
      rotationStats: rawRotationStats = null,
      inspirations = [],
      season = 'primavera, estiu, tardor, hivern',
      seasons = [],
      styleFilter = 'all',
      occasion = '',
      occasions = [],
      colorPalette = null,
      feedbackHistory = null,
      count = 10,
      lockedOutfit = null,
      swapSlot = null,
      existingOutfitSignatures = [],
      dislikedSignatures = [],
      anchorGarmentIds: rawAnchorIds = [],
      creativityLevel: rawCreativityLevel = 'balanced',
      language = 'ca',
    } = req.body || {};

    const requestedCount = Math.max(1, Math.min(12, Number(count) || 10));
    const creativityLevel: OutfitCreativityLevel =
      rawCreativityLevel === 'safe' || rawCreativityLevel === 'exploratory'
        ? rawCreativityLevel
        : 'balanced';
    const anchorGarmentIds: string[] = Array.isArray(rawAnchorIds)
      ? Array.from(
          new Set(rawAnchorIds.map((id: any) => String(id).trim()).filter(Boolean))
        )
      : [];
    const anchorIdSet = new Set<string>(anchorGarmentIds);

    const rawSeasons: string[] =
      Array.isArray(seasons) && seasons.length > 0
        ? seasons.map((s: any) => String(s)).filter(Boolean)
        : typeof season === 'string' && season.trim()
        ? season.split(',').map((s: string) => s.trim()).filter(Boolean)
        : ['primavera', 'estiu', 'tardor', 'hivern'];
    const isAtemporalSelected = hasAtemporalSeason(rawSeasons);
    const effectiveSeasons: string[] = expandSelectedSeasons(rawSeasons);
    const isWinterMode = isWinterOutfitMode(effectiveSeasons);
    const targetOccasions = normalizeCanonicalOccasions(occasions, occasion);
    const primaryOccasion = targetOccasions[0] || 'Diari';
    const occasionLabel = targetOccasions.join(', ');
    const matrixEntry = STYLE_OCCASION_MATRIX[primaryOccasion];
    const occasionMatrixLines = targetOccasions
      .map((occ) => {
        const entry = STYLE_OCCASION_MATRIX[occ];
        return `  * ${occ} -> Prioritaris: ${JSON.stringify(entry.primary)} | Secundaris: ${JSON.stringify(entry.secondary)}`;
      })
      .join('\n');
    const normalizedStyleFilterList = Array.isArray(styleFilter)
      ? normalizeCanonicalStyles(styleFilter)
      : styleFilter && styleFilter !== 'all'
      ? normalizeCanonicalStyles(styleFilter)
      : [];
    const styleFilterLabel =
      normalizedStyleFilterList.length > 0 ? normalizedStyleFilterList.join(', ') : '';

    const allInventoryItems = Array.isArray(inventory) ? inventory : [];
    const ownedItems = allInventoryItems.filter(
      (item: any) => item && item.id && (!item.status || item.status === 'owned')
    );

    if (ownedItems.length === 0) {
      return res.json({
        outfits: [],
        insufficientGarmentsNotice:
          'El teu armari necessita peces reals per poder proposar outfits.',
      });
    }

    const sanitizedPersonalPrefs: PersonalPreferencesProfile | null =
      rawPersonalPreferences &&
      typeof rawPersonalPreferences === 'object' &&
      !Array.isArray(rawPersonalPreferences)
        ? (rawPersonalPreferences as PersonalPreferencesProfile)
        : null;

    // Never fabricate preferences from untouched legacy DEFAULT_PREFERENCES seed values
    const effectivePersonalPrefs = syncManualStylePreferencesIntoProfile(
      preferences && typeof preferences === 'object' ? preferences : {},
      sanitizedPersonalPrefs,
      { isExplicitUserSave: false }
    );

    // Pre-check anchored garments if user requested outfits starting from 1+ pieces
    const ownedMapEarly = new Map<string, any>(ownedItems.map((i: any) => [i.id, i]));
    const allInventoryMap = new Map<string, any>(
      allInventoryItems.filter((i: any) => i && i.id).map((i: any) => [i.id, i])
    );
    const anchorGarments: any[] = [];
    if (anchorGarmentIds.length > 0) {
      for (const aid of anchorGarmentIds) {
        const ownedMatch = ownedMapEarly.get(aid);
        if (!ownedMatch) {
          const archivedOrOther = allInventoryMap.get(aid);
          return res.status(422).json({
            error: archivedOrOther
              ? `La peça «${archivedOrOther.name}» està arxivada o fora de l’armari actiu. Recupera-la primer per crear outfits a partir d’ella.`
              : 'Una de les peces seleccionades no existeix a l’armari actiu.',
            anchorConflict: true,
            conflictReasons: ['anchor_not_owned'],
          });
        }
        anchorGarments.push(ownedMatch);
      }

      const anchorCheck = validateAnchorGarmentsCompatibility(anchorGarments, {
        occasion: primaryOccasion,
        occasions: targetOccasions,
        effectiveSeasons,
        personalPreferences: effectivePersonalPrefs,
      });
      if (!anchorCheck.valid) {
        return res.status(422).json({
          error: anchorCheck.errorsCa.join(' '),
          anchorConflict: true,
          conflictReasons: anchorCheck.reasonCodes,
          warnings: anchorCheck.warningsCa,
        });
      }
    }

    const rotationStatsMap: Record<string, GarmentRotationStats> = {};
    if (rawRotationStats && typeof rawRotationStats === 'object' && !Array.isArray(rawRotationStats)) {
      for (const [gid, st] of Object.entries(rawRotationStats as Record<string, any>)) {
        if (typeof gid === 'string' && gid && st && typeof st === 'object') {
          rotationStatsMap[gid] = {
            garmentId: gid,
            appearancesInProposals: Math.max(0, Number(st.appearancesInProposals) || 0),
            openProposalsCount: Math.max(0, Number(st.openProposalsCount) || 0),
            positiveRatings: Math.max(0, Number(st.positiveRatings) || 0),
            negativeRatings: Math.max(0, Number(st.negativeRatings) || 0),
            lastAppearedAt: typeof st.lastAppearedAt === 'string' ? st.lastAppearedAt : undefined,
            eligibleNotSelectedCount: Math.max(0, Number(st.eligibleNotSelectedCount) || 0),
            savedOutfitsCount: Math.max(0, Number(st.savedOutfitsCount) || 0),
            lastUpdatedAt:
              typeof st.lastUpdatedAt === 'string' ? st.lastUpdatedAt : new Date().toISOString(),
          };
        }
      }
    }

    const selectedColors: string[] =
      colorPalette && Array.isArray(colorPalette.colors)
        ? colorPalette.colors.map((c: any) => String(c).trim()).filter(Boolean)
        : [];
    const isSpecificColorMode =
      colorPalette?.mode === 'specific_colors' && selectedColors.length > 0;

    const matchingColorItems =
      selectedColors.length > 0
        ? ownedItems.filter((item: any) => doesItemMatchSelectedColors(item, selectedColors))
        : [];

    if (isSpecificColorMode && matchingColorItems.length === 0) {
      return res.json({
        outfits: [],
        noMatchingColorNotice: `No s'ha trobat cap peça al teu armari amb el color seleccionat (${selectedColors.join(', ')}). Afegeix una peça d'aquest color o selecciona altres colors.`,
      });
    }

    const dislikedSignatureList: string[] = Array.isArray(dislikedSignatures)
      ? dislikedSignatures.filter((s: any) => typeof s === 'string' && s.trim().length > 0)
      : [];
    const dislikedSet = new Set<string>(dislikedSignatureList);
    const existingSigSet = new Set<string>(
      Array.isArray(existingOutfitSignatures)
        ? existingOutfitSignatures.filter((s: any) => typeof s === 'string' && s.trim().length > 0)
        : []
    );

    const dislikedRecordsInput = Array.isArray(feedbackHistory?.dislikedRecords)
      ? feedbackHistory.dislikedRecords
      : [];
    const positiveOutfitsInput = Array.isArray(feedbackHistory?.positiveOutfits)
      ? feedbackHistory.positiveOutfits
      : [];
    const learnedProfile = buildLearnedFeedbackProfile(
      dislikedRecordsInput,
      positiveOutfitsInput,
      ownedItems
    );

    // Pre-check compatibility strictly against real owned garments, Rules A-E, compatibility matrix & explicit prohibitions
    const precheck = !lockedOutfit
      ? buildCoherentOutfits({
          ownedItems,
          occasion: primaryOccasion,
          occasions: targetOccasions,
          effectiveSeasons,
          styleFilter,
          selectedColors,
          isSpecificColorMode,
          dislikedSet,
          existingSignatures: existingSigSet,
          preferredStyle: preferences?.predominantStyle,
          count: requestedCount,
          learnedProfile,
          personalPreferences: effectivePersonalPrefs,
          rotationStats: rotationStatsMap,
          qualityThreshold: DEFAULT_QUALITY_THRESHOLD,
          includeDiagnostics: true,
          anchorGarmentIds,
          creativityLevel,
        })
      : null;

    if (!lockedOutfit && precheck && precheck.outfits.length === 0) {
      return res.json({
        outfits: [],
        insufficientGarmentsNotice:
          precheck.insufficientReasonCa ||
          (anchorGarments.length > 0
            ? `No hi ha prou peces complementàries compatibles a l'armari per combinar amb ${anchorGarments
                .map((g) => `«${g.name}»`)
                .join(' i ')} per a «${occasionLabel}».`
            : `No hi ha prou peces compatibles a l'armari per a «${occasionLabel}».`),
        suggestedGap: precheck.suggestedGap || null,
        coverageDiagnostics: precheck.coverageDiagnostics || null,
        discardedSummary: precheck.discardedSummary || [],
      });
    }

    // Individual explicit prohibition check (single-garment prohibitions only)
    const prohibitedGarmentIds = new Set(
      (effectivePersonalPrefs.garmentsAndSilhouettes.dislikedGarmentIds || [])
        .filter((r) => r.level === 'explicit_prohibition')
        .map((r) => r.key)
    );
    const prohibitedColors = new Set(
      (effectivePersonalPrefs.colors.dislikedColors || [])
        .filter((r) => r.level === 'explicit_prohibition')
        .map((r) => canonicalizeColorKey(r.key).key)
    );
    const prohibitedTypes = (effectivePersonalPrefs.garmentsAndSilhouettes.dislikedGarmentTypes || [])
      .filter((r) => r.level === 'explicit_prohibition');
    const prohibitedSilhouettes = (
      effectivePersonalPrefs.garmentsAndSilhouettes.dislikedSilhouettes || []
    ).filter((r) => r.level === 'explicit_prohibition');
    const prohibitedStyles = new Set(
      (effectivePersonalPrefs.styleAndOccasion.avoidedStyles || [])
        .filter((r) => r.level === 'explicit_prohibition')
        .map((r) => r.key)
    );

    const isItemIndividuallyProhibited = (item: any): boolean => {
      if (anchorIdSet.has(item.id)) return false;
      if (prohibitedGarmentIds.has(item.id)) return true;
      const itemColorKey = canonicalizeColorKey(item.primaryColor || item.color || '').key;
      if (itemColorKey && prohibitedColors.has(itemColorKey)) return true;
      const subNorm = normalizePrefText(item.subcategory);
      const nameNorm = normalizePrefText(item.name);
      if (
        prohibitedTypes.some(
          (r) => r.key === subNorm || (r.label && nameNorm.includes(normalizePrefText(r.label))) || nameNorm.includes(r.key)
        )
      ) {
        return true;
      }
      if (prohibitedSilhouettes.length > 0) {
        const silTxt = normalizePrefText(
          [item.name || '', item.subcategory || '', item.notes || '', ...(item.tags || [])].join(' ')
        );
        if (prohibitedSilhouettes.some((r) => silTxt.includes(r.key))) return true;
      }
      if (prohibitedStyles.size > 0) {
        const gStyles = normalizeCanonicalStyles(item.style).map((s) => normalizePrefText(s));
        if (gStyles.some((s) => prohibitedStyles.has(s))) return true;
      }
      return false;
    };

    const promptCandidateItems = ownedItems.filter((item: any) => {
      if (anchorIdSet.has(item.id)) return true;
      if (!lockedOutfit && !isAtemporalSelected && !isGarmentSeasonEligible(item, effectiveSeasons)) {
        return false;
      }
      if (targetOccasions.every((occ) => isGarmentForbiddenForOccasion(item, occ))) {
        return false;
      }
      if (!lockedOutfit && isItemIndividuallyProhibited(item)) {
        return false;
      }
      return true;
    });
    const rawPoolForPrompt = promptCandidateItems.length > 0 ? promptCandidateItems : ownedItems;

    // Stratified Candidate Pool (supports up to 76 candidates; always guarantees anchor garments)
    let itemsForPrompt = rawPoolForPrompt;
    if (!lockedOutfit && rawPoolForPrompt.length > 76) {
      itemsForPrompt = selectStratifiedCandidatePool({
        eligibleItems: rawPoolForPrompt,
        rotationStats: rotationStatsMap,
        selectedColors,
        isWinterMode,
        isFirstLayerCheck: (g: any) => isWinterFirstLayerGarment(g),
        isSecondLayerCheck: (g: any) => isWinterSecondLayerGarment(g),
        isThirdLayerCheck: (g: any) => isWinterThirdLayerGarment(g),
        relevanceScorer: (item: any) => {
          if (anchorIdSet.has(item.id)) return 999;
          const occScore = Math.max(
            ...targetOccasions.map((occ) => getOccasionStyleWeight(item, occ))
          );
          const colorBonus =
            selectedColors.length > 0 && doesItemMatchSelectedColors(item, selectedColors)
              ? 24
              : 0;
          const avoidPenalty = (learnedProfile.avoidedGarmentIds.get(item.id) || 0) * 0.45;
          return occScore + colorBonus - avoidPenalty;
        },
        maxCandidates: 76,
      });
    } else if (!lockedOutfit && selectedColors.length === 0 && rawPoolForPrompt.length > 1) {
      itemsForPrompt = interleaveByColorFamily(rawPoolForPrompt);
    }

    // Hard guarantee that all anchored garments are included in itemsForPrompt
    if (anchorGarments.length > 0) {
      const presentIds = new Set(itemsForPrompt.map((g: any) => g.id));
      const missingAnchors = anchorGarments.filter((a) => !presentIds.has(a.id));
      if (missingAnchors.length > 0) {
        itemsForPrompt = [...missingAnchors, ...itemsForPrompt.slice(0, Math.max(0, 76 - missingAnchors.length))];
      }
    }

    const availableItems = itemsForPrompt.map((item: any) => {
      const rotStat = rotationStatsMap[item.id];
      const rotPriority = Math.round(
        getGarmentRotationPriority0to100(
          {
            id: item.id,
            name: item.name,
            category: item.category,
            primaryColor: item.primaryColor,
            wearCount: item.wearCount,
          },
          rotationStatsMap
        )
      );
      return {
        id: item.id,
        name: item.name,
        category: item.category,
        subcategory: item.subcategory,
        color: item.primaryColor,
        ...(Array.isArray(item.secondaryColors) && item.secondaryColors.length > 0
          ? { secondaryColors: item.secondaryColors }
          : {}),
        ...(item.pattern && item.pattern !== 'Llis' ? { pattern: item.pattern } : {}),
        ...(item.material ? { material: item.material } : {}),
        style: item.style,
        season: item.season,
        ...(Array.isArray(item.occasions) && item.occasions.length > 0
          ? { occasions: item.occasions }
          : {}),
        ...(item.formality ? { formality: item.formality } : {}),
        ...(item.objectiveTraits ? { objectiveTraits: item.objectiveTraits } : {}),
        ...(item.personalPreference?.scale
          ? { personalPreferenceScale: item.personalPreference.scale }
          : {}),
        ...(item.garmentCompatibility
          ? {
              garmentCompatibility: {
                ...(item.garmentCompatibility.preferredPartnerIds?.length
                  ? { preferredPartnerIds: item.garmentCompatibility.preferredPartnerIds }
                  : {}),
                ...(item.garmentCompatibility.avoidedPartnerIds?.length
                  ? { avoidedPartnerIds: item.garmentCompatibility.avoidedPartnerIds }
                  : {}),
                ...(item.garmentCompatibility.allowDespiteGeneralRule
                  ? { allowDespiteGeneralRule: true }
                  : {}),
              },
            }
          : {}),
        ...(anchorIdSet.has(item.id) ? { isAnchorGarment: true } : {}),
        wearCount: typeof item.wearCount === 'number' ? item.wearCount : 0,
        appearancesInProposals: rotStat?.appearancesInProposals || 0,
        rotationPriority: rotPriority,
        ...(selectedColors.length > 0
          ? { matchesSelectedColor: doesItemMatchSelectedColors(item, selectedColors) }
          : {}),
      };
    });

    // Only transmit genuine personal preferences (never untouched legacy seed defaults like 'Negre')
    const compactCompatibilityRules = (effectivePersonalPrefs.compatibilityMatrix || [])
      .filter((r) => r.state !== 'undefined')
      .slice(0, 24)
      .map((r) => ({
        pair: `${r.categoryA} + ${r.categoryB}`,
        state: r.state,
        ...(r.note ? { note: r.note } : {}),
      }));

    const compactPreferences = {
      preferredColors: effectivePersonalPrefs.colors.preferredColors
        .filter((r) => r.origin === 'manual' || r.level === 'strong_preference')
        .map((r) => r.label || r.key),
      dislikedColors: effectivePersonalPrefs.colors.dislikedColors.map((r) => ({
        color: r.label || r.key,
        level: r.level,
      })),
      preferredGarments: effectivePersonalPrefs.garmentsAndSilhouettes.preferredGarmentTypes.map(
        (r) => r.label || r.key
      ),
      dislikedGarmentTypes: effectivePersonalPrefs.garmentsAndSilhouettes.dislikedGarmentTypes.map(
        (r) => ({ type: r.label || r.key, level: r.level })
      ),
      preferredSilhouettes: effectivePersonalPrefs.garmentsAndSilhouettes.preferredSilhouettes.map(
        (r) => r.label || r.key
      ),
      preferredStyles: effectivePersonalPrefs.styleAndOccasion.preferredStyles.map(
        (r) => r.label || r.key
      ),
      avoidedStyles: effectivePersonalPrefs.styleAndOccasion.avoidedStyles.map((r) => ({
        style: r.label || r.key,
        level: r.level,
      })),
      usualFormality: effectivePersonalPrefs.styleAndOccasion.usualFormality,
      preferredSeasons: preferences?.preferredSeasons,
      allowSocksOverTights:
        effectivePersonalPrefs.layeringPrefs?.allowSocksOverTights !== false,
      compatibilityMatrix: compactCompatibilityRules,
    };

    const inspirationThemes = (Array.isArray(inspirations) ? inspirations : [])
      .slice(0, 6)
      .map((insp: any) => ({
        title: insp.title,
        aestheticStyle: insp.aestheticStyle,
        stylingRule: insp.stylingRule,
      }));

    const langLabel = language === 'ca' ? 'català' : 'català';

    const matchingSummaryForPrompt =
      selectedColors.length > 0 && matchingColorItems.length > 0
        ? matchingColorItems.map((i: any) => ({
            id: i.id,
            name: i.name,
            category: i.category,
            color: i.primaryColor,
          }))
        : [];

    const isAllPalettesMode = selectedColors.length === 0;
    const paletteInstruction =
      selectedColors.length > 0
        ? isSpecificColorMode
          ? `- COLORS ESPECÍFICS SELECCIONATS (FILTRE OBLIGATORI): ${selectedColors.join(', ')}.
  Peces de l'armari que compleixen aquests colors exactes (matchesSelectedColor=true): ${JSON.stringify(matchingSummaryForPrompt)}.
  REQUISIT ESTRICTE: Cada un dels outfits proposats HA D'INCLOURE OBLIGATÒRIAMENT com a mínim 1 peça (i preferiblement 2 o més, especialment peces principals, abrics, calçat o bosses) d'aquesta llista de colors exactes.`
          : `- Paleta de colors seleccionada: ${colorPalette?.label || 'Personalitzada'} (prioritza peces en aquests colors: ${selectedColors.join(', ')}, combinant-les amb neutres compatibles). Peces coincidents: ${JSON.stringify(matchingSummaryForPrompt)}.`
        : `- PALETA DE COLORS («Qualsevol paleta» — EXPLORACIÓ EQUILIBRADA OBLIGATÒRIA):
  Explora TOTES les gammes i paletes de color reals disponibles a l'armari PER IGUAL (neutres càlids com beix/cru/camel/marró, blanc amb texà, blau marí i crema, grisos, verds/oliva/terra, accents com bordeus/vermell/terracota/rosa/mostassa, i també el negre).
  REQUISIT ESTRICTE: NO prioritzis ni repeteixis el negre com a opció segura per defecte (encara que aparegui a preferències o hi hagi més bàsics negres). Com a màxim 1 o 2 propostes d'entre les ${requestedCount} poden ser predominantment negres; la resta han d'explorar activament totes les altres paletes de l'armari.`;

    const prohibitedPairsPrompt = effectivePersonalPrefs.colors.colorPairRules
      .filter((r) => r.state === 'explicitly_prohibited' || r.level === 'explicit_prohibition')
      .map((r) => `${r.colorA} + ${r.colorB}`);
    const rejectedPairsPrompt = effectivePersonalPrefs.colors.colorPairRules
      .filter((r) => r.state === 'rejected' || r.state === 'low_preference')
      .map((r) => `${r.colorA} + ${r.colorB} (${r.state === 'rejected' ? 'rebutjada' : 'poc preferida'})`);
    const preferredPairsPrompt = effectivePersonalPrefs.colors.colorPairRules
      .filter((r) => r.state === 'preferred')
      .map((r) => `${r.colorA} + ${r.colorB}`);

    const colorMatrixLines: string[] = [];
    if (prohibitedPairsPrompt.length > 0) {
      colorMatrixLines.push(
        `- COMBINACIONS DE COLORS PROHIBIDES EXPLÍCITAMENT (MAI les proposis): ${JSON.stringify(prohibitedPairsPrompt)}`
      );
    }
    if (rejectedPairsPrompt.length > 0) {
      colorMatrixLines.push(
        `- Combinacions cromàtiques rebutjades/poc preferides (evita-les, però sense rebutjar cada color per separat): ${JSON.stringify(rejectedPairsPrompt)}`
      );
    }
    if (preferredPairsPrompt.length > 0) {
      colorMatrixLines.push(
        `- Combinacions cromàtiques preferides per la usuària: ${JSON.stringify(preferredPairsPrompt)}`
      );
    }
    if (compactCompatibilityRules.length > 0) {
      colorMatrixLines.push(
        `- Regles de compatibilitat entre categories (respecta 'prohibited' excepte excepció individual declarada a garmentCompatibility): ${JSON.stringify(compactCompatibilityRules)}`
      );
    }
    if (effectivePersonalPrefs.colors.temperaturePref !== 'any') {
      colorMatrixLines.push(
        `- Preferència de temperatura cromàtica: ${effectivePersonalPrefs.colors.temperaturePref}`
      );
    }
    if (effectivePersonalPrefs.colors.contrastPref !== 'any') {
      colorMatrixLines.push(
        `- Preferència de contrast: ${effectivePersonalPrefs.colors.contrastPref}`
      );
    }
    if (effectivePersonalPrefs.colors.monochromeVsMulticolor !== 'any') {
      colorMatrixLines.push(
        `- Preferència monocrom vs multicolor: ${effectivePersonalPrefs.colors.monochromeVsMulticolor}`
      );
    }
    if (effectivePersonalPrefs.colors.patternPref !== 'any') {
      colorMatrixLines.push(
        `- Preferència d'estampats: ${effectivePersonalPrefs.colors.patternPref}`
      );
    }
    const personalPrefsBlock =
      colorMatrixLines.length > 0
        ? `\nMatriu cromàtica, compatibilitat i preferències personals actives:\n${colorMatrixLines.join('\n')}\n`
        : '';

    const hasLearnedFeedback =
      (feedbackHistory?.loved && feedbackHistory.loved.length > 0) ||
      (feedbackHistory?.disliked && feedbackHistory.disliked.length > 0) ||
      learnedProfile.promptRulesSummary.length > 0 ||
      learnedProfile.positiveInsightsSummary.length > 0;

    const feedbackInstruction = hasLearnedFeedback
      ? `
Historial de valoracions reals i aprenentatge de gustos de la usuària (RESPECTA-HO ESTRICTAMENT):
- Outfits que li encanten/agraden (inspira't en les seves combinacions i estil): ${JSON.stringify(
          learnedProfile.positiveInsightsSummary.length > 0
            ? learnedProfile.positiveInsightsSummary
            : feedbackHistory?.loved || []
        )}
- Motius concrets pels quals ha rebutjat propostes anteriors (OBLIGATORI EVITAR repetir aquests patrons, colors, peces o barreges):
${
  learnedProfile.promptRulesSummary.length > 0
    ? learnedProfile.promptRulesSummary.map((r) => `  * ${r}`).join('\n')
    : `  * Combinacions descartades: ${JSON.stringify(feedbackHistory?.disliked || [])}`
}
`
      : '';

    const anchorPromptBlock =
      anchorGarments.length > 0
        ? `
MODE «CREAR OUTFITS A PARTIR DE PEÇA/ES PROTAGONISTA/ES» (INVARIANT ESTRICTE):
La usuària vol outfits construïts obligatòriament al voltant d'aquestes peces fixes:
${JSON.stringify(
  anchorGarments.map((g) => ({
    id: g.id,
    name: g.name,
    category: g.category,
    subcategory: g.subcategory,
    color: g.primaryColor,
  }))
)}
REGLA OBLIGATÒRIA: CADA UN dels outfits proposats HA D'INCLOURE TOTS aquests IDs (${anchorGarmentIds.join(', ')}) dins els seus slots corresponents (mai en treguis ni en substitueixis cap!). Si una peça protagonista pot exercir de 2a o 3a capa (p. ex. càrdigan o americana), varia el seu rol entre propostes quan sigui coherent.
NIVELL DE CREATIVITAT: "${creativityLevel}" (${
            creativityLevel === 'safe'
              ? 'prioritza combinacions molt segures, neutres, d’estil coherent i altament provades'
              : creativityLevel === 'exploratory'
              ? 'explora contrastos estilístics, superposicions i combinacions més inesperades però sempre coherents i respectant totes les regles obligatòries'
              : 'equilibra combinacions naturals i elegants amb propostes fresques i variades'
          }).
`
        : '';

    const swapInstruction =
      lockedOutfit && swapSlot
        ? `
MODE D'ADAPTACIÓ DE PROPOSTA:
La usuària té aquesta proposta actual: ${JSON.stringify(lockedOutfit)}
Vol CANVIAR l'element "${swapSlot}" per una altra peça diferent disponible al seu armari (no repeteixis el mateix ID per a "${swapSlot}").
Si canviar "${swapSlot}" altera l'harmonia cromàtica, d'estil o de formalitat del conjunt, ADAPTA la resta de peces si cal perquè el resultat final continuï sent coherent per a "${occasionLabel}".
Retorna 1 proposta principal adaptada dins l'array "outfits".
${
  dislikedSignatureList.length > 0
    ? `PROHIBIT REPETIR aquestes combinacions rebutjades per la usuària: ${JSON.stringify(dislikedSignatureList.slice(0, 40))}`
    : ''
}
`
        : `
Genera ${requestedCount} propostes d'outfits completes, diferents entre si, aprofitant la varietat real de l'armari (tingues en compte rotationPriority i appearancesInProposals per donar oportunitat a peces poc mostrades NOMÉS quan encaixin de forma coherent).${
            targetOccasions.length > 1
              ? ` Hi ha vàries ocasions seleccionades (${occasionLabel}): distribueix les ${requestedCount} propostes de manera PROPORCIONAL entre totes les ocasions seleccionades i indica al camp "occasion" quina correspon a cada outfit.`
              : ''
          }${
            normalizedStyleFilterList.length > 1
              ? ` Hi ha vàries preferències d'estil seleccionades (${styleFilterLabel}): distribueix les propostes proporcionalment entre aquests estils.`
              : ''
          }
${
  Array.isArray(existingOutfitSignatures) && existingOutfitSignatures.length > 0
    ? `Evita repetir sistemàticament aquestes combinacions ja desades o actualment obertes en pantalla: ${JSON.stringify(existingOutfitSignatures.slice(0, 30))}`
    : ''
}
${
  dislikedSignatureList.length > 0
    ? `PROHIBIT REPETIR aquestes combinacions marcades com a «No m'agrada»: ${JSON.stringify(dislikedSignatureList.slice(0, 40))}`
    : ''
}
`;

    const promptText = `
Ets una estilista personal experta en fons d'armari femení coherent i funcional.
Respon tots els títols, notes i explicacions en ${langLabel}.

${swapInstruction}
${anchorPromptBlock}

Peces reals disponibles a l'armari (USA EXCLUSIVAMENT AQUESTS IDs):
${JSON.stringify(availableItems)}

Preferències de la usuària:
${JSON.stringify(compactPreferences)}
${personalPrefsBlock}
Estils i inspiracions desades per la usuària:
${JSON.stringify(inspirationThemes)}

${feedbackInstruction}

Paràmetres de generació:
- Ocasions seleccionades (CRITERI PRINCIPAL): ${JSON.stringify(targetOccasions)} (el camp "occasion" de cada outfit HA DE SER un d'aquests valors exactes)
- Matriu Estil–Ocasió aplicable:
${occasionMatrixLines}
- Nivells de Formalitat ordenats (1 -> 4): ["Esportiu", "Informal", "Smart casual", "Formal"] (si una peça antiga té formality buit, dedueix-lo amb sentit comú pel tipus de peça, material i estil).
- Temporades seleccionades: ${
      isAtemporalSelected
        ? 'Atemporal — totes les temporades seleccionades (primavera, estiu, tardor, hivern). Combina peces coherents en clima.'
        : `${effectiveSeasons.join(', ')} (les peces amb les 4 temporades seleccionades o atemporals sempre poden participar).`
    }
- Estil filtrat opcional: ${styleFilterLabel || 'Automàtic segons ocasió i matriu'}
- Estils base: ["Minimalista", "Clásico", "Sastrería", "Casual", "Elegante", "Romántico", "Bohemio", "Urbano", "Deportivo"] o qualsevol estil personalitzat definit per la usuària (PROHIBIT usar "Atemporal" o "Preppy").
${paletteInstruction}

REGLES DE COHERÈNCIA OBLIGATÒRIES (A–E) I SISTEMA FLEXIBLE DE CAPES:
A. Adequació a l'ocasió (${occasionLabel}):
   - Cada outfit ha d'encaixar clarament amb una de les ocasions seleccionades (${occasionLabel}) i posar aquest nom exacte a "occasion".
   - Prioritza peces etiquetades amb l'ocasió assignada i/o els estils prioritaris de la matriu.
   - NO utilitzis peces esportives (formality="Esportiu", dessuadores, sabatilles esportives o motxilles) en ocasions formals ("Elegant / Formal" o "Esdeveniments"), excepte accessoris clarament compatibles.
   - NO utilitzis peces estrictament formals (talons, blazers, vestits de còctel) a "Esport / Activitat".
B. Coherència d'estil i sistema flexible de capes contextuals:
   - Prioritza peces que comparteixin almenys un estil dins l'outfit o estils complementaris coherents.
   - 1a CAPA ("topId"): samarretes, tops, camises, bruses, bodies o màniga llarga fina. MAI posis un jersei, dessuadora ni càrdigan com a 1a capa sense peça interior.
   - 2a CAPA ("midLayerId"): jerseis, dessuadores, càrdigans, armilles o sobrecamises sobre una 1a capa (p. ex. samarreta + jersei, samarreta + dessuadora, camisa + càrdigan).
   - 3a CAPA ("outerwearId"): abrics, jaquetes, gabardines/trench, americanes/blazers o fins i tot un càrdigan/americana sobre un jersei fi + 1a capa (p. ex. camisa + jersei fi + càrdigan, samarreta + jersei fi + americana). Respecta sempre l'ordre físic i el volum/pes de les peces.
   - PETOS I PICHIS: Si uses un peto o pichi a "onePieceId", ÉS OBLIGATORI incloure una part superior lleugera a sota a "topId" (camisa o samarreta).${
     isWinterMode
       ? `
   - REGLA OBLIGATÒRIA D'HIVERN EN 3 CAPES (ESTRICTE):
     * 1a CAPA ("topId", OBLIGATORI): camisa, brusa o samarreta fina. PROHIBIT posar un jersei, dessuadora o càrdigan directament a "topId".
     * 2a CAPA ("midLayerId", OBLIGATORI): jersei ("sweater"), càrdigan ("cardigan"), armilla o dessuadora coherent sobre la 1a capa.
     * 3a CAPA ("outerwearId", OBLIGATORI): jaqueta, abric, gabardina o americana/càrdigan exterior apte damunt la 2a capa.
     * Utilitza conjunts de part superior + part inferior (o peto/pichi amb aquestes 3 capes); evita vestits sense 1a i 2a capa.`
       : ''
   }
C. Formalitat:
   - Mantén un nivell de formalitat coherent (mateix nivell o diferència d'1 nivell).
D. Temporada i clima:
   - Prioritza les peces compatibles amb les temporades seleccionades; les peces amb totes les temporades (atemporals) sempre poden participar.
   - PROHIBIT combinar en un mateix outfit peces exclusivament d'hivern (abric de llana, bufanda d'hivern, botes d'hivern) amb peces exclusivament d'estiu (sandàlies, bossa de ràfia).
E. Harmonia visual i completesa:
   - Cada outfit complet ha d'incloure: part superior ("topId") + part inferior ("bottomId"), o peça completa ("onePieceId", amb "topId" obligatori si és peto/pichi), més "footwearId" (obligatori si n'hi ha compatible).${
     isWinterMode
       ? ' En hivern, a més són OBLIGATORIS "topId", "midLayerId" i "outerwearId".'
       : ''
   }
   - BOSSA OPCIONAL: El camp "bagId" és OPCIONAL — inclou una bossa si n'hi ha una de netament compatible i aporta harmonia, o deixa'l a "" si no cal o no encaixa bé.
   - Evita acumular més d'una peça estampada protagonista; busca equilibri entre bàsics i peces destacades.
   - REGLA DE MITGES I MITJONS: PROHIBIT incloure mitges (tights) amb pantalons (trousers/jeans), petos llargs o granota (jumpsuit). Només amb faldilla (skirt), pichi, shorts o vestit (dress) a tardor/hivern. Si la peça base és estampada, les mitges han de ser llises ("Llis"); excepció: faldilla negra admet mitges estampades. SÍ que es permet combinar mitjons per sobre de mitges amb faldilla/vestit/shorts i calçat compatible (botes, botins, mocassins, sabatilles).
   - REGLA BLAU MARÍ + NEGRE: PROHIBIT combinar blau marí i negre en un mateix outfit, A EXCEPCIÓ de les peces texanes/denim o de color texà (el negre SÍ que es pot combinar lliurement amb el color de texà).
   - DETECCIÓ FINA DE COLOR: No barregis variants diferents d'un mateix color dins el mateix outfit (p. ex. marró xocolata vs cognac/camel/talp, blanc pur vs crema, gris clar vs marengo, vermell vs bordeus). Excepció: texans blaus amb altres blaus.
   - ${
       isSpecificColorMode
         ? `COLORS ESPECÍFICS: Cada outfit HA D'INCORPORAR obligatòriament peces amb matchesSelectedColor=true.`
         : isAllPalettesMode
         ? `DIVERSITAT CROMÀTICA OBLIGATÒRIA («Qualsevol paleta»): Reparteix les propostes per igual entre totes les paletes de l'armari sense abusar del negre.`
         : `Respecta prioritàriament la paleta seleccionada si s'ha indicat.`
     }
   - NO INVENTIS MAI peces ni IDs que no existeixin a availableItems. Si no hi ha prou peces compatibles, retorna "outfits": [].
`;

    let parsed: any = { outfits: [] };
    if (process.env.GEMINI_API_KEY) {
      try {
        const response = await callGeminiWithFallback({
          contents: promptText,
          timeoutMs: 8000,
          totalTimeoutMs: 14500,
          gemini4ThinkingLevel: ThinkingLevel.LOW,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                outfits: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      topId: {
                        type: Type.STRING,
                        description: isWinterMode
                          ? 'ID real OBLIGATORI de 1a capa: camisa, brusa o samarreta fina (mai jersei/dessuadora/càrdigan)'
                          : 'ID real de 1a capa (també obligatori sota peto/pichi) o ""',
                      },
                      bottomId: { type: Type.STRING, description: 'ID real de part inferior o "" si uses onePieceId' },
                      onePieceId: { type: Type.STRING, description: 'ID real de vestit/granota/peto o ""' },
                      midLayerId: {
                        type: Type.STRING,
                        description: isWinterMode
                          ? 'ID real OBLIGATORI de 2a capa: jersei, càrdigan, armilla o dessuadora sobre topId'
                          : 'ID real de 2a capa (jersei, dessuadora, càrdigan, americana, sobrecamisa) damunt topId, o ""',
                      },
                      outerwearId: {
                        type: Type.STRING,
                        description: isWinterMode
                          ? 'ID real OBLIGATORI de 3a capa: abric, jaqueta, gabardina, americana o càrdigan exterior'
                          : 'ID real de 3a capa (abric, jaqueta, gabardina, americana o càrdigan exterior) o ""',
                      },
                      footwearId: { type: Type.STRING, description: 'ID real de calçat o ""' },
                      bagId: { type: Type.STRING, description: 'ID real de bossa (opcional) o ""' },
                      accessoryIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                      stylingNote: { type: Type.STRING },
                      style: { type: Type.STRING },
                      occasion: { type: Type.STRING },
                      harmonyReason: { type: Type.STRING },
                    },
                    required: [
                      'title',
                      'topId',
                      'bottomId',
                      'onePieceId',
                      'midLayerId',
                      'outerwearId',
                      'footwearId',
                      'bagId',
                      'accessoryIds',
                      'stylingNote',
                      'style',
                      'occasion',
                      'harmonyReason',
                    ],
                  },
                },
              },
              required: ['outfits'],
            },
          },
        });
        parsed = JSON.parse(response.text || '{}');
      } catch (geminiErr: any) {
        if (isGeminiQuotaOrTransientError(geminiErr)) {
          if (lockedOutfit && swapSlot) {
            const slotKeyMap: Record<string, { field: string; category?: string }> = {
              top: { field: 'topId', category: 'tops' },
              bottom: { field: 'bottomId', category: 'bottoms' },
              one_piece: { field: 'onePieceId', category: 'one_piece' },
              mid_layer: { field: 'midLayerId' },
              outerwear: { field: 'outerwearId', category: 'outerwear' },
              footwear: { field: 'footwearId', category: 'footwear' },
              bag: { field: 'bagId', category: 'bags' },
            };
            const targetMeta = slotKeyMap[swapSlot];
            const ownedByIdLocal = new Map<string, any>(ownedItems.map((i: any) => [i.id, i]));
            if (targetMeta) {
              const currentId = lockedOutfit[targetMeta.field];
              const withoutSlot = resolveOutfitItemsFromIds(
                { ...lockedOutfit, [targetMeta.field]: undefined },
                ownedByIdLocal
              );
              const occ = lockedOutfit.occasion || primaryOccasion;
              const scoredReplacements = ownedItems
                .filter((g: any) => {
                  if (g.id === currentId) return false;
                  if (swapSlot === 'mid_layer') {
                    const validMid = isWinterMode
                      ? isWinterSecondLayerGarment(g)
                      : isOvershirtLayerGarment(g) || isWinterSecondLayerGarment(g);
                    if (!validMid || g.id === lockedOutfit.topId || g.id === lockedOutfit.outerwearId) {
                      return false;
                    }
                  } else if (g.category !== targetMeta.category) {
                    return false;
                  }
                  if (isWinterMode && swapSlot === 'top' && !isWinterFirstLayerGarment(g)) return false;
                  if (isWinterMode && swapSlot === 'outerwear' && !isWinterThirdLayerGarment(g)) return false;
                  if (!canCombineWithOutfit(g, withoutSlot)) return false;
                  const nextOutfit = { ...lockedOutfit, [targetMeta.field]: g.id };
                  const nextItems = [...withoutSlot, g];
                  const val = validateOutfitMandatoryRules({
                    items: nextItems,
                    occasion: occ,
                    effectiveSeasons,
                    selectedColors,
                    isSpecificColorMode,
                    personalPreferences: effectivePersonalPrefs,
                    outfitSignature: nextOutfit,
                    dislikedSet,
                    winterMode: isWinterMode,
                    slots: {
                      top: nextOutfit.topId ? ownedByIdLocal.get(nextOutfit.topId) : undefined,
                      bottom: nextOutfit.bottomId ? ownedByIdLocal.get(nextOutfit.bottomId) : undefined,
                      onePiece: nextOutfit.onePieceId ? ownedByIdLocal.get(nextOutfit.onePieceId) : undefined,
                      midLayer: nextOutfit.midLayerId ? ownedByIdLocal.get(nextOutfit.midLayerId) : undefined,
                      outerwear: nextOutfit.outerwearId ? ownedByIdLocal.get(nextOutfit.outerwearId) : undefined,
                    },
                  });
                  return val.valid;
                })
                .map((g: any) => {
                  const nextOutfit = { ...lockedOutfit, [targetMeta.field]: g.id };
                  const nextItems = [...withoutSlot, g];
                  const sc = scoreOutfitRecommendation({
                    items: nextItems,
                    occasion: occ,
                    effectiveSeasons,
                    selectedColors,
                    isSpecificColorMode,
                    styleFilter,
                    learnedProfile,
                    personalPreferences: effectivePersonalPrefs,
                    rotationStats: rotationStatsMap,
                    outfitSignature: nextOutfit,
                    dislikedSet,
                    winterMode: isWinterMode,
                    creativityLevel,
                  });
                  return { g, score: sc.totalScore };
                })
                .sort((a: any, b: any) => b.score - a.score);

              const replacement = scoredReplacements[0]?.g;
              if (replacement) {
                parsed = {
                  outfits: [
                    {
                      ...lockedOutfit,
                      [targetMeta.field]: replacement.id,
                      harmonyReason: `Adaptat amb ${replacement.name} mantenint la coherència d'estil, preferències i color.`,
                    },
                  ],
                };
              } else {
                parsed = { outfits: [] };
              }
            } else {
              parsed = { outfits: [] };
            }
          } else {
            parsed = { outfits: [] };
          }
        } else {
          throw geminiErr;
        }
      }
    }

    const ownedMap = new Map<string, any>(ownedItems.map((i: any) => [i.id, i]));
    const ownedIdSet = new Set(ownedItems.map((i: any) => i.id));
    const pickValidId = (id?: string) => (id && ownedIdSet.has(id) ? id : undefined);
    const hasAllAnchors = (o: any): boolean => {
      if (!o || anchorGarmentIds.length === 0) return true;
      const present = new Set<string>(
        [
          o.topId,
          o.bottomId,
          o.onePieceId,
          o.midLayerId,
          o.outerwearId,
          o.footwearId,
          o.bagId,
          ...(Array.isArray(o.accessoryIds) ? o.accessoryIds : []),
        ].filter(Boolean)
      );
      return anchorGarmentIds.every((aid) => present.has(aid));
    };

    let cleanOutfits: any[] = (Array.isArray(parsed.outfits) ? parsed.outfits : [])
      .map((o: any) => {
        const rawOcc = o.occasion ? normalizeCanonicalOccasion(o.occasion) : primaryOccasion;
        const resolvedOccasion = targetOccasions.includes(rawOcc) ? rawOcc : primaryOccasion;
        const onePieceId = pickValidId(o.onePieceId);
        let topId = pickValidId(o.topId);
        let midLayerId = pickValidId(o.midLayerId);
        const outerwearId = pickValidId(o.outerwearId);
        if (midLayerId && (midLayerId === topId || midLayerId === outerwearId)) {
          if (anchorIdSet.has(midLayerId)) {
            if (midLayerId === topId) topId = undefined;
          } else {
            midLayerId = undefined;
          }
        }
        // Ensure peto/pichi always carries a top underneath
        const opItem = onePieceId ? ownedMap.get(onePieceId) : undefined;
        if (opItem && isPetoOrPichiGarment(opItem) && !topId) {
          const underTop = ownedItems.find(
            (g: any) =>
              isLightBaseTopForLayering(g) &&
              canCombineWithOutfit(g, [opItem]) &&
              !hasSeasonalWeatherClash([opItem, g]) &&
              (!isAtemporalSelected ? isGarmentSeasonEligible(g, effectiveSeasons) : true)
          );
          if (underTop) topId = underTop.id;
        }
        return {
          title: typeof o.title === 'string' ? o.title.trim() : '',
          topId,
          bottomId: pickValidId(o.bottomId),
          onePieceId,
          midLayerId,
          outerwearId,
          footwearId: pickValidId(o.footwearId),
          bagId: pickValidId(o.bagId),
          accessoryIds: Array.isArray(o.accessoryIds)
            ? o.accessoryIds.filter((id: string) => ownedIdSet.has(id))
            : [],
          stylingNote: typeof o.stylingNote === 'string' ? o.stylingNote.trim() : '',
          style:
            typeof o.style === 'string' &&
            o.style.trim() &&
            o.style.trim().toLowerCase() !== 'atemporal' &&
            o.style.trim().toLowerCase() !== 'preppy'
              ? o.style.trim()
              : styleFilterLabel || matrixEntry.primary[0] || 'Minimalista',
          occasion: resolvedOccasion,
          harmonyReason: typeof o.harmonyReason === 'string' ? o.harmonyReason.trim() : '',
        };
      })
      .map((o: any) => sanitizeOutfitNavyBlackRule(o, ownedItems, isWinterMode, anchorIdSet))
      .map((o: any) =>
        selectedColors.length > 0 && matchingColorItems.length > 0
          ? ensureOutfitMatchesSelectedColors(
              o,
              ownedItems,
              selectedColors,
              lockedOutfit,
              swapSlot,
              rawSeasons,
              anchorIdSet
            )
          : o
      )
      .map((o: any) => {
        if (!o || !isWinterMode) return o;
        const opItem = o.onePieceId ? ownedMap.get(o.onePieceId) : undefined;
        if (opItem && !isPetoOrPichiGarment(opItem)) {
          return null;
        }
        const repaired = { ...o };
        let topItem = repaired.topId ? ownedMap.get(repaired.topId) : undefined;
        let midItem = repaired.midLayerId ? ownedMap.get(repaired.midLayerId) : undefined;
        let owItem = repaired.outerwearId ? ownedMap.get(repaired.outerwearId) : undefined;

        if (topItem && isWinterSecondLayerGarment(topItem) && !isWinterFirstLayerGarment(topItem) && !midItem) {
          repaired.midLayerId = topItem.id;
          midItem = topItem;
          repaired.topId = undefined;
          topItem = undefined;
        }

        const occ = repaired.occasion || primaryOccasion;
        const pickCompatibleLayer = (
          predicate: (g: any) => boolean,
          excludeIds: Set<string>,
          currentOutfit: any
        ) => {
          const contextItems = resolveOutfitItemsFromIds(currentOutfit, ownedMap);
          return ownedItems.find((g: any) => {
            if (excludeIds.has(g.id)) return false;
            if (!predicate(g)) return false;
            if (isGarmentForbiddenForOccasion(g, occ)) return false;
            if (!isAtemporalSelected && !isGarmentSeasonEligible(g, effectiveSeasons)) return false;
            if (!canCombineWithOutfit(g, contextItems)) return false;
            const next = [...contextItems, g];
            if (hasSeasonalWeatherClash(next)) return false;
            if (!areFormalitiesCoherent(next, occ)) return false;
            return true;
          });
        };

        if (!isWinterFirstLayerGarment(topItem)) {
          if (topItem && anchorIdSet.has(topItem.id)) return null;
          const exclude = new Set<string>(
            [repaired.midLayerId, repaired.outerwearId].filter(Boolean)
          );
          const candidateTop = pickCompatibleLayer(isWinterFirstLayerGarment, exclude, {
            ...repaired,
            topId: undefined,
          });
          if (!candidateTop) return null;
          repaired.topId = candidateTop.id;
          topItem = candidateTop;
        }

        if (!isWinterSecondLayerGarment(midItem) || midItem?.id === topItem?.id) {
          if (midItem && anchorIdSet.has(midItem.id)) return null;
          const exclude = new Set<string>(
            [repaired.topId, repaired.outerwearId].filter(Boolean)
          );
          const candidateMid = pickCompatibleLayer(isWinterSecondLayerGarment, exclude, {
            ...repaired,
            midLayerId: undefined,
          });
          if (!candidateMid) return null;
          repaired.midLayerId = candidateMid.id;
          midItem = candidateMid;
        }

        if (!isWinterThirdLayerGarment(owItem, midItem) || owItem?.id === midItem?.id) {
          if (owItem && anchorIdSet.has(owItem.id)) return null;
          const exclude = new Set<string>(
            [repaired.topId, repaired.midLayerId].filter(Boolean)
          );
          const candidateOw = pickCompatibleLayer(
            (g: any) => isWinterThirdLayerGarment(g, midItem),
            exclude,
            {
              ...repaired,
              outerwearId: undefined,
            }
          );
          if (!candidateOw) return null;
          repaired.outerwearId = candidateOw.id;
          owItem = candidateOw;
        }

        return repaired;
      })
      .filter((o: any) => {
        if (!o || !o.title || isOutfitInDislikedList(o, dislikedSet)) return false;
        if (!hasAllAnchors(o)) return false;
        if (o.onePieceId) {
          const opItem = ownedMap.get(o.onePieceId);
          if (opItem && isPetoOrPichiGarment(opItem) && !o.topId) return false;
          if (isWinterMode && opItem && !isPetoOrPichiGarment(opItem)) return false;
        } else if (!o.topId || !o.bottomId) {
          return false;
        }

        const items = resolveOutfitItemsFromIds(o, ownedMap);
        if (items.length === 0) return false;

        // Reconcile matching occasion before running full Phase A validation
        const matchingOccasion =
          [o.occasion, ...targetOccasions].find(
            (occ) =>
              !items.some((g: any) => isGarmentForbiddenForOccasion(g, occ)) &&
              areFormalitiesCoherent(items, occ)
          ) || null;
        if (!matchingOccasion) return false;
        o.occasion = matchingOccasion;

        const slots = {
          top: o.topId ? ownedMap.get(o.topId) : undefined,
          bottom: o.bottomId ? ownedMap.get(o.bottomId) : undefined,
          onePiece: o.onePieceId ? ownedMap.get(o.onePieceId) : undefined,
          midLayer: o.midLayerId ? ownedMap.get(o.midLayerId) : undefined,
          outerwear: o.outerwearId ? ownedMap.get(o.outerwearId) : undefined,
        };

        const layerCheck = validateContextualLayering(slots, items, isWinterMode);
        if (!layerCheck.valid) return false;

        // Phase A: Mandatory Hard Rules (Rules A-E + Contextual Layering + Matrix + Explicit Prohibitions)
        const phaseA = validateOutfitMandatoryRules({
          items,
          occasion: o.occasion,
          effectiveSeasons: lockedOutfit ? ['primavera', 'estiu', 'tardor', 'hivern'] : effectiveSeasons,
          selectedColors,
          isSpecificColorMode,
          personalPreferences: effectivePersonalPrefs,
          outfitSignature: o,
          dislikedSet,
          winterMode: isWinterMode,
          slots,
        });
        return phaseA.valid;
      })
      .map((o: any, idx: number) => {
        const sanitized = sanitizeOutfitAccessoryTights(
          o,
          ownedItems,
          rawSeasons,
          idx,
          effectivePersonalPrefs.layeringPrefs?.allowSocksOverTights !== false
        );
        const sameAsLockedNote =
          lockedOutfit &&
          typeof lockedOutfit.stylingNote === 'string' &&
          sanitized.stylingNote === lockedOutfit.stylingNote.trim();
        const accessoriesChanged =
          (sanitized.accessoryIds || []).join(',') !== (o.accessoryIds || []).join(',');
        if (!sanitized.stylingNote || sameAsLockedNote || accessoriesChanged) {
          const items = resolveOutfitItemsFromIds(sanitized, ownedMap);
          return {
            ...sanitized,
            stylingNote: generateOutfitStylingNotes(items, {
              occasion: sanitized.occasion || primaryOccasion,
              style: sanitized.style,
              seasons: rawSeasons,
              midLayer: sanitized.midLayerId ? ownedMap.get(sanitized.midLayerId) : undefined,
              outerwear: sanitized.outerwearId ? ownedMap.get(sanitized.outerwearId) : undefined,
            }),
          };
        }
        return sanitized;
      })
      .filter((o: any) => hasAllAnchors(o));

    // Reject same-color tone mismatches whenever tone-clean alternatives exist in the wardrobe
    if (!lockedOutfit && cleanOutfits.length > 0) {
      const toneCleanOutfits = cleanOutfits.filter(
        (o: any) => !hasSameColorToneMismatch(resolveOutfitItemsFromIds(o, ownedMap))
      );
      const wardrobeHasToneCleanOption =
        toneCleanOutfits.length > 0 ||
        Boolean(
          precheck?.outfits?.some(
            (o: any) => !hasSameColorToneMismatch(resolveOutfitItemsFromIds(o, ownedMap))
          )
        );
      if (wardrobeHasToneCleanOption) {
        cleanOutfits = toneCleanOutfits;
      }
    }

    // Handle single-slot swap scoring & trace attachment
    if (lockedOutfit) {
      const scoredSwaps = cleanOutfits.map((o: any) => {
        const items = resolveOutfitItemsFromIds(o, ownedMap);
        const sc = scoreOutfitRecommendation({
          items,
          occasion: o.occasion || primaryOccasion,
          effectiveSeasons,
          selectedColors,
          isSpecificColorMode,
          styleFilter,
          learnedProfile,
          personalPreferences: effectivePersonalPrefs,
          rotationStats: rotationStatsMap,
          outfitSignature: o,
          dislikedSet,
          winterMode: isWinterMode,
          creativityLevel,
          selectionReason: 'Adaptació de peça mantenint coherència i gustos personals',
        });
        return { ...o, trace: sc.trace };
      });
      return res.json({
        outfits: scoredSwaps,
        discardedSummary: [],
      });
    }

    // Supplement with deterministic coherent wardrobe generator whenever needed
    // (Request extra pool so shared rankAndSelectCoherentOutfits can enforce semantic deduplication & quality cutoff)
    let deterministicPool: any[] = [];
    if (cleanOutfits.length < requestedCount) {
      const usedSignatures = new Set<string>([
        ...existingSigSet,
        ...cleanOutfits.map((o: any) => getOutfitExactSignature(o)),
      ]);
      const extraResult = buildCoherentOutfits({
        ownedItems,
        occasion: primaryOccasion,
        occasions: targetOccasions,
        effectiveSeasons,
        styleFilter,
        selectedColors,
        isSpecificColorMode,
        dislikedSet,
        existingSignatures: usedSignatures,
        preferredStyle: preferences?.predominantStyle,
        count: Math.max(requestedCount * 2, requestedCount - cleanOutfits.length + 6),
        allowToneMismatchFallback: cleanOutfits.length === 0,
        learnedProfile,
        personalPreferences: effectivePersonalPrefs,
        rotationStats: rotationStatsMap,
        qualityThreshold: DEFAULT_QUALITY_THRESHOLD,
        includeDiagnostics: true,
        anchorGarmentIds,
        creativityLevel,
      });
      deterministicPool = extraResult.outfits;
    }

    const combinedCandidates = [
      ...cleanOutfits.map((o: any) => ({
        outfit: o,
        items: resolveOutfitItemsFromIds(o, ownedMap),
        selectionReason:
          anchorGarments.length > 0
            ? `Proposta creativa amb Gemini centrada en ${anchorGarments.map((g) => g.name).join(' + ')}`
            : 'Proposta creativa amb Gemini validada i puntuada segons les teves preferències',
      })),
      ...deterministicPool.map((o: any) => ({
        outfit: o,
        items: resolveOutfitItemsFromIds(o, ownedMap),
        selectionReason:
          anchorGarments.length > 0
            ? `Proposta determinista centrada en ${anchorGarments.map((g) => g.name).join(' + ')}`
            : 'Proposta del motor determinista personalitzat',
      })),
    ];

    const ranked = rankAndSelectCoherentOutfits({
      candidates: combinedCandidates,
      occasion: primaryOccasion,
      occasions: targetOccasions,
      effectiveSeasons,
      styleFilter,
      selectedColors,
      isSpecificColorMode,
      dislikedSet,
      learnedProfile,
      personalPreferences: effectivePersonalPrefs,
      rotationStats: rotationStatsMap,
      qualityThreshold: DEFAULT_QUALITY_THRESHOLD,
      count: requestedCount,
      anchorGarmentIds,
      creativityLevel,
    });

    const finalOutfits = ranked.selected.map((s) => ({
      ...s.outfit,
      ...(anchorGarmentIds.length > 0 ? { anchorGarmentIds } : {}),
      ...(anchorGarmentIds.length > 0 ? { creativityLevel } : {}),
      trace: s.trace,
    }));

    const validCombosCountByGarmentId = new Map<string, number>();
    const conflictReasonsByGarmentId = new Map<string, string>();
    for (const entry of precheck?.coverageDiagnostics?.entries || []) {
      if (typeof entry.validCombosCount === 'number') {
        validCombosCountByGarmentId.set(entry.garmentId, entry.validCombosCount);
      }
      if (entry.conflictReason) {
        conflictReasonsByGarmentId.set(entry.garmentId, entry.conflictReason);
      }
    }

    const coverageDiagnostics = computeWardrobeCoverageDiagnostics({
      ownedGarments: ownedItems,
      eligibleGarments: rawPoolForPrompt,
      candidatePoolSize: itemsForPrompt.length,
      rotationStats: rotationStatsMap,
      openProposals: finalOutfits.map((o, idx) => ({ ...o, tempId: `gen_${idx}` })),
      dislikedRecords: dislikedRecordsInput,
      validCombosCountByGarmentId,
      conflictReasonsByGarmentId,
    });

    if (finalOutfits.length === 0) {
      return res.json({
        outfits: [],
        insufficientGarmentsNotice:
          precheck?.insufficientReasonCa ||
          (anchorGarments.length > 0
            ? `No hi ha prou peces complementàries compatibles a l'armari per crear combinacions completes amb ${anchorGarments
                .map((g) => `«${g.name}»`)
                .join(' i ')} per a «${occasionLabel}».`
            : `No hi ha prou combinacions amb prou qualitat i coherència per a «${occasionLabel}» segons les teves preferències actuals.`),
        suggestedGap: precheck?.suggestedGap || null,
        coverageDiagnostics,
        discardedSummary: ranked.discardedSummary,
      });
    }

    return res.json({
      outfits: finalOutfits,
      coverageDiagnostics,
      discardedSummary: ranked.discardedSummary,
    });
  } catch (error: any) {
    console.error('Error suggesting outfits:', error);
    return res.status(500).json({
      error: error.message || "No s'han pogut generar propostes d'outfits amb Gemini.",
    });
  }
});

/**
 * Wardrobe Analysis & Conclusions Endpoint (Hybrid: Deterministic Graph + Optional Gemini Editorial Polish)
 */
app.post('/api/gemini/analyze-wardrobe', async (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/json');

  try {
    const {
      garments = [],
      outfits = [],
      dislikedRecords = [],
      preferences = {},
      inspirations = [],
      exploreStyles = [],
      useAi = true,
    } = req.body || {};

    const report = analyzeWardrobeDeterministically({
      garments,
      outfits,
      dislikedRecords,
      preferences,
      inspirations,
      exploreStylesOverride: Array.isArray(exploreStyles) ? exploreStyles : undefined,
    });

    const owned = (Array.isArray(garments) ? garments : []).filter(
      (g: any) => !g.status || g.status === 'owned'
    );

    if (!useAi || !process.env.GEMINI_API_KEY || owned.length < 2) {
      return res.json({ report });
    }

    try {
      const compactInventory = owned.slice(0, 80).map((g: any) => ({
        id: g.id,
        name: g.name,
        category: g.category,
        subcategory: g.subcategory,
        color: g.primaryColor,
        material: g.material,
        style: g.style,
        season: g.season,
        wearCount: g.wearCount || 0,
      }));

      const promptText = `
Ets una assessora personal d'armari càpsula en català.
El teu objectiu NO és vendre ni proposar pressupostos/preus/marques, sinó ajudar la usuària a vestir millor cada dia optimitzant les seves peces reals.
Estil actual i evolució: ${JSON.stringify(report.styleProfile)}
Inventari real (NOMÉS existeixen aquests IDs): ${JSON.stringify(compactInventory)}
Resum determinista calculat:
- Punts forts: ${JSON.stringify(report.worksWell.strongCategories.map((c) => c.title))}
- Peces versàtils: ${JSON.stringify(report.worksWell.versatilePieces.map((v) => ({ id: v.garmentIds[0], title: v.title })))}
- Redundàncies / desequilibris: ${JSON.stringify([...report.toOptimize.redundancies, ...report.toOptimize.imbalances].map((r) => r.title))}
- Peces aïllades: ${JSON.stringify(report.toOptimize.isolatedPieces.map((i) => ({ id: i.garmentId, reason: i.reason })))}
- Combinacions noves trobades: ${JSON.stringify(report.betterUse.unexploredCombos.map((c) => c.title))}
- Mancances justificades: ${JSON.stringify(report.realGaps.map((g) => ({ id: g.id, title: g.title, type: g.gapType })))}

Genera en català natural, directe i pràctic per al dia a dia:
- "headline": 1 frase curta i clara amb la conclusió pràctica principal del seu armari.
- "dailySummary": 2 frases curtes explicant què posar-se més aquesta temporada i què cal tenir present abans de comprar res.
- "styleDiversityNote": 1 frase breu sobre com evolucionar cap als estils que vol explorar sense encasellar-la ni exigir bàsics neutres.
NO inventis peces, colors, preus, marques ni IDs.
`;

      const response = await callGeminiWithFallback({
        contents: promptText,
        timeoutMs: 7500,
        totalTimeoutMs: 12000,
        gemini4ThinkingLevel: ThinkingLevel.LOW,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: { type: Type.STRING },
              dailySummary: { type: Type.STRING },
              styleDiversityNote: { type: Type.STRING },
            },
            required: ['headline', 'dailySummary', 'styleDiversityNote'],
          },
        },
      });

      const polished = JSON.parse(response.text || '{}');
      if (typeof polished.headline === 'string' && polished.headline.trim()) {
        report.headline = polished.headline.trim();
        report.aiEnriched = true;
      }
      if (typeof polished.dailySummary === 'string' && polished.dailySummary.trim()) {
        report.dailySummary = polished.dailySummary.trim();
        report.aiEnriched = true;
      }
      if (typeof polished.styleDiversityNote === 'string' && polished.styleDiversityNote.trim()) {
        report.styleProfile.styleDiversityNote = polished.styleDiversityNote.trim();
      }
    } catch (aiErr) {
      // Fall back cleanly to deterministic report without failing the endpoint
      console.warn('Wardrobe analysis AI polish skipped:', aiErr);
    }

    return res.json({ report });
  } catch (error: any) {
    console.error('Error analyzing wardrobe:', error);
    return res.status(500).json({
      error: error.message || "No s'ha pogut completar l'anàlisi de l'armari.",
    });
  }
});

const STORE_CATALOG_CONFIG: Record<
  string,
  { label: string; domain: string; lang: 'es' | 'en'; buildSearchUrl: (q: string) => string }
> = {
  zara: {
    label: 'Zara',
    domain: 'zara.com',
    lang: 'es',
    buildSearchUrl: (q) => `https://www.zara.com/es/es/search?searchTerm=${encodeURIComponent(q)}`,
  },
  mango: {
    label: 'Mango',
    domain: 'mango.com',
    lang: 'es',
    buildSearchUrl: (q) => `https://shop.mango.com/es/es/search?kw=${encodeURIComponent(q)}`,
  },
  'massimo dutti': {
    label: 'Massimo Dutti',
    domain: 'massimodutti.com',
    lang: 'es',
    buildSearchUrl: (q) => `https://www.massimodutti.com/es/search?searchTerm=${encodeURIComponent(q)}`,
  },
  asos: {
    label: 'ASOS',
    domain: 'asos.com',
    lang: 'es',
    buildSearchUrl: (q) => `https://www.asos.com/es/search/?q=${encodeURIComponent(q)}`,
  },
  cos: {
    label: 'COS',
    domain: 'cos.com',
    lang: 'es',
    buildSearchUrl: (q) => `https://www.cos.com/es-es/search?q=${encodeURIComponent(q)}`,
  },
  arket: {
    label: 'Arket',
    domain: 'arket.com',
    lang: 'en',
    buildSearchUrl: (q) => `https://www.arket.com/en-eu/search?q=${encodeURIComponent(q)}`,
  },
  stradivarius: {
    label: 'Stradivarius',
    domain: 'stradivarius.com',
    lang: 'es',
    buildSearchUrl: (q) => `https://www.stradivarius.com/es/search?searchTerm=${encodeURIComponent(q)}`,
  },
  'pull&bear': {
    label: 'Pull&Bear',
    domain: 'pullandbear.com',
    lang: 'es',
    buildSearchUrl: (q) => `https://www.pullandbear.com/es/search?searchTerm=${encodeURIComponent(q)}`,
  },
  bershka: {
    label: 'Bershka',
    domain: 'bershka.com',
    lang: 'es',
    buildSearchUrl: (q) => `https://www.bershka.com/es/search?searchTerm=${encodeURIComponent(q)}`,
  },
  oysho: {
    label: 'Oysho',
    domain: 'oysho.com',
    lang: 'es',
    buildSearchUrl: (q) => `https://www.oysho.com/es/search?searchTerm=${encodeURIComponent(q)}`,
  },
  'h&m': {
    label: 'H&M',
    domain: 'hm.com',
    lang: 'es',
    buildSearchUrl: (q) => `https://www2.hm.com/es_es/search-results.html?q=${encodeURIComponent(q)}`,
  },
  '& other stories': {
    label: '& Other Stories',
    domain: 'stories.com',
    lang: 'en',
    buildSearchUrl: (q) => `https://www.stories.com/en_eur/search.html?q=${encodeURIComponent(q)}`,
  },
  uniqlo: {
    label: 'Uniqlo',
    domain: 'uniqlo.com',
    lang: 'es',
    buildSearchUrl: (q) => `https://www.uniqlo.com/es/es/search?q=${encodeURIComponent(q)}`,
  },
  sezane: {
    label: 'Sézane',
    domain: 'sezane.com',
    lang: 'en',
    buildSearchUrl: (q) => `https://www.sezane.com/eu/search?q=${encodeURIComponent(q)}`,
  },
  'bimba y lola': {
    label: 'Bimba y Lola',
    domain: 'bimbaylola.com',
    lang: 'es',
    buildSearchUrl: (q) => `https://www.bimbaylola.com/es_es/search?q=${encodeURIComponent(q)}`,
  },
  eseoese: {
    label: 'eseOese',
    domain: 'eseoese.com',
    lang: 'es',
    buildSearchUrl: (q) => `https://www.eseoese.com/search?q=${encodeURIComponent(q)}`,
  },
};

function resolveCatalogConfigs(selectedStores: unknown) {
  const defaultList = ['Zara', 'Mango', 'Massimo Dutti', 'ASOS', 'COS', 'Arket'];
  const requested =
    Array.isArray(selectedStores) && selectedStores.length > 0 ? selectedStores : defaultList;
  const resolved = requested
    .map((s: any) => {
      if (typeof s !== 'string') return null;
      const key = s.trim().toLowerCase();
      if (STORE_CATALOG_CONFIG[key]) return STORE_CATALOG_CONFIG[key];
      const normalized = key.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (STORE_CATALOG_CONFIG[normalized]) return STORE_CATALOG_CONFIG[normalized];
      return {
        label: s.trim(),
        domain: `${normalized.replace(/[^a-z0-9]/g, '')}.com`,
        lang: 'es' as const,
        buildSearchUrl: (q: string) =>
          `https://www.google.com/search?q=${encodeURIComponent(`${s.trim()} ${q}`)}`,
      };
    })
    .filter(Boolean) as Array<{
    label: string;
    domain: string;
    lang: 'es' | 'en';
    buildSearchUrl: (q: string) => string;
  }>;

  return resolved.length > 0
    ? resolved
    : defaultList.map((k) => STORE_CATALOG_CONFIG[k.toLowerCase()]);
}

interface ProductCandidate {
  id: string;
  store: string;
  brand: string;
  name: string;
  price: number | null;
  currency: string;
  color: string;
  imageUrl: string;
  productUrl: string;
  sourceMethod: 'store_api' | 'google_grounding' | 'store_json';
}

async function fetchImageAsInlinePart(
  input?: string,
  timeoutMs: number = 4500
): Promise<{ inlineData: { data: string; mimeType: string } } | null> {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('data:image/')) {
    const match = trimmed.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (match?.[2] && match[2].length < 2_500_000) {
      return {
        inlineData: {
          mimeType: match[1] || 'image/jpeg',
          data: match[2],
        },
      };
    }
    return null;
  }

  if (!/^https?:\/\//i.test(trimmed)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(trimmed, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      },
    });
    if (!resp.ok) return null;
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    if (!ct.startsWith('image/')) return null;
    const buf = Buffer.from(await resp.arrayBuffer());
    if (buf.length === 0 || buf.length > 1_800_000) return null;
    const mimeType = ct.split(';')[0].trim() || 'image/jpeg';
    return {
      inlineData: {
        mimeType:
          mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
        data: buf.toString('base64'),
      },
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function resolveGroundedRedirectUrl(uri: string): Promise<string> {
  if (!uri || !/^https?:\/\//i.test(uri)) return '';
  if (!uri.includes('vertexaisearch.cloud.google.com')) return uri;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const resp = await fetch(uri, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
      },
    });
    const finalUrl = resp.url || uri;
    try {
      await resp.body?.cancel();
    } catch {
      // Ignore cancel error
    }
    return finalUrl.includes('vertexaisearch.cloud.google.com') ? '' : finalUrl;
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

function extractProductIdFromUrl(rawUrl?: string): string {
  if (!rawUrl) return '';
  try {
    const u = new URL(rawUrl);
    const v1 = u.searchParams.get('v1');
    if (v1) return v1;
    const zaraP = u.pathname.match(/-p(\d+)\.html/i);
    if (zaraP?.[1]) return zaraP[1];
    const asosP = u.pathname.match(/\/prd\/(\d+)/i);
    if (asosP?.[1]) return asosP[1];
    return '';
  } catch {
    return '';
  }
}

async function searchZaraCatalog(
  queries: string[],
  excludeUrl?: string
): Promise<ProductCandidate[]> {
  const excludedId = extractProductIdFromUrl(excludeUrl);
  const results: ProductCandidate[] = [];
  const seenUrls = new Set<string>();

  for (const rawQ of queries) {
    const q = rawQ.trim();
    if (!q) continue;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const url = `https://www.zara.com/itxrest/1/search/store/10701/query?query=${encodeURIComponent(
        q
      )}&locale=es_ES&section=WOMAN&offset=0&limit=8`;
      const resp = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
      });
      if (!resp.ok) continue;
      const data: any = await resp.json();
      const items: any[] = Array.isArray(data?.results) ? data.results : [];

      for (const item of items) {
        const content = item?.content;
        if (!content || typeof content !== 'object') continue;
        const seo = content.seo;
        if (!seo?.keyword || !seo?.seoProductId) continue;

        const discernId = String(seo.discernProductId || item.id || '');
        if (excludedId && (discernId === excludedId || String(seo.seoProductId) === excludedId)) {
          continue;
        }

        const productUrl = `https://www.zara.com/es/es/${seo.keyword}-p${seo.seoProductId}.html${
          discernId ? `?v1=${discernId}` : ''
        }`;
        if (seenUrls.has(productUrl)) continue;
        seenUrls.add(productUrl);

        const rawImage = pickInditexImage(content.xmedia);
        const imageUrl = rawImage ? rawImage.replace('{width}', '800') : '';
        if (!imageUrl) continue;

        const price =
          typeof content.price === 'number' && Number.isFinite(content.price) && content.price > 0
            ? Math.round(content.price) / 100
            : null;
        const name = String(content.name || '').trim();
        if (!name) continue;

        const inferred = inferGarmentFromName(name);
        results.push({
          id: `zara_${discernId || seo.seoProductId}`,
          store: 'Zara',
          brand: 'Zara',
          name,
          price,
          currency: 'EUR',
          color: inferred.primaryColor || '',
          imageUrl,
          productUrl,
          sourceMethod: 'store_api',
        });
      }
      if (results.length >= 4) break;
    } catch {
      // Try next fallback query
    } finally {
      clearTimeout(timer);
    }
  }
  return results.slice(0, 6);
}

async function searchAsosCatalog(
  queries: string[],
  excludeUrl?: string
): Promise<ProductCandidate[]> {
  const excludedId = extractProductIdFromUrl(excludeUrl);
  const results: ProductCandidate[] = [];
  const seenIds = new Set<string>();

  for (const rawQ of queries) {
    const q = rawQ.trim();
    if (!q) continue;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const url = `https://www.asos.com/api/product/search/v2/?q=${encodeURIComponent(
        q
      )}&store=ES&lang=es-ES&currency=EUR&limit=8`;
      const resp = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
      });
      if (!resp.ok) continue;
      const data: any = await resp.json();
      const products: any[] = Array.isArray(data?.products) ? data.products : [];

      for (const p of products) {
        const pid = String(p?.id || '');
        if (!pid || seenIds.has(pid) || (excludedId && pid === excludedId)) continue;
        seenIds.add(pid);

        const rawPath = String(p?.url || '').trim();
        if (!rawPath) continue;
        const productUrl = rawPath.startsWith('http')
          ? rawPath
          : `https://www.asos.com/es/${rawPath.replace(/^\/+/, '')}`;

        const rawImg = String(p?.imageUrl || '').trim();
        const imageUrl = rawImg
          ? rawImg.startsWith('http')
            ? rawImg
            : `https://${rawImg.replace(/^\/+/, '')}`
          : '';
        if (!imageUrl) continue;

        const price =
          typeof p?.price?.current?.value === 'number' && Number.isFinite(p.price.current.value)
            ? p.price.current.value
            : null;
        const name = String(p?.name || '').trim();
        if (!name) continue;

        results.push({
          id: `asos_${pid}`,
          store: 'ASOS',
          brand: String(p?.brandName || 'ASOS').trim(),
          name,
          price,
          currency: 'EUR',
          color: String(p?.colour || '').trim(),
          imageUrl,
          productUrl,
          sourceMethod: 'store_api',
        });
      }
      if (results.length >= 4) break;
    } catch {
      // Try next query
    } finally {
      clearTimeout(timer);
    }
  }
  return results.slice(0, 6);
}

function isLikelyProductPageUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    const pathLower = u.pathname.toLowerCase();
    if (
      pathLower === '/' ||
      pathLower.includes('/search') ||
      pathLower.includes('/cerca') ||
      pathLower.includes('/busqueda')
    ) {
      return false;
    }
    if (u.hostname.includes('zara.com') || u.hostname.includes('massimodutti.com')) {
      return /-p\d+\.html|-l\d+/i.test(pathLower) || pathLower.split('/').filter(Boolean).length >= 3;
    }
    if (u.hostname.includes('mango.com')) {
      return /\/p\/|_\d{6,}/i.test(pathLower);
    }
    if (u.hostname.includes('cos.com') || u.hostname.includes('arket.com')) {
      return /\/product\/|-\d{6,}/i.test(pathLower);
    }
    return pathLower.split('/').filter(Boolean).length >= 2;
  } catch {
    return false;
  }
}

async function searchStoresViaGoogleGrounding(
  stores: Array<{ label: string; domain: string; lang: 'es' | 'en' }>,
  esQuery: string,
  enQuery: string,
  visualCriteriaCa: string,
  excludeUrl?: string,
  budgetMs: number = 9500
): Promise<ProductCandidate[]> {
  if (!process.env.GEMINI_API_KEY || stores.length === 0 || budgetMs < 2500) return [];

  const targetStores = stores.filter((s) => s.domain !== 'asos.com');
  if (targetStores.length === 0) return [];

  const siteFilter = targetStores.map((s) => `site:${s.domain}`).join(' OR ');
  const excludedId = extractProductIdFromUrl(excludeUrl);

  const prompt = `
Cerca productes reals actualment disponibles en aquestes botigues en línia de dona (${targetStores
    .map((s) => s.label)
    .join(', ')}) utilitzant Google Search.
Consultes recomanades per cercar:
- Espanyol: "${esQuery}" (${siteFilter})
- Anglès: "${enQuery}" (${siteFilter})
Descripció visual objectiu: ${visualCriteriaCa}

Normes estrictes:
- Retorna EXCLUSIVAMENT pàgines de producte individuals reals (NO pàgines de cerca, NO categories genèriques, NO articles de bloc).
- PROHIBIT inventar preus, títols o URLs. Només retorna productes verificats als resultats de cerca.
- Retorna un JSON array:
[
  {
    "store": "Nom de botiga (p.ex. Mango, Massimo Dutti, COS, Arket, Zara)",
    "name": "Nom real de l'article trobat",
    "price": 89.99,
    "color": "Color si s'indica",
    "productUrl": "URL real trobada als resultats"
  }
]
`;

  try {
    const startedAt = Date.now();
    const resp = await callGeminiWithFallback({
      contents: prompt,
      timeoutMs: Math.min(7000, budgetMs),
      totalTimeoutMs: Math.min(9500, budgetMs),
      config: {
        tools: [{ googleSearch: {} }],
      },
    });

    const groundingChunks: any[] =
      resp.candidates?.[0]?.groundingMetadata?.groundingChunks || [];

    const resolvedChunkMap = await Promise.all(
      groundingChunks.slice(0, 8).map(async (chunk: any) => {
        const rawUri = chunk?.web?.uri;
        const title = String(chunk?.web?.title || '').trim();
        if (!rawUri) return null;
        const realUri = await resolveGroundedRedirectUrl(rawUri);
        if (!realUri || !isLikelyProductPageUrl(realUri)) return null;
        return { uri: realUri, title };
      })
    );

    const validChunks = resolvedChunkMap.filter(Boolean) as Array<{ uri: string; title: string }>;

    let parsedItems: any[] = [];
    try {
      const cleaned = (resp.text || '')
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const firstBracket = cleaned.indexOf('[');
      const lastBracket = cleaned.lastIndexOf(']');
      if (firstBracket >= 0 && lastBracket > firstBracket) {
        const arr = JSON.parse(cleaned.slice(firstBracket, lastBracket + 1));
        if (Array.isArray(arr)) parsedItems = arr;
      }
    } catch {
      parsedItems = [];
    }

    const baseCandidates: Array<{
      matchedStore: { label: string; domain: string; lang: 'es' | 'en' };
      chunkUri: string;
      host: string;
      title: string;
      price: number | null;
      color: string;
    }> = [];
    const seenUrls = new Set<string>();

    for (const chunk of validChunks) {
      let host = '';
      try {
        host = new URL(chunk.uri).hostname.toLowerCase();
      } catch {
        continue;
      }
      const matchedStore = targetStores.find((s) => host.includes(s.domain));
      if (!matchedStore) continue;

      const chunkPid = extractProductIdFromUrl(chunk.uri);
      if (excludedId && chunkPid === excludedId) continue;
      if (seenUrls.has(chunk.uri)) continue;
      seenUrls.add(chunk.uri);

      const matchedParsed = parsedItems.find((p) => {
        if (typeof p?.productUrl === 'string' && p.productUrl === chunk.uri) return true;
        if (
          typeof p?.store === 'string' &&
          p.store.toLowerCase().includes(matchedStore.label.toLowerCase()) &&
          typeof p?.name === 'string' &&
          chunk.title.toLowerCase().includes(p.name.toLowerCase().slice(0, 12))
        ) {
          return true;
        }
        return false;
      });

      const title = cleanProductTitle(
        String(matchedParsed?.name || chunk.title || ''),
        matchedStore.label
      );
      if (!title) continue;

      baseCandidates.push({
        matchedStore,
        chunkUri: chunk.uri,
        host,
        title,
        price: parseNumericPrice(matchedParsed?.price),
        color: typeof matchedParsed?.color === 'string' ? matchedParsed.color.trim() : '',
      });
    }

    const canEnrich = Date.now() - startedAt < budgetMs - 2000;
    const candidates = await Promise.all(
      baseCandidates.slice(0, 6).map(async (entry, idx) => {
        let { title, price, color } = entry;
        let imageUrl = '';
        let sourceMethod: 'google_grounding' | 'store_json' = 'google_grounding';

        if (canEnrich && idx < 4 && isInditexDomain(entry.host)) {
          try {
            const inditexDetails = await Promise.race([
              extractInditexAjaxProduct(new URL(entry.chunkUri)),
              new Promise<null>((r) => setTimeout(() => r(null), 2500)),
            ]);
            if (inditexDetails) {
              sourceMethod = 'store_json';
              if (inditexDetails.name) title = inditexDetails.name;
              if (inditexDetails.price !== null) price = inditexDetails.price;
              if (inditexDetails.color) color = inditexDetails.color;
              if (inditexDetails.imageUrl) imageUrl = inditexDetails.imageUrl;
            }
          } catch {
            // Ignore enrichment failure
          }
        }

        return {
          id: `grounded_${entry.matchedStore.label.toLowerCase().replace(/[^a-z0-9]/g, '')}_${idx}`,
          store: entry.matchedStore.label,
          brand: entry.matchedStore.label,
          name: title,
          price,
          currency: 'EUR',
          color: color || inferGarmentFromName(title).primaryColor || '',
          imageUrl,
          productUrl: entry.chunkUri,
          sourceMethod,
        } satisfies ProductCandidate;
      })
    );

    return candidates;
  } catch {
    return [];
  }
}

function buildDeterministicNativeQueries(title: string, color: string): {
  esQuery: string;
  esFallbackQuery: string;
  enQuery: string;
  enFallbackQuery: string;
} {
  const dictEs: Record<string, string> = {
    abric: 'abrigo',
    abrics: 'abrigos',
    gavardina: 'gabardina',
    jaqueta: 'chaqueta',
    americana: 'americana',
    sobrecamisa: 'sobrecamisa',
    camisa: 'camisa',
    brusa: 'blusa',
    samarreta: 'camiseta',
    jersei: 'jersey',
    càrdigan: 'cardigan',
    cardigan: 'cardigan',
    armilla: 'chaleco',
    dessuadora: 'sudadera',
    pantalons: 'pantalones',
    pantaló: 'pantalon',
    texans: 'vaqueros',
    faldilla: 'falda',
    pantaló_curt: 'shorts',
    vestit: 'vestido',
    granota: 'mono',
    sabatilles: 'zapatillas',
    mocassins: 'mocasines',
    ballarines: 'bailarinas',
    botins: 'botines',
    botes: 'botas',
    sandàlies: 'sandalias',
    sandalies: 'sandalias',
    bossa: 'bolso',
    motxilla: 'mochila',
    cinturó: 'cinturon',
    mocador: 'panuelo',
    bufanda: 'bufanda',
    mitges: 'medias',
    mitjons: 'calcetines',
    ulleres: 'gafas',
    barret: 'sombrero',
    llana: 'lana',
    pell: 'piel',
    cotó: 'algodon',
    lli: 'lino',
    seda: 'seda',
    caixmir: 'cashmere',
    cru: 'crudo',
    beix: 'beige',
    marró: 'marron',
    negre: 'negro',
    negra: 'negro',
    blanc: 'blanco',
    blanca: 'blanco',
    blau: 'azul',
    marí: 'marino',
    verd: 'verde',
    vermell: 'rojo',
    bordeus: 'burdeos',
    gris: 'gris',
    pedra: 'piedra',
    sorra: 'arena',
    camel: 'camel',
    tall: 'corte',
    clàssic: 'clasico',
  };
  const dictEn: Record<string, string> = {
    abric: 'coat',
    gavardina: 'trench coat',
    jaqueta: 'jacket',
    americana: 'blazer',
    camisa: 'shirt',
    brusa: 'blouse',
    samarreta: 't-shirt',
    jersei: 'sweater',
    armilla: 'vest',
    pantalons: 'trousers',
    pantaló: 'trousers',
    texans: 'jeans',
    faldilla: 'skirt',
    vestit: 'dress',
    sabatilles: 'sneakers',
    mocassins: 'loafers',
    ballarines: 'ballerinas',
    botins: 'ankle boots',
    botes: 'boots',
    sandàlies: 'sandals',
    bossa: 'bag',
    cinturó: 'belt',
    bufanda: 'scarf',
    mitges: 'tights',
    llana: 'wool',
    pell: 'leather',
    cotó: 'cotton',
    lli: 'linen',
    cru: 'cream',
    beix: 'beige',
    marró: 'brown',
    negre: 'black',
    negra: 'black',
    blanc: 'white',
    blanca: 'white',
    blau: 'blue',
    marí: 'navy',
    verd: 'green',
    vermell: 'red',
    bordeus: 'burgundy',
    gris: 'grey',
    camel: 'camel',
  };
  const stopWords = new Set(['de', 'del', 'd', 'amb', 'i', 'la', 'el', 'les', 'els', 'per', 'a', 'zw', 'collection']);
  const tokens = `${title} ${color}`
    .toLowerCase()
    .replace(/['’]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !stopWords.has(t));

  const esTokens = Array.from(new Set(tokens.map((t) => dictEs[t] || t))).slice(0, 4);
  const enTokens = Array.from(new Set(tokens.map((t) => dictEn[t] || dictEs[t] || t))).slice(0, 4);
  const esQuery = esTokens.join(' ') || 'abrigo mujer';
  const esFallbackQuery = esTokens.slice(0, 2).join(' ') || esQuery;
  const enQuery = enTokens.join(' ') || 'women coat';
  const enFallbackQuery = enTokens.slice(0, 2).join(' ') || enQuery;
  return { esQuery, esFallbackQuery, enQuery, enFallbackQuery };
}

function interleaveCandidatesByStore(candidates: ProductCandidate[], maxCount: number): ProductCandidate[] {
  const byStore = new Map<string, ProductCandidate[]>();
  for (const c of candidates) {
    const k = c.store.toLowerCase();
    if (!byStore.has(k)) byStore.set(k, []);
    byStore.get(k)!.push(c);
  }
  const queues = Array.from(byStore.values());
  const out: ProductCandidate[] = [];
  let idx = 0;
  while (out.length < maxCount) {
    let pushed = false;
    for (const q of queues) {
      if (idx < q.length) {
        out.push(q[idx]);
        pushed = true;
        if (out.length >= maxCount) break;
      }
    }
    if (!pushed) break;
    idx++;
  }
  return out;
}

async function compareCandidateImagesVisually(params: {
  referenceImagePart: { inlineData: { data: string; mimeType: string } } | null;
  outfitImageParts: Array<{ label: string; part: { inlineData: { data: string; mimeType: string } } }>;
  visualCriteriaCa: string;
  candidates: ProductCandidate[];
  remainingBudgetMs?: number;
}): Promise<AlternativeProductProposalOutput[]> {
  const { referenceImagePart, outfitImageParts, visualCriteriaCa, candidates, remainingBudgetMs = 10000 } = params;
  if (candidates.length === 0) return [];

  const withImages = interleaveCandidatesByStore(
    candidates.filter((c) => Boolean(c.imageUrl)),
    5
  );
  const withoutImages = candidates.filter((c) => !c.imageUrl);

  const scoredResults: AlternativeProductProposalOutput[] = [];
  if (remainingBudgetMs < 4500) {
    withImages.slice(0, 6).forEach((c) => {
      scoredResults.push({
        ...c,
        visualSimilarityScore: null,
        matchReasonCa: 'Article real trobat al catàleg oficial de la botiga.',
      });
    });
    for (const c of withoutImages.slice(0, 3)) {
      scoredResults.push({
        ...c,
        visualSimilarityScore: null,
        matchReasonCa: 'Enllaç directe al producte real localitzat a la botiga.',
      });
    }
    return scoredResults.slice(0, 8);
  }

  const fetchedImages = await Promise.all(
    withImages.map(async (c, idx) => ({
      idx,
      candidate: c,
      part: await fetchImageAsInlinePart(c.imageUrl, 2500),
    }))
  );

  const downloadable = fetchedImages.filter((f) => Boolean(f.part));
  const notDownloadable = fetchedImages
    .filter((f) => !f.part)
    .map((f) => f.candidate)
    .concat(withoutImages);

  if (downloadable.length > 0 && process.env.GEMINI_API_KEY) {
    try {
      const parts: any[] = [];
      if (referenceImagePart) {
        parts.push({ text: 'IMATGE DE REFERÈNCIA (peça objectiu a igualar o trobar alternatives similars):' });
        parts.push(referenceImagePart);
      }
      if (outfitImageParts.length > 0) {
        parts.push({ text: 'PECES REALS DE L\'OUTFIT ACTUAL (han d\'harmonitzar visualment amb la proposta):' });
        for (const og of outfitImageParts.slice(0, 2)) {
          parts.push({ text: og.label });
          parts.push(og.part);
        }
      }

      parts.push({
        text: `
Compara visualment cadascuna de les imatges candidates següents amb ${
          referenceImagePart ? 'la IMATGE DE REFERÈNCIA' : 'la descripció objectiu i les peces de l\'outfit'
        }.
Criteri objectiu: ${visualCriteriaCa}

Per a cada candidat:
- Indica "isRelevant": false NOMÉS si és d'una categoria completament diferent (p. ex. peça d'home o infantil quan es busca dona, o un tipus de peça erroni com pantalons quan es busca abric).
- Calcula "visualSimilarityScore" de 0 a 100 valorant silueta, tall, llargada, coll/solapa, to de color, teixit aparent i coherència estètica.
- Indica "visualColorCa" en català curt (p. ex. "Cru", "Beix sorra", "Marró xocolata") si es veu clarament.
- Redacta "matchReasonCa" (1 frase concisa i útil en català explicant per què encaixa o en què es diferencia visualment).
`,
      });

      downloadable.forEach((entry, i) => {
        parts.push({
          text: `CANDIDAT ${i}: Botiga=${entry.candidate.store} | Nom="${entry.candidate.name}" | Preu=${
            entry.candidate.price !== null ? `${entry.candidate.price}€` : 'N/D'
          } | Color=${entry.candidate.color || 'N/D'}`,
        });
        parts.push(entry.part!);
      });

      const visionResp = await callGeminiWithFallback({
        contents: { parts },
        timeoutMs: Math.min(6000, Math.max(3000, remainingBudgetMs - 1500)),
        totalTimeoutMs: Math.max(3500, remainingBudgetMs - 500),
        gemini4ThinkingLevel: ThinkingLevel.LOW,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              comparisons: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    candidateIndex: { type: Type.INTEGER },
                    isRelevant: { type: Type.BOOLEAN },
                    visualSimilarityScore: { type: Type.NUMBER },
                    visualColorCa: { type: Type.STRING },
                    matchReasonCa: { type: Type.STRING },
                  },
                  required: [
                    'candidateIndex',
                    'isRelevant',
                    'visualSimilarityScore',
                    'matchReasonCa',
                  ],
                },
              },
            },
            required: ['comparisons'],
          },
        },
      });

      const parsed = JSON.parse((visionResp.text || '{}').trim());
      const comparisons: any[] = Array.isArray(parsed?.comparisons) ? parsed.comparisons : [];

      downloadable.forEach((entry, i) => {
        const comp = comparisons.find((x) => Number(x?.candidateIndex) === i);
        if (comp && comp.isRelevant === false) return;
        const score =
          typeof comp?.visualSimilarityScore === 'number' &&
          Number.isFinite(comp.visualSimilarityScore)
            ? Math.max(0, Math.min(100, Math.round(comp.visualSimilarityScore)))
            : 65;

        scoredResults.push({
          ...entry.candidate,
          color:
            entry.candidate.color ||
            (typeof comp?.visualColorCa === 'string' ? comp.visualColorCa.trim() : ''),
          visualSimilarityScore: score,
          matchReasonCa:
            (typeof comp?.matchReasonCa === 'string' && comp.matchReasonCa.trim()) ||
            'Proposta real trobada a la botiga amb coincidència visual.',
        });
      });
    } catch (visionErr: any) {
      if (!isGeminiQuotaOrTransientError(visionErr)) {
        console.warn('Visual comparison fallback to catalog order:', visionErr?.message || visionErr);
      }
      downloadable.forEach((entry) => {
        scoredResults.push({
          ...entry.candidate,
          visualSimilarityScore: null,
          matchReasonCa: 'Article real trobat al catàleg oficial de la botiga.',
        });
      });
    }
  } else {
    withImages.slice(0, 6).forEach((c) => {
      scoredResults.push({
        ...c,
        visualSimilarityScore: null,
        matchReasonCa: 'Article real trobat al catàleg oficial de la botiga.',
      });
    });
  }

  for (const c of notDownloadable.slice(0, 3)) {
    scoredResults.push({
      ...c,
      visualSimilarityScore: null,
      matchReasonCa: 'Enllaç directe al producte real localitzat a la botiga.',
    });
  }

  scoredResults.sort((a, b) => {
    const scoreA = a.visualSimilarityScore ?? (a.imageUrl ? 50 : 10);
    const scoreB = b.visualSimilarityScore ?? (b.imageUrl ? 50 : 10);
    return scoreB - scoreA;
  });

  return scoredResults.slice(0, 8);
}

interface AlternativeProductProposalOutput extends ProductCandidate {
  visualSimilarityScore: number | null;
  matchReasonCa: string;
}

/**
 * Find real store product alternatives with native-language queries + image-first visual comparison
 */
app.post('/api/products/find-alternatives', async (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/json');

  try {
    const {
      title = '',
      category = '',
      subcategory = '',
      color = '',
      cutsAndFeatures = '',
      referenceImageUrl = '',
      productUrl = '',
      selectedStores = ['Zara', 'Mango', 'Massimo Dutti', 'ASOS', 'COS', 'Arket'],
      outfitGarments = [],
    } = req.body;

    if (!title && !referenceImageUrl && !cutsAndFeatures) {
      return res.status(400).json({
        error: 'Cal un nom de peça, descripció o imatge de referència per cercar alternatives.',
      });
    }

    const deadline = Date.now() + 20_000;
    const activeStores = resolveCatalogConfigs(selectedStores);
    const refPart = await fetchImageAsInlinePart(referenceImageUrl, 3000);

    // Step 1: Build native-language store search plan (Spanish + English — NEVER Catalan keywords)
    let esQuery = '';
    let esFallbackQuery = '';
    let enQuery = '';
    let enFallbackQuery = '';
    let visualCriteriaCa = [title, color, cutsAndFeatures].filter(Boolean).join(' · ');

    if (process.env.GEMINI_API_KEY) {
      const planParts: any[] = [];
      if (refPart) {
        planParts.push({ text: 'IMATGE DE REFERÈNCIA DE LA PEÇA:' });
        planParts.push(refPart);
      }
      planParts.push({
        text: `
Analitza aquesta necessitat de roba femenina i genera consultes de cerca EFECTIVES per a cercadors de botigues reals.
Dades disponibles:
- Títol/nom: "${title}"
- Categoria/subcategoria: "${category}" / "${subcategory}"
- Color: "${color}"
- Característiques: "${cutsAndFeatures}"

REGLES CRÍTIQUES:
1. Els cercadors de Zara, Mango, Massimo Dutti, ASOS i COS a Espanya només troben resultats si les paraules clau estan en ESPANYOL (esQuery / esFallbackQuery). El cercador d'Arket només funciona bé en ANGLÈS (enQuery / enFallbackQuery).
2. PROHIBIT posar paraules en català dins esQuery, esFallbackQuery, enQuery o enFallbackQuery (p. ex. usa "abrigo lana cinturon crudo", MAI "abric llana cinturo cru"; usa "mocasines piel marron", MAI "mocassins pell marro"; usa "medias negras", MAI "mitges negres").
3. Fes "esQuery" de 2-4 paraules clares i "esFallbackQuery" de 2 paraules més àmplies (sense marca ni codis de col·lecció com "ZW COLLECTION").
4. Redacta "visualCriteriaCa" en català describint la silueta, el tall, el teixit i el to de color a comparar visualment.
`,
      });

      try {
        const planResp = await callGeminiWithFallback({
          contents: { parts: planParts },
          timeoutMs: 6000,
          totalTimeoutMs: 7500,
          gemini4ThinkingLevel: ThinkingLevel.LOW,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                esQuery: { type: Type.STRING },
                esFallbackQuery: { type: Type.STRING },
                enQuery: { type: Type.STRING },
                enFallbackQuery: { type: Type.STRING },
                visualCriteriaCa: { type: Type.STRING },
              },
              required: [
                'esQuery',
                'esFallbackQuery',
                'enQuery',
                'enFallbackQuery',
                'visualCriteriaCa',
              ],
            },
          },
        });
        const plan = JSON.parse((planResp.text || '{}').trim());
        esQuery = String(plan.esQuery || '').trim();
        esFallbackQuery = String(plan.esFallbackQuery || '').trim();
        enQuery = String(plan.enQuery || '').trim();
        enFallbackQuery = String(plan.enFallbackQuery || '').trim();
        if (plan.visualCriteriaCa) visualCriteriaCa = String(plan.visualCriteriaCa).trim();
      } catch {
        // Fallback smoothly to deterministic Catalan -> Spanish/English fashion dictionary below
      }
    }

    if (!esQuery || !enQuery) {
      const det = buildDeterministicNativeQueries(title, color);
      if (!esQuery) esQuery = det.esQuery;
      if (!esFallbackQuery) esFallbackQuery = det.esFallbackQuery;
      if (!enQuery) enQuery = det.enQuery;
      if (!enFallbackQuery) enFallbackQuery = det.enFallbackQuery;
    }

    // Step 2: Query live store APIs + Google Search Grounding in parallel
    const wantsZara = activeStores.some((s) => s.domain === 'zara.com');
    const wantsAsos = activeStores.some((s) => s.domain === 'asos.com');
    const groundingStores = activeStores.filter(
      (s) => s.domain !== 'asos.com' && s.domain !== 'zara.com'
    );
    const searchBudget = Math.max(3000, deadline - Date.now() - 4500);

    const [zaraHits, asosHits, groundedHits] = await Promise.all([
      wantsZara
        ? searchZaraCatalog([esQuery, esFallbackQuery], productUrl)
        : Promise.resolve([]),
      wantsAsos ? searchAsosCatalog([esQuery, enQuery, esFallbackQuery], productUrl) : Promise.resolve([]),
      searchStoresViaGoogleGrounding(
        groundingStores.length > 0 ? groundingStores : activeStores.slice(0, 3),
        esQuery,
        enQuery,
        visualCriteriaCa,
        productUrl,
        searchBudget
      ),
    ]);

    const allCandidates = [...zaraHits, ...asosHits, ...groundedHits];

    // Step 3: Image-first bootstrap if we didn't start with a reference image
    let effectiveRefPart = refPart;
    let referenceImageUsed = referenceImageUrl || '';
    if (!effectiveRefPart && deadline - Date.now() > 4000) {
      const firstImageCandidate = allCandidates.find((c) => Boolean(c.imageUrl));
      if (firstImageCandidate) {
        const downloadedRef = await fetchImageAsInlinePart(firstImageCandidate.imageUrl, 2500);
        if (downloadedRef) {
          effectiveRefPart = downloadedRef;
          referenceImageUsed = firstImageCandidate.imageUrl;
        }
      }
    }

    const outfitImageParts: Array<{
      label: string;
      part: { inlineData: { data: string; mimeType: string } };
    }> = [];
    if (Array.isArray(outfitGarments) && outfitGarments.length > 0 && deadline - Date.now() > 3500) {
      const fetchedOutfitImgs = await Promise.all(
        outfitGarments.slice(0, 2).map(async (g: any) => {
          const part = await fetchImageAsInlinePart(g?.imageUrl, 2500);
          return part ? { label: `${g?.name || g?.category || 'Peça'} (${g?.primaryColor || ''})`, part } : null;
        })
      );
      for (const item of fetchedOutfitImgs) {
        if (item) outfitImageParts.push(item);
      }
    }

    // Step 4: Visual image comparison across candidates
    const rankedAlternatives = await compareCandidateImagesVisually({
      referenceImagePart: effectiveRefPart,
      outfitImageParts,
      visualCriteriaCa,
      candidates: allCandidates,
      remainingBudgetMs: Math.max(0, deadline - Date.now()),
    });

    const storesOutput = activeStores.map((cfg) => {
      const nativeKeywords = cfg.lang === 'en' ? enQuery : esQuery;
      const storeProductLinks = rankedAlternatives
        .filter((a) => a.store.toLowerCase() === cfg.label.toLowerCase())
        .slice(0, 2)
        .map((a) => ({ title: a.name, uri: a.productUrl }));
      return {
        store: cfg.label,
        searchKeywords: nativeKeywords,
        styleAngle: '',
        directSearchUrl: cfg.buildSearchUrl(nativeKeywords),
        groundedLinks: storeProductLinks,
      };
    });

    return res.json({
      referenceImageUsed,
      visualCriteriaCa,
      esQuery,
      enQuery,
      alternatives: rankedAlternatives,
      stores: storesOutput,
    });
  } catch (error: any) {
    console.error('Error finding product alternatives:', error);
    return res.status(500).json({
      error: error.message || "Error cercant alternatives reals a les botigues.",
    });
  }
});

/**
 * Store Search Inspiration for Missing Outfit Proposal Pieces
 * Generates native-language queries, discovers real products, and compares candidate photos against the outfit
 */
app.post('/api/gemini/inspiration-store-search', async (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/json');

  try {
    const {
      proposalTitle = '',
      proposalStyle = '',
      occasion = '',
      missingSlot = 'footwear',
      outfitGarments = [],
      selectedStores = ['Zara', 'Mango', 'Massimo Dutti', 'ASOS', 'COS', 'Arket'],
      preferences = {},
      mode = 'missing',
      replacingGarment = null,
      mismatchReason = '',
    } = req.body;

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: 'GEMINI_API_KEY no està configurada al servidor.',
      });
    }

    const activeStores = resolveCatalogConfigs(selectedStores);
    const isReplaceMode = mode === 'replace' || Boolean(replacingGarment);
    const keptGarments = (Array.isArray(outfitGarments) ? outfitGarments : []).filter(
      (g: any) => !replacingGarment?.id || g?.id !== replacingGarment.id
    );

    const hasNavyNonJeans = keptGarments.some(
      (g: any) =>
        !isDenimGarment(g) &&
        /mar[íi]|navy/i.test(`${g?.primaryColor || ''} ${g?.name || ''}`)
    );
    const hasBlackNonJeans = keptGarments.some(
      (g: any) =>
        !isDenimGarment(g) &&
        /negr[aeo]|black/i.test(`${g?.primaryColor || ''} ${g?.name || ''}`)
    );

    const colorConstraint = hasNavyNonJeans
      ? "RESTRICCIÓ OBLIGATÒRIA: l'outfit que es manté ja conté blau marí (no texà/denim), així que NO recomanis color negre per a la peça nova/alternativa."
      : hasBlackNonJeans
      ? "RESTRICCIÓ OBLIGATÒRIA: l'outfit que es manté ja conté negre (no texà/denim), així que NO recomanis blau marí (tret que sigui texà/denim; el negre sí combina amb color texà)."
      : '';

    const hasPatternedSkirtOrDress = keptGarments.some(
      (g: any) => (isSkirtOrShortsGarment(g) || isDressGarment(g)) && isPatternedGarment(g)
    );
    const patternConstraint =
      missingSlot === 'tights' && hasPatternedSkirtOrDress
        ? "RESTRICCIÓ D'ESTAMPATS OBLIGATÒRIA: La faldilla o peça principal de l'outfit és estampada, així que les mitges recomanades HAN DE SER LLISES (sense estampats, sense dibuixos ni reixeta)."
        : '';

    const missingSlotLabel =
      missingSlot === 'tights'
        ? 'tights (Accessoris > Mitges)'
        : missingSlot === 'one_piece'
        ? 'one_piece (Peça completa)'
        : missingSlot;

    const outfitImageParts: Array<{
      label: string;
      part: { inlineData: { data: string; mimeType: string } };
    }> = [];
    const deadline = Date.now() + 20_000;
    const fetchedOutfitImgs = await Promise.all(
      keptGarments.slice(0, 2).map(async (g: any) => {
        const part = await fetchImageAsInlinePart(g?.imageUrl, 2500);
        return part
          ? { label: `${g?.name || g?.category} (${g?.primaryColor || ''})`, part }
          : null;
      })
    );
    for (const item of fetchedOutfitImgs) {
      if (item) outfitImageParts.push(item);
    }

    const planParts: any[] = [];
    if (outfitImageParts.length > 0) {
      planParts.push({ text: 'IMATGES REALS DE LES PECES QUE JA FORMEN L\'OUTFIT (QUE ES MANTENEN):' });
      for (const og of outfitImageParts) {
        planParts.push({ text: og.label });
        planParts.push(og.part);
      }
    }

    const replaceInstructionBlock = isReplaceMode && replacingGarment
      ? `
OBJECTIU DE SUBSTITUCIÓ (PEÇA QUE NO ENCAIXA):
- Actualment aquest bloc (${missingSlotLabel}) conté la peça "${replacingGarment.name || 'Peça actual'}" (color: ${replacingGarment.primaryColor || 'desconegut'}, formalitat: ${Array.isArray(replacingGarment.formality) ? replacingGarment.formality.join(', ') || 'no definida' : replacingGarment.formality || 'no definida'}, estil: ${Array.isArray(replacingGarment.style) ? replacingGarment.style.join(', ') : replacingGarment.style || ''}).
- PER QUÈ NO ACABA D'ENCAIXAR: ${mismatchReason || 'La usuària vol adquirir una alternativa més coherent amb la resta del conjunt.'}
- Recomana quina PEÇA ALTERNATIVA concreta hauria d'adquirir per substituir-la i aconseguir un outfit 100% coherent en to exacte, formalitat, estil${occasion ? ` i ocasió (${occasion})` : ''}. Evita repetir el defecte detectat.
`
      : `
OBJECTIU DE COMPLETAMENT:
- Falta la peça del bloc "${missingSlotLabel}". Recomana la peça ideal a adquirir per completar el conjunt${occasion ? ` per a l'ocasió «${occasion}»` : ''}.
`;

    planParts.push({
      text: `
Ets una personal shopper femenina experta en fons d'armari atemporal.
La usuària té una proposta d'outfit titulada "${proposalTitle}" (estil: ${proposalStyle}${occasion ? `, ocasió: ${occasion}` : ''}) amb aquestes peces que es mantenen:
${JSON.stringify(
  keptGarments.map((g: any) => ({
    name: g.name,
    category: g.category,
    subcategory: g.subcategory,
    color: g.primaryColor,
    formality: g.formality || '',
    pattern: g.pattern || 'Llis',
    material: g.material,
  }))
)}

${replaceInstructionBlock}
Preferències de la usuària: ${JSON.stringify({
        predominantStyle: preferences?.predominantStyle,
        favoriteColors: preferences?.favoriteColors,
        avoidedColors: preferences?.avoidedColors,
      })}.
${colorConstraint}
${patternConstraint}

REGLES CRÍTIQUES D'IDIOMA:
- "recommendedPieceName", "recommendedColor", "keyFeatures", "whyItCompletesOutfit" han d'estar en CATALÀ natural.
- "esQuery" i "esFallbackQuery" han d'estar STRICTAMENT en ESPANYOL (per cercar a Zara, Mango, Massimo Dutti, ASOS ES i COS ES; p. ex. "mocasines piel marron", "medias negras mujer", "abrigo lana camel"). MAI posis paraules catalanes a esQuery/esFallbackQuery.
- "enQuery" i "enFallbackQuery" han d'estar STRICTAMENT en ANGLÈS (per cercar a Arket i cerca global; p. ex. "brown leather loafers women", "black sheer tights").
- "storeGuidance[].keywords" ha d'estar en l'idioma natiu de la botiga (Espanyol per Zara/Mango/Massimo Dutti/ASOS/COS; Anglès per Arket).
`,
    });

    let parsed: any = {};
    try {
      const planResp = await callGeminiWithFallback({
        contents: { parts: planParts },
        timeoutMs: 6000,
        totalTimeoutMs: 7500,
        gemini4ThinkingLevel: ThinkingLevel.LOW,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              recommendedPieceName: { type: Type.STRING },
              category: { type: Type.STRING },
              recommendedColor: { type: Type.STRING },
              keyFeatures: { type: Type.STRING },
              whyItCompletesOutfit: { type: Type.STRING },
              esQuery: { type: Type.STRING },
              esFallbackQuery: { type: Type.STRING },
              enQuery: { type: Type.STRING },
              enFallbackQuery: { type: Type.STRING },
              storeGuidance: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    store: { type: Type.STRING },
                    keywords: { type: Type.STRING },
                    styleAngle: { type: Type.STRING },
                  },
                },
              },
            },
            required: [
              'recommendedPieceName',
              'category',
              'recommendedColor',
              'keyFeatures',
              'whyItCompletesOutfit',
              'esQuery',
              'esFallbackQuery',
              'enQuery',
              'enFallbackQuery',
            ],
          },
        },
      });
      parsed = JSON.parse((planResp.text || '{}').trim());
    } catch {
      const fallbackColor = hasNavyNonJeans ? 'Camel / Cru' : 'Negre / Cru';
      const slotDefaults: Record<string, { nameCa: string; cat: string; es: string; en: string }> = {
        footwear: { nameCa: 'Mocassins o botins de pell atemporals', cat: 'footwear', es: 'mocasines piel', en: 'leather loafers women' },
        bag: { nameCa: 'Bossa de pell estructurada', cat: 'bags', es: 'bolso piel', en: 'leather handbag women' },
        outerwear: { nameCa: 'Abric o americana de tall recte', cat: 'outerwear', es: 'abrigo lana', en: 'wool coat women' },
        top: { nameCa: 'Camisa o jersei de punt fi llis', cat: 'tops', es: 'camisa popelin mujer', en: 'cotton shirt women' },
        bottom: { nameCa: 'Pantalons de pinces rectes', cat: 'bottoms', es: 'pantalon pinzas mujer', en: 'tailored trousers women' },
        one_piece: { nameCa: 'Vestit midi de tall net', cat: 'one_piece', es: 'vestido midi mujer', en: 'midi dress women' },
        tights: { nameCa: 'Mitges opaques o semitransparents llises', cat: 'accessories', es: 'medias panty mujer', en: 'black tights women' },
        accessory: { nameCa: 'Cinturó clàssic de pell', cat: 'accessories', es: 'cinturon piel mujer', en: 'leather belt women' },
      };
      const def = slotDefaults[missingSlot] || slotDefaults.accessory;
      parsed = {
        recommendedPieceName: def.nameCa,
        category: def.cat,
        recommendedColor: fallbackColor,
        keyFeatures: 'Disseny net i versàtil per resoldre l\'encaix cromàtic i de formalitat.',
        whyItCompletesOutfit:
          mismatchReason ||
          'Aporta equilibri i coherència amb les peces actuals de l\'outfit.',
        esQuery: def.es,
        esFallbackQuery: def.es,
        enQuery: def.en,
        enFallbackQuery: def.en,
        storeGuidance: [],
      };
    }

    const esQuery = String(parsed.esQuery || '').trim() || 'basico mujer';
    const esFallbackQuery = String(parsed.esFallbackQuery || '').trim() || esQuery;
    const enQuery = String(parsed.enQuery || '').trim() || esQuery;

    // Discover real candidates across selected stores
    const wantsZara = activeStores.some((s) => s.domain === 'zara.com');
    const wantsAsos = activeStores.some((s) => s.domain === 'asos.com');
    const groundingStores = activeStores.filter(
      (s) => s.domain !== 'asos.com' && s.domain !== 'zara.com'
    );
    const searchBudget = Math.max(3000, deadline - Date.now() - 4500);

    const [zaraHits, asosHits, groundedHits] = await Promise.all([
      wantsZara ? searchZaraCatalog([esQuery, esFallbackQuery]) : Promise.resolve([]),
      wantsAsos ? searchAsosCatalog([esQuery, enQuery, esFallbackQuery]) : Promise.resolve([]),
      searchStoresViaGoogleGrounding(
        groundingStores.length > 0 ? groundingStores : activeStores.slice(0, 3),
        esQuery,
        enQuery,
        `${parsed.recommendedPieceName} (${parsed.recommendedColor}): ${parsed.keyFeatures}`,
        undefined,
        searchBudget
      ),
    ]);

    const allCandidates = [...zaraHits, ...asosHits, ...groundedHits];

    // Pick first valid real product photo as visual reference anchor, then compare all candidates visually against it + outfit garments
    let referenceImageUsed = '';
    let referenceImagePart: { inlineData: { data: string; mimeType: string } } | null = null;
    const firstWithImage = allCandidates.find((c) => Boolean(c.imageUrl));
    if (firstWithImage && deadline - Date.now() > 4000) {
      const downloaded = await fetchImageAsInlinePart(firstWithImage.imageUrl, 2500);
      if (downloaded) {
        referenceImagePart = downloaded;
        referenceImageUsed = firstWithImage.imageUrl;
      }
    }

    const rankedAlternatives = await compareCandidateImagesVisually({
      referenceImagePart,
      outfitImageParts,
      visualCriteriaCa: `${parsed.recommendedPieceName} en color ${parsed.recommendedColor}. ${parsed.keyFeatures}`,
      candidates: allCandidates,
      remainingBudgetMs: Math.max(0, deadline - Date.now()),
    });

    const storeGuidanceList: any[] = Array.isArray(parsed.storeGuidance)
      ? parsed.storeGuidance
      : [];

    const storesOutput = activeStores.map((cfg) => {
      const matchedGuidance = storeGuidanceList.find(
        (sg) =>
          typeof sg?.store === 'string' &&
          sg.store.toLowerCase().includes(cfg.label.toLowerCase())
      );
      const nativeFallback = cfg.lang === 'en' ? enQuery : esQuery;
      const queryForStore = matchedGuidance?.keywords?.trim() || nativeFallback;
      const storeLinks = rankedAlternatives
        .filter((a) => a.store.toLowerCase() === cfg.label.toLowerCase())
        .slice(0, 2)
        .map((a) => ({ title: a.name, uri: a.productUrl }));

      return {
        store: cfg.label,
        searchKeywords: queryForStore,
        styleAngle: matchedGuidance?.styleAngle || '',
        directSearchUrl: cfg.buildSearchUrl(queryForStore),
        groundedLinks: storeLinks,
      };
    });

    return res.json({
      recommendedPieceName: parsed.recommendedPieceName || esQuery,
      category: parsed.category || 'accessories',
      recommendedColor: parsed.recommendedColor || '',
      keyFeatures: parsed.keyFeatures || '',
      searchQuery: esQuery,
      enQuery,
      referenceImageUsed,
      whyItCompletesOutfit: parsed.whyItCompletesOutfit || '',
      alternatives: rankedAlternatives,
      stores: storesOutput,
    });
  } catch (error: any) {
    console.error('Error searching store inspiration:', error);
    return res.status(500).json({
      error: error.message || 'Error generating store search inspiration',
    });
  }
});

/**
 * Virtual Try-On Fit & Proportion Assessment (Non-paid multimodal vision)
 */
app.post('/api/gemini/virtual-try-on-assessment', async (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/json');

  try {
    const {
      userPhotoBase64,
      outfitName,
      garmentsSummary = [],
      stylingOptions = {},
      language = 'ca',
    } = req.body;

    if (!userPhotoBase64) {
      return res.status(400).json({ error: 'Cal adjuntar una fotografia personal.' });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: 'GEMINI_API_KEY no està configurada al servidor.',
      });
    }

    const { data: cleanBase64, mimeType } = await resolveImageToBase64(userPhotoBase64);
    const langLabel = language === 'ca' ? 'català' : 'català';

    const promptText = `
Ets una estilista personal experta en assessoria d'imatge femenina.
Analitza la fotografia personal adjunta respectant completament la identitat, anatomia i proporcions reals de la persona.
Avalua com funcionaria el següent outfit real del seu armari sobre ella i els seus ajustos d'estilisme escollits.
Respon en ${langLabel}.

Outfit seleccionat: ${outfitName}
Peces de l'outfit: ${JSON.stringify(garmentsSummary)}
Opcions d'estilisme sol·licitades: ${JSON.stringify(stylingOptions)}

Proporciona:
1. fitAssessment: valoració honesta de com harmonitzen colors, talls i estructura de l'outfit amb la seva foto i proporcions.
2. proportionNotes: com equilibrar la silueta aplicant les opcions escollides (p. ex. camisa per dins/fora, mànigues arromangades, abric obert).
3. stylingTips: llista de 3 recomanacions pràctiques i específiques per portar aquest conjunt amb naturalitat i elegància.
`;

    const response = await callGeminiWithFallback({
      contents: [
        {
          inlineData: {
            mimeType: mimeType || 'image/jpeg',
            data: cleanBase64,
          },
        },
        { text: promptText },
      ],
      timeoutMs: 11000,
      totalTimeoutMs: 20000,
      gemini4ThinkingLevel: ThinkingLevel.LOW,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            fitAssessment: { type: Type.STRING },
            proportionNotes: { type: Type.STRING },
            stylingTips: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['fitAssessment', 'proportionNotes', 'stylingTips'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    return res.json(parsed);
  } catch (error: any) {
    console.error('Error in virtual try-on assessment:', error);
    return res.status(500).json({
      error: error.message || "No s'ha pogut analitzar la prova virtual.",
    });
  }
});

async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        host: '0.0.0.0',
        port: PORT,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MY CAPSULE WARDROBE server running on http://localhost:${PORT}`);
  });
}

startServer();
