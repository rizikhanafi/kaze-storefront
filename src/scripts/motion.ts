/**
 * Motion layer: Lenis smooth scroll driven by the GSAP ticker, plus scroll
 * reveals and a few micro interactions. GSAP and Lenis are required parts of
 * this build, so everything here routes through them.
 */
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

let lenis: Lenis | null = null;

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function initLenis(): Lenis | null {
  if (lenis) return lenis;
  if (prefersReducedMotion()) return null;

  lenis = new Lenis({
    duration: 1.1,
    easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: true,
    wheelMultiplier: 1,
    touchMultiplier: 1.6,
  });

  lenis.on('scroll', ScrollTrigger.update);

  gsap.ticker.add((time) => {
    lenis?.raf(time * 1000);
  });
  gsap.ticker.lagSmoothing(0);

  return lenis;
}

/** Anchor links inside the page should glide instead of jump. */
function initAnchors() {
  document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]').forEach((link) => {
    link.addEventListener('click', (event) => {
      const id = link.getAttribute('href');
      if (!id || id === '#') return;
      const target = document.querySelector<HTMLElement>(id);
      if (!target) return;
      event.preventDefault();
      if (lenis) {
        lenis.scrollTo(target, { offset: -96 });
      } else {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });
}

/** Elements with .reveal lift in once. */
function initReveals() {
  const items = gsap.utils.toArray<HTMLElement>('.reveal');
  if (!items.length) return;

  if (prefersReducedMotion()) {
    items.forEach((item) => item.classList.add('is-visible'));
    return;
  }

  items.forEach((item) => {
    gsap.fromTo(
      item,
      { opacity: 0, y: 28 },
      {
        opacity: 1,
        y: 0,
        duration: 0.9,
        ease: 'power3.out',
        scrollTrigger: {
          trigger: item,
          start: 'top 88%',
          once: true,
          onEnter: () => item.classList.add('is-visible'),
        },
        onComplete: () => item.classList.add('is-visible'),
      },
    );
  });
}

/** Stagger children of [data-stagger]. */
function initStagger() {
  const groups = gsap.utils.toArray<HTMLElement>('[data-stagger]');
  groups.forEach((group) => {
    const children = Array.from(group.children) as HTMLElement[];
    if (!children.length) return;

    if (prefersReducedMotion()) {
      gsap.set(children, { opacity: 1, y: 0 });
      return;
    }

    gsap.fromTo(
      children,
      { opacity: 0, y: 30 },
      {
        opacity: 1,
        y: 0,
        duration: 0.85,
        ease: 'power3.out',
        stagger: 0.07,
        scrollTrigger: { trigger: group, start: 'top 85%', once: true },
      },
    );
  });
}

/** Masked headline lines slide up. */
function initHeadlines() {
  const lines = gsap.utils.toArray<HTMLElement>('.mask-line > span');
  if (!lines.length) return;

  if (prefersReducedMotion()) {
    gsap.set(lines, { clearProps: 'transform' });
    return;
  }

  // The stylesheet parks each line at translate3d(0, 105%, 0) so text is hidden
  // before hydration. GSAP reads that percentage as a pixel offset, so both
  // axes must be reset before animating yPercent, otherwise the line settles
  // 105% down instead of at rest.
  gsap.set(lines, { y: 0, yPercent: 108 });

  gsap.to(lines, {
    yPercent: 0,
    duration: 1.15,
    ease: 'power4.out',
    stagger: 0.09,
    delay: 0.12,
  });
}

/** Subtle parallax on [data-parallax] images. */
function initParallax() {
  if (prefersReducedMotion()) return;
  gsap.utils.toArray<HTMLElement>('[data-parallax]').forEach((element) => {
    const strength = Number(element.dataset.parallax || 12);
    gsap.fromTo(
      element,
      { yPercent: -strength / 2 },
      {
        yPercent: strength / 2,
        ease: 'none',
        scrollTrigger: {
          trigger: element,
          start: 'top bottom',
          end: 'bottom top',
          scrub: true,
        },
      },
    );
  });
}

/** Header hides on scroll down, returns on scroll up. */
function initHeaderBehaviour() {
  const header = document.querySelector<HTMLElement>('header');
  if (!header) return;
  let last = window.scrollY;
  let hidden = false;

  window.addEventListener(
    'scroll',
    () => {
      const current = window.scrollY;
      const goingDown = current > last;
      if (current < 140) {
        if (hidden) {
          gsap.to(header, { y: 0, duration: 0.35, ease: 'power2.out' });
          hidden = false;
        }
      } else if (goingDown && !hidden) {
        gsap.to(header, { y: '-100%', duration: 0.35, ease: 'power2.out' });
        hidden = true;
      } else if (!goingDown && hidden) {
        gsap.to(header, { y: 0, duration: 0.35, ease: 'power2.out' });
        hidden = false;
      }
      last = current;
    },
    { passive: true },
  );
}

/** Button hover lift with GSAP for a tactile feel. */
function initMagnetic() {
  if (prefersReducedMotion() || window.matchMedia('(hover: none)').matches) return;
  document.querySelectorAll<HTMLElement>('[data-lift]').forEach((element) => {
    element.addEventListener('pointerenter', () => {
      gsap.to(element, { y: -3, duration: 0.3, ease: 'power2.out' });
    });
    element.addEventListener('pointerleave', () => {
      gsap.to(element, { y: 0, duration: 0.45, ease: 'elastic.out(1, 0.5)' });
    });
  });
}

export function initMotion() {
  initLenis();
  initAnchors();
  initReveals();
  initStagger();
  initHeadlines();
  initParallax();
  initHeaderBehaviour();
  initMagnetic();

  ScrollTrigger.refresh();

  document.fonts?.ready.then(() => ScrollTrigger.refresh());
  window.addEventListener('load', () => ScrollTrigger.refresh());
}

export { lenis };
