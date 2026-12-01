import React, { useEffect, useState, useCallback } from 'react';
import { ImageOff, RefreshCw, Loader2 } from 'lucide-react';
import { TaskAttachment } from '../types/index.ts';
import { MediaStorageService, isEphemeralLocalUrl } from '../services/mediaStorage.ts';

interface AttachmentImageProps {
  attachment: TaskAttachment;
  alt?: string;
  className?: string;
  containerClassName?: string;
  style?: React.CSSProperties;
  variant?: 'cover' | 'preview' | 'lightbox';
  loading?: 'lazy' | 'eager';
  allowRetryButton?: boolean;
  onResolvedUrl?: (url: string) => void;
}

export const AttachmentImage: React.FC<AttachmentImageProps> = ({
  attachment,
  alt,
  className = 'w-full h-full object-cover',
  containerClassName = 'relative w-full h-full flex items-center justify-center overflow-hidden',
  style,
  variant = 'preview',
  loading = 'lazy',
  allowRetryButton = false,
  onResolvedUrl,
}) => {
  const initialDirectUrl =
    attachment?.url && !isEphemeralLocalUrl(attachment.url)
      ? attachment.url
      : attachment?.thumbnailUrl && !isEphemeralLocalUrl(attachment.thumbnailUrl)
      ? attachment.thumbnailUrl
      : '';

  const [resolvedSrc, setResolvedSrc] = useState<string>(initialDirectUrl);
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>(
    initialDirectUrl ? 'loading' : 'loading'
  );
  const [retriedSigned, setRetriedSigned] = useState(false);

  const resolveUrl = useCallback(
    async (forceSignedRefresh: boolean) => {
      if (!attachment) {
        setStatus('error');
        return;
      }

      setStatus('loading');
      try {
        const nextUrl = await MediaStorageService.resolveDisplayUrl(attachment, {
          forceSignedRefresh,
        });

        if (nextUrl) {
          setResolvedSrc(nextUrl);
          onResolvedUrl?.(nextUrl);
        } else {
          setResolvedSrc('');
          setStatus('error');
        }
      } catch {
        setResolvedSrc('');
        setStatus('error');
      }
    },
    [attachment, onResolvedUrl]
  );

  useEffect(() => {
    let active = true;
    setRetriedSigned(false);

    const direct =
      attachment?.url && !isEphemeralLocalUrl(attachment.url)
        ? attachment.url
        : attachment?.thumbnailUrl && !isEphemeralLocalUrl(attachment.thumbnailUrl)
        ? attachment.thumbnailUrl
        : '';

    if (direct) {
      setResolvedSrc(direct);
      setStatus('loading');
      onResolvedUrl?.(direct);
      return () => {
        active = false;
      };
    }

    setStatus('loading');
    MediaStorageService.resolveDisplayUrl(attachment, { forceSignedRefresh: false })
      .then((nextUrl) => {
        if (!active) return;
        if (nextUrl) {
          setResolvedSrc(nextUrl);
          onResolvedUrl?.(nextUrl);
        } else {
          setResolvedSrc('');
          setStatus('error');
        }
      })
      .catch(() => {
        if (!active) return;
        setResolvedSrc('');
        setStatus('error');
      });

    return () => {
      active = false;
    };
  }, [attachment?.id, attachment?.url, attachment?.thumbnailUrl, attachment?.storagePath]);

  const handleImageLoad = () => {
    setStatus('loaded');
  };

  const handleImageError = async () => {
    // Tenta automaticamente uma vez renovar URL assinada (bucket privado/expirado) ou recuperar do IndexedDB
    if (!retriedSigned) {
      setRetriedSigned(true);
      const refreshed = await MediaStorageService.resolveDisplayUrl(attachment, {
        forceSignedRefresh: true,
      });
      if (refreshed && refreshed !== resolvedSrc) {
        setResolvedSrc(refreshed);
        onResolvedUrl?.(refreshed);
        setStatus('loading');
        return;
      }
    }
    setStatus('error');
  };

  const handleManualRetry = (e: React.MouseEvent) => {
    e.stopPropagation();
    setRetriedSigned(false);
    resolveUrl(true);
  };

  const isLegacyBlobError =
    status === 'error' &&
    isEphemeralLocalUrl(attachment?.url) &&
    !attachment?.storagePath;

  return (
    <div className={containerClassName}>
      {/* Placeholder animado enquanto a imagem carrega */}
      {status === 'loading' && (
        <div
          className={`absolute inset-0 flex items-center justify-center ${
            variant === 'lightbox'
              ? 'bg-slate-900/60 text-slate-300'
              : 'bg-slate-100 dark:bg-slate-800/90 animate-pulse text-slate-400'
          }`}
          aria-hidden="true"
        >
          <Loader2
            className={`${
              variant === 'cover' ? 'w-4 h-4' : variant === 'lightbox' ? 'w-7 h-7' : 'w-5 h-5'
            } animate-spin opacity-70`}
          />
        </div>
      )}

      {/* Imagem real com tratamento consistente em Web, Android e iOS */}
      {resolvedSrc && status !== 'error' && (
        <img
          src={resolvedSrc}
          alt={alt || attachment.name || 'Imagem anexada'}
          loading={loading}
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
          style={style}
          onLoad={handleImageLoad}
          onError={handleImageError}
          className={`${className} transition-opacity duration-200 ${
            status === 'loaded' ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {/* Fallback visual claro em caso de erro (nunca deixa espaço em branco invisível) */}
      {status === 'error' && (
        <div
          className={`w-full h-full flex flex-col items-center justify-center text-center px-2 py-1.5 gap-1 ${
            variant === 'lightbox'
              ? 'text-slate-300 bg-slate-900/70 min-h-[220px] rounded-xl border border-slate-700/70 px-6 py-8'
              : 'text-slate-500 dark:text-slate-400 bg-slate-100/90 dark:bg-slate-800/80'
          }`}
        >
          <ImageOff
            className={`${
              variant === 'cover'
                ? 'w-4 h-4'
                : variant === 'lightbox'
                ? 'w-8 h-8 text-slate-400'
                : 'w-5 h-5'
            } opacity-75 shrink-0`}
          />
          <span
            className={`${
              variant === 'cover'
                ? 'text-[9px] leading-tight'
                : variant === 'lightbox'
                ? 'text-xs'
                : 'text-[11px]'
            } font-medium max-w-[240px] truncate`}
          >
            {isLegacyBlobError
              ? variant === 'cover'
                ? 'Foto local expirada'
                : 'Imagem antiga salva apenas localmente — anexe novamente'
              : variant === 'cover'
              ? 'Imagem indisponível'
              : 'Não foi possível carregar a imagem'}
          </span>

          {allowRetryButton && !isLegacyBlobError && (
            <button
              type="button"
              onClick={handleManualRetry}
              className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-100 border border-slate-200 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-600 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Tentar novamente</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
