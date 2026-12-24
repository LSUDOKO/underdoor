import { useRef, useState } from "react";
import { parseCode } from "../../core/code.ts";
import { type Keys, keysFrom } from "../../core/envelope.ts";
import key from "../art/key.webp";
import { Aside, CodeForm, WriteBack } from "../parts.tsx";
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
      letters: await lettersFor(session.client, keys),
      sent: [],
      checking: false,
    });
  }

  async function check() {
    if (state.kind !== "open" || !session) return;
    setError("");
    setState({ ...state, checking: true });
    try {
      setState({ ...state, letters: await lettersFor(session.client, state.keys), checking: false });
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
  const inboxKey = replies.at(-1)?.returnKey;
  return (
    <div className="sheet glass">
      <h2>{replies.length ? "The project wrote back." : "No reply yet."}</h2>
      {!replies.length && <p>Keep your code and look again later. Replies stay on BNB Chain.</p>}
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
            await send(session.client, sealed.current, onStep);
            sealed.current = null;
            setState({ ...state, sent: [...state.sent, body] });
          }}
        />
      )}
    </div>
  );
}
