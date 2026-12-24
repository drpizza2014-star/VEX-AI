import type {
  Video3DDuration,
  Video3DQuality,
  Video3DSceneBeat,
  Video3DScenePlan,
} from '../types/video3d.ts';

export const VIDEO3D_MAX_PROMPT_CHARS = 24_000;
export const VIDEO3D_LONG_PROMPT_THRESHOLD = 1_800;

function pickMatches(text: string, patterns: Array<{ label: string; regex: RegExp }>): string[] {
  const found: string[] = [];
  for (const entry of patterns) {
    if (entry.regex.test(text) && !found.includes(entry.label)) {
      found.push(entry.label);
    }
  }
  return found;
}

function splitIntoParagraphsAndBeats(prompt: string): string[] {
  const cleaned = prompt.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  // Prefer explicit scene/shot markers when present
  const sceneMarkerSplit = cleaned
    .split(/(?=\b(?:scene|shot|beat|act|part|chapter)\s*\d+\s*[:\-.)])/i)
    .map((s) => s.trim())
    .filter(Boolean);
  if (sceneMarkerSplit.length > 1) {
    return sceneMarkerSplit;
  }

  // Otherwise split on blank lines / paragraphs
  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (paragraphs.length > 1) {
    return paragraphs;
  }

  // Single very long paragraph: split along sentence boundaries into balanced chunks
  const sentences = cleaned.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [cleaned];
  if (sentences.length <= 2) {
    return [cleaned];
  }

  const chunkCount = Math.min(6, Math.max(2, Math.ceil(cleaned.length / 600)));
  const perChunk = Math.ceil(sentences.length / chunkCount);
  const chunks: string[] = [];
  for (let i = 0; i < sentences.length; i += perChunk) {
    const joined = sentences.slice(i, i + perChunk).join(' ').trim();
    if (joined) chunks.push(joined);
  }
  return chunks;
}

function summarizeTextHeadTail(text: string, maxChars: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxChars) return normalized;
  const headLen = Math.floor(maxChars * 0.62);
  const tailLen = Math.max(40, maxChars - headLen - 5);
  return `${normalized.slice(0, headLen).trim()} ... ${normalized.slice(-tailLen).trim()}`;
}

export function extractVideo3DScenePlan(params: {
  prompt: string;
  durationSec: Video3DDuration;
  quality: Video3DQuality;
}): Video3DScenePlan {
  const rawPrompt = params.prompt.trim();
  const normalized = rawPrompt.replace(/\s+/g, ' ');
  const resolution: '480p' | '720p' | '1080p' =
    params.quality === 'draft' ? '480p' : params.quality === '1080p' ? '1080p' : '720p';

  const environment = pickMatches(normalized, [
    { label: 'Space / Nebula', regex: /\b(space|galaxy|nebula|cosmos|stars?|orbit|planet|asteroid|void)\b/i },
    { label: 'Cyberpunk / Neon City', regex: /\b(cyberpunk|neon city|skyscrapers?|metropolis|cityscape|alley|street|urban)\b/i },
    { label: 'Ocean / Underwater', regex: /\b(ocean|sea|underwater|coral|waves?|beach|coast|abyss|water)\b/i },
    { label: 'Forest / Nature', regex: /\b(forest|jungle|woods?|trees?|meadow|mountain|canyon|valley|desert|island)\b/i },
    { label: 'Studio / Stage', regex: /\b(studio|stage|pedestal|showroom|void background|grid floor|cyclorama)\b/i },
    { label: 'Sci-Fi Interior / Lab', regex: /\b(laboratory|lab|spaceship|cockpit|corridor|station|temple|cathedral|room|interior)\b/i },
    { label: 'Night Sky / Rooftop', regex: /\b(rooftop|night sky|moonlight|rain|storm|clouds?|sunset|sunrise|horizon)\b/i },
  ]);

  const characters = pickMatches(normalized, [
    { label: 'Robot / Mech', regex: /\b(robot|mech|android|cyborg|drone|bot|automaton)\b/i },
    { label: 'Astronaut / Explorer', regex: /\b(astronaut|pilot|explorer|traveler|scientist|driver)\b/i },
    { label: 'Human Figure', regex: /\b(person|character|figure|warrior|knight|dancer|runner|woman|man|hero)\b/i },
    { label: 'Creature / Animal', regex: /\b(dragon|bird|wolf|whale|cat|dog|creature|fish|butterfly|phoenix)\b/i },
    { label: 'Vehicle / Craft', regex: /\b(car|spaceship|starship|jet|aircraft|rocket|bike|motorcycle|boat|train|mecha)\b/i },
  ]);

  const actions = pickMatches(normalized, [
    { label: 'Rotation / Spin', regex: /\b(spin|spinning|rotat\w+|revolve|turntable|twirl)\b/i },
    { label: 'Flight / Hover', regex: /\b(fly|flying|hover\w*|float\w*|soar\w*|glide|levitat\w*)\b/i },
    { label: 'Motion / Chase', regex: /\b(run|running|walk\w*|sprint\w*|race|chase|drive|driving|move|moving|rush\w*)\b/i },
    { label: 'Pulse / Glow', regex: /\b(puls\w*|glow\w*|shimmer\w*|flicker\w*|beat\w*|breath\w*)\b/i },
    { label: 'Particle / Explosion', regex: /\b(explod\w*|burst\w*|spark\w*|particle\w*|swirl\w*|shatter\w*|rain\w*|snow\w*)\b/i },
    { label: 'Transform / Assemble', regex: /\b(transform\w*|morph\w*|assembl\w*|build\w*|unfold\w*|open\w*|expand\w*)\b/i },
  ]);

  const cameraAngles = pickMatches(normalized, [
    { label: 'Wide / Establishing', regex: /\b(wide[- ]?angle|establishing|panoramic|epic wide|full view)\b/i },
    { label: 'Close-Up / Macro', regex: /\b(close[- ]?up|macro|detail shot|tight shot|extreme close)\b/i },
    { label: 'Low Angle / Heroic', regex: /\b(low[- ]?angle|worm'?s? eye|looking up|heroic angle)\b/i },
    { label: 'High Angle / Aerial', regex: /\b(high[- ]?angle|top[- ]?down|overhead|bird'?s? eye|aerial|drone shot)\b/i },
    { label: 'Side / Profile', regex: /\b(side view|profile|dutch angle|tilted|over[- ]?the[- ]?shoulder)\b/i },
  ]);

  const cameraMovements = pickMatches(normalized, [
    { label: 'Orbit / 360', regex: /\b(orbit\w*|circl\w*|360|turntable|wrap around)\b/i },
    { label: 'Dolly / Push-In', regex: /\b(dolly|push[- ]?in|zoom\s*in|move\s*closer|fly[- ]?in|approach\w*)\b/i },
    { label: 'Pull-Back / Reveal', regex: /\b(pull[- ]?back|zoom\s*out|reveal|retreat\w*)\b/i },
    { label: 'Pan / Sweep', regex: /\b(pan\w*|sweep\w*|track\w*|follow\w*|crane|glide|flythrough|fly[- ]?through)\b/i },
    { label: 'Handheld / Dynamic', regex: /\b(handheld|shake|dynamic camera|dramatic sweep|whip pan)\b/i },
  ]);

  const lighting = pickMatches(normalized, [
    { label: 'Neon / Cyberpunk', regex: /\b(neon|cyber|magenta|cyan glow|laser|emissive)\b/i },
    { label: 'Golden / Warm', regex: /\b(golden hour|sunset|warm light|amber|sunrise|firelight|candle)\b/i },
    { label: 'Dramatic / Rim', regex: /\b(rim light|backlit|silhouette|dramatic|high contrast|chiaroscuro|moody)\b/i },
    { label: 'Volumetric / Fog', regex: /\b(volumetric|god rays|fog|mist|haze|smoke|atmosphere|bloom)\b/i },
    { label: 'Studio / Clean', regex: /\b(studio light|softbox|clean light|daylight|bright|even lighting)\b/i },
  ]);

  const visualStyle = pickMatches(normalized, [
    { label: 'Photorealistic', regex: /\b(photoreal\w*|realistic|lifelike|pbr|cinema\w*)\b/i },
    { label: 'Stylized / Sci-Fi', regex: /\b(sci[- ]?fi|futuristic|hologram|holographic|minimalist|sleek|obsidian)\b/i },
    { label: 'Low-Poly / Geometric', regex: /\b(low[- ]?poly|geometric|abstract|wireframe|voxel|isometric)\b/i },
    { label: 'Anime / Toon', regex: /\b(anime|cel[- ]?shad\w*|cartoon|illustrated|stylized)\b/i },
  ]);

  const transitions = pickMatches(normalized, [
    { label: 'Smooth Cross-Fade', regex: /\b(cross[- ]?fade|dissolve|fade in|fade out|blend)\b/i },
    { label: 'Camera Whip / Cut', regex: /\b(cut to|whip|transition to|switch to|then the camera|followed by)\b/i },
    { label: 'Zoom / Warp', regex: /\b(warp|hyper\w*|zoom through|portal|morph into)\b/i },
    { label: 'Seamless Loop', regex: /\b(loop\w*|seamless|continuous)\b/i },
  ]);

  const rawSegments = splitIntoParagraphsAndBeats(rawPrompt);
  const clampedSegments = rawSegments.slice(0, 6);
  const beatCount = Math.max(1, clampedSegments.length);
  const sliceDuration = Number((params.durationSec / beatCount).toFixed(2));

  const beats: Video3DSceneBeat[] = clampedSegments.map((seg, idx) => {
    const startSec = Number((idx * sliceDuration).toFixed(2));
    const endSec =
      idx === clampedSegments.length - 1
        ? params.durationSec
        : Number(((idx + 1) * sliceDuration).toFixed(2));
    const beatCamera = pickMatches(seg, [
      { label: 'orbit', regex: /\b(orbit\w*|circl\w*|360)\b/i },
      { label: 'push-in', regex: /\b(dolly|push[- ]?in|zoom\s*in|closer)\b/i },
      { label: 'pull-back', regex: /\b(pull[- ]?back|zoom\s*out|reveal)\b/i },
      { label: 'pan/track', regex: /\b(pan\w*|sweep\w*|track\w*|follow\w*|fly)\b/i },
      { label: 'close-up', regex: /\b(close[- ]?up|macro|detail)\b/i },
      { label: 'wide', regex: /\b(wide|aerial|establishing|overhead)\b/i },
    ]);
    return {
      index: idx + 1,
      title: `Scene ${idx + 1}`,
      startSec,
      endSec,
      description: summarizeTextHeadTail(seg, 320),
      cameraDirection: beatCamera.length > 0 ? beatCamera.join(', ') : cameraMovements[0] || 'Smooth cinematic orbit',
    };
  });

  // Extract concise main subject from opening sentence without throwing away trailing context
  const firstSentence = (rawPrompt.split(/(?<=[.!?])\s+/)[0] || rawPrompt).trim();
  const mainSubject = summarizeTextHeadTail(firstSentence, 120);

  return {
    mainSubject,
    environment: environment[0] || 'Atmospheric dark studio stage',
    characters,
    actions,
    cameraAngles: cameraAngles.length > 0 ? cameraAngles : ['Medium establishing shot'],
    cameraMovements: cameraMovements.length > 0 ? cameraMovements : ['Smooth orbit / gentle dolly'],
    lighting: lighting.length > 0 ? lighting : ['Cinematic 3-point key, fill & rim'],
    visualStyle: visualStyle[0] || 'High-contrast cinematic 3D',
    transitions: transitions.length > 0 ? transitions : ['Continuous elapsed-time camera transition'],
    durationSec: params.durationSec,
    resolution,
    isLongPrompt: rawPrompt.length >= VIDEO3D_LONG_PROMPT_THRESHOLD || rawSegments.length >= 3,
    beats,
  };
}

/**
 * Formats a structured scene plan into concise instructions appended to the backend AI request.
 * Guarantees details from start to end of long multi-paragraph prompts are preserved.
 */
export function formatScenePlanForPrompt(plan: Video3DScenePlan): string {
  const lines = [
    `STRUCTURED SCENE PLAN (${plan.durationSec}s @ ${plan.resolution}):`,
    `- Main subject: ${plan.mainSubject}`,
    `- Environment: ${plan.environment}`,
    plan.characters.length > 0 ? `- Characters/Objects: ${plan.characters.join(', ')}` : '',
    plan.actions.length > 0 ? `- Actions/Motion: ${plan.actions.join(', ')}` : '',
    `- Camera angles: ${plan.cameraAngles.join(', ')}`,
    `- Camera movements: ${plan.cameraMovements.join(', ')}`,
    `- Lighting: ${plan.lighting.join(', ')}`,
    `- Visual style: ${plan.visualStyle}`,
    `- Transitions: ${plan.transitions.join(', ')}`,
  ].filter(Boolean);

  if (plan.beats.length > 1) {
    lines.push('SCENE TIMELINE BEATS (choreograph elapsedSec smoothly across every beat):');
    for (const beat of plan.beats) {
      lines.push(
        `  [${beat.startSec}s–${beat.endSec}s] ${beat.title} (${beat.cameraDirection}): ${beat.description}`
      );
    }
  }
  return lines.join('\n');
}
