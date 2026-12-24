/** The highlight on glass follows the pointer. */
export function followPointer(): void {
  document.addEventListener(
    "pointermove",
    ({ target, clientX, clientY }) => {
      const pane = target instanceof Element && target.closest<HTMLElement>(".glass, .button, button");
      if (!pane) return;
      const { left, top } = pane.getBoundingClientRect();
      pane.style.setProperty("--gx", `${clientX - left}px`);
      pane.style.setProperty("--gy", `${clientY - top}px`);
    },
    { passive: true },
  );
}

export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
