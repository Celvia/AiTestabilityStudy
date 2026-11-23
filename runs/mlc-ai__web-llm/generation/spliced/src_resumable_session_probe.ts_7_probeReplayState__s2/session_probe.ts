import { ResumeProbeResult } from "../types";
import { OPFSFileStore } from "./opfs_file_store";
import { ResumableReplayState, readResumableReplayState } from "./replay";
import { ResumableSessionHandle } from "./types";

/** Present recovery eligibility from the same snapshot used for replay. */
export function probeReplayState(
  state: ResumableReplayState,
): ResumeProbeResult {
  const s = state as any;
  const result: any = {
    canResume: !!s.canResume,
  };
  if (s.reason !== undefined) {
    result.reason = s.reason;
  }
  if (s.probe !== undefined) {
    return s.probe as ResumeProbeResult;
  }
  return result as ResumeProbeResult;
}

export async function probeResumableSession(
  files: OPFSFileStore,
  session: ResumableSessionHandle,
): Promise<ResumeProbeResult> {
  return probeReplayState(await readResumableReplayState(files, session));
}
