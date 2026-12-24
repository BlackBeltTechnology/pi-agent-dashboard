/**
 * Raw video frames from ffmpeg, one at a time: no temporary files, no image
 * decoder. ffprobe supplies the shape and the start of the video track.
 *
 * See change: add-speaker-names-from-video.
 */
import * as path from "node:path";
import type { Runner, ToolPathResolver } from "./ffmpeg.js";
import type { Frame } from "./frames-detect.js";
import { FRAMES_PER_SECOND } from "./frames-evidence.js";

const FRAME_WIDTH = 1280;

/** A started ffmpeg whose stdout is read as it arrives. */
interface FrameProcess {
  stdout: AsyncIterable<Uint8Array>;
  exit: Promise<{ code: number | null; stderr: string }>;
  kill: () => void;
}

/** External programs, injectable for tests. */
export interface FramesTools {
  resolve: ToolPathResolver;
  run: Runner;
  open: (file: string, args: string[]) => FrameProcess;
}

export interface VideoInfo {
  path: string;
  /** Seconds from the start of the recording to the first picture. */
  start: number;
  /** Length of the recording in seconds; 0 when unknown. */
  duration: number;
  streamIndex: number;
  /** Height of the scaled frames. */
  height: number;
}

interface ProbedStream {
  index: number;
  width?: number;
  height?: number;
  start_time?: string;
  sample_aspect_ratio?: string;
  disposition?: { attached_pic?: number };
  tags?: { rotate?: string };
  side_data_list?: { rotation?: number }[];
}

function requireTool(tools: FramesTools, name: string): string {
  const file = tools.resolve(name);
  if (!file) throw new Error(`${name} is required to read the video but was not found`);
  return file;
}

function number(value: string | undefined): number {
  const n = Number.parseFloat(value ?? "");
  return Number.isFinite(n) ? n : 0;
}

/** Read the video track's shape and timing; refuses what the scan cannot place. */
export async function probeVideo(videoPath: string, tools: FramesTools): Promise<VideoInfo> {
  const file = path.resolve(videoPath);
  const ffprobe = requireTool(tools, "ffprobe");
  const { stdout } = await tools.run(ffprobe, [
    "-v",
    "error",
    "-select_streams",
    "v",
    "-show_streams",
    "-show_format",
    "-of",
    "json",
    file,
  ]);
  const probe = JSON.parse(stdout) as {
    streams?: ProbedStream[];
    format?: { duration?: string; start_time?: string };
  };
  // A cover picture in an audio file is a "video" stream, too.
  const stream = probe.streams?.find((s) => !s.disposition?.attached_pic && s.width && s.height);
  if (!stream?.width || !stream.height) throw new Error(`a video is needed, but ${path.basename(file)} has no video track`);
  const rotation = stream.side_data_list?.find((d) => d.rotation)?.rotation ?? number(stream.tags?.rotate);
  if (rotation % 360 !== 0) throw new Error(`the picture of ${path.basename(file)} is rotated — not supported`);
  const aspect = stream.sample_aspect_ratio;
  if (aspect && aspect !== "1:1" && aspect !== "0:1") {
    throw new Error(`${path.basename(file)} does not have square pixels (${aspect}) — not supported`);
  }
  return {
    path: file,
    start: Math.max(0, number(stream.start_time) - number(probe.format?.start_time)),
    duration: number(probe.format?.duration),
    streamIndex: stream.index,
    height: Math.max(2, 2 * Math.round((FRAME_WIDTH * stream.height) / stream.width / 2)),
  };
}

/** Run ffmpeg and yield its frames. The buffer is reused: copy what you keep. */
async function* decode(video: VideoInfo, before: string[], after: string[], tools: FramesTools): AsyncGenerator<Frame> {
  const proc = tools.open(requireTool(tools, "ffmpeg"), [
    "-v",
    "error",
    "-nostdin",
    ...before,
    "-i",
    video.path,
    "-map",
    `0:${video.streamIndex}`,
    ...after,
    "-pix_fmt",
    "rgb24",
    "-f",
    "rawvideo",
    "pipe:1",
  ]);
  const frame: Frame = {
    width: FRAME_WIDTH,
    height: video.height,
    data: new Uint8Array(FRAME_WIDTH * video.height * 3),
  };
  let filled = 0;
  let finished = false;
  try {
    for await (const chunk of proc.stdout) {
      for (let at = 0; at < chunk.length; ) {
        const part = chunk.subarray(at, at + frame.data.length - filled);
        frame.data.set(part, filled);
        filled += part.length;
        at += part.length;
        if (filled === frame.data.length) {
          yield frame;
          filled = 0;
        }
      }
    }
    const { code, stderr } = await proc.exit;
    finished = true;
    if (code !== 0) {
      const reason = stderr.trim().split(/\r?\n/).pop();
      throw new Error(`ffmpeg failed to read ${path.basename(video.path)}: ${reason || `exit code ${code}`}`);
    }
    if (filled > 0) throw new Error(`the video output of ${path.basename(video.path)} ended in the middle of a frame`);
  } finally {
    if (!finished) proc.kill();
  }
}

const scaled = (video: VideoInfo) => `scale=${FRAME_WIDTH}:${video.height}`;

/** Every half second of the video, counted from its first picture. */
export function streamFrames(video: VideoInfo, tools: FramesTools): AsyncGenerator<Frame> {
  // Timestamps restart at the first picture, or ffmpeg would fill a late start by repeating it.
  const filter = `setpts=PTS-STARTPTS,fps=${FRAMES_PER_SECOND},${scaled(video)}`;
  return decode(video, [], ["-vf", filter, "-fps_mode", "passthrough"], tools);
}

/** `count` single frames spread over the recording, each reached by seeking. */
export async function* sampleFrames(
  video: VideoInfo,
  end: number,
  count: number,
  tools: FramesTools,
): AsyncGenerator<Frame> {
  const span = Math.max(0, end - video.start);
  for (let i = 0; i < count; i++) {
    const at = video.start + (span * (i + 0.5)) / count;
    yield* decode(video, ["-ss", at.toFixed(3)], ["-frames:v", "1", "-vf", scaled(video)], tools);
  }
}
