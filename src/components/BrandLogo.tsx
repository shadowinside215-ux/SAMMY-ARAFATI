import React, { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db, logFirestoreError, OperationType } from '../lib/firebase';

export const DEFAULT_LOGO_PATH = '/assets/logo.png';

// Module-level cache so Navbar, Footer, and other consumers share one Firestore read per session
let cachedLogoUrl: string | null = null;
let pendingLogoFetch: Promise<string> | null = null;

async function resolveSiteLogoUrl(): Promise<string> {
  if (cachedLogoUrl) return cachedLogoUrl;
  if (!pendingLogoFetch) {
    pendingLogoFetch = getDoc(doc(db, 'settings', 'general'))
      .then((snap) => {
        const data = snap.data();
        const remote = typeof data?.logoUrl === 'string' && data.logoUrl.trim() ? data.logoUrl.trim() : '';
        cachedLogoUrl = remote || DEFAULT_LOGO_PATH;
        return cachedLogoUrl;
      })
      .catch((error) => {
        logFirestoreError(error, OperationType.GET, 'settings/general');
        cachedLogoUrl = DEFAULT_LOGO_PATH;
        return DEFAULT_LOGO_PATH;
      });
  }
  return pendingLogoFetch;
}

export function setCachedSiteLogoUrl(nextUrl: string) {
  cachedLogoUrl = nextUrl || DEFAULT_LOGO_PATH;
  pendingLogoFetch = Promise.resolve(cachedLogoUrl);
  window.dispatchEvent(new CustomEvent('sds-logo-updated', { detail: cachedLogoUrl }));
}

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 'md', className = '' }) => {
  const [logoSrc, setLogoSrc] = useState<string>(cachedLogoUrl || DEFAULT_LOGO_PATH);

  useEffect(() => {
    let mounted = true;
    resolveSiteLogoUrl().then((url) => {
      if (mounted && url) setLogoSrc(url);
    });

    const onUpdated = (e: Event) => {
      const next = (e as CustomEvent<string>).detail;
      if (mounted && typeof next === 'string') {
        setLogoSrc(next || DEFAULT_LOGO_PATH);
      }
    };
    window.addEventListener('sds-logo-updated', onUpdated);
    return () => {
      mounted = false;
      window.removeEventListener('sds-logo-updated', onUpdated);
    };
  }, []);

  const sizeClasses =
    size === 'sm'
      ? 'h-7 w-12 sm:h-8 sm:w-14'
      : size === 'lg'
        ? 'h-12 w-24 sm:h-14 sm:w-28'
        : 'h-8 w-14 sm:h-9 sm:w-16';

  return (
    <span
      className={`relative inline-flex items-center justify-center shrink-0 overflow-hidden select-none ${sizeClasses} ${className}`}
    >
      <img
        src={logoSrc}
        alt="SDS Logo"
        referrerPolicy="no-referrer"
        onError={() => {
          if (logoSrc !== DEFAULT_LOGO_PATH) {
            setLogoSrc(DEFAULT_LOGO_PATH);
          }
        }}
        className="w-full h-full object-cover object-center scale-[1.24] mix-blend-screen brightness-110 contrast-115 drop-shadow-[0_0_10px_rgba(255,0,0,0.65)] transition-transform duration-300 group-hover:scale-[1.3]"
      />
    </span>
  );
};
