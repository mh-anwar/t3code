import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId, MessageId, RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Atom from "effect/reactivity/Atom";
import { useState } from "react";
import { type ComposerSubmissionIntent } from "../../composer-logic";
import { environmentThreadDetails } from "../../state/threads";
import { type SessionPhase, type Thread } from "../../types";
import {
  createLocalDispatchSnapshot,
  hasServerAcknowledgedLocalDispatch,
  type LocalDispatchSnapshot,
} from "../ChatView.logic";

const EMPTY_SEQUENCE = Atom.make(0);

type DispatchReceipt = {
  readonly messageId: MessageId;
  readonly sequence: number | undefined;
};

export function useLocalDispatchState(input: {
  environmentId: EnvironmentId;
  /** The scoped route thread key, which stays the same when a draft is promoted. */
  threadKey: string;
  threadRef: ScopedThreadRef;
  activeThread: Thread | undefined;
  activeLatestRun: Thread["latestRun"] | null;
  latestUserMessageId: MessageId | null;
  acknowledgedMessageIds: ReadonlySet<MessageId>;
  phase: SessionPhase;
  activePendingApproval: RuntimeRequestId | null;
  activePendingUserInput: RuntimeRequestId | null;
  threadError: string | null | undefined;
}) {
  const [localDispatch, setLocalDispatch] = useState<LocalDispatchSnapshot | null>(null);
  const [receipt, setReceipt] = useState<DispatchReceipt | null>(null);
  const [localDispatchThreadKey, setLocalDispatchThreadKey] = useState(input.threadKey);
  if (localDispatchThreadKey !== input.threadKey) {
    setLocalDispatchThreadKey(input.threadKey);
    setLocalDispatch(null);
    setReceipt(null);
  }

  const resetLocalDispatch = () => {
    setLocalDispatch(null);
  };
  // A follow-up can be accepted before the first message appears. Keep the latest
  // receipt until its exact message or its commit sequence arrives (bounded snapshots
  // can page messages out). No subscription to streaming sequences between sends.
  const committedAt = receipt?.sequence;
  const sequence = useAtomValue(
    committedAt === undefined
      ? EMPTY_SEQUENCE
      : environmentThreadDetails.sequenceAtom(input.threadRef),
  );
  const awaitingMessageEcho =
    receipt !== null &&
    !input.acknowledgedMessageIds.has(receipt.messageId) &&
    (committedAt === undefined || sequence < committedAt);
  if (receipt !== null && !awaitingMessageEcho) setReceipt(null);
  const serverAcknowledgedLocalDispatch = hasServerAcknowledgedLocalDispatch({
    localDispatch,
    phase: input.phase,
    latestRun: input.activeLatestRun,
    latestUserMessageId: input.latestUserMessageId,
    runtime: input.activeThread?.runtime ?? null,
    hasPendingApproval: input.activePendingApproval !== null,
    hasPendingUserInput: input.activePendingUserInput !== null,
    threadError: input.threadError,
  });
  const activeLocalDispatch = serverAcknowledgedLocalDispatch ? null : localDispatch;
  const beginLocalDispatch = (options?: {
    preparingWorktree?: boolean;
    submissionIntent?: ComposerSubmissionIntent;
    providerInstanceId?: ProviderInstanceId;
  }) => {
    const preparingWorktree = Boolean(options?.preparingWorktree);
    setLocalDispatch((current) => {
      const active = serverAcknowledgedLocalDispatch ? null : current;
      if (active) {
        const submissionIntent = options?.submissionIntent ?? active.submissionIntent;
        const providerInstanceId = options?.providerInstanceId ?? active.providerInstanceId;
        return active.preparingWorktree === preparingWorktree &&
          active.submissionIntent === submissionIntent &&
          active.providerInstanceId === providerInstanceId
          ? active
          : { ...active, preparingWorktree, submissionIntent, providerInstanceId };
      }
      return createLocalDispatchSnapshot(input.activeThread, {
        ...options,
        environmentId: input.environmentId,
        latestUserMessageId: input.latestUserMessageId,
      });
    });
  };

  return {
    beginLocalDispatch,
    confirmLocalDispatch: setReceipt,
    awaitingMessageEcho,
    resetLocalDispatch,
    localDispatchStartedAt: activeLocalDispatch?.startedAt ?? null,
    isPreparingWorktree: activeLocalDispatch?.preparingWorktree ?? false,
    isSendBusy: activeLocalDispatch !== null || awaitingMessageEcho,
    localDispatchProviderInstanceId: activeLocalDispatch?.providerInstanceId ?? null,
    backgroundSubmissionPending: activeLocalDispatch?.submissionIntent === "background",
  };
}
