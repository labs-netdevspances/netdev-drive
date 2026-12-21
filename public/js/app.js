// Small progressive enhancements. Every page also works without JavaScript.
(() => {
  const DAY = 86400000;
  const iso = (d) => d.toISOString().slice(0, 10);
  const parse = (v) => (v ? new Date(`${v}T00:00:00Z`) : null);
  const money = (n) =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);

  // Keep return date after pick-up date and block past dates.
  document.querySelectorAll('[data-date-range]').forEach((form) => {
    const pickup = form.querySelector('[name="pickup"]');
    const dropoff = form.querySelector('[name="dropoff"]');
    if (!pickup || !dropoff) return;
    const today = new Date();
    pickup.min = iso(new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())));
    const sync = () => {
      const start = parse(pickup.value);
      if (!start) return;
      const minReturn = iso(new Date(start.getTime() + DAY));
      dropoff.min = minReturn;
      if (!dropoff.value || dropoff.value < minReturn) dropoff.value = iso(new Date(start.getTime() + 3 * DAY));
    };
    pickup.addEventListener('change', sync);
    sync();
  });

  // Auto-submit filter forms.
  document.querySelectorAll('form[data-autosubmit]').forEach((form) => {
    form.addEventListener('change', (e) => {
      if (e.target.type === 'date') {
        const p = form.querySelector('[name="pickup"]');
        const d = form.querySelector('[name="dropoff"]');
        if (!p?.value || !d?.value) return;
      }
      form.requestSubmit();
    });
  });

  // Live label for the price slider.
  document.querySelectorAll('input[type="range"][name="maxPrice"]').forEach((range) => {
    const out = document.querySelector('[data-output-for="maxPrice"]');
    range.addEventListener('input', () => {
      out.textContent = Number(range.value) >= Number(range.max) ? 'Any' : money(Number(range.value));
    });
  });

  // Live price summary on the car page (the server recalculates on submit).
  document.querySelectorAll('form[data-quote]').forEach((form) => {
    const rate = Number(form.dataset.rate);
    const taxRate = Number(form.dataset.tax);
    const $ = (sel) => form.querySelector(sel);
    const update = () => {
      const start = parse($('[name="pickup"]').value);
      const end = parse($('[name="dropoff"]').value);
      const days = start && end ? Math.round((end - start) / DAY) : 0;
      if (days < 1) {
        ['[data-days]', '[data-base]', '[data-extras]', '[data-taxamt]', '[data-total]'].forEach((s) => ($(s).textContent = '–'));
        return;
      }
      const base = rate * days;
      const extras = [...form.querySelectorAll('[name="extras"]:checked')].reduce((sum, el) => sum + Number(el.dataset.perDay) * days, 0);
      const tax = Math.round((base + extras) * taxRate * 100) / 100;
      $('[data-days]').textContent = days;
      $('[data-base]').textContent = money(base);
      $('[data-extras]').textContent = money(extras);
      $('[data-taxamt]').textContent = money(tax);
      $('[data-total]').textContent = money(Math.round((base + extras + tax) * 100) / 100);
    };
    form.addEventListener('change', update);
    form.addEventListener('input', update);
    update();
  });

  // Navbar: solid background after scrolling, and the mobile menu.
  const header = document.querySelector('[data-header]');
  if (header) {
    const toggle = header.querySelector('.nav-toggle');
    const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    const setOpen = (open) => {
      header.classList.toggle('nav-open', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    };
    toggle.addEventListener('click', () => setOpen(!header.classList.contains('nav-open')));
    document.addEventListener('keydown', (e) => e.key === 'Escape' && setOpen(false));
    document.addEventListener('click', (e) => !header.contains(e.target) && setOpen(false));
    window.matchMedia('(min-width: 821px)').addEventListener('change', () => setOpen(false));
  }

  // Confirmation prompts (e.g. cancel booking).
  document.querySelectorAll('form[data-confirm]').forEach((form) => {
    form.addEventListener('submit', (e) => {
      if (!window.confirm(form.dataset.confirm)) e.preventDefault();
    });
  });
})();
