import { useRef, useState } from "react";
import type { CheckedBadge } from "../../core/client.ts";
import { parseCode } from "../../core/code.ts";
import { commitmentOf, type Keys, keysFrom } from "../../core/envelope.ts";
import key from "../art/key.webp";
import { Aside, BadgeButton, CodeForm, WriteBack } from "../parts.tsx";
import {
  explain,
  type Letter,
  lettersFor,
  type Sealed,
  type Session,
  sealOnce,
  send,
  when,
} from "../session.ts";

type State =
  { kind: "locked" } | { kind: "open"; keys: Keys; letters: Letter[]; sent: string[]; checking: boolean };

type BadgeMessage = Extract<Letter["message"], { kind: "badge" }>;

/** The envelope only says that a badge exists. Looking it up tells a server which one, so the visitor decides when. */
function BadgeCard({ session, badge }: { session: Session | null; badge: BadgeMessage }) {
  const [checked, setChecked] = useState<CheckedBadge | null>(null);
  const [note, setNote] = useState("");

  async function check() {
    if (!session) return;
    setNote("Asking two BNB Chain servers through Nym.");
    try {
      await session.freshExit();
      const stored = (await session.client.envelopes())[badge.index];
      if (!stored) throw new Error(`There is no envelope ${badge.index} on chain.`);
      setChecked(await session.client.checkBadge(commitmentOf(stored.envelope), badge));
      setNote("");
    } catch (cause) {
      setNote(explain(cause));
    }
  }

  return (
    <div className="code-card">
      <h3>
        {checked
          ? "The project confirmed your report: valid and fixed."
          : "The project says it confirmed your report in public."}
      </h3>
      <p>
        {checked
          ? `Its owner signed that on BNB Chain on ${when(checked.confirmedAt)} and cannot take it back. The badge does not say which report it was. Only you and the project can show that.`
          : "Check that the badge is on BNB Chain and comes from the owner of the project."}
      </p>
      {checked ? (
        <BadgeButton {...badge} />
      ) : (
        <button type="button" onClick={() => void check()}>
          Check it on BNB Chain
        </button>
      )}
      {note && <p role="status">{note}</p>}
    </div>
  );
}

export function RepliesView({ session }: { session: Session | null }) {
  const [state, setState] = useState<State>({ kind: "locked" });
  const [error, setError] = useState("");
  const sealed = useRef<Sealed | null>(null);

  async function unlock(text: string) {
    const code = parseCode(text);
    if (!code) throw new Error("That is not a return code. It has 32 letters and digits.");
    if (!session) throw new Error("Nym is still connecting. Try again in a moment.");
    const keys = await keysFrom(code);
    setState({
      kind: "open",
      keys,
      letters: await lettersFor(session, keys),
      sent: [],
      checking: false,
    });
  }

  async function check() {
    if (state.kind !== "open" || !session) return;
    setError("");
    setState({ ...state, checking: true });
    try {
      setState({ ...state, letters: await lettersFor(session, state.keys), checking: false });
    } catch (cause) {
      setState({ ...state, checking: false });
      setError(explain(cause));
    }
  }

  if (state.kind === "locked") {
    return (
      <div className="beside">
        <div className="sheet glass">
          <h2>Open your answer</h2>
          <CodeForm label="Return code" action="Look for replies" onCode={unlock} />
          <p className="hint">
            This page downloads every envelope and tries your code on each one, so no server learns which is
            yours.
          </p>
        </div>
        <Aside
          art={key}
          title="One code, one report"
          points={[
            "You got the code when you sent the report.",
            "It turns into a key inside this page. The code goes nowhere.",
            "Write back as often as you like. The project still does not learn who you are.",
          ]}
        />
      </div>
    );
  }

  const replies = state.letters.flatMap((letter) =>
    letter.message.kind === "reply" ? [{ ...letter, message: letter.message }] : [],
  );
  const badges = state.letters.flatMap((letter) =>
    letter.message.kind === "badge" ? [{ ...letter, message: letter.message }] : [],
  );
  const inboxKey = [...replies, ...badges].sort((a, b) => a.index - b.index).at(-1)?.returnKey;
  return (
    <div className="sheet glass">
      <h2>{replies.length || badges.length ? "The project wrote back." : "No reply yet."}</h2>
      {badges.map(({ index, message }) => (
        <BadgeCard key={index} session={session} badge={message} />
      ))}
      {!replies.length && !badges.length && (
        <p>Keep your code and look again later. Replies stay on BNB Chain.</p>
      )}
      <ol className="letters">
        {replies.map((letter) => (
          <li key={letter.index}>
            <time>{when(letter.droppedAt)}</time>
            <p>{letter.message.body}</p>
          </li>
        ))}
        {state.sent.map((body) => (
          <li key={body} className="mine">
            <time>You, just now</time>
            <p>{body}</p>
          </li>
        ))}
      </ol>
      {error && (
        <p className="problem" role="alert">
          {error}
        </p>
      )}
      <button type="button" className="plain" onClick={() => void check()} disabled={state.checking}>
        {state.checking ? "Looking" : "Look again"}
      </button>
      {inboxKey && session && (
        <WriteBack
          label="Write back"
          onSend={async (body, onStep) => {
            const message = { kind: "followup", body } as const;
            sealed.current = await sealOnce(sealed.current, inboxKey, message, state.keys.publicKey);
            await send(session, sealed.current, onStep);
            sealed.current = null;
            setState({ ...state, sent: [...state.sent, body] });
          }}
        />
      )}
    </div>
  );
}
