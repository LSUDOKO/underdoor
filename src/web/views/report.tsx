import { useEffect, useRef, useState } from "react";
import { newCode, parseCode } from "../../core/code.ts";
import { IDENTITY_REGISTRY, type Inbox, plain, type Subject, sameSubject } from "../../core/door.ts";
import { keysFrom, MAX_MESSAGE_BYTES, type Message, pack, SEVERITIES } from "../../core/envelope.ts";
import type { Directory } from "../app.tsx";
import key from "../art/key.webp";
import same from "../art/same.webp";
import { CodeCard, ProofButton, SendState } from "../parts.tsx";
import {
  explain,
  type Landed,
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

const subjectLabel = (inbox: Subject) =>
  inbox.target === IDENTITY_REGISTRY ? `ERC-8004 agent ${inbox.agentId}` : `Contract ${short(inbox.target)}`;
const idOf = (inbox: Inbox) => `${inbox.target}/${inbox.agentId}`;

export function ReportView({
  session,
  directory,
  linked,
  reload,
}: {
  session: Session | null;
  directory: Directory;
  linked: Subject | null;
  reload: () => void;
}) {
  const [chosen, setChosen] = useState("");
  const [severity, setSeverity] = useState<(typeof SEVERITIES)[number]>("high");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "writing" });
  const [step, setStep] = useState(0);
  const [search, setSearch] = useState("");
  const code = useRef("");
  if (!code.current) code.current = newCode();
  const sealed = useRef<Sealed | null>(null);

  const inboxes = directory.kind === "ready" ? directory.inboxes : [];
  // A link only chooses from the list that BNB Chain vouches for.
  const viaLink = linked && inboxes.find((entry) => sameSubject(entry, linked));
  const linkedId = viaLink ? idOf(viaLink) : "";
  useEffect(() => {
    if (linkedId) setChosen(linkedId);
  }, [linkedId]);
  const inbox = inboxes.find((entry) => idOf(entry) === chosen);
  const wanted = search.trim().toLowerCase();
  const matches = inboxes.filter((entry) =>
    `${entry.target} ${entry.agentId} ${subjectLabel(entry)} ${plain(entry.name)}`
      .toLowerCase()
      .includes(wanted),
  );

  const target = inbox?.target ?? IDENTITY_REGISTRY;
  const agentId = `${inbox?.agentId ?? 0n}`;
  const [left, setLeft] = useState(MAX_MESSAGE_BYTES);
  useEffect(() => {
    let current = true;
    void pack({ kind: "report", target, agentId, severity, title, body }).then(({ length }) => {
      if (current) setLeft(MAX_MESSAGE_BYTES - length);
    });
    return () => {
      current = false;
    };
  }, [target, agentId, severity, title, body]);
  const written = !!title.trim() && !!body.trim() && left >= 0;
  const ready = session && inbox && written;

  async function submit() {
    if (!session || !inbox) return;
    setPhase({ kind: "sending", step: "moving" });
    try {
      await session.freshExit();
      // The project may have changed its key while this was being written.
      const now = (await session.client.directory()).find((entry) => idOf(entry) === idOf(inbox));
      if (now?.key !== inbox.key) {
        reload();
        throw new Error("This project just changed or closed its inbox. Check it and send again.");
      }
      const { publicKey } = await keysFrom(parseCode(code.current) ?? new Uint8Array());
      const message: Message = { kind: "report", target, agentId, severity, title, body };
      sealed.current = await sealOnce(sealed.current, inbox.key, message, publicKey);
      const landed = await send(session, sealed.current, (step) => setPhase({ kind: "sending", step }));
      setPhase({ kind: "sent", landed, sealed: sealed.current, code: code.current, to: plain(inbox.name) });
    } catch (error) {
      setPhase({ kind: "writing", error: explain(error) });
    }
  }

  /** A new code each time, or a project could tell that two reports came from one person. */
  function another() {
    code.current = newCode();
    sealed.current = null;
    setTitle("");
    setBody("");
    setStep(0);
    setPhase({ kind: "writing" });
  }

  if (phase.kind === "sent") {
    return (
      <div className="beside">
        <div className="sheet glass">
          <Steps now={3} />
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
            <button type="button" className="plain" onClick={another}>
              Write another
            </button>
          </div>
        </div>
        <aside className="art">
          <img src={key} alt="" width="520" height="520" />
          <p className="hint">Come back with this code in a few days. Any computer will do.</p>
        </aside>
      </div>
    );
  }

  const sending = phase.kind === "sending";
  return (
    <div className="beside">
      <form
        autoComplete="off"
        spellCheck={false}
        autoCorrect="off"
        className="sheet glass"
        onSubmit={(event) => {
          event.preventDefault();
          if (step < 2) setStep(step + 1);
          else void submit();
        }}
      >
        <Steps now={step} {...(!sending && { go: setStep })} />
        <fieldset disabled={sending} hidden={step !== 0}>
          <h2>Who should get it?</h2>
          <label>
            Find a project
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Contract address, agent number or name"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <label>
            Project
            <select value={chosen} onChange={(event) => setChosen(event.target.value)}>
              <option value="" disabled>
                {directory.kind === "ready"
                  ? inboxes.length
                    ? matches.length
                      ? `Choose who should get this (${matches.length})`
                      : "No project matches"
                    : "No project has opened an inbox yet"
                  : directory.kind === "failed"
                    ? "The list did not load"
                    : "Loading the list through Nym"}
              </option>
              {inboxes.map((entry) => (
                <option
                  key={idOf(entry)}
                  value={idOf(entry)}
                  hidden={!matches.includes(entry)}
                  disabled={!matches.includes(entry)}
                >
                  {subjectLabel(entry)}, calls itself “{plain(entry.name)}”
                </option>
              ))}
            </select>
          </label>
          {linked && directory.kind === "ready" && !viaLink && (
            <p className="problem" role="alert">
              The link you followed names {subjectLabel(linked)}, which has no open inbox. Do not send its
              report to another project.
            </p>
          )}
          {directory.kind === "failed" && (
            <p className="problem" role="alert">
              {directory.reason}{" "}
              <button type="button" className="plain" onClick={reload}>
                Load the list again
              </button>
            </p>
          )}
          {inbox ? (
            <p className="hint">
              Names are chosen by the project. Check that this is the contract with the problem:{" "}
              <code>{inbox.target}</code>
              {inbox.target === IDENTITY_REGISTRY && `, agent ${inbox.agentId}`}
            </p>
          ) : (
            <p className="hint">
              Only the owner of a contract or agent can open its inbox. BNB Chain checks that. Just trying it
              out? <a href="#inbox">Open a practice inbox</a> first.
            </p>
          )}
          <button type="submit" disabled={!inbox}>
            Continue to the report
          </button>
        </fieldset>
        <fieldset disabled={sending} hidden={step !== 1}>
          <h2>What is wrong?</h2>
          <div className="choices" role="radiogroup" aria-label="How bad is it?">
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
              autoComplete="off"
              spellCheck={false}
              autoCorrect="off"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={140}
            />
          </label>
          <label>
            How to reproduce it
            <textarea
              autoComplete="off"
              spellCheck={false}
              autoCorrect="off"
              rows={9}
              value={body}
              onChange={(event) => setBody(event.target.value)}
            />
          </label>
          <p className={left < 0 ? "problem" : "hint"}>
            {left < 0
              ? `Too long by about ${-left} letters. Shorten it, or send the rest as a follow-up.`
              : `Room for at least ${left} more letters. Leave out anything only you would know.`}
          </p>
          <div className="row">
            <button type="submit" disabled={!written}>
              Continue to the check
            </button>
            <button type="button" className="plain" onClick={() => setStep(0)}>
              Back
            </button>
          </div>
        </fieldset>
        <div hidden={step !== 2}>
          <h2>Check it, save your code, send it.</h2>
          <article className="preview">
            <p className="hint">
              <strong data-severity={severity}>{severity}</strong>
              {inbox && ` report for ${subjectLabel(inbox)}, calls itself “${plain(inbox.name)}”`}
            </p>
            <h3>{title}</h3>
            <p className="report-body">{body}</p>
          </article>
          <CodeCard code={code.current} label="Your return code">
            Write this down now, even if sending fails. It is the only way to read the answer.
          </CodeCard>
          {phase.kind === "writing" && phase.error && (
            <p className="problem" role="alert">
              {phase.error} Your text is still here. Sending the same text again cannot create a duplicate.
            </p>
          )}
          <div className="row">
            <button type="submit" disabled={!ready || sending}>
              Slide it under the door
            </button>
            <button type="button" className="plain" onClick={() => setStep(1)} disabled={sending}>
              Back
            </button>
          </div>
          {sending && <SendState step={phase.step} />}
        </div>
      </form>
      <WhoLearnsWhat />
    </div>
  );
}

const STEPS = ["Project", "Report", "Check and send", "Return code"];

/** Where the reporter is. Finished steps can be opened again until the report is sent. */
function Steps({ now, go }: { now: number; go?: (step: number) => void }) {
  return (
    <ol className="steps" aria-label="Steps">
      {STEPS.map((name, i) => (
        <li key={name} aria-current={i === now ? "step" : undefined} data-done={i < now || undefined}>
          {go && i < now ? (
            <button type="button" className="step-link" onClick={() => go(i)}>
              {name}
            </button>
          ) : (
            <span>{name}</span>
          )}
        </li>
      ))}
    </ol>
  );
}

function WhoLearnsWhat() {
  return (
    <aside>
      <img src={same} alt="" width="520" height="520" />
      <h2>Who learns what</h2>
      <dl>
        <dt>The project</dt>
        <dd>What you write, and when it arrived.</dd>
        <dt>MegaFuel, which pays the gas</dt>
        <dd>
          The address of a Nym exit, and 1792 sealed bytes. The same goes for our relay, if it has to step in.
        </dd>
        <dt>BNB Chain and its servers</dt>
        <dd>That one more envelope exists. Not who it is for.</dd>
        <dt>Your Nym entry node, and the web host</dt>
        <dd>Your IP address, and that you use Nym or opened this page. Not what you send.</dd>
      </dl>
    </aside>
  );
}
