import { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';
import { apiUrl } from '../lib/runtimeOrigin.ts';

interface PrivatePhotoImgProps {
  url: string;
  alt: string;
  authToken?: string | null;
  className?: string;
}

export function PrivatePhotoImg({ url, alt, authToken = null, className = '' }: PrivatePhotoImgProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    setFailed(false);
    setObjectUrl(null);

    const headers: Record<string, string> = {};
    if (authToken) {
      headers.Authorization = `Bearer ${authToken}`;
    }

    void fetch(apiUrl(url), {
      credentials: 'include',
      headers,
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return res.blob();
      })
      .then((blob) => {
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [url, authToken]);

  if (failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex items-center justify-center gap-1.5 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#111113] px-3 py-2 text-xs text-[#52525B] dark:text-[#A1A1AA] ${className}`}
      >
        <ImageOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Photo unavailable</span>
      </div>
    );
  }

  if (!objectUrl) {
    return (
      <div
        aria-label={`Loading ${alt}`}
        className={`h-24 w-24 rounded-xl border border-[#E4E4E7] dark:border-[#27272A] bg-[#F4F4F5] dark:bg-[#111113] animate-pulse ${className}`}
      />
    );
  }

  return <img src={objectUrl} alt={alt} className={className} />;
}
