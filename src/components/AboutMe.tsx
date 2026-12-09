import React from 'react';
import { useLanguage } from '../context/LanguageContext';
import { TechWindow } from './TechWindow';

export const AboutMe = () => {
  const { t } = useLanguage();

  return (
    <section id="about" className="relative py-20 sm:py-28 px-4 sm:px-6 border-t border-[#FF0000]/20">
      <div className="max-w-7xl mx-auto">
        <TechWindow>
          <div className="bg-[#050505]/94 border border-[#FF0000]/30 p-6 sm:p-12 lg:p-14 relative overflow-hidden chamfer-card red-glow-shadow">
            {/* Red horizontal laser scanner line */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#FF2020] to-transparent animate-scan-sweep" />

            <div className="max-w-4xl">
              <h2 className="text-xs sm:text-sm font-mono uppercase tracking-[0.2em] text-[#FF2020] mb-4 sm:mb-5">
                {t.about.title} · {t.about.role}
              </h2>
              <p
                className="text-xl sm:text-3xl lg:text-[2.35rem] font-display font-semibold text-white leading-[1.32] tracking-tight"
                style={{ textWrap: 'balance' }}
              >
                {t.about.lead}
              </p>
            </div>

            {/* 4 Real Architectural Pillars */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8 mt-10 sm:mt-14 pt-8 sm:pt-10 border-t border-white/10">
              {t.about.pillars.map((pillar, idx) => (
                <TechWindow key={pillar.title} delay={idx * 0.07}>
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 font-mono text-xs text-[#FF2020] tabular-nums">
                      <span>0{idx + 1}.</span>
                      <span className="font-display font-semibold text-sm sm:text-base text-white uppercase tracking-wide">
                        {pillar.title}
                      </span>
                    </div>
                    <p className="text-sm text-neutral-300 leading-relaxed">
                      {pillar.description}
                    </p>
                  </div>
                </TechWindow>
              ))}
            </div>
          </div>
        </TechWindow>
      </div>
    </section>
  );
};
