import {execFile} from 'node:child_process';
import {copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {promisify} from 'node:util';
import {episodes, formats, fps} from '../src/episodes.mjs';

const run = promisify(execFile);
const timing = JSON.parse(await readFile(new URL('../src/timing.json', import.meta.url), 'utf8'));
const requested = new Set(process.argv.slice(2));
const jobs = episodes.flatMap((episode, index) => Object.keys(formats).map((kind) => ({
  episode, kind, index, id: `${episode.id}-${kind}`,
})));
const unknown = [...requested].filter((id) => !jobs.some((job) => job.id === id));
if (unknown.length) throw new Error(`Unknown composition IDs: ${unknown.join(', ')}`);
const selected = jobs.filter(({id}) => !requested.size || requested.has(id));

const out = resolve('out');
const temp = await mkdtemp(join(tmpdir(), 'mikrotik-render-'));
await mkdir(out, {recursive: true});

const quote = (filename) => "'" + filename.replaceAll("'", "'\\''") + "'";
const encodes = [];

try {
  for (const {episode, kind, index, id} of selected) {
    const stem = `${String(index + 1).padStart(2, '0')}-${id}`;
    const {width, height} = formats[kind];
    const drawings = [];
    const video = [];
    let from = 0;
    let lastStill;
    for (const [sceneIndex, segment] of timing[id].entries()) {
      const steps = episode[kind][sceneIndex].flow.length;
      for (let step = 0; step < steps; step++) {
        const start = Math.ceil(segment.frames * step / steps);
        const end = Math.ceil(segment.frames * (step + 1) / steps);
        lastStill = join(temp, `${id}-${sceneIndex}-${step}.jpg`);
        drawings.push({
          accent: episode.accent, label: episode.label, title: episode.title,
          index: sceneIndex, active: step, size: [width, height], scene: episode[kind][sceneIndex],
          number: index + 1, total: timing[id].length, output: lastStill,
        });
        video.push(`file ${quote(lastStill)}\noption framerate ${fps}\nduration ${((end - start) / fps).toFixed(8)}`);
      }
      from += segment.frames;
    }
    const drawingManifest = join(temp, `${id}-frames.json`);
    await writeFile(drawingManifest, JSON.stringify(drawings));
    await run('python3', ['scripts/paint.py', drawingManifest]).catch((error) => {
      throw new Error(error.stderr || error.message);
    });
    await copyFile(drawings[0].output, join(out, `${stem}.jpg`));
    video.push(`file ${quote(lastStill)}\noption framerate ${fps}`);
    const videoList = join(temp, `${id}-video.txt`);
    await writeFile(videoList, `ffconcat version 1.0\n${video.join('\n')}\n`);

    const staged = join(temp, `${stem}.mp4`);
    const ffmpeg = [
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
      '-f', 'concat', '-safe', '0', '-i', videoList,
      '-map', '0:v:0', '-an',
      '-vf', `fps=${fps},scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p`,
      '-color_range', 'tv', '-colorspace', 'bt709', '-color_trc', 'bt709', '-color_primaries', 'bt709',
      '-t', (from / fps).toFixed(6),
      '-movflags', '+faststart',
      '-metadata', `title=${kind === 'main' ? episode.title : episode.shortTitle}`,
    ];
    const software = ['-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'stillimage', '-crf', '18', '-threads', '4'];
    encodes.push(run('ffmpeg', [...ffmpeg, ...software, staged]).then(async () => {
      await rename(staged, join(out, `${stem}.mp4`));
      console.log(`Done: ${stem}.mp4`);
    }).catch((error) => error));
  }
  const results = await Promise.all(encodes);
  const failed = results.filter(Boolean);
  if (failed.length) throw new AggregateError(failed, 'One or more videos failed to encode');
} finally {
  await Promise.allSettled(encodes);
  await rm(temp, {recursive: true, force: true});
}
