import { ResumeProbeResult } from "../types";
import { OPFSFileStore } from "./opfs_file_store";
import { ResumableReplayState, readResumableReplayState } from "./replay";
import { ResumableSessionHandle } from "./types";

/** Present recovery eligibility from the same snapshot used for replay. */
export function probeReplayState(
  state: ResumableReplayState,
): ResumeProbeResult {
  const probe: ResumeProbeResult = {
    resumable: state.resumable,
    reason: state.reason,
    completedTokens: state.tokens?.length ?? 0,
  } as ResumeProbeResult;
  return probe;
}

export async function probeResumableSession(
  files: OPFSFileStore,
  session: ResumableSessionHandle,
): Promise<ResumeProbeResult> {
  return probeReplayState(await readResumableReplayState(files, session));
}
