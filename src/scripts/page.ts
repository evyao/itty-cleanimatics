const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const revealer = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('in');
      revealer.unobserve(entry.target);
    }
  },
  { rootMargin: '0px 0px -8% 0px' },
);
document.querySelectorAll('[data-reveal]').forEach((el) => revealer.observe(el));

// Posters load shortly before their video is reached, not all with the page.
const posters = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const video = entry.target as HTMLVideoElement;
      video.poster = video.dataset.poster!;
      posters.unobserve(video);
    }
  },
  { rootMargin: '900px 0px' },
);
document.querySelectorAll('video[data-poster]').forEach((v) => posters.observe(v));

const player = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      const video = entry.target as HTMLVideoElement;
      if (entry.isIntersecting) {
        if (!video.src && video.dataset.src) video.src = video.dataset.src;
        if (!reduceMotion) video.play().catch(() => {});
      } else {
        video.pause();
        // Start again from the beginning the next time it is scrolled to.
        if (video.readyState) video.currentTime = 0;
      }
    }
  },
  { rootMargin: '120px 0px' },
);
document.querySelectorAll('video[data-src], video[data-autoplay]').forEach((v) => player.observe(v));

function countUp(el: HTMLElement) {
  const target = Number(el.dataset.count);
  const decimals = Number(el.dataset.decimals ?? 0);
  const start = performance.now();
  const duration = 1600;
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - (1 + 9.23 * t) * Math.exp(-9.23 * t);
    el.textContent = (target * (t === 1 ? 1 : eased)).toFixed(decimals);
    if (t < 1) requestAnimationFrame(step);
  };
  if (reduceMotion) el.textContent = target.toFixed(decimals);
  else requestAnimationFrame(step);
}

const counter = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    countUp(entry.target as HTMLElement);
    counter.unobserve(entry.target);
  }
});
document.querySelectorAll<HTMLElement>('[data-count]').forEach((el) => counter.observe(el));
