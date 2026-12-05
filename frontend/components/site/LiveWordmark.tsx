'use client';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { getSky } from '../../lib/api';
import { logoLight } from '../../lib/sun-light';
import type { SkyReport } from '../../lib/types';
import { c } from './ui';
import styles from './LiveWordmark.module.css';

const MINUTE = 60_000;
const SKY_REFRESH = 30 * MINUTE;

/** 머리말 로고 — 서울의 지금 햇빛(태양 고도 × 하늘상태)을 빛 번짐으로 옮긴다 (#135). 값은 ref로만 바꾼다. */
export function LiveWordmark() {
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    let active = true, sky: SkyReport | null = null, skyLoadedAt = -Infinity;
    const paint = () => {
      const el = ref.current;
      if (!el) return;
      const light = logoLight(new Date(), sky);
      el.style.setProperty('--sun-glow', light.paint.toFixed(3));
      el.style.setProperty('--sun-warm', light.warmth.toFixed(3));
      el.style.setProperty('--sun-mist', light.mist.toFixed(3));
      el.dataset.sunAltitude = light.altitude.toFixed(1);
      el.dataset.skyFactor = String(light.skyFactor);
    };
    const loadSky = () => {
      skyLoadedAt = Date.now();
      void getSky().then(report => { if (active) { sky = report; paint(); } });
    };
    const tick = () => { paint(); if (Date.now() - skyLoadedAt >= SKY_REFRESH) loadSky(); };
    const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
    tick();
    const timer = window.setInterval(tick, MINUTE);
    document.addEventListener('visibilitychange', onVisible);
    return () => { active = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  return <Link ref={ref} className={`${c('wordmark')} ${styles.live}`} href="/" aria-label="SUNNY 홈">sunny<span className={c('sunmark')} aria-hidden="true">✳</span></Link>;
}
