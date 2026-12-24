import { useState } from "react";
import * as v from "valibot";
import { type Hex, isHex } from "viem";
import { DOOR } from "../../core/config.ts";
import { commitmentOf, type Opened, openCommitment } from "../../core/envelope.ts";
import proof from "../art/proof.webp";
import { Aside } from "../parts.tsx";
import { explain, type Landed, type Session, when } from "../session.ts";

const ProofFile = v.object({
  door: v.literal(DOOR.address, "This proof belongs to a different Underdoor contract."),
  chainId: v.literal(DOOR.chainId, "This proof belongs to a different chain."),
  index: v.pipe(v.number(), v.integer(), v.minValue(0)),
  opening: v.custom<Hex>((x) => isHex(x), "This is not an Underdoor proof file."),
});

type State =
  | { kind: "empty" }
  | { kind: "checking" }
  | { kind: "wrong"; reason: string }
  | ({ kind: "right" } & Landed & Opened);

export function ProofView({ session }: { session: Session | null }) {
  const [state, setState] = useState<State>({ kind: "empty" });

  async function check(file: File) {
    if (!session) return;
    setState({ kind: "checking" });
    try {
      const { index, opening } = v.parse(ProofFile, JSON.parse(await file.text()));
      await session.freshExit();
      const stored = (await session.client.envelopes())[index];
      if (!stored) throw new Error(`There is no envelope ${index} on chain.`);
      const opened = await openCommitment(commitmentOf(stored.envelope), opening);
      if (!opened) throw new Error(`This text is not what envelope ${index} holds. The proof is false.`);
      setState({ kind: "right", index, droppedAt: stored.droppedAt, ...opened });
    } catch (error) {
      setState({
        kind: "wrong",
        reason: error instanceof SyntaxError ? "This is not a proof file." : explain(error),
      });
    }
  }

  return (
    <div className="beside">
      <div className="sheet glass">
        <h2>Check a proof file</h2>
        <label className="drop">
          Proof file
          <input
            type="file"
            accept="application/json"
            disabled={!session}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void check(file);
            }}
          />
        </label>
        {state.kind === "empty" && (
          <p className="hint">
            The file stays on this device. The page asks BNB Chain for the envelope and checks that the text
            matches it.
          </p>
        )}
        {state.kind === "checking" && (
          <p className="hint" role="status">
            Reading all envelopes from BNB Chain, so that nobody learns which one you check.
          </p>
        )}
        {state.kind === "wrong" && (
          <p className="problem" role="alert">
            {state.reason}
          </p>
        )}
        {state.kind === "right" && (
          <div role="status">
            <h2>
              The text matches envelope {state.index}, on BNB Chain since {when(state.droppedAt)}.
            </h2>
            {state.message.kind === "report" && (
              <>
                <h3>{state.message.title}</h3>
                <p className="hint">
                  {state.message.severity} report about <code>{state.message.target}</code>
                  {state.message.agentId !== "0" && `, agent ${state.message.agentId}`}
                </p>
              </>
            )}
            <p className="report-body">{state.message.body}</p>
            <p className="hint">
              This shows the text existed by that time. It does not show who wrote it, that nobody sent it
              earlier, or that the project could open it.
            </p>
          </div>
        )}
      </div>
      <Aside
        art={proof}
        title="What a proof is for"
        points={[
          "A project stays silent, or says nobody told it. Publish the proof file.",
          "Anyone can drop the file here. The page compares it with the envelope on BNB Chain.",
          "Change one letter and the check fails.",
        ]}
      />
    </div>
  );
}
