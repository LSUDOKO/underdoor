import { gsap } from "gsap";
import { useEffect, useRef } from "react";
import { calm } from "./glass.ts";

const STOPS = [
  ["You", "This page"],
  ["Entry", "Sees your address"],
  ["Mix 1", "Shuffles"],
  ["Mix 2", "Shuffles"],
  ["Mix 3", "Shuffles"],
  ["Exit", "Seen by servers"],
  ["BNB Chain", "And our relay"],
] as const;

/** The path of every request. A light runs along it each time a real request ends, and keeps running while one is due. */
export function RouteStrip({
  link,
  requests,
}: {
  link: "connecting" | "ready" | "failed";
  /** How many requests have ended so far. */
  requests: number;
}) {
  const line = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (link !== "connecting" || calm() || !line.current) return;
    const search = gsap.fromTo(
      line.current.querySelector(".packet"),
      { left: "0%", opacity: 1 },
      { left: `${100 / (STOPS.length - 1)}%`, duration: 1.1, ease: "sine.inOut", repeat: -1, yoyo: true },
    );
    return () => {
      search.revert();
    };
  }, [link]);

  useEffect(() => {
    if (!requests || calm() || !line.current) return;
    const packet = document.createElement("i");
    packet.className = "packet";
    line.current.append(packet);
    gsap
      .timeline({ onComplete: () => packet.remove() })
      .fromTo(packet, { left: "0%", opacity: 1 }, { left: "100%", duration: 1.6, ease: "power1.inOut" })
      .to(packet, { opacity: 0, duration: 0.3 });
  }, [requests]);

  return (
    <div className="route" data-link={link} aria-hidden="true">
      <div className="route-line" ref={line}>
        <i className="packet" />
      </div>
      <ol>
        {STOPS.map(([name, role]) => (
          <li key={name}>
            <b>{name}</b>
            <span>{role}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
