/** Motion for the public pages. Without it, or with reduced motion, every page still shows everything. */
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { followPointer } from "../glass.ts";

// The app used to live at the root. Agent cards on chain and old links still point here.
if (/^#(report|replies|inbox|proof|routing)(\/\w+)?$/.test(location.hash))
  location.replace(`./app${location.hash}`);

document.documentElement.classList.add("js");
followPointer();
gsap.registerPlugin(ScrollTrigger);
gsap.defaults({ ease: "power3.out" });

const all = (selector: string) => gsap.utils.toArray<HTMLElement>(selector);

const menu = document.querySelector<HTMLElement>("#menu");
menu?.addEventListener("click", () => menu.hidePopover());

const card = document.querySelector<HTMLElement>(".card");
const parties = all("[data-party][aria-pressed]");
for (const button of parties) {
  button.addEventListener("click", () => {
    if (!card) return;
    card.dataset.party = button.dataset.party;
    for (const other of parties) other.setAttribute("aria-pressed", `${other === button}`);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const shown = `dd[data-for="${button.dataset.party}"]`;
    gsap.fromTo(
      card.querySelectorAll(`${shown} .bar-text`),
      { scaleX: 0 },
      { scaleX: 1, duration: 0.45, stagger: 0.06 },
    );
    gsap.fromTo(card.querySelectorAll(`${shown}:not(.blank)`), { opacity: 0 }, { opacity: 1, duration: 0.5 });
  });
}

gsap.matchMedia().add("(prefers-reduced-motion: no-preference)", () => {
  const hero = document.querySelector(".hero");
  if (hero) {
    // Sticky, not pinned: a pin moves the picture in the page, which would start the light again.
    hero.classList.add("long");
    // Scrolling pushes the note under the door. The floor is cut off at the gap, so it disappears there.
    gsap
      .timeline({
        defaults: { ease: "none" },
        scrollTrigger: { trigger: hero, start: "top top", end: "bottom bottom", scrub: 0.6 },
      })
      .fromTo(
        ".hero-note",
        { yPercent: 0, scale: 1 },
        { yPercent: -120, scale: 0.5, duration: 1, immediateRender: false },
      )
      .to(".hero-copy", { y: -60, opacity: 0, duration: 0.55 }, 0.15)
      .to(".hero-foot", { opacity: 0, duration: 0.3 }, 0)
      .fromTo(".hero-door", { scale: 1 }, { scale: 1.12, transformOrigin: "50% 71.9%", duration: 1 }, 0);
  }

  for (const block of all(
    ".problem, .cases, .sees, .tour, .proof-band .copy, .numbers, .more, .stack, .faq, .last",
  )) {
    gsap.from(block.children, {
      y: 40,
      opacity: 0,
      duration: 0.9,
      stagger: 0.09,
      scrollTrigger: { trigger: block, start: "top 78%", once: true },
    });
  }
  for (const number of all("[data-count]")) {
    const end = Number(number.dataset.count);
    const value = { now: 0 };
    gsap.to(value, {
      now: end,
      duration: 1.4,
      scrollTrigger: { trigger: number, start: "top 85%", once: true },
      onUpdate: () => {
        number.textContent = `${Math.round(value.now)}`;
      },
    });
  }
  if (document.querySelector(".inside")) {
    gsap.fromTo(
      ".inside > img",
      { yPercent: -4 },
      { yPercent: 4, ease: "none", scrollTrigger: { trigger: ".inside", scrub: true } },
    );
  }
  for (const bar of all(".latency .bar")) {
    gsap.from(bar, {
      scaleX: 0,
      duration: 1.1,
      scrollTrigger: { trigger: ".latency", start: "top 75%", once: true },
    });
  }
});

/** On a wide screen the six steps share one place. Scrolling moves from one to the next. */
gsap.matchMedia().add("(prefers-reduced-motion: no-preference) and (min-width: 57rem)", () => {
  const how = document.querySelector(".how");
  if (!how) return;
  how.classList.add("pinned");
  const steps = all(".how-steps li");
  const line = gsap.timeline({
    defaults: { duration: 0.34, ease: "power2.inOut" },
    scrollTrigger: { trigger: how, start: "top top", end: `+=${steps.length * 75}%`, scrub: 0.5, pin: true },
  });
  line.to(".how-bar i", { scaleX: 1, duration: steps.length, ease: "none" }, 0);
  steps.forEach((step, i) => {
    const [art, text] = [step.querySelector(".how-art"), step.querySelector(".how-text")];
    if (i) {
      line.fromTo(
        art,
        { yPercent: 28, rotate: 7, autoAlpha: 0 },
        { yPercent: 0, rotate: 0, autoAlpha: 1 },
        i - 0.14,
      );
      line.fromTo(text, { y: 46, autoAlpha: 0 }, { y: 0, autoAlpha: 1 }, i - 0.08);
    }
    if (i < steps.length - 1) {
      line.to(art, { yPercent: -28, rotate: -7, autoAlpha: 0, duration: 0.32 }, i + 0.7);
      line.to(text, { y: -46, autoAlpha: 0, duration: 0.26 }, i + 0.7);
    }
  });
  return () => how.classList.remove("pinned");
});

const film = document.querySelector<HTMLVideoElement>(".tour video");
if (film) {
  // Safari wants to ask for parts of a film, and our web host only sends whole files. So fetch it whole.
  const chapters = Array.from(document.querySelectorAll<HTMLAnchorElement>(".chapters a"));
  const seconds = (link: HTMLAnchorElement) => Number(link.hash.slice(3));
  for (const link of chapters) {
    link.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      film.scrollIntoView({ block: "center", behavior: "instant" });
      film.currentTime = seconds(link);
      film.play().catch(() => film.focus());
    });
  }
  film.addEventListener("timeupdate", () => {
    const active = chapters.findLast((link) => film.currentTime >= seconds(link));
    for (const link of chapters) {
      if (link === active) link.setAttribute("aria-current", "time");
      else link.removeAttribute("aria-current");
    }
  });
  let asked = false;
  const load = async () => {
    const response = await fetch(film.src);
    if (!response.ok) return;
    const copy = URL.createObjectURL(await response.blob());
    const { currentTime, paused } = film;
    film.src = copy;
    film.currentTime = currentTime;
    if (!paused) film.play().catch(() => {});
  };
  new IntersectionObserver(([entry]) => {
    if (!entry?.isIntersecting) return film.pause();
    if (asked) return;
    asked = true;
    load().catch(() => {});
  }).observe(film);
}
