export function createMotion(canvas) {
  const context = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const small = matchMedia('(max-width: 760px)');
  const count = small.matches ? 1050 : 2400;
  const points = Array.from({ length: count }, (_, index) => {
    const angle = index * 2.39996323;
    const radius = Math.sqrt((index + 0.5) / count);
    const mix = ((index * 977) % count) / count;
    const jitter = ((index * 1171) % count) / count;
    return { angle, radius, mix, jitter, x: 0, y: 0, dx: 0, dy: 0 };
  });
  let width = 1;
  let height = 1;
  let mode = 'today';
  let frameId;
  let visible = true;
  let burst = 0;
  const pointer = { x: -1000, y: -1000 };

  function target(point, time) {
    const { angle, radius, mix, jitter } = point;
    if (mode === 'schedule') {
      if (mix < 0.26) {
        const t = jitter * 8;
        if (t < 2) return [t - 1, -0.83];
        if (t < 4) return [1, (t - 3) * .83];
        if (t < 6) return [5 - t, .83];
        return [-1, (7 - t) * .83];
      }
      const gridX = Math.floor(jitter * 7);
      const gridY = Math.floor(mix * 6);
      return [gridX * .27 - .81 + Math.cos(angle) * .052, gridY * .23 - .53 + Math.sin(angle) * .052];
    }
    if (mode === 'prep') {
      const side = mix > .5 ? 1 : -1;
      const pageX = (jitter * 2) % 1;
      const pageY = (radius * 8) % 1;
      return [side * (.045 + pageX * .95), pageY * 1.28 - .64 - Math.sin(pageX * Math.PI) * .25];
    }
    const drift = time * .00015;
    if (mix < .58) {
      const rim = .88 + jitter * .12;
      const rotation = angle + Math.sin(drift) * .1;
      return [Math.cos(rotation) * rim, Math.sin(rotation) * rim];
    }
    if (mix < .74) return [jitter * .68, -jitter * .32];
    if (mix < .89) return [-jitter * .18, -jitter * .59];
    return [Math.cos(angle) * radius * .14, Math.sin(angle) * radius * .14];
  }

  function paint(time = 0) {
    context.clearRect(0, 0, width, height);
    const size = small.matches ? Math.min(width * .38, height * .26) : Math.min(width * .24, height * .42);
    const centerX = width * (small.matches ? .69 : .75);
    const centerY = height * (small.matches ? .71 : .49);
    context.fillStyle = mode === 'schedule' ? '#1100ee' : '#fff';
    for (const point of points) {
      const [x, y] = target(point, reduced.matches ? 0 : time);
      const wave = reduced.matches ? 0 : Math.sin(time * .0011 + point.angle) * (1.2 + point.jitter * 2);
      const targetX = centerX + x * size + wave;
      const targetY = centerY + y * size + wave;
      if (reduced.matches) {
        point.x = targetX;
        point.y = targetY;
      } else {
        const px = point.x - pointer.x;
        const py = point.y - pointer.y;
        const distance = Math.hypot(px, py);
        const repel = distance > 1 && distance < 95 ? 3 * (1 - distance / 95) : 0;
        point.dx = (point.dx + (targetX - point.x) * .027 + Math.cos(point.angle) * burst + (repel ? px * repel / distance : 0)) * .84;
        point.dy = (point.dy + (targetY - point.y) * .027 + Math.sin(point.angle) * burst + (repel ? py * repel / distance : 0)) * .84;
        point.x += point.dx;
        point.y += point.dy;
      }
      const sizePx = point.mix < .12 ? 2.7 : 1.35;
      context.globalAlpha = (.2 + point.jitter * .75) * (small.matches ? .58 : .82);
      context.fillRect(point.x, point.y, sizePx, sizePx);
    }
    context.globalAlpha = 1;
    burst *= .83;
    if (visible && !reduced.matches) frameId = requestAnimationFrame(paint);
  }

  function restart() {
    cancelAnimationFrame(frameId);
    paint(performance.now());
  }

  function fit() {
    const bounds = canvas.getBoundingClientRect();
    width = bounds.width;
    height = bounds.height;
    const ratio = Math.min(devicePixelRatio, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    for (const point of points) {
      if (point.x === 0 && point.y === 0) {
        point.x = width * .5 + Math.cos(point.angle) * point.radius * width * .5;
        point.y = height * .5 + Math.sin(point.angle) * point.radius * height * .5;
      }
    }
    restart();
  }

  canvas.parentElement.addEventListener('pointermove', (event) => {
    const box = canvas.getBoundingClientRect();
    pointer.x = event.clientX - box.left;
    pointer.y = event.clientY - box.top;
  });
  canvas.parentElement.addEventListener('pointerleave', () => { pointer.x = -1000; pointer.y = -1000; });
  new ResizeObserver(fit).observe(canvas.parentElement);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) restart();
    else cancelAnimationFrame(frameId);
  }).observe(canvas);
  reduced.addEventListener('change', restart);
  fit();
  return (next) => {
    if (next !== mode) {
      mode = next;
      burst = 4;
      if (reduced.matches) restart();
    }
  };
}
