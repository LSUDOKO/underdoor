import { useRef, useState } from "react";
import { type Hex, isAddress } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { Signer } from "../../core/client.ts";
import { newCode, parseCode } from "../../core/code.ts";
import { PAGE } from "../../core/config.ts";
import { agentCard, IDENTITY_REGISTRY, type Subject } from "../../core/door.ts";
import { type Keys, keysFrom } from "../../core/envelope.ts";
import { CodeCard, CodeForm, ProofButton, WriteBack } from "../parts.tsx";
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
  | { kind: "opened"; code: string; keys: Keys; name: string }
  | {
      kind: "reading";
      keys: Keys;
      letters: Letter[];
      checking: boolean;
      sent: { returnKey: Hex; body: string }[];
    };

function subjectFrom(kind: "contract" | "agent", text: string): Subject {
  if (kind === "contract") {
    if (!isAddress(text)) throw new Error("That is not a contract address.");
    return { target: text, agentId: 0n };
  }
  if (!/^\d{1,20}$/.test(text)) throw new Error("That is not an agent number.");
  return { target: IDENTITY_REGISTRY, agentId: BigInt(text) };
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
  const practice = useRef<{ account: ReturnType<typeof privateKeyToAccount>; agentId: bigint } | null>(null);

  async function publish(signer: Signer, subject: Subject, label: string) {
    if (!session) return;
    code.current ||= newCode();
    const keys = await keysFrom(parseCode(code.current) ?? new Uint8Array());
    setBusy("Publishing the inbox through Nym.");
    await session.client.openInbox(signer, { ...subject, key: keys.publicKey, name: label }, (id) =>
      stampInWorker(session.client.door, id),
    );
    setState({ kind: "opened", code: code.current, keys, name: label });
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
            <ProofButton landed={{ index, droppedAt }} opening={opening} />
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
        <CodeCard code={code.current} label="Your inbox code">
          Write this down now, even if publishing fails. Whoever has it can read every report.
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
