import { useRef, useState } from "react";
import type { Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { BADGE_TOO_OLD, type SignedBadge, type Signer } from "../../core/client.ts";
import { newCode, parseCode } from "../../core/code.ts";
import { PAGE } from "../../core/config.ts";
import {
  agentCard,
  IDENTITY_REGISTRY,
  parseSubject,
  reportLink,
  type Subject,
  securityTxt,
} from "../../core/door.ts";
import { commitmentOf, type Keys, keysFrom } from "../../core/envelope.ts";
import { CodeCard, CodeForm, CopyButton, ProofButton, WriteBack } from "../parts.tsx";
import {
  explain,
  type Letter,
  lettersFor,
  type Sealed,
  type Session,
  sealOnce,
  send,
  stampInWorker,
  when,
} from "../session.ts";
import { browserWallet } from "../wallet.ts";

type State =
  | { kind: "closed" }
  | { kind: "opened"; code: string; keys: Keys; name: string; subject: Subject }
  | {
      kind: "reading";
      keys: Keys;
      letters: Letter[];
      checking: boolean;
      sent: { returnKey: Hex; body: string }[];
    };

function subjectFrom(kind: "contract" | "agent", text: string): Subject {
  const subject = parseSubject(text);
  if (!subject || text.startsWith("0x") !== (kind === "contract"))
    throw new Error(kind === "contract" ? "That is not a contract address." : "That is not an agent number.");
  return subject;
}

/** What the project puts on its own site, so that finders do not have to know Underdoor. */
function PublicLink({ subject }: { subject: Subject }) {
  const link = reportLink(PAGE, subject);
  const file = securityTxt(PAGE, subject, new Date());
  return (
    <div className="public-link">
      <h3>Tell people where to report</h3>
      <p>
        This link opens the form with your project chosen. Which project it names stays in the visitor's
        browser.
      </p>
      <pre>{link}</pre>
      <CopyButton text={link} label="Copy link" />
      <p>
        Researchers look for this file at <code>/.well-known/security.txt</code> on your site:
      </p>
      <pre>{file}</pre>
      <CopyButton text={file} label="Copy security.txt" />
    </div>
  );
}

export function InboxView({ session, onOpened }: { session: Session | null; onOpened: () => Promise<void> }) {
  const [state, setState] = useState<State>({ kind: "closed" });
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [kind, setKind] = useState<"contract" | "agent">("contract");
  const [target, setTarget] = useState("");
  const [name, setName] = useState("");
  const sealed = useRef<Sealed | null>(null);
  /** Kept across retries. The relay can post an inbox and still answer with an error. */
  const code = useRef("");
  /** Owners of practice projects from this tab. A real owner signs with a wallet. */
  const practised = useRef(new Map<bigint, ReturnType<typeof privateKeyToAccount>>());
  const [confirmed, setConfirmed] = useState<number[]>([]);
  /** What is already done for a badge, by envelope. A badge is final, so a retry goes on and does not start over. */
  const badges = useRef(new Map<number, { signed: SignedBadge; sealed?: Sealed }>());
  const practice = useRef<{ account: ReturnType<typeof privateKeyToAccount>; agentId: bigint } | null>(null);

  async function publish(signer: Signer, subject: Subject, label: string) {
    if (!session) return;
    code.current ||= newCode();
    const keys = await keysFrom(parseCode(code.current) ?? new Uint8Array());
    setBusy("Publishing the inbox through Nym.");
    await session.client.openInbox(signer, { ...subject, key: keys.publicKey, name: label }, (id) =>
      stampInWorker(session.client.door, id),
    );
    setState({ kind: "opened", code: code.current, keys, name: label, subject });
    code.current = "";
    practice.current = null;
    await onOpened();
  }

  const run = (work: () => Promise<void>) => {
    setError("");
    work()
      .catch((cause: unknown) => setError(explain(cause)))
      .finally(() => setBusy(""));
  };

  const practise = () =>
    run(async () => {
      if (!session) return;
      await session.freshExit();
      setBusy("Registering a free ERC-8004 identity. BNB Chain's MegaFuel pays the gas.");
      const label = "Practice project";
      if (!practice.current) {
        const account = privateKeyToAccount(generatePrivateKey());
        practice.current = {
          account,
          agentId: await session.client.registerIdentity(account, agentCard(label, PAGE)),
        };
        practised.current.set(practice.current.agentId, account);
      }
      const { account, agentId } = practice.current;
      await publish(account, { target: IDENTITY_REGISTRY, agentId }, label);
    });

  const openForOwner = () =>
    run(async () => {
      await session?.freshExit();
      setBusy("Waiting for your wallet. It only signs a message.");
      await publish(await browserWallet(), subjectFrom(kind, target.trim()), name.trim());
    });

  /** Publishes the badge, then sends the reporter what connects it to their report. */
  const confirm = (letter: Letter) =>
    run(async () => {
      if (!session || state.kind !== "reading" || letter.message.kind !== "report") return;
      const { client } = session;
      await session.freshExit();
      let badge = badges.current.get(letter.index);
      if (!badge) {
        const stored = (await client.envelopes())[letter.index];
        if (!stored) return;
        setBusy("Sign that this report was valid and is fixed.");
        const subject = { target: letter.message.target, agentId: BigInt(letter.message.agentId) };
        const own = subject.target === IDENTITY_REGISTRY && practised.current.get(subject.agentId);
        const claim = { ...subject, commitment: commitmentOf(stored.envelope) };
        const signed = await client.signBadge(own || (await browserWallet()), claim, (id) =>
          stampInWorker(client.door, id),
        );
        badge = { signed };
        badges.current.set(letter.index, badge);
      }
      if (!badge.sealed) {
        setBusy("Publishing it on BNB Attestation Service.");
        try {
          const key = await client.publishBadge(badge.signed);
          const message = { kind: "badge", index: letter.index, ...key } as const;
          badge.sealed = await sealOnce(null, letter.returnKey, message, state.keys.publicKey);
        } catch (cause) {
          if (cause instanceof Error && cause.message === BADGE_TOO_OLD) badges.current.delete(letter.index);
          throw cause;
        }
      }
      setBusy("Telling the reporter, in a sealed envelope.");
      await send(session, badge.sealed, () => {});
      setConfirmed((all) => [...all, letter.index]);
    });

  async function read(keys: Keys) {
    if (!session) throw new Error("Nym is still connecting. Try again in a moment.");
    const sent = state.kind === "reading" ? state.sent : [];
    if (state.kind === "reading") setState({ ...state, checking: true });
    try {
      setState({
        kind: "reading",
        keys,
        letters: await lettersFor(session, keys),
        checking: false,
        sent,
      });
    } catch (cause) {
      if (state.kind === "reading") setState({ ...state, checking: false });
      throw cause;
    }
  }

  if (state.kind === "opened") {
    return (
      <div className="sheet glass">
        <h2>{state.name} has an inbox.</h2>
        <CodeCard code={state.code} label="Your inbox code">
          Store it like a private key. Whoever has it can read every report, and it cannot be recovered.
        </CodeCard>
        <div className="row">
          <a className="button" href="#report">
            Send it a test report
          </a>
          <button type="button" className="plain" onClick={() => run(() => read(state.keys))}>
            Read the inbox
          </button>
        </div>
        <PublicLink subject={state.subject} />
        {error && (
          <p className="problem" role="alert">
            {error}
          </p>
        )}
      </div>
    );
  }

  if (state.kind === "reading") {
    const reports = state.letters.flatMap((letter) =>
      letter.message.kind === "report" ? [{ ...letter, message: letter.message }] : [],
    );
    return (
      <div className="stack">
        <div className="row">
          <h2>{reports.length === 1 ? "1 report" : `${reports.length} reports`}</h2>
          <button
            type="button"
            className="plain"
            onClick={() => run(() => read(state.keys))}
            disabled={state.checking}
          >
            {state.checking ? "Looking" : "Look again"}
          </button>
        </div>
        {!reports.length && <p>Nothing has come under the door yet.</p>}
        {busy && (
          <p className="hint" role="status">
            {busy}
          </p>
        )}
        {error && (
          <p className="problem" role="alert">
            {error}
          </p>
        )}
        {reports.map(({ index, droppedAt, opening, returnKey, message }) => (
          <article className="sheet glass" key={index}>
            <p className="hint">
              <strong data-severity={message.severity}>{message.severity}</strong> {when(droppedAt)}, envelope{" "}
              {index}
            </p>
            <h3>{message.title}</h3>
            <p className="report-body">{message.body}</p>
            <ol className="letters">
              {state.letters.map(
                (letter) =>
                  letter.message.kind === "followup" &&
                  letter.returnKey === returnKey && (
                    <li key={letter.index}>
                      <time>{when(letter.droppedAt)}</time>
                      <p>{letter.message.body}</p>
                    </li>
                  ),
              )}
              {state.sent
                .filter((note) => note.returnKey === returnKey)
                .map((note, i) => (
                  <li key={i} className="mine">
                    <time>You, just now</time>
                    <p>{note.body}</p>
                  </li>
                ))}
            </ol>
            {session && (
              <WriteBack
                label="Answer the reporter"
                onSend={async (body, onStep) => {
                  const reply = { kind: "reply", body } as const;
                  sealed.current = await sealOnce(sealed.current, returnKey, reply, state.keys.publicKey);
                  await send(session, sealed.current, onStep);
                  sealed.current = null;
                  setState({ ...state, sent: [...state.sent, { returnKey, body }] });
                }}
              />
            )}
            <div className="row">
              <ProofButton landed={{ index, droppedAt }} opening={opening} />
              <button
                type="button"
                className="plain"
                disabled={!!busy || confirmed.includes(index)}
                onClick={() => confirm({ index, droppedAt, opening, returnKey, message })}
              >
                {confirmed.includes(index) ? "Confirmed in public" : "Confirm: valid and fixed"}
              </button>
            </div>
            <p className="hint">
              Confirming is public and final. It says that your project got a valid report and fixed it, not
              which one. Do it only after the fix is live.
            </p>
          </article>
        ))}
      </div>
    );
  }

  return (
    <div className="columns">
      <div className="sheet glass">
        <h2>Try it with a practice project</h2>
        <p>
          This registers a new ERC-8004 identity on BSC testnet and opens an inbox for it. You need no wallet
          and no test BNB.
        </p>
        <ol className="points">
          <li>You get an inbox code.</li>
          <li>Send yourself a report.</li>
          <li>Read it and answer it.</li>
        </ol>
        <button type="button" onClick={practise} disabled={!session || !!busy}>
          Open a practice inbox
        </button>
      </div>
      <form
        autoComplete="off"
        spellCheck={false}
        autoCorrect="off"
        className="sheet glass"
        onSubmit={(event) => {
          event.preventDefault();
          openForOwner();
        }}
      >
        <h2>Open one for your project</h2>
        <div className="choices" role="radiogroup" aria-label="What do you own?">
          {(["contract", "agent"] as const).map((option) => (
            <label key={option}>
              <input type="radio" name="kind" checked={kind === option} onChange={() => setKind(option)} />
              {option === "contract" ? "A contract" : "An ERC-8004 agent"}
            </label>
          ))}
        </div>
        <label>
          {kind === "contract" ? "Contract address on BSC testnet" : "Agent number on BSC testnet"}
          <input
            className="code"
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            required
          />
        </label>
        <label>
          Project name
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={40} required />
        </label>
        <p className="hint">
          Sign as the owner of the agent, or as the owner or default admin of the contract. Underdoor pays the
          gas. Your wallet extension uses its own connection, outside Nym.
        </p>
        <button type="submit" disabled={!session || !!busy}>
          Sign and open the inbox
        </button>
      </form>
      <div className="sheet glass">
        <h2>Read your reports</h2>
        <CodeForm
          label="Inbox code"
          action="Read the inbox"
          onCode={async (text) => {
            const code = parseCode(text);
            if (!code) throw new Error("That is not an inbox code. It has 32 letters and digits.");
            await read(await keysFrom(code));
          }}
        />
      </div>
      {code.current && (
        <CodeCard code={code.current} label="This inbox is not open yet">
          Save this code now. It works once the page says that your project has an inbox. If there is an
          error, sign again in this tab and the code stays the same. Whoever has it can read every report.
        </CodeCard>
      )}
      {busy && (
        <p className="hint" role="status">
          {busy} This can take half a minute.
        </p>
      )}
      {error && (
        <p className="problem" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
