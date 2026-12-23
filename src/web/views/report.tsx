import { useRef, useState } from "react";
import { newCode, parseCode } from "../../core/code.ts";
import { IDENTITY_REGISTRY, type Inbox } from "../../core/door.ts";
import { keysFrom, MAX_MESSAGE_BYTES, type Message, messageBytes, SEVERITIES } from "../../core/envelope.ts";
import type { Directory } from "../app.tsx";
import { CodeCard, ProofButton, SendState } from "../parts.tsx";
import {
  explain,
  type Landed,
  plain,
  type Sealed,
  type Session,
  type Step,
  sealOnce,
  send,
  short,
} from "../session.ts";

type Phase =
  | { kind: "writing"; error?: string }
  | { kind: "sending"; step: Step }
  | { kind: "sent"; landed: Landed; sealed: Sealed; code: string; to: string };

const subjectLabel = (inbox: Inbox) =>
  inbox.target === IDENTITY_REGISTRY ? `ERC-8004 agent ${inbox.agentId}` : `Contract ${short(inbox.target)}`;
const idOf = (inbox: Inbox) => `${inbox.target}/${inbox.agentId}`;

export function ReportView({
  session,
  directory,
  reload,
  signedHere,
}: {
  session: Session | null;
  directory: Directory;
  reload: () => void;
  signedHere: boolean;
}) {
  const [chosen, setChosen] = useState("");
  const [severity, setSeverity] = useState<(typeof SEVERITIES)[number]>("high");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "writing" });
  const code = useRef("");
  if (!code.current) code.current = newCode();
  const sealed = useRef<Sealed | null>(null);

  const inboxes = directory.kind === "ready" ? directory.inboxes : [];
  const inbox = inboxes.find((entry) => idOf(entry) === chosen);

  const draft: Message & { kind: "report" } = {
    kind: "report",
    target: IDENTITY_REGISTRY,
    agentId: "0",
    severity,
    title,
    body,
  };
  const left = MAX_MESSAGE_BYTES - messageBytes({ ...draft, agentId: `${inbox?.agentId ?? 0n}` });
  const ready = session && inbox && title.trim() && body.trim() && left >= 0;

  async function submit() {
    if (!session || !inbox) return;
    setPhase({ kind: "sending", step: "stamping" });
    try {
      // The project may have changed its key while this was being written.
      const now = (await session.client.directory()).find((entry) => idOf(entry) === idOf(inbox));
      if (now?.key !== inbox.key) {
        reload();
        throw new Error("This project just changed or closed its inbox. Check it and send again.");
      }
      const { publicKey } = await keysFrom(parseCode(code.current) ?? new Uint8Array());
      const message = { ...draft, target: inbox.target, agentId: `${inbox.agentId}` };
      sealed.current = await sealOnce(sealed.current, inbox.key, message, publicKey);
      const landed = await send(session.client, sealed.current, (step) =>
        setPhase({ kind: "sending", step }),
      );
      setPhase({ kind: "sent", landed, sealed: sealed.current, code: code.current, to: plain(inbox.name) });
    } catch (error) {
      setPhase({ kind: "writing", error: explain(error) });
    }
  }

  if (phase.kind === "sent") {
    return (
      <div className="sheet">
        <h2>Your report is under the door.</h2>
        <p>
          It is envelope {phase.landed.index} on BNB Chain. It looks like every other envelope. Only{" "}
          {phase.to} can tell that it is a report, and for whom.
        </p>
        <CodeCard code={phase.code} label="Your return code">
          Write this down. It is the only way to read the answer, and it cannot be recovered.
        </CodeCard>
        <p>
          Keep the proof file private until you want to go public. It holds your full report, and shows you
          had it by now.
        </p>
        <div className="row">
          <ProofButton landed={phase.landed} opening={phase.sealed.opening} />
          <button type="button" className="plain" onClick={() => location.reload()}>
            Reload to write another
          </button>
        </div>
      </div>
    );
  }

  const sending = phase.kind === "sending";
  return (
    <div className="beside">
      <form
        className="sheet"
        data-sliding={sending || undefined}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <fieldset disabled={sending}>
          <label>
            Project
            <select value={chosen} onChange={(event) => setChosen(event.target.value)} required>
              <option value="" disabled>
                {directory.kind === "ready"
                  ? inboxes.length
                    ? "Choose who should get this"
                    : "No project has opened an inbox yet"
                  : directory.kind === "failed"
                    ? "The list did not load"
                    : "Loading the list through Nym"}
              </option>
              {inboxes.map((entry) => (
                <option key={idOf(entry)} value={idOf(entry)}>
                  {subjectLabel(entry)}, calls itself “{plain(entry.name)}”
                </option>
              ))}
            </select>
          </label>
          {directory.kind === "failed" && (
            <p className="problem" role="alert">
              {directory.reason}{" "}
              <button type="button" className="plain" onClick={reload}>
                Load the list again
              </button>
            </p>
          )}
          {inbox && (
            <p className="hint">
              Names are chosen by the project. Check that this is the contract with the problem:{" "}
              <code>{inbox.target}</code>
              {inbox.target === IDENTITY_REGISTRY && `, agent ${inbox.agentId}`}
            </p>
          )}
          <div className="severity" role="radiogroup" aria-label="How bad is it?">
            {SEVERITIES.map((level) => (
              <label key={level}>
                <input
                  type="radio"
                  name="severity"
                  checked={severity === level}
                  onChange={() => setSeverity(level)}
                />
                {level}
              </label>
            ))}
          </div>
          <label>
            What is wrong, in one line
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={140}
              required
            />
          </label>
          <label>
            How to reproduce it
            <textarea rows={9} value={body} onChange={(event) => setBody(event.target.value)} required />
          </label>
          <p className={left < 0 ? "problem" : "hint"}>
            {left < 0
              ? `${-left} bytes too long. Shorten it, or send the rest as a follow-up.`
              : `${left} bytes left. Leave out anything only you would know.`}
          </p>
        </fieldset>
        {phase.kind === "writing" && phase.error && (
          <p className="problem" role="alert">
            {phase.error} Your text is still here. Sending the same text again cannot create a duplicate.
          </p>
        )}
        {signedHere && (
          <p className="problem">
            You opened an inbox in this tab. Our relay could link it to a report sent from here. That is fine
            for practice. For a real report, reload first to get a new route.
          </p>
        )}
        {sealed.current && (
          <CodeCard code={code.current} label="Your return code">
            Write this down now, even if sending fails. It is the only way to read the answer.
          </CodeCard>
        )}
        <button type="submit" disabled={!ready || sending}>
          Slide it under the door
        </button>
        {sending && <SendState step={phase.step} />}
      </form>
      <WhoLearnsWhat />
    </div>
  );
}

function WhoLearnsWhat() {
  return (
    <aside>
      <h2>Who learns what</h2>
      <dl>
        <dt>The project</dt>
        <dd>What you write, and when it arrived.</dd>
        <dt>Our relay, which pays the gas</dt>
        <dd>The address of a Nym exit, and 4096 sealed bytes.</dd>
        <dt>BNB Chain and its servers</dt>
        <dd>That one more envelope exists. Not who it is for.</dd>
        <dt>Your Nym entry node, and the web host</dt>
        <dd>Your IP address, and that you use Nym or opened this page. Not what you send.</dd>
      </dl>
    </aside>
  );
}
