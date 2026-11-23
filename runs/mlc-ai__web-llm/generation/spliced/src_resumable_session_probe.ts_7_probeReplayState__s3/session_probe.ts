import { ResumeProbeResult } from "../types";
import { OPFSFileStore } from "./opfs_file_store";
import { ResumableReplayState, readResumableReplayState } from "./replay";
import { ResumableSessionHandle } from "./types";

/** Present recovery eligibility from the same snapshot used for replay. */
export function probeReplayState(
  state: ResumableReplayState,
): ResumeProbeResult {
  const probe = (state as unknown as { probe?: ResumeProbeResult }).probe;
  if (probe) {
    return probe;
  }
  const s = state as any;
  const result: any = {
    resumable: s.resumable ?? s.canResume ?? !s.unrecoverableReason,
  };
  if (s.reason !== undefined) result.reason = s.reason;
  if (s.unrecoverableReason !== undefined) {
    result.reason = s.unrecoverableReason;
  }
  if (s.checkpoint !== undefined) result.checkpoint = s.checkpoint;
  return result as ResumeProbeResult;
}

export async function probeResumableSession(
  files: OPFSFileStore,
  session: ResumableSessionHandle,
): Promise<ResumeProbeResult> {
  return probeReplayState(await readResumableReplayState(files, session));
}
