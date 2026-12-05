const TAU = Math.PI * 2;
const REDUCED = '(prefers-reduced-motion: reduce)';
const SHAPES = {
  today: [1, 0, 0],
  schedule: [0, 1, 0],
  prep: [0, 0, 1],
};

function outlineRadius(angle, width, height, power) {
  return (Math.abs(Math.cos(angle) / width) ** power + Math.abs(Math.sin(angle) / height) ** power) ** (-1 / power);
}

function stroke(ctx, coordinates, width) {
  ctx.lineWidth = width;
  ctx.beginPath();
  coordinates.forEach(([x, y], index) => index === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y));
  ctx.stroke();
}

export function createMotion(canvas) {
  const ctx = canvas.getContext('2d');
  const reduced = matchMedia(REDUCED);
  const hero = canvas.parentElement;
  const pointer = { x: -1000, y: -1000 };
  const droplets = Array.from({ length: 62 }, (_, index) => ({
    angle: index * 2.39996323,
    band: ((index * 17) % 61) / 61,
    weight: ((index * 29) % 67) / 67,
  }));
  let width = 1;
  let height = 1;
  let mode = 'today';
  let mix = [...SHAPES.today];
  let frame;
  let visible = true;
  let energy = 0;
  let shift = 0;
  let targetShift = 0;
  let touch = 0;

  function clock(size) {
    const local = new Date(Date.now() + 19_800_000);
    const hour = (local.getUTCHours() + local.getUTCMinutes() / 60) * TAU / 12 - Math.PI / 2;
    const minute = (local.getUTCMinutes() + local.getUTCSeconds() / 60) * TAU / 60 - Math.PI / 2;
    for (let i = 0; i < 12; i++) {
      const angle = i * TAU / 12;
      const extent = i % 3 === 0 ? .68 : .73;
      stroke(ctx, [[Math.cos(angle) * size * extent, Math.sin(angle) * size * extent],
        [Math.cos(angle) * size * .82, Math.sin(angle) * size * .82]], size * (i % 3 === 0 ? .042 : .018));
    }
    stroke(ctx, [[0, 0], [Math.cos(hour) * size * .43, Math.sin(hour) * size * .43]], size * .065);
    stroke(ctx, [[0, 0], [Math.cos(minute) * size * .62, Math.sin(minute) * size * .62]], size * .043);
  }

  function calendar(size) {
    stroke(ctx, [[-.75 * size, -.33 * size], [.75 * size, -.33 * size]], size * .042);
    for (const x of [-.45, .45]) {
      stroke(ctx, [[x * size, -.78 * size], [x * size, -.46 * size]], size * .07);
    }
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 6; x++) {
        ctx.beginPath();
        ctx.ellipse((x * .245 - .61) * size, (y * .205 - .12) * size, size * .042, size * .035, 0, 0, TAU);
        ctx.fill();
      }
    }
  }

  function book(size) {
    ctx.lineWidth = size * .038;
    ctx.beginPath();
    ctx.moveTo(0, -.46 * size);
    ctx.quadraticCurveTo(.04 * size, 0, 0, .49 * size);
    ctx.stroke();
    for (let row = 0; row < 4; row++) {
      const y = (row * .18 - .29) * size;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * .16 * size, y + .055 * size);
        ctx.quadraticCurveTo(side * .48 * size, y - .06 * size, side * .77 * size, y - .065 * size);
        ctx.stroke();
      }
    }
  }

  function paint(frameTime) {
    const time = reduced.matches ? 0 : frameTime * .001;
    const target = SHAPES[mode];
    mix = mix.map((value, index) => reduced.matches ? target[index] : value + (target[index] - value) * .076);
    energy *= .934;
    shift += (targetShift - shift) * .075;
    const size = Math.min(width * .36, height * .43);
    const centerX = width * .51;
    const centerY = height * .49 + (reduced.matches ? 0 : shift);
    const near = Math.hypot(pointer.x - centerX, pointer.y - centerY) < size * 1.55;
    touch += ((near ? 1 : 0) - touch) * .12;
    const touchedAngle = Math.atan2(pointer.y - centerY, pointer.x - centerX);
    const ink = mode === 'schedule' ? '#1100ee' : '#ffffff';
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.rotate(reduced.matches ? 0 : Math.sin(time * .67) * .045 + shift * .0014);
    ctx.fillStyle = ink;
    ctx.beginPath();
    for (let i = 0; i <= 120; i++) {
      const angle = i * TAU / 120;
      const radius = mix[0] + mix[1] * outlineRadius(angle, 1.04, .83, 5) +
        mix[2] * outlineRadius(angle, 1.18, .69, 4.5);
      const wobble = Math.sin(angle * 7 + time * 2.1) * .037 + Math.sin(angle * 11 - time * 1.5) * .018;
      const ripple = Math.max(0, Math.cos(angle - touchedAngle)) ** 8 * touch * .115;
      const outer = size * (radius + (reduced.matches ? 0 : wobble - ripple + energy * .14 * Math.sin(angle * 4 + time * 2)));
      const x = Math.cos(angle) * outer;
      const y = Math.sin(angle) * outer;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.lineCap = 'round';
    [clock, calendar, book].forEach((draw, index) => {
      if (mix[index] > .025) {
        ctx.globalAlpha = mix[index];
        draw(size);
      }
    });
    ctx.globalCompositeOperation = 'source-over';
    for (const { angle, band, weight } of droplets) {
      const phase = angle + Math.sin(time * .32 + band * 6) * .13;
      const distance = size * (1.15 + band * .66 + energy * (.09 + weight * .33));
      const x = Math.cos(phase) * distance;
      const y = Math.sin(phase) * distance * (.86 + weight * .25);
      const sizePx = Math.max(1, size * (.005 + weight ** 4 * .039) * (1 + energy * .36));
      ctx.globalAlpha = .25 + weight * .61;
      ctx.beginPath();
      ctx.ellipse(x, y, sizePx * 1.12, sizePx, phase, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    if (visible && !reduced.matches) frame = requestAnimationFrame(paint);
  }

  function restart() {
    cancelAnimationFrame(frame);
    paint(performance.now());
  }

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    width = Math.max(1, bounds.width);
    height = Math.max(1, bounds.height);
    const ratio = Math.min(window.devicePixelRatio, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    restart();
  }

  hero.addEventListener('pointermove', (event) => {
    const box = canvas.getBoundingClientRect();
    pointer.x = event.clientX - box.left;
    pointer.y = event.clientY - box.top;
  });
  hero.addEventListener('pointerleave', () => { pointer.x = -1000; pointer.y = -1000; });
  window.addEventListener('scroll', () => { targetShift = Math.min(55, window.scrollY * .12); }, { passive: true });
  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) restart();
    else cancelAnimationFrame(frame);
  }).observe(canvas);
  reduced.addEventListener('change', restart);
  resize();
  return (next) => {
    if (next === mode) return;
    mode = next;
    energy = 1;
    if (reduced.matches) restart();
  };
}

let sweepFrame;

export function sweepScene(canvas, ink) {
  cancelAnimationFrame(sweepFrame);
  const ctx = canvas.getContext('2d');
  const width = window.innerWidth;
  const height = window.innerHeight;
  const ratio = Math.min(window.devicePixelRatio, 1.5);
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const start = performance.now();

  function paint(now) {
    const progress = Math.min(1, (now - start) / 660);
    ctx.clearRect(0, 0, width, height);
    if (progress === 1) return;
    const travel = progress * progress * (3 - 2 * progress);
    const center = width * (1.7 - travel * 2.4);
    const size = width * (.23 + Math.sin(Math.PI * progress) * .39);
    const curve = width * .14;
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.moveTo(center - size, -15);
    ctx.bezierCurveTo(center - size - curve, height * .21, center - size + curve, height * .33, center - size - curve * .25, height * .54);
    ctx.bezierCurveTo(center - size - curve, height * .74, center - size + curve, height * .89, center - size - curve * .5, height + 15);
    ctx.lineTo(center + size, height + 15);
    ctx.bezierCurveTo(center + size + curve, height * .72, center + size - curve, height * .57, center + size + curve * .35, height * .38);
    ctx.bezierCurveTo(center + size + curve, height * .2, center + size - curve, height * .1, center + size + curve * .35, -15);
    ctx.closePath();
    ctx.fill();
    sweepFrame = requestAnimationFrame(paint);
  }
  sweepFrame = requestAnimationFrame(paint);
}
