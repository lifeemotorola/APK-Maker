// Framelight assembler sidecar. Pulls normalized scene clips from R2, merges
// them into one MP4 with FFmpeg and uploads the result plus a poster frame.
// Invoked only by the Worker over the container's internal port; it holds no
// public endpoint and no provider credentials.
const http = require('node:http');
const { execFile } = require('node:child_process');
const { createWriteStream } = require('node:fs');
const { mkdir, rm, writeFile, stat } = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { S3Client, GetObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');

const PORT = Number(process.env.PORT || 8080);
const TARGETS = { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [720, 720] };

function s3() {
  const endpoint = process.env.R2_ENDPOINT;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  if (!endpoint || !accessKeyId || !secretAccessKey) {
    throw new Error('R2 S3 credentials are not configured on the container (R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY).');
  }
  // WHEN_REQUIRED keeps uploads as plain streams (R2 accepts this too, and it
  // avoids aws-chunked checksum framing on streaming bodies).
  return new S3Client({ region: 'auto', endpoint, forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: { accessKeyId, secretAccessKey } });
}
const run = (cmd, args, opts = {}) => new Promise((resolve, reject) => {
  execFile(cmd, args, { maxBuffer: 16 * 1024 * 1024, ...opts }, (error, stdout, stderr) => {
    if (error) return reject(new Error(`${cmd} failed: ${stderr.trim() || error.message}`));
    resolve({ stdout, stderr });
  });
});
async function download(client, bucket, key, dest) {
  const out = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  await new Promise((resolve, reject) => {
    const file = createWriteStream(dest);
    out.Body.pipe(file);
    file.on('finish', resolve);
    file.on('error', reject);
    out.Body.on('error', reject);
  });
}
async function probe(file) {
  const duration = Number((await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file])).stdout.trim());
  const audio = (await run('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', file])).stdout.trim();
  return { duration: Number.isFinite(duration) ? duration : 0, hasAudio: audio.includes('audio') };
}
async function normalizeClip(file, dest, width, height, meta) {
  const scalePad = `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=30,format=yuv420p`;
  const audio = 'aresample=48000,aformat=channel_layouts=stereo';
  const base = ['-y', '-i', file];
  if (meta.hasAudio) {
    base.push('-vf', scalePad, '-af', audio);
  } else {
    base.push('-f', 'lavfi', '-t', String(Math.max(meta.duration, 0.1)), '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
      '-vf', scalePad, '-af', audio, '-map', '0:v:0', '-map', '1:a:0');
  }
  base.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', dest);
  await run('ffmpeg', base);
}
async function assemble({ jobId, ratio, clips, outputKey, posterKey }) {
  if (!jobId || !Array.isArray(clips) || clips.length < 1 || clips.length > 120) throw new Error('Expected 1-120 clip keys.');
  if (!outputKey || !/^jobs\/[a-f0-9-]{36}\/final\.mp4$/.test(outputKey)) throw new Error('Invalid output key.');
  const [width, height] = TARGETS[ratio] || TARGETS['16:9'];
  const bucket = process.env.R2_BUCKET || 'framelight-videos';
  const client = s3();
  const work = path.join(os.tmpdir(), `framelight-${jobId}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`);
  await mkdir(work, { recursive: true });
  try {
    const normalized = [];
    for (let i = 0; i < clips.length; i++) {
      const source = path.join(work, `clip-${i}.mp4`);
      await download(client, bucket, clips[i], source);
      const meta = await probe(source);
      const target = path.join(work, `norm-${i}.mp4`);
      await normalizeClip(source, target, width, height, meta);
      normalized.push(target);
    }
    const listPath = path.join(work, 'concat.txt');
    await writeFile(listPath, normalized.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n') + '\n');
    const finalPath = path.join(work, 'final.mp4');
    await run('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', '-movflags', '+faststart', finalPath]);
    const finalStat = await stat(finalPath);
    await client.send(new PutObjectCommand({ Bucket: bucket, Key: outputKey, Body: createReadStream(finalPath), ContentType: 'video/mp4' }));
    let posterUploaded = false;
    if (posterKey && /^jobs\/[a-f0-9-]{36}\/poster\.jpg$/.test(posterKey)) {
      const posterPath = path.join(work, 'poster.jpg');
      const finalDuration = (await probe(finalPath)).duration;
      const posterAt = finalDuration > 2 ? 1 : 0;
      try {
        await run('ffmpeg', ['-y', '-ss', String(posterAt), '-i', finalPath, '-vframes', '1', '-q:v', '3', posterPath]);
        await client.send(new PutObjectCommand({ Bucket: bucket, Key: posterKey, Body: createReadStream(posterPath), ContentType: 'image/jpeg' }));
        posterUploaded = true;
      } catch (err) { console.error('poster failed (non-fatal):', err.message); }
    }
    return { outputKey, posterKey: posterUploaded ? posterKey : null, bytes: finalStat.size, clips: clips.length };
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => {});
  }
}
function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (chunk) => { size += chunk.length; if (size > limit) { reject(new Error('Request body too large.')); req.destroy(); return; } chunks.push(chunk); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
const server = http.createServer(async (req, res) => {
  const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
  try {
    if (req.method === 'GET' && (req.url === '/healthz' || req.url === '/')) return send(200, { ok: true });
    if (req.method === 'POST' && req.url === '/assemble') {
      const body = JSON.parse(await readBody(req) || '{}');
      const result = await assemble(body);
      return send(200, result);
    }
    return send(404, { error: 'Not found.' });
  } catch (error) {
    console.error('assembly error:', error);
    return send(500, { error: String(error?.message || error).slice(0, 500) });
  }
});
server.listen(PORT, '0.0.0.0', () => console.log(`framelight renderer listening on ${PORT}`));
