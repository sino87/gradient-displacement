import { createAppFrame, settleFrames } from './app-fixture.browser.js';

export async function testRangeInteraction() {
  const app = createAppFrame(), { frame } = app;
  let assertions = 0;

  function check(condition, message) {
    assertions++;
    if (!condition) throw new Error(message);
  }

  try {
    const { win, doc } = await app.load();
    const settle = () => settleFrames(2);

    function pointer(input) {
      const captured = new Set();
      input.setPointerCapture = id => captured.add(id);
      input.hasPointerCapture = id => captured.has(id);
      input.releasePointerCapture = id => captured.delete(id);
      const rect = input.getBoundingClientRect();
      const thumb = parseFloat(win.getComputedStyle(input).getPropertyValue('--range-thumb-size'));
      const point = (ratio, y = 3) => ({ x: rect.left + thumb / 2 + (rect.width - thumb) * ratio, y: rect.top + y });
      const send = (type, position, options = {}) => input.dispatchEvent(new win.PointerEvent(type, {
        bubbles: true, cancelable: true, isPrimary: true, pointerId: 1, pointerType: 'touch',
        button: 0, buttons: type === 'pointerup' ? 0 : 1,
        clientX: position.x, clientY: position.y, ...options,
      }));
      return { captured, rect, thumb, point, send };
    }

    function setValue(input, value) {
      input.value = value;
      input.dispatchEvent(new win.Event('input', { bubbles: true }));
    }

    for (const width of [390, 1200]) {
      frame.style.width = `${width}px`;
      await settle();
      for (const input of doc.querySelectorAll('input[type=range]')) {
        const { captured, point, send } = pointer(input);
        const min = Number(input.min), max = Number(input.max), step = Number(input.step);
        for (const fraction of [-.2, .25, .75, 1.2]) {
          setValue(input, min + (max - min) / 2);
          const position = point(fraction);
          send('pointerdown', position);
          send('pointerup', { x: position.x + 3, y: position.y });
          const expected = min + Math.min(1, Math.max(0, fraction)) * (max - min);
          check(Math.abs(Number(input.value) - expected) <= step / 2 + 1e-8, `${width}: ${input.id} track tap ${fraction}`);
          check(captured.size === 0, `${input.id}: capture released after tap`);
        }
      }
    }

    frame.style.width = '390px';
    await settle();
    const input = doc.querySelector('#softness');
    const { captured, rect, thumb, point, send } = pointer(input);
    setValue(input, .5);
    send('pointerdown', point(.25));
    send('pointermove', point(.8));
    check(input.value === '0.8', 'Touch drag can start on the track');
    send('pointermove', point(1.3));
    check(input.value === '1', 'Dragging beyond the track clamps to its end');
    send('pointerup', point(1.3));
    check(captured.size === 0, 'Capture released after drag');

    let inputs = 0, changes = 0;
    const countInput = () => inputs++, countChange = () => changes++;
    input.addEventListener('input', countInput);
    input.addEventListener('change', countChange);
    for (const offset of [0, 3, -3]) {
      setValue(input, .5);
      inputs = changes = 0;
      send('pointerdown', point(.5, rect.height / 2));
      send('pointermove', point(.7, rect.height / 2));
      const release = point(.7, rect.height / 2);
      send('pointerup', { x: release.x + offset, y: release.y });
      check(input.value === '0.7' && captured.size === 0, `Release offset ${offset}px preserves the last drag value`);
      check(inputs === 1 && changes === 1, 'Release commits once without another input event');
    }
    input.removeEventListener('input', countInput);
    input.removeEventListener('change', countChange);

    setValue(input, .5);
    send('pointerdown', point(.8));
    const vertical = { x: point(.8).x + 2, y: point(.8).y + 40 };
    send('pointermove', vertical);
    send('pointerup', vertical);
    check(input.value === '0.5', 'Vertical scrolling does not change the value');
    check(captured.size === 0, 'Vertical scrolling releases capture');
    check(win.getComputedStyle(input).touchAction === 'pan-y', 'Vertical scrolling remains enabled');

    const grip = point(.5, rect.height / 2);
    grip.x += thumb / 3;
    send('pointerdown', grip);
    send('pointerup', { x: grip.x + 3, y: grip.y });
    check(input.value === '0.5' && captured.size === 0, 'Lifting a finger from the thumb preserves its value');
    send('pointerdown', grip, { pointerType: 'mouse' });
    check(input.value === '0.5', 'Grabbing the edge of the thumb does not jump');
    const moved = { x: grip.x + (rect.width - thumb) * .1, y: grip.y };
    send('pointermove', moved, { pointerType: 'mouse' });
    send('pointerup', { x: moved.x + 3, y: moved.y }, { pointerType: 'mouse' });
    check(input.value === '0.6', 'Thumb dragging retains its grab offset');

    send('pointerdown', point(.2));
    send('pointermove', point(.4));
    send('pointercancel', point(.4));
    send('pointermove', point(.9));
    check(input.value === '0.4' && captured.size === 0, 'Cancelled pointers stop changing the value');

    send('pointerdown', point(.9), { isPrimary: false });
    send('pointerup', point(.9), { isPrimary: false });
    send('pointerdown', point(.9), { pointerType: 'mouse', button: 2 });
    send('pointerup', point(.9), { pointerType: 'mouse', button: 2 });
    check(input.value === '0.4' && captured.size === 0, 'Secondary pointers and buttons are ignored');

    doc.querySelector('[data-toggle=gradient]').click();
    send('pointerdown', point(.9));
    send('pointermove', point(.8));
    send('pointerup', point(.8));
    check(input.value === '0.4' && captured.size === 0, 'Disabled sliders ignore pointer input');
    return { passed: assertions, total: assertions };
  } finally {
    app.dispose();
  }
}
