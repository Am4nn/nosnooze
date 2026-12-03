import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { dataDir } from './store.js';

// YOLO11n-pose is AGPL-3.0, so it lives in its own repository and is downloaded only when asked for. The hash pins the
// one export the thresholds were measured with; any other file is refused.
export const POSE_MODEL = {
  name: 'yolo11n-pose.onnx',
  url: 'https://github.com/Am4nn/nosnooze-models/releases/download/v1/yolo11n-pose.onnx',
  sha256: 'a66146b8b8fe9f379ca41e76c4d247917fb8d132543bf4e6b200d7f2b8e102ce',
};
// About 12 MB, so this allows for a slow connection.
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000;

async function sha256Of(file) {
  const hash = createHash('sha256');
  try {
    await pipeline(createReadStream(file), hash);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  return hash.digest('hex');
}

// Written beside the model and moved into place only once its hash matches, so a cut-off or wrong download never
// replaces it.
async function download(model, target, fetchFile) {
  const part = `${target}.part`;
  await mkdir(dirname(target), { recursive: true });
  try {
    const response = await fetchFile(model.url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`The download failed with ${response.status}`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(part));
    if ((await sha256Of(part)) !== model.sha256) throw new Error('The download was not the expected file');
    await rename(part, target);
  } catch (error) {
    await rm(part, { force: true });
    throw error;
  }
}

export function modelFile(model, fetchFile) {
  const target = () => join(dataDir(), 'models', model.name);
  let downloading = null;
  return {
    verified: async () => ((await sha256Of(target())) === model.sha256 ? target() : null),
    // A second ask while one runs gets the same download instead of writing the same file twice.
    download() {
      downloading ??= download(model, target(), fetchFile).finally(() => (downloading = null));
      return downloading;
    },
  };
}
