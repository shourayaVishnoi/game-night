// On-screen controls for phones and tablets.
// A joystick on the left and action buttons on the right press the same keys the
// keyboard would, so games that read the keyboard work on touch screens unchanged.
// Only shown on touch screens (coarse pointer). Add ?touch=1 to the URL to force it on.

const press = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: code, bubbles: true }));

/**
 * mountTouch(container, {
 *   stick: { left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS' }   // keys the left stick presses
 *   buttons: [{ label: 'JUMP', code: 'KeyW', accent: '#00f0ff' }, ...]  // keys the right-hand buttons press
 *   aim: { onAim(dx, dy), onRelease(dx, dy, dragged) }                   // optional right stick instead of plain buttons
 * })
 * Returns a cleanup function.
 */
export function mountTouch(container, opts) {
  const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  if (!coarse && !/[?&]touch=1/.test(location.search)) return () => {};
  const el = document.createElement('div');
  el.className = 'touch-pad';
  el.innerHTML = `
    <div class="tp-stick" aria-label="Move"><i></i></div>
    <div class="tp-right">
      ${opts.aim ? '<div class="tp-stick tp-aim" aria-label="Aim and fire"><i></i><span>AIM</span></div>' : ''}
      <div class="tp-btns">${(opts.buttons || []).map((b, i) => `<button type="button" data-i="${i}" style="--c:${b.accent || '#00f0ff'}">${b.label}</button>`).join('')}</div>
    </div>`;
  container.after(el); // sits right under the game, so it never covers the action
  container.classList.add('has-touch');

  const held = new Set();
  const set = (code, on) => {
    if (!code) return;
    if (on && !held.has(code)) { held.add(code); press(code, true); }
    if (!on && held.has(code)) { held.delete(code); press(code, false); }
  };

  // Generic joystick: calls fn(dx, dy) with -1..1 values, and end() on release.
  function stick(node, fn, end) {
    const knob = node.querySelector('i');
    let id = null, cx = 0, cy = 0, dx = 0, dy = 0, moved = false;
    const R = 48;
    node.addEventListener('pointerdown', (e) => {
      e.preventDefault(); id = e.pointerId; node.setPointerCapture(id);
      const r = node.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; moved = false;
      move(e);
    });
    const move = (e) => {
      if (e.pointerId !== id) return;
      let x = e.clientX - cx, y = e.clientY - cy; const d = Math.hypot(x, y);
      if (d > R) { x = (x / d) * R; y = (y / d) * R; }
      if (d > 12) moved = true;
      dx = x / R; dy = y / R;
      knob.style.transform = `translate(${x}px, ${y}px)`;
      fn(dx, dy);
    };
    const up = (e) => {
      if (e.pointerId !== id) return;
      id = null; knob.style.transform = '';
      end(dx, dy, moved); dx = dy = 0;
    };
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerup', up);
    node.addEventListener('pointercancel', up);
  }

  const s = opts.stick || { left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS' };
  stick(el.querySelector('.tp-stick'), (dx, dy) => {
    set(s.left, dx < -0.35); set(s.right, dx > 0.35);
    set(s.up, dy < -0.55); set(s.down, dy > 0.55);
  }, () => { set(s.left, false); set(s.right, false); set(s.up, false); set(s.down, false); });

  if (opts.aim) stick(el.querySelector('.tp-aim'), (dx, dy) => opts.aim.onAim(dx, dy), (dx, dy, moved) => opts.aim.onRelease(dx, dy, moved));

  el.querySelectorAll('.tp-btns button').forEach((b) => {
    const code = opts.buttons[+b.dataset.i].code;
    const down = (e) => { e.preventDefault(); b.classList.add('on'); set(code, true); };
    const upB = (e) => { e.preventDefault(); b.classList.remove('on'); set(code, false); };
    b.addEventListener('pointerdown', down);
    b.addEventListener('pointerup', upB);
    b.addEventListener('pointercancel', upB);
    b.addEventListener('pointerleave', upB);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  });

  return () => { for (const code of [...held]) set(code, false); el.remove(); container.classList.remove('has-touch'); };
}
