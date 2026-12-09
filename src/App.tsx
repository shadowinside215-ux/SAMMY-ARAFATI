import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Routes, Route } from 'react-router-dom';
import Lenis from 'lenis';
import { AnimatePresence, motion } from 'motion/react';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { FuturisticCanvas, IntroStage, WarpVisualState } from './three/FuturisticCanvas';
import { PortalTabVisualSpec } from './three/proceduralTextures';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { Hero } from './components/Hero';
import { AboutMe } from './components/AboutMe';
import { ProjectsShowcase } from './components/ProjectsShowcase';
import { Services } from './components/Services';
import { ContactTerminal } from './components/ContactTerminal';
import { Footer } from './components/Footer';
import { prefersReducedMotion } from './three/webglUtils';

const AdminDashboard = lazy(() =>
  import('./components/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const AdminLogin = lazy(() =>
  import('./components/admin/AdminLogin').then((m) => ({ default: m.AdminLogin }))
);

const Portfolio = () => {
  const { t, isRtl } = useLanguage();
  const scrollProgressRef = useRef(0);
  const lenisRef = useRef<Lenis | null>(null);
  const [warpState, setWarpState] = useState<WarpVisualState>({
    active: false,
    label: '',
    phase: 'idle',
  });
  const [introStage, setIntroStage] = useState<IntroStage>(() =>
    prefersReducedMotion() || (typeof window !== 'undefined' && window.scrollY > 40)
      ? 'revealed'
      : 'forging'
  );
  const introRevealed = introStage === 'revealed';

  // Safety guarantee: ensure Hero & Navbar always reveal even if tab was opened in background
  useEffect(() => {
    if (introStage === 'revealed') return;
    const timer = window.setTimeout(() => {
      setIntroStage('revealed');
    }, 3200);
    return () => window.clearTimeout(timer);
  }, [introStage]);

  const tabSpecs = useMemo<PortalTabVisualSpec[]>(
    () => [
      {
        id: 'projects',
        indexLabel: '01',
        title: t.hero.portalTabs.projects.title,
        subtitle: t.hero.portalTabs.projects.subtitle,
        actionCue: t.hero.portalTabs.projects.actionCue,
        isRtl,
      },
      {
        id: 'services',
        indexLabel: '02',
        title: t.hero.portalTabs.services.title,
        subtitle: t.hero.portalTabs.services.subtitle,
        actionCue: t.hero.portalTabs.services.actionCue,
        isRtl,
      },
      {
        id: 'contact',
        indexLabel: '03',
        title: t.hero.portalTabs.contact.title,
        subtitle: t.hero.portalTabs.contact.subtitle,
        actionCue: t.hero.portalTabs.contact.actionCue,
        isRtl,
      },
    ],
    [t, isRtl]
  );

  const updateScrollProgress = useCallback(() => {
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    scrollProgressRef.current = Math.min(1, Math.max(0, window.scrollY / maxScroll));
  }, []);

  const handlePortalJump = useCallback(
    (targetSelector: string) => {
      const dest = document.querySelector(targetSelector);
      if (!(dest instanceof HTMLElement)) return;

      if (lenisRef.current) {
        lenisRef.current.scrollTo(dest, { immediate: true, force: true });
      } else {
        dest.scrollIntoView({ behavior: 'auto', block: 'start' });
      }

      requestAnimationFrame(() => {
        updateScrollProgress();
      });
    },
    [updateScrollProgress]
  );

  useEffect(() => {
    window.addEventListener('scroll', updateScrollProgress, { passive: true });
    window.addEventListener('resize', updateScrollProgress, { passive: true });
    updateScrollProgress();

    if (prefersReducedMotion()) {
      return () => {
        window.removeEventListener('scroll', updateScrollProgress);
        window.removeEventListener('resize', updateScrollProgress);
      };
    }

    const lenis = new Lenis({
      duration: 1.15,
      easing: (x) => Math.min(1, 1.001 - Math.pow(2, -10 * x)),
      orientation: 'vertical',
      gestureOrientation: 'vertical',
      wheelMultiplier: 1,
      infinite: false,
    });
    lenisRef.current = lenis;

    lenis.on('scroll', () => {
      updateScrollProgress();
    });

    const handleAnchorClick = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest('a[href^="#"]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const hash = anchor.getAttribute('href');
      if (!hash || hash === '#') return;
      const dest = document.querySelector(hash);
      if (dest instanceof HTMLElement) {
        e.preventDefault();
        lenis.scrollTo(dest, { offset: 0 });
      }
    };

    document.addEventListener('click', handleAnchorClick);

    let rafId = 0;
    function raf(time: number) {
      lenis.raf(time);
      rafId = requestAnimationFrame(raf);
    }
    rafId = requestAnimationFrame(raf);

    return () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener('click', handleAnchorClick);
      window.removeEventListener('scroll', updateScrollProgress);
      window.removeEventListener('resize', updateScrollProgress);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, [updateScrollProgress]);

  return (
    <div className="min-h-screen bg-[#000000] text-white relative overflow-x-hidden flex flex-col selection:bg-[#FF0000]/40 selection:text-white">
      {/* Persistent Real-Time Three.js 3D SDS Emblem + Main Interactive WebGL 3D Tabs */}
      <ErrorBoundary fallback={null}>
        <FuturisticCanvas
          scrollProgressRef={scrollProgressRef}
          tabSpecs={tabSpecs}
          onPortalJump={handlePortalJump}
          onWarpStateChange={setWarpState}
          onIntroStageChange={setIntroStage}
        />
      </ErrorBoundary>

      {/* Brief Crimson Ignition Flash at the exact SDS BOOM moment */}
      <AnimatePresence>
        {introStage === 'boom' && (
          <motion.div
            key="sds-boom-flash"
            initial={{ opacity: 0.85, scale: 0.85 }}
            animate={{ opacity: 0, scale: 1.35 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
            className="fixed inset-0 z-30 pointer-events-none"
            style={{
              background:
                'radial-gradient(circle at 50% 48%, rgba(255,32,32,0.42) 0%, rgba(180,0,0,0.22) 34%, rgba(0,0,0,0) 72%)',
            }}
          />
        )}
      </AnimatePresence>

      {/* Cinematic 3D Portal Transition HUD Flash (strictly Black & Glowing Red) */}
      <AnimatePresence>
        {warpState.active && (
          <motion.div
            key="portal-warp-hud"
            initial={{ opacity: 0 }}
            animate={{
              opacity:
                warpState.phase === 'warping'
                  ? 1
                  : warpState.phase === 'charging'
                    ? 0.72
                    : 0.25,
            }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="fixed inset-0 z-40 pointer-events-none flex items-center justify-center overflow-hidden"
          >
            {/* Radial crimson hyper-speed flash vignette */}
            <div
              className="absolute inset-0"
              style={{
                background:
                  warpState.phase === 'warping'
                    ? 'radial-gradient(circle at center, rgba(255,32,32,0.22) 0%, rgba(139,0,0,0.34) 48%, rgba(0,0,0,0.88) 100%)'
                    : 'radial-gradient(circle at center, rgba(255,0,0,0.08) 0%, rgba(0,0,0,0.55) 100%)',
              }}
            />

            {/* Expanding 3D aperture reticle frame */}
            <motion.div
              initial={{ scale: 0.78, opacity: 0 }}
              animate={{
                scale:
                  warpState.phase === 'warping'
                    ? 1.18
                    : warpState.phase === 'arriving'
                      ? 1.42
                      : 0.96,
                opacity: warpState.phase === 'arriving' ? 0 : 1,
              }}
              transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
              className="relative px-8 sm:px-10 py-5 sm:py-6 border border-[#FF2020]/70 bg-[#050505]/75 chamfer-panel red-glow-shadow text-center mx-4"
            >
              <div className="text-[11px] font-mono uppercase tracking-[0.28em] text-[#FF2020] mb-1.5">
                3D Portal Transit
              </div>
              <div className="text-xl sm:text-3xl font-display font-bold uppercase tracking-wider text-white hero-3d-white">
                {warpState.label}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="relative z-10 flex flex-col min-h-screen">
        <Navbar introRevealed={introRevealed} />
        <main className="flex-1">
          <Hero isWarping={warpState.active} introRevealed={introRevealed} />
          <AboutMe />
          <ProjectsShowcase />
          <Services />
          <ContactTerminal />
        </main>
        <Footer />
      </div>
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <LanguageProvider>
        <Suspense
          fallback={
            <div className="min-h-screen bg-[#000000] flex items-center justify-center text-[#FF2020] font-mono text-xs uppercase tracking-widest">
              Loading...
            </div>
          }
        >
          <Routes>
            <Route path="/" element={<Portfolio />} />
            <Route path="/admin/login" element={<AdminLogin />} />
            <Route path="/admin" element={<AdminDashboard />} />
          </Routes>
        </Suspense>
      </LanguageProvider>
    </ErrorBoundary>
  );
}
