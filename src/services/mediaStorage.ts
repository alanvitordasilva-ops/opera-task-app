import { MediaCategory, TaskAttachment } from '../types/index.ts';
import { SupabaseService } from './supabaseService.ts';

const DB_NAME = 'operatask_media_store_v1';
const STORE_NAME = 'media_blobs';
const DB_VERSION = 1;

// Limites máximos por categoria em bytes
export const MEDIA_LIMITS = {
  image: {
    maxBytes: 25 * 1024 * 1024, // 25 MB
    label: '25 MB',
    types: [
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif',
      'image/heic',
      'image/heif',
      'image/avif',
    ],
    extensions: ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif', '.avif'],
  },
  video: {
    maxBytes: 100 * 1024 * 1024, // 100 MB
    label: '100 MB',
    types: ['video/mp4', 'video/quicktime', 'video/webm'],
    extensions: ['.mp4', '.mov', '.webm'],
  },
  audio: {
    maxBytes: 15 * 1024 * 1024, // 15 MB
    label: '15 MB',
    types: [
      'audio/mpeg',
      'audio/mp3',
      'audio/wav',
      'audio/m4a',
      'audio/x-m4a',
      'audio/ogg',
      'audio/webm',
    ],
    extensions: ['.mp3', '.wav', '.m4a', '.ogg', '.webm'],
  },
};

// Formatação amigável de bytes
export function formatBytes(bytes: number, decimals: number = 1): string {
  if (!bytes || bytes <= 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

// Identifica se uma URL é local/temporária e inválida entre sessões ou dispositivos
export function isEphemeralLocalUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  return /^(blob:|file:|content:|capacitor:|ph:|assets-library:)/i.test(trimmed);
}

// Identifica de forma robusta se um anexo é imagem (mesmo quando mediaCategory não está preenchido)
export function isImageAttachment(att?: Partial<TaskAttachment> | null): boolean {
  if (!att) return false;
  if (att.mediaCategory === 'image') return true;
  const mime = String(att.type || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  const url = String(att.url || '').toLowerCase();
  if (url.startsWith('data:image/')) return true;
  const name = String(att.name || '').toLowerCase();
  const cleanUrl = url.split('?')[0];
  return MEDIA_LIMITS.image.extensions.some(
    (ext) => name.endsWith(ext) || cleanUrl.endsWith(ext)
  );
}

// Detecção da categoria do arquivo
export function detectMediaCategory(file: File): MediaCategory | null {
  const type = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();

  if (type.startsWith('image/') || MEDIA_LIMITS.image.extensions.some((ext) => name.endsWith(ext))) {
    return 'image';
  }
  if (type.startsWith('video/') || MEDIA_LIMITS.video.extensions.some((ext) => name.endsWith(ext))) {
    return 'video';
  }
  if (type.startsWith('audio/') || MEDIA_LIMITS.audio.extensions.some((ext) => name.endsWith(ext))) {
    return 'audio';
  }
  return 'document';
}

// Infere MIME type seguro quando o navegador mobile omite file.type
function resolveMimeType(file: File, category: MediaCategory): string {
  if (file.type && file.type.trim()) return file.type.trim();
  const lower = (file.name || '').toLowerCase();
  if (category === 'image') {
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.webp')) return 'image/webp';
    if (lower.endsWith('.gif')) return 'image/gif';
    if (lower.endsWith('.avif')) return 'image/avif';
    if (lower.endsWith('.heic')) return 'image/heic';
    if (lower.endsWith('.heif')) return 'image/heif';
    return 'image/jpeg';
  }
  if (category === 'video') {
    if (lower.endsWith('.mov')) return 'video/quicktime';
    if (lower.endsWith('.webm')) return 'video/webm';
    return 'video/mp4';
  }
  if (category === 'audio') {
    if (lower.endsWith('.wav')) return 'audio/wav';
    if (lower.endsWith('.m4a')) return 'audio/mp4';
    if (lower.endsWith('.ogg')) return 'audio/ogg';
    if (lower.endsWith('.webm')) return 'audio/webm';
    return 'audio/mpeg';
  }
  return 'application/octet-stream';
}

// Validação de tipo e tamanho antes do envio
export function validateMediaFile(file: File): {
  valid: boolean;
  error?: string;
  category?: MediaCategory;
} {
  const category = detectMediaCategory(file);

  if (!category || category === 'document') {
    return {
      valid: false,
      error: `Formato "${file.type || file.name.split('.').pop()}" não suportado. Envie fotos (JPG, PNG, WEBP, GIF), vídeos (MP4, MOV, WEBM) ou áudios (MP3, WAV, M4A, OGG).`,
    };
  }

  const limits = MEDIA_LIMITS[category];
  if (file.size > limits.maxBytes) {
    return {
      valid: false,
      error: `O arquivo "${file.name}" tem ${formatBytes(file.size)}, excedendo o limite de ${limits.label} para ${
        category === 'image' ? 'imagens' : category === 'video' ? 'vídeos' : 'áudios'
      }.`,
      category,
    };
  }

  return { valid: true, category };
}

// Converte Blob/File em Data URL (base64)
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Falha ao ler dados do arquivo.'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('Erro de leitura de arquivo.'));
    reader.readAsDataURL(blob);
  });
}

// Compressão inteligente de imagens grandes no navegador (mantém compatibilidade iOS/Android/Web)
export async function compressImageIfNeeded(
  file: File | Blob,
  options?: { maxDim?: number; quality?: number; forceReencode?: boolean }
): Promise<{ blob: Blob; mimeType: string; wasCompressed: boolean }> {
  const maxWidth = options?.maxDim ?? 1920;
  const maxHeight = options?.maxDim ?? 1920;
  const quality = options?.quality ?? 0.85;
  const forceReencode = Boolean(options?.forceReencode);
  const originalMime = file.type || 'image/jpeg';

  // GIFs animados não são recomprimidos para preservar animação
  if (!forceReencode && (originalMime === 'image/gif' || file.size < 1.2 * 1024 * 1024)) {
    return { blob: file, mimeType: originalMime, wasCompressed: false };
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let width = img.naturalWidth || img.width;
      let height = img.naturalHeight || img.height;

      if (!width || !height) {
        resolve({ blob: file, mimeType: originalMime, wasCompressed: false });
        return;
      }

      if (width > maxWidth || height > maxHeight) {
        if (width > height) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        } else {
          width = Math.round((width * maxHeight) / height);
          height = maxHeight;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');

      if (!ctx) {
        resolve({ blob: file, mimeType: originalMime, wasCompressed: false });
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);
      const targetMime =
        !forceReencode && originalMime === 'image/png' ? 'image/png' : 'image/jpeg';

      canvas.toBlob(
        (blob) => {
          if (blob && (forceReencode || blob.size < file.size)) {
            resolve({ blob, mimeType: targetMime, wasCompressed: true });
          } else {
            resolve({ blob: file, mimeType: originalMime, wasCompressed: false });
          }
        },
        targetMime,
        quality
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ blob: file, mimeType: originalMime, wasCompressed: false });
    };

    img.src = objectUrl;
  });
}

// Inicialização segura do IndexedDB (cache local complementar offline)
function openIndexedDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB não suportado'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Cache em memória de URLs resolvidas (evita chamadas repetidas de signed URL e leaks)
const objectUrlCache = new Map<string, string>();
const resolvedCloudUrlCache = new Map<string, { url: string; expiresAt: number }>();

export interface UploadAttachmentContext {
  workspaceId?: string;
  projectId?: string;
  taskId?: string;
}

export const MediaStorageService = {
  // Salva blob no IndexedDB apenas como cache local complementar
  async saveMedia(id: string, blob: Blob): Promise<void> {
    try {
      const db = await openIndexedDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(blob, id);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.warn('Falha ao salvar cache local no IndexedDB:', e);
    }
  },

  // Recupera blob do IndexedDB (recuperação de anexos legados ou offline)
  async getMediaBlob(id: string): Promise<Blob | null> {
    try {
      const db = await openIndexedDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(id);
        req.onsuccess = () => resolve((req.result as Blob) || null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return null;
    }
  },

  // Obtém uma URL funcional para exibição/reprodução (nuvem, assinada renovada ou cache IndexedDB)
  async resolveDisplayUrl(
    attachment: TaskAttachment,
    options?: { forceSignedRefresh?: boolean }
  ): Promise<string | null> {
    if (!attachment) return null;

    const forceRefresh = Boolean(options?.forceSignedRefresh);
    const cacheKey = `${attachment.id}:${attachment.storagePath || attachment.url || ''}`;

    // Se há uma URL renovada em cache válida e não foi forçado refresh, reutiliza
    if (!forceRefresh) {
      const cached = resolvedCloudUrlCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.url;
      }
    }

    const rawUrl = (attachment.url || attachment.thumbnailUrl || '').trim();
    const parsedLocation =
      attachment.storageBucket && attachment.storagePath
        ? { bucket: attachment.storageBucket, path: attachment.storagePath }
        : SupabaseService.parseStorageLocation(rawUrl);

    // Caso 1: Erro anterior na URL pública/assinada -> tenta renovar URL assinada no Supabase Storage
    if (forceRefresh && parsedLocation) {
      const freshUrl = await SupabaseService.getFreshAttachmentUrl(
        parsedLocation.bucket,
        parsedLocation.path,
        true
      );
      if (freshUrl && !isEphemeralLocalUrl(freshUrl)) {
        resolvedCloudUrlCache.set(cacheKey, {
          url: freshUrl,
          expiresAt: Date.now() + 1000 * 60 * 60 * 6, // 6h em memória
        });
        return freshUrl;
      }
    }

    // Caso 2: URL já é persistente e válida (https://, http://, /api/media/, data:)
    if (!forceRefresh && !isEphemeralLocalUrl(rawUrl)) {
      return rawUrl;
    }

    // Caso 3: Anexo tinha storageBucket/storagePath mas URL vazia ou blob: legado -> busca URL na nuvem
    if (parsedLocation) {
      const cloudUrl = await SupabaseService.getFreshAttachmentUrl(
        parsedLocation.bucket,
        parsedLocation.path,
        forceRefresh
      );
      if (cloudUrl && !isEphemeralLocalUrl(cloudUrl)) {
        resolvedCloudUrlCache.set(cacheKey, {
          url: cloudUrl,
          expiresAt: Date.now() + 1000 * 60 * 60 * 6,
        });
        return cloudUrl;
      }
    }

    // Caso 4: Recuperação de anexo legado salvo em blob: no mesmo dispositivo via IndexedDB
    if (objectUrlCache.has(attachment.id)) {
      return objectUrlCache.get(attachment.id)!;
    }
    const localBlob = await this.getMediaBlob(attachment.id);
    if (localBlob) {
      const recoveredUrl = URL.createObjectURL(localBlob);
      objectUrlCache.set(attachment.id, recoveredUrl);
      return recoveredUrl;
    }

    return null;
  },

  // Compatibilidade com chamadas antigas
  async getMediaUrl(id: string, fallbackUrl?: string): Promise<string> {
    if (fallbackUrl && !isEphemeralLocalUrl(fallbackUrl)) {
      return fallbackUrl;
    }
    if (objectUrlCache.has(id)) {
      return objectUrlCache.get(id)!;
    }
    const blob = await this.getMediaBlob(id);
    if (blob) {
      const url = URL.createObjectURL(blob);
      objectUrlCache.set(id, url);
      return url;
    }
    return fallbackUrl && !isEphemeralLocalUrl(fallbackUrl) ? fallbackUrl : '';
  },

  // Exclui mídia do Supabase Storage (se aplicável), cache local e IndexedDB
  async deleteMedia(id: string, attachment?: Partial<TaskAttachment> | null): Promise<void> {
    if (objectUrlCache.has(id)) {
      const url = objectUrlCache.get(id);
      if (url && url.startsWith('blob:')) {
        URL.revokeObjectURL(url);
      }
      objectUrlCache.delete(id);
    }

    for (const key of Array.from(resolvedCloudUrlCache.keys())) {
      if (key.startsWith(`${id}:`)) {
        resolvedCloudUrlCache.delete(key);
      }
    }

    // Remove do Supabase Storage caso possua referência de bucket/caminho
    const location =
      attachment?.storageBucket && attachment?.storagePath
        ? { bucket: attachment.storageBucket, path: attachment.storagePath }
        : SupabaseService.parseStorageLocation(attachment?.url);

    if (location) {
      SupabaseService.deleteCardAttachment(location.bucket, location.path).catch(() => {});
    }

    try {
      const db = await openIndexedDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.delete(id);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      console.warn('Falha ao deletar mídia do IndexedDB:', e);
    }
  },

  /**
   * Processa e envia o arquivo para armazenamento persistente na nuvem (Supabase Storage),
   * com fallback via servidor (/api/media/upload) e fallback inline comprimido para imagens.
   * NUNCA salva URL temporária `blob:` ou caminho local no card.
   */
  async processAndStoreFile(
    file: File,
    onProgress?: (percent: number) => void,
    context?: UploadAttachmentContext
  ): Promise<TaskAttachment> {
    const { valid, error, category } = validateMediaFile(file);
    if (!valid || !category) {
      throw new Error(error || 'Arquivo inválido');
    }

    onProgress?.(15);

    let processedBlob: Blob = file;
    let mimeType = resolveMimeType(file, category);
    let bytes = file.size;
    let size = formatBytes(bytes);

    if (category === 'image') {
      const compressionResult = await compressImageIfNeeded(file);
      processedBlob = compressionResult.blob;
      mimeType = compressionResult.mimeType || mimeType;
      bytes = processedBlob.size;
      size = formatBytes(bytes);
    }

    onProgress?.(40);

    const attachmentId = `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    // Salva cópia local no IndexedDB como cache rápido offline
    await this.saveMedia(attachmentId, processedBlob);

    let finalUrl = '';
    let storageBucket: string | undefined;
    let storagePath: string | undefined;
    let storageProvider: TaskAttachment['storageProvider'];

    // 1. Caminho principal: Upload direto para o Supabase Storage (bucket card-attachments)
    if (SupabaseService.isConfigured()) {
      onProgress?.(60);
      const sbUpload = await SupabaseService.uploadCardAttachment(processedBlob, {
        attachmentId,
        fileName: file.name,
        contentType: mimeType,
        workspaceId: context?.workspaceId,
        projectId: context?.projectId,
        taskId: context?.taskId,
      });

      if (sbUpload.success && sbUpload.url && !isEphemeralLocalUrl(sbUpload.url)) {
        finalUrl = sbUpload.url;
        storageBucket = sbUpload.storageBucket;
        storagePath = sbUpload.storagePath;
        storageProvider = 'supabase';
      }
    }

    // 2. Fallback via rota de servidor (/api/media/upload):
    //    - Se o servidor tiver SUPABASE_SERVICE_ROLE_KEY, cria o bucket automaticamente e envia ao Supabase Storage
    //    - Em ambiente de desenvolvimento/self-hosted, persiste o arquivo no servidor e retorna /api/media/<arquivo>
    if (!finalUrl && processedBlob.size <= 24 * 1024 * 1024) {
      onProgress?.(78);
      try {
        const base64Data = await blobToDataUrl(processedBlob);
        const response = await fetch('/api/media/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            attachmentId,
            fileName: file.name,
            contentType: mimeType,
            base64Data,
            workspaceId: context?.workspaceId,
            projectId: context?.projectId,
            taskId: context?.taskId,
          }),
        });
        if (response.ok) {
          const payload = await response.json();
          if (payload?.success && payload?.url && !isEphemeralLocalUrl(payload.url)) {
            finalUrl = payload.url;
            storageBucket = payload.storageBucket;
            storagePath = payload.storagePath;
            storageProvider = payload.storageProvider || 'server';
          }
        }
      } catch (serverErr) {
        console.warn('[MediaStorageService] Upload via /api/media/upload indisponível:', serverErr);
      }
    }

    // 3. Fallback persistente para imagens caso Storage e servidor estejam offline:
    //    Converte para Data URL compactada (funciona após reload e sincroniza entre Web/iOS/Android)
    if (!finalUrl && category === 'image') {
      onProgress?.(90);
      try {
        const compact = await compressImageIfNeeded(processedBlob, {
          maxDim: 1280,
          quality: 0.78,
          forceReencode: mimeType !== 'image/gif',
        });
        const dataUrl = await blobToDataUrl(compact.blob);
        if (dataUrl && dataUrl.startsWith('data:image/')) {
          finalUrl = dataUrl;
          bytes = compact.blob.size;
          size = formatBytes(bytes);
          mimeType = compact.mimeType || mimeType;
          storageProvider = 'inline';
        }
      } catch (inlineErr) {
        console.warn('[MediaStorageService] Falha no fallback inline de imagem:', inlineErr);
      }
    }

    // 4. Se for vídeo/áudio grande sem servidor/Supabase disponível, falha explicitamente em vez de salvar blob: quebrado
    if (!finalUrl || isEphemeralLocalUrl(finalUrl)) {
      throw new Error(
        'Não foi possível salvar o arquivo na nuvem. Verifique a conexão com o Supabase Storage (bucket "card-attachments") e tente novamente.'
      );
    }

    onProgress?.(100);

    return {
      id: attachmentId,
      name: file.name,
      url: finalUrl,
      size,
      bytes,
      type: mimeType,
      mediaCategory: category,
      uploadedAt: new Date().toISOString(),
      thumbnailUrl: category === 'image' ? finalUrl : undefined,
      storageBucket,
      storagePath,
      storageProvider,
    };
  },
};
