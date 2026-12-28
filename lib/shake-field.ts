/** Shakes a control that stops a save, in its own place (`data-shake`, app/styles/motion.css). Pressing Save again shakes
 * it again: the reflow between taking the mark off and putting it back restarts the animation. */
export function shakeField(control: HTMLElement | null | undefined) {
 if (!control) return;
 control.removeAttribute('data-shake');
 void control.offsetWidth;
 control.setAttribute('data-shake', '');
 control.addEventListener('animationend', () => control.removeAttribute('data-shake'), { once: true });
}
