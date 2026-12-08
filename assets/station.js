(() => {
  const track = document.querySelector('.rail-track');
  const control = document.querySelector('.rail-motion');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let preference;
  try { preference = sessionStorage.getItem('vadim-rail-motion'); } catch {}
  let paused = preference ? preference === 'paused' : reduced.matches;

  function update() {
    track.classList.toggle('is-paused', paused || document.hidden);
    control.dataset.paused = String(paused);
    control.title = paused ? 'Run the miniature train' : 'Pause the miniature train';
    control.setAttribute('aria-label', control.title);
  }
  control.addEventListener('click', () => {
    paused = !paused;
    preference = paused ? 'paused' : 'running';
    try { sessionStorage.setItem('vadim-rail-motion', preference); } catch {}
    update();
  });
  reduced.addEventListener('change', () => {
    if (!preference) { paused = reduced.matches; update(); }
  });
  document.addEventListener('visibilitychange', update);
  update();
  track.classList.add('running');
  control.hidden = false;
})();
