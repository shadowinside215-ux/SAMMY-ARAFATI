import React from 'react';
import { useLanguage } from '../context/LanguageContext';
import { TechWindow } from './TechWindow';

interface HeroProps {
  isWarping?: boolean;
}

export const Hero: React.FC<HeroProps> = ({ isWarping = false }) => {
  const { t } = useLanguage();

  const accentText = t.hero.headlineAccent;
  const parts = t.hero.headline.split(accentText);

  return (
    <section
      id="home"
      className="relative min-h-screen flex flex-col items-center justify-start pt-20 sm:pt-24 lg:pt-28 pb-10 px-4 sm:px-6 overflow-hidden pointer-events-none"
    >
      <TechWindow className="max-w-4xl mx-auto w-full relative z-10 pointer-events-none">
        <div
          className={`relative flex flex-col items-center text-center transition-all duration-300 ${
            isWarping ? 'opacity-0 scale-95' : 'opacity-100 scale-100'
          }`}
        >
          {/* Illuminated 3D Hero Typography cleanly occupying the upper stage while leaving the lower 3D viewport open for the 3 interactive WebGL 3D tabs */}
          <div className="relative w-full max-w-4xl mx-auto px-2 sm:px-6 py-4 sm:py-6">
            {/* Soft borderless obsidian depth scrim behind text to guarantee >10:1 readability over the 3D core */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-x-6 -inset-y-5 rounded-full"
              style={{
                background:
                  'radial-gradient(ellipse at center, rgba(0,0,0,0.82) 0%, rgba(0,0,0,0.52) 55%, rgba(0,0,0,0) 80%)',
              }}
            />

            <div className="relative z-10">
              <p className="text-[11px] sm:text-sm font-mono font-semibold uppercase tracking-[0.22em] text-[#FF2424] hero-3d-subtitle mb-3 sm:mb-4">
                {t.hero.roleLine}
              </p>

              <h1
                className="text-3xl sm:text-5xl lg:text-6xl xl:text-[4.25rem] font-display font-bold tracking-tight mb-4 sm:mb-5 leading-[1.06] max-w-4xl mx-auto"
                style={{ textWrap: 'balance' }}
              >
                {parts.length > 1 ? (
                  <>
                    <span className="text-white hero-3d-white">{parts[0]}</span>
                    <span className="text-[#FF2424] hero-3d-red">{accentText}</span>
                    <span className="text-white hero-3d-white">{parts[1]}</span>
                  </>
                ) : (
                  <span className="text-white hero-3d-white">{t.hero.headline}</span>
                )}
              </h1>

              {/* Subtle glowing red optical accent rule */}
              <div
                aria-hidden="true"
                className="w-24 sm:w-36 h-[2px] mx-auto mb-4 sm:mb-5 bg-gradient-to-r from-transparent via-[#FF2020] to-transparent shadow-[0_0_16px_rgba(255,32,32,0.9)]"
              />

              <p className="text-sm sm:text-lg lg:text-xl text-white/95 font-medium max-w-2xl mx-auto leading-relaxed hero-3d-subtitle">
                {t.hero.subtitle}
              </p>
            </div>
          </div>
        </div>
      </TechWindow>
    </section>
  );
};
