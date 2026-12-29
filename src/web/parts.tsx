import { gsap } from "gsap";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Hex } from "viem";
import type { BadgeKey } from "../core/client.ts";
import { DOOR } from "../core/config.ts";
import envelope from "./art/envelope.webp";
import { calm } from "./glass.ts";
import type { Landed, Step } from "./session.ts";

/** An envelope on the floor. It waits while the stamp is computed and moves to the gap while it is on its way. */
const SENDING: Record<Step, string> = {
  moving: "Taking a Nym exit that you have not sent anything through yet.",
  stamping: "Computing a stamp. It keeps spam out without asking for money or a name.",
  sending: "Sending through Nym, then checking BNB Chain. This can take half a minute.",
};

export function SendState({ step }: { step: Step }) {
  const note = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (calm()) return;
    const tween =
      step !== "sending"
        ? gsap.fromTo(
            note.current,
            { z: -14 },
            { z: 14, duration: 0.7, repeat: -1, yoyo: true, ease: "sine" },
          )
        : gsap.fromTo(
            note.current,
            { y: 0, scale: 1, opacity: 1 },
            { y: -150, scale: 0.72, duration: 2.6, repeat: -1, repeatDelay: 0.5, ease: "power2.inOut" },
          );
    return () => {
      tween.revert();
    };
  }, [step]);
  return (
    <div className="sending" data-step={step}>
      <div className="floor-view" aria-hidden="true">
        <img ref={note} src={envelope} alt="" />
      </div>
      <p className="hint" role="status">
        {SENDING[step]}
      </p>
    </div>
  );
}

/** What a view is for, next to the form that does it. */
export function Aside({ art, title, points }: { art: string; title: string; points: string[] }) {
  return (
    <aside>
      <img src={art} alt="" width="520" height="520" />
      <h2>{title}</h2>
      <ol className="points">
        {points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ol>
    </aside>
  );
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="plain"
      onClick={() =>
        void navigator.clipboard.writeText(text).then(
          () => setCopied(true),
          () => setCopied(false),
        )
      }
    >
      {copied ? "Copied" : label}
    </button>
  );
}

export function CodeCard({ code, label, children }: { code: string; label: string; children: ReactNode }) {
  return (
    <div className="code-card">
      <h3>{label}</h3>
      <output>{code}</output>
      <CopyButton text={code} label="Copy code" />
      <p>{children}</p>
    </div>
  );
}

export function save(name: string, content: unknown) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(content, null, 2)], { type: "application/json" }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

export function ProofButton({ landed, opening }: { landed: Landed; opening: Hex }) {
  return (
    <button
      type="button"
      onClick={() => {
        save(`underdoor-proof-${landed.index}.json`, {
          door: DOOR.address,
          chainId: DOOR.chainId,
          index: landed.index,
          opening,
        });
      }}
    >
      Save proof file
    </button>
  );
}

/** What the reporter shows to others. It does not hold the report, only which envelope was confirmed. */
export function BadgeButton({ index, uid, salt }: { index: number } & BadgeKey) {
  return (
    <button
      type="button"
      onClick={() =>
        save(`underdoor-badge-${index}.json`, {
          door: DOOR.address,
          chainId: DOOR.chainId,
          index,
          badge: { uid, salt },
        })
      }
    >
      Save badge file
    </button>
  );
}

/** Asks for a return code or an inbox code. Nothing is stored in the browser. */
export function CodeForm({
  label,
  action,
  onCode,
}: {
  label: string;
  action: string;
  onCode: (code: string) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  return (
    <form
      autoComplete="off"
      spellCheck={false}
      autoCorrect="off"
      onSubmit={(event) => {
        event.preventDefault();
        setError("");
        onCode(text).catch((cause: Error) => setError(cause.message));
      }}
    >
      <label>
        {label}
        <input
          className="code"
          value={text}
          onChange={(event) => setText(event.target.value)}
          autoComplete="off"
          spellCheck={false}
          placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
          required
        />
      </label>
      {error && (
        <p className="problem" role="alert">
          {error}
        </p>
      )}
      <button type="submit">{action}</button>
    </form>
  );
}

export function WriteBack({
  label,
  onSend,
}: {
  label: string;
  onSend: (body: string, onStep: (step: Step) => void) => Promise<void>;
}) {
  const [body, setBody] = useState("");
  const [step, setStep] = useState<Step | null>(null);
  const [error, setError] = useState("");
  return (
    <form
      autoComplete="off"
      spellCheck={false}
      autoCorrect="off"
      onSubmit={async (event) => {
        event.preventDefault();
        setError("");
        setStep("stamping");
        try {
          await onSend(body.trim(), setStep);
          setBody("");
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : "It was not sent.");
        }
        setStep(null);
      }}
    >
      <label>
        {label}
        <textarea
          autoComplete="off"
          spellCheck={false}
          autoCorrect="off"
          rows={4}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          disabled={!!step}
          required
        />
      </label>
      {error && (
        <p className="problem" role="alert">
          {error}
        </p>
      )}
      <button type="submit" disabled={!!step || !body.trim()}>
        Send
      </button>
      {step && <SendState step={step} />}
    </form>
  );
}
