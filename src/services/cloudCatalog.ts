import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { getDownloadURL, ref } from 'firebase/storage';
import { SUPPORT_CONTACT } from '../config/contact';
import {
  db,
  handleFirestoreError,
  OperationType,
  storage,
} from '../firebase';
import type {
  GameArtworkTheme,
  GameMetadata,
  PortalRemoteSettings,
  PublishedGameDoc,
} from '../types';

const CLOUD_GAMES_CACHE_KEY = 'skgz_cloud_games_cache_v3';
const PORTAL_SETTINGS_CACHE_KEY = 'skgz_portal_settings_cache_v3';

const DEFAULT_PORTAL_SETTINGS: PortalRemoteSettings = {
  announcementBanner: '',
  welcomeAnnouncement: 'Welcome to Shadow Knight Game Zone',
  welcomeSubtitle: 'Instant 16:9 3D WebGL & Arcade Portal',
  supportWhatsapp: SUPPORT_CONTACT.whatsappDisplay,
  whatsappSupportNumber: SUPPORT_CONTACT.whatsappDisplay,
  maintenanceMode: false,
  maintenanceMessage:
    'Shadow Knight Game Zone is currently deploying a scheduled arena upgrade. Back online shortly.',
};

export function sanitizeHttpsUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (trimmed.length < 4 || trimmed.length > 4096) return null;

  // Allow safe root-relative local assets like /logo.png
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

async function resolveCloudStorageOrHttpsUrl(rawUrl: unknown): Promise<string | null> {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 4096) return null;

  if (trimmed.startsWith('https://') || (trimmed.startsWith('/') && !trimmed.startsWith('//'))) {
    return sanitizeHttpsUrl(trimmed);
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('blob:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('http://')
  ) {
    return null;
  }

  // Resolve Firebase Storage gs:// URI or relative bucket path
  try {
    const storageRef = ref(storage, trimmed);
    const downloadUrl = await getDownloadURL(storageRef);
    return sanitizeHttpsUrl(downloadUrl);
  } catch {
    return null;
  }
}

function extractTimestampMs(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value > 1e12 ? value : value * 1000;
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value.trim());
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (value && typeof value === 'object') {
    if ('toMillis' in value && typeof (value as Timestamp).toMillis === 'function') {
      return (value as Timestamp).toMillis();
    }
    if ('toDate' in value && typeof (value as Timestamp).toDate === 'function') {
      return (value as Timestamp).toDate().getTime();
    }
    if ('seconds' in value && typeof (value as { seconds?: unknown }).seconds === 'number') {
      return (value as { seconds: number }).seconds * 1000;
    }
  }
  return 0;
}

function normalizeTimestamp(value: unknown): string {
  const ms = extractTimestampMs(value);
  return ms > 0 ? new Date(ms).toISOString() : new Date(0).toISOString();
}

function inferArtworkTheme(category: string): GameArtworkTheme {
  const lower = category.toLowerCase();
  if (lower.includes('racing') || lower.includes('drift')) return 'apex-drift';
  if (lower.includes('2-player') || lower.includes('multi') || lower.includes('duel')) {
    return 'neon-duel';
  }
  if (lower.includes('reflex') || lower.includes('arcade') || lower.includes('puzzle')) {
    return 'reflex-arena';
  }
  if (lower.includes('surviv')) return 'void-survivor';
  return 'chrono-slayer';
}

function looksLikeApkUrl(url: string): boolean {
  return /\.apk(?:$|\?|#|&)/i.test(url);
}

function resolveAspectRatio(data: Record<string, unknown>): '9:16' | '16:9' {
  const rawAspect =
    typeof data.aspectRatio === 'string' ? data.aspectRatio.trim().toLowerCase() : '';
  const rawOrient =
    typeof data.orientation === 'string' ? data.orientation.trim().toLowerCase() : '';
  const rawLayout =
    typeof data.screenMode === 'string' ? data.screenMode.trim().toLowerCase() : '';

  if (
    rawAspect.includes('9:16') ||
    rawAspect.includes('portrait') ||
    rawOrient.includes('9:16') ||
    rawOrient.includes('portrait') ||
    rawLayout.includes('9:16') ||
    rawLayout.includes('portrait') ||
    data.isPortraitOnly === true ||
    data.isLandscapeOnly === false
  ) {
    return '9:16';
  }
  return '16:9';
}

function toCloudGameMetadata(docData: PublishedGameDoc): GameMetadata {
  const hasWebBundle = Boolean(docData.gameBundleUrl && !looksLikeApkUrl(docData.gameBundleUrl));
  const versionSuffix = docData.versionName ? ` · ${docData.versionName}` : '';
  const aspectRatio: '9:16' | '16:9' =
    docData.aspectRatio === '9:16' || docData.isLandscapeOnly === false ? '9:16' : '16:9';
  const orientationLabel = aspectRatio === '9:16' ? '9:16 Portrait' : '16:9 Landscape';

  return {
    id: docData.id,
    title: docData.title,
    subtitle: docData.subtitle || `By ${docData.creatorStudio}${versionSuffix}`,
    description:
      docData.description ||
      `Official release by ${docData.creatorStudio}. Play directly in ${orientationLabel} mode on Shadow Knight Game Zone.`,
    category: docData.category,
    status: hasWebBundle ? 'playable' : 'coming-soon',
    isCommunityGame: true,
    isSpotlight: Boolean(docData.isSpotlight),
    isActive: docData.isActive !== false,
    creatorStudio: docData.creatorStudio,
    thumbnailUrl: docData.thumbnailUrl,
    versionName: docData.versionName,
    gameUrl: docData.gameUrl,
    gameBundleUrl: hasWebBundle ? docData.gameBundleUrl : undefined,
    isLandscapeOnly: aspectRatio === '16:9',
    aspectRatio,
    legalRightsVerified: docData.legalRightsVerified,
    createdAt: docData.createdAt,
    createdAtMs: docData.createdAtMs,
    orientation: orientationLabel,
    players: docData.category.toLowerCase().includes('2-player') ? '2 Players' : '1 Player',
    controlsSummary: 'Touch & Keyboard · Sandboxed WebGL / HTML5 Stage',
    artworkTheme: inferArtworkTheme(docData.category),
    accentColor: docData.isSpotlight || docData.accentColor === 'crimson' ? 'crimson' : 'cyan',
    releaseWindow: docData.versionName || 'Live Release',
    rating:
      typeof docData.rating === 'number' && docData.rating >= 0 && docData.rating <= 5
        ? docData.rating
        : 4.9,
    activePlayersLabel: docData.versionName || docData.activePlayersLabel || 'Live Release',
    xpRewardMultiplier:
      typeof docData.xpRewardMultiplier === 'number' &&
      docData.xpRewardMultiplier >= 0.5 &&
      docData.xpRewardMultiplier <= 5
        ? docData.xpRewardMultiplier
        : 1.5,
  };
}

export function loadCachedCloudGames(): GameMetadata[] {
  try {
    const raw = localStorage.getItem(CLOUD_GAMES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PublishedGameDoc[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.id === 'string' && typeof item.title === 'string')
      .map(toCloudGameMetadata);
  } catch {
    return [];
  }
}

function saveCachedCloudGames(docs: PublishedGameDoc[]): void {
  try {
    localStorage.setItem(CLOUD_GAMES_CACHE_KEY, JSON.stringify(docs));
  } catch {
    // Ignore localStorage quota failures
  }
}

export function loadCachedPortalSettings(): PortalRemoteSettings {
  try {
    const raw = localStorage.getItem(PORTAL_SETTINGS_CACHE_KEY);
    if (!raw) return DEFAULT_PORTAL_SETTINGS;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return normalizePortalSettings(parsed);
  } catch {
    return DEFAULT_PORTAL_SETTINGS;
  }
}

function saveCachedPortalSettings(settings: PortalRemoteSettings): void {
  try {
    localStorage.setItem(PORTAL_SETTINGS_CACHE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore localStorage quota failures
  }
}

function normalizeSupportContact(rawValue: unknown): string {
  if (typeof rawValue !== 'string') return DEFAULT_PORTAL_SETTINGS.supportWhatsapp;
  const trimmed = rawValue.trim();
  if (!trimmed) return DEFAULT_PORTAL_SETTINGS.supportWhatsapp;
  if (trimmed.startsWith('https://wa.me/') || trimmed.startsWith('https://api.whatsapp.com/')) {
    return trimmed.slice(0, 256);
  }
  if (/^\+?[0-9\s\-()]{6,24}$/.test(trimmed)) {
    return trimmed.slice(0, 32);
  }
  return DEFAULT_PORTAL_SETTINGS.supportWhatsapp;
}

function normalizePortalSettings(raw: Record<string, unknown>): PortalRemoteSettings {
  const hasAnnouncementBanner = typeof raw.announcementBanner === 'string';
  const announcementBanner = hasAnnouncementBanner
    ? (raw.announcementBanner as string).trim().slice(0, 240)
    : typeof raw.welcomeAnnouncement === 'string' &&
      raw.welcomeAnnouncement.trim() !== DEFAULT_PORTAL_SETTINGS.welcomeAnnouncement
    ? raw.welcomeAnnouncement.trim().slice(0, 240)
    : '';

  const welcomeAnnouncement =
    typeof raw.welcomeAnnouncement === 'string' && raw.welcomeAnnouncement.trim().length >= 2
      ? raw.welcomeAnnouncement.trim().slice(0, 140)
      : DEFAULT_PORTAL_SETTINGS.welcomeAnnouncement;

  const welcomeSubtitle =
    typeof raw.welcomeSubtitle === 'string' && raw.welcomeSubtitle.trim().length > 0
      ? raw.welcomeSubtitle.trim().slice(0, 200)
      : DEFAULT_PORTAL_SETTINGS.welcomeSubtitle;

  const supportWhatsapp = normalizeSupportContact(raw.supportWhatsapp ?? raw.whatsappSupportNumber);

  const maintenanceMode = Boolean(raw.maintenanceMode);
  const maintenanceMessage =
    typeof raw.maintenanceMessage === 'string' && raw.maintenanceMessage.trim().length > 0
      ? raw.maintenanceMessage.trim().slice(0, 300)
      : DEFAULT_PORTAL_SETTINGS.maintenanceMessage;

  return {
    announcementBanner,
    welcomeAnnouncement,
    welcomeSubtitle,
    supportWhatsapp,
    whatsappSupportNumber: supportWhatsapp,
    maintenanceMode,
    maintenanceMessage,
    updatedAt: raw.updatedAt ? normalizeTimestamp(raw.updatedAt) : undefined,
  };
}

export function mergeCatalogWithBuiltIn(
  builtInGames: GameMetadata[],
  cloudGames: GameMetadata[]
): GameMetadata[] {
  const seenIds = new Set(builtInGames.map((g) => g.id));
  const uniqueCloudGames = cloudGames.filter((g) => !seenIds.has(g.id));
  const playableBuiltIn = builtInGames.filter((g) => g.status === 'playable');
  const comingSoonBuiltIn = builtInGames.filter((g) => g.status !== 'playable');
  return [...playableBuiltIn, ...uniqueCloudGames, ...comingSoonBuiltIn];
}

function isTransientConnectionError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  if (code === 'unavailable' || code === 'deadline-exceeded') {
    return true;
  }
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    return (
      msg.includes('unavailable') ||
      msg.includes('client is offline') ||
      msg.includes('could not reach cloud firestore backend')
    );
  }
  return false;
}

export function subscribeToPublishedGames(
  onUpdate: (games: GameMetadata[]) => void
): () => void {
  const cached = loadCachedCloudGames();
  if (cached.length > 0) {
    onUpdate(cached);
  }

  const publishedPath = 'published_games';
  // Query only by isActive == true and sort by createdAt in JS so no composite index is required
  const gamesQuery = query(collection(db, publishedPath), where('isActive', '==', true));

  let active = true;
  let unsubscribeSnapshot: (() => void) | null = null;
  let onlineListener: (() => void) | null = null;

  const startListener = () => {
    if (!active || unsubscribeSnapshot) return;

    unsubscribeSnapshot = onSnapshot(
      gamesQuery,
      async (snapshot) => {
        try {
          const resolvedDocs = await Promise.all(
            snapshot.docs.map(async (snap) => {
              const data = snap.data() as Record<string, unknown>;
              const id =
                typeof data.id === 'string' && data.id.trim().length > 0
                  ? data.id.trim()
                  : snap.id;
              const title =
                typeof data.title === 'string' ? data.title.trim().slice(0, 100) : '';
              if (!title || data.isActive !== true) return null;

              const creatorStudio =
                typeof data.creatorStudio === 'string' && data.creatorStudio.trim()
                  ? data.creatorStudio.trim().slice(0, 80)
                  : 'Shadow Knight Studio';

              const category =
                typeof data.category === 'string' && data.category.trim()
                  ? data.category.trim().slice(0, 48)
                  : '3D Action';

              const versionName =
                typeof data.versionName === 'string' && data.versionName.trim()
                  ? data.versionName.trim().slice(0, 32)
                  : undefined;

              const [gameUrl, bundleUrl, thumbUrl] = await Promise.all([
                resolveCloudStorageOrHttpsUrl(data.gameUrl),
                resolveCloudStorageOrHttpsUrl(data.gameBundleUrl),
                resolveCloudStorageOrHttpsUrl(data.thumbnailUrl),
              ]);

              const effectiveBundleUrl =
                bundleUrl || (gameUrl && !looksLikeApkUrl(gameUrl) ? gameUrl : undefined);

              const createdAtMs = extractTimestampMs(data.createdAt);
              const aspectRatio = resolveAspectRatio(data);

              const normalizedDoc: PublishedGameDoc = {
                id,
                title,
                creatorStudio,
                category,
                subtitle:
                  typeof data.subtitle === 'string' ? data.subtitle.trim().slice(0, 120) : undefined,
                description:
                  typeof data.description === 'string'
                    ? data.description.trim().slice(0, 500)
                    : undefined,
                thumbnailUrl: thumbUrl || '',
                versionName,
                isSpotlight: data.isSpotlight === true,
                isActive: true,
                gameUrl: gameUrl || undefined,
                gameBundleUrl: effectiveBundleUrl,
                isLandscapeOnly: aspectRatio === '16:9',
                aspectRatio,
                legalRightsVerified: data.legalRightsVerified === true,
                accentColor: data.accentColor === 'crimson' ? 'crimson' : 'cyan',
                rating: typeof data.rating === 'number' ? data.rating : 4.9,
                activePlayersLabel:
                  typeof data.activePlayersLabel === 'string'
                    ? data.activePlayersLabel.trim().slice(0, 40)
                    : undefined,
                xpRewardMultiplier:
                  typeof data.xpRewardMultiplier === 'number' ? data.xpRewardMultiplier : 1.5,
                createdAt: normalizeTimestamp(data.createdAt),
                createdAtMs,
              };

              return normalizedDoc;
            })
          );

          if (!active) return;

          const validDocs = resolvedDocs
            .filter((item): item is PublishedGameDoc => item !== null)
            .sort((a, b) => b.createdAtMs - a.createdAtMs);

          saveCachedCloudGames(validDocs);
          onUpdate(validDocs.map(toCloudGameMetadata));
        } catch (error) {
          console.warn('Cloud game resolution fallback to local cache:', error);
          if (active) {
            onUpdate(loadCachedCloudGames());
          }
        }
      },
      (error) => {
        if (!isTransientConnectionError(error)) {
          try {
            handleFirestoreError(error, OperationType.LIST, publishedPath);
          } catch {
            // Fall through to localStorage fallback below
          }
        }
        if (active) {
          onUpdate(loadCachedCloudGames());
        }
      }
    );
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine && typeof window !== 'undefined') {
    onlineListener = () => {
      startListener();
    };
    window.addEventListener('online', onlineListener, { once: true });
  } else {
    startListener();
  }

  return () => {
    active = false;
    if (onlineListener && typeof window !== 'undefined') {
      window.removeEventListener('online', onlineListener);
      onlineListener = null;
    }
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
  };
}

export function subscribeToPortalSettings(
  onUpdate: (settings: PortalRemoteSettings) => void
): () => void {
  onUpdate(loadCachedPortalSettings());

  const configPath = 'portal_settings/config';
  const configRef = doc(db, 'portal_settings', 'config');

  let active = true;
  let unsubscribeSnapshot: (() => void) | null = null;
  let onlineListener: (() => void) | null = null;

  const startListener = () => {
    if (!active || unsubscribeSnapshot) return;

    unsubscribeSnapshot = onSnapshot(
      configRef,
      (snapshot) => {
        if (!snapshot.exists()) {
          return;
        }
        const normalized = normalizePortalSettings(snapshot.data() as Record<string, unknown>);
        saveCachedPortalSettings(normalized);
        onUpdate(normalized);
      },
      (error) => {
        if (!isTransientConnectionError(error)) {
          try {
            handleFirestoreError(error, OperationType.GET, configPath);
          } catch {
            // Fall through to localStorage fallback below
          }
        }
        if (active) {
          onUpdate(loadCachedPortalSettings());
        }
      }
    );
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine && typeof window !== 'undefined') {
    onlineListener = () => {
      startListener();
    };
    window.addEventListener('online', onlineListener, { once: true });
  } else {
    startListener();
  }

  return () => {
    active = false;
    if (onlineListener && typeof window !== 'undefined') {
      window.removeEventListener('online', onlineListener);
      onlineListener = null;
    }
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
  };
}

export { DEFAULT_PORTAL_SETTINGS };
