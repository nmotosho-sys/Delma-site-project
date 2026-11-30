/*
 * Delma site-wide motion system. Vanilla JS, no dependencies.
 * Progressive enhancement: the very first thing we do is flag the document
 * so the "hidden until reveal" CSS applies. If this file never runs, all
 * content stays fully visible.
 *
 * Coexists with app.js: we never touch its state, and we only observe
 * injected nodes under #catalog-cards and #records.
 */
(() => {
  if (window.__delmaAnim) return;
  window.__delmaAnim = true;

  const root = document.documentElement;
  root.classList.add('js-anim');

  /* If anything below throws after js-anim is set, the hide-before-reveal CSS
     would leave content hidden. Wrap the whole setup so we can always recover. */
  try {

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const isReduced = () => reducedMotion.matches;

  const REVEAL_SELECTOR = '[data-animate]';

  const markVisible = (el) => el.classList.add('is-visible');

  /* Last-resort guarantee: if anything below throws, force everything visible
     so the js-anim class can never leave real content hidden. */
  const revealEverything = () => {
    try {
      document.querySelectorAll(REVEAL_SELECTOR).forEach((el) => el.classList.add('is-visible'));
    } catch {
      /* ignore */
    }
  };

  /* Hand each stagger child its index so CSS can delay it via --anim-stagger. */
  function primeStagger(el) {
    const children = el.children;
    for (let i = 0; i < children.length; i++) {
      children[i].style.setProperty('--i', String(i));
    }
  }

  function hydrate(el) {
    if (el.dataset.animate === 'stagger') primeStagger(el);
  }

  /* ---- Reveal on scroll (single IntersectionObserver) ---- */
  let observer;
  if (typeof IntersectionObserver === 'function' && !isReduced()) {
    observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const el = entry.target;
        if (entry.isIntersecting) {
          markVisible(el);
          if (!el.hasAttribute('data-animate-repeat')) observer.unobserve(el);
        } else if (el.hasAttribute('data-animate-repeat')) {
          el.classList.remove('is-visible');
        }
      }
    }, { rootMargin: '0px 0px -12% 0px', threshold: 0.12 });
  }

  function observe(el) {
    if (el.__anim) return;
    el.__anim = true;
    hydrate(el);
    if (!observer) {
      /* No observer (reduced motion or unsupported): reveal immediately. */
      markVisible(el);
      return;
    }
    observer.observe(el);
  }

  function scan(scope) {
    if (scope.matches && scope.matches(REVEAL_SELECTOR)) observe(scope);
    scope.querySelectorAll?.(REVEAL_SELECTOR).forEach(observe);
  }

  /* Hero uses CSS keyframes, not the observer, so exclude it from reveal prep. */
  const isHero = (el) => el.closest('.hero--background') !== null;

  function scanReveals() {
    document.querySelectorAll(REVEAL_SELECTOR).forEach((el) => {
      if (isHero(el)) return;
      observe(el);
    });
  }

  scanReveals();

  /* Safety net: if no non-hero target was wired up, show everything. */
  try {
    const wired = [...document.querySelectorAll(REVEAL_SELECTOR)].some((el) => !isHero(el) && el.__anim);
    if (!wired) revealEverything();
  } catch {
    revealEverything();
  }

  /* Belt-and-braces: if reduced motion is on, never leave anything hidden. */
  function revealAllNow() {
    document.querySelectorAll(REVEAL_SELECTOR).forEach((el) => {
      if (isHero(el)) return;
      hydrate(el);
      markVisible(el);
    });
  }
  if (!observer) revealAllNow();

  reducedMotion.addEventListener?.('change', (event) => {
    if (event.matches) revealAllNow();
  });

  /* ---- MutationObserver: catalog cards + staff records only ---- */
  if (typeof MutationObserver === 'function') {
    const dynamicRoots = ['#catalog-cards', '#records'];
    const mutations = new MutationObserver((records) => {
      for (const record of records) {
        /* Re-prime a stagger container when its children are injected. */
        const host = record.target;
        if (host instanceof Element && host.dataset.animate === 'stagger') primeStagger(host);
        for (const node of record.addedNodes) {
          if (node.nodeType === 1) scan(node);
        }
      }
    });
    for (const selector of dynamicRoots) {
      const host = document.querySelector(selector);
      if (host) mutations.observe(host, { childList: true, subtree: true });
    }
  }

  /* ---- Header scroll state + scroll progress + back-to-top ---- */
  const header = document.querySelector('.header');
  const toTop = document.querySelector('.to-top');
  let ticking = false;

  function onScroll() {
    ticking = false;
    const y = window.scrollY || 0;
    header?.classList.toggle('is-scrolled', y > 8);

    const doc = document.documentElement;
    const max = doc.scrollHeight - window.innerHeight;
    root.style.setProperty('--scroll-progress', max > 0 ? String(Math.min(1, y / max)) : '0');

    if (toTop) {
      const show = y > 600;
      if (show && toTop.hidden) {
        toTop.hidden = false;
        /* next frame so the transition can run from the hidden state */
        requestAnimationFrame(() => toTop.classList.add('is-visible'));
      } else if (!show && !toTop.hidden) {
        toTop.classList.remove('is-visible');
        toTop.hidden = true;
      }
    }
  }

  function requestScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(onScroll);
  }

  window.addEventListener('scroll', requestScroll, { passive: true });
  onScroll();

  toTop?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: isReduced() ? 'auto' : 'smooth' });
  });

  /* ---- Current nav link ---- */
  const path = location.pathname.replace(/\/+$/, '') || '/';
  document.querySelectorAll('.nav nav a').forEach((link) => {
    const url = new URL(link.href, location.origin);
    const linkPath = url.pathname.replace(/\/+$/, '') || '/';
    if (linkPath === path && url.hash === location.hash) link.setAttribute('aria-current', 'page');
  });

  /* ---- Images: fade in on load, mark broken ones ---- */
  function markImage(img) {
    if (img.complete) {
      if (img.naturalWidth === 0) img.classList.add('is-broken');
      else img.classList.add('is-loaded');
    }
  }
  document.querySelectorAll('img').forEach(markImage);
  document.addEventListener('load', (event) => {
    const el = event.target;
    if (el instanceof HTMLImageElement) el.classList.add('is-loaded');
  }, true);
  document.addEventListener('error', (event) => {
    const el = event.target;
    if (el instanceof HTMLImageElement) el.classList.add('is-broken');
  }, true);

  /* ---- Loading state on form submit (no app.js edits) ---- */
  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const button = form.querySelector('button[type="submit"], button:not([type])');
    if (!button) return;
    button.classList.add('is-loading');

    const message = form.querySelector('.message');
    let timer;
    let watch;
    const cleanup = () => {
      clearTimeout(timer);
      clearInterval(watch);
      mutation?.disconnect();
      form.removeEventListener('submit', clear);
    };
    const clear = () => {
      button.classList.remove('is-loading');
      cleanup();
    };
    let mutation;
    if (message && typeof MutationObserver === 'function') {
      mutation = new MutationObserver(clear);
      mutation.observe(message, { childList: true, characterData: true, subtree: true });
    }
    /* app.js re-enables the button in its finally block. */
    watch = setInterval(() => {
      if (!button.disabled) clear();
    }, 100);
    timer = setTimeout(clear, 15000);
    form.addEventListener('submit', clear, { once: true });
  });

  /* ---- Modal dialog close animation (delegated, no app.js edits) ---- */
  const editor = document.querySelector('#editor');
  if (editor) {
    const modal = editor;
    let closing = false;

    /* Reset closing state if app.js reopens the dialog. */
    new MutationObserver(() => {
      if (modal.open && closing) {
        closing = false;
        modal.classList.remove('is-closing');
      }
    }).observe(modal, { attributes: true, attributeFilter: ['open'] });

    const finishClose = (event) => {
      if (event && event.target !== modal) return;
      modal.removeEventListener('transitionend', finishClose);
      modal.classList.remove('is-closing');
      closing = false;
      if (modal.open) modal.close();
    };

    const animateClose = () => {
      if (closing || !modal.open) return;
      closing = true;
      if (isReduced()) { modal.close(); closing = false; return; }
      modal.classList.add('is-closing');
      modal.addEventListener('transitionend', finishClose);
      /* Fallback in case transitionend never fires. */
      setTimeout(finishClose, 400);
    };

    /* Capture phase: run before app.js's own [data-close] handler and stop it,
       so the dialog animates closed instead of closing instantly. */
    modal.addEventListener('click', (event) => {
      if (event.target.closest('[data-close]')) {
        event.preventDefault();
        event.stopPropagation();
        animateClose();
      } else if (event.target === modal) {
        animateClose(); // backdrop click
      }
    }, true);
    modal.addEventListener('cancel', (event) => { event.preventDefault(); animateClose(); });
  }

  /* ---- bfcache: reset transient reveal state on back navigation ---- */
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    if (!observer) return;
    document.querySelectorAll(REVEAL_SELECTOR).forEach((el) => {
      if (isHero(el)) return;
      el.classList.remove('is-visible');
      el.__anim = false;
    });
    scanReveals();
  });

  } catch {
    /* Setup failed partway: ensure no content is left hidden. */
    document.querySelectorAll('[data-animate]').forEach((el) => {
      el.classList.add('is-visible');
      el.style.opacity = '';
    });
  }
})();
