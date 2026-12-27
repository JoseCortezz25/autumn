#!/usr/bin/env node
/**
 * Generates `src/features/notes/data/note-icon-catalog.json` from the official
 * Phosphor Duotone icon set (MIT License, https://phosphoricons.com) via
 * Iconify's public JSON API.
 *
 * The output is committed so neither the build nor the app ever queries the
 * network. Rerun only when curating or adding note icons:
 *
 *   node scripts/generate-note-icons.mjs
 */
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUTPUT = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'src',
  'features',
  'notes',
  'data',
  'note-icon-catalog.json'
);

/** Curated Phosphor Duotone catalog: category -> [slug, extra search keywords]. */
const CURATED_CATEGORIES = [
  {
    id: 'writing',
    icons: [
      ['file-text', ['note', 'document', 'page', 'doc']],
      ['notebook', ['journal', 'diary', 'notes']],
      ['book-open', ['read', 'reading', 'manual', 'guide', 'wiki']],
      ['books', ['library', 'study', 'knowledge', 'docs']],
      ['bookmark-simple', ['save', 'favorite', 'read later']],
      ['pen-nib', ['write', 'author', 'draft', 'ink']],
      ['pencil-line', ['edit', 'write', 'draft']],
      ['note-pencil', ['compose', 'memo', 'jot']],
      ['scroll', ['history', 'spec', 'manifesto', 'log']],
      ['newspaper', ['news', 'press', 'digest', 'newsletter']],
      ['article', ['post', 'blog', 'essay']],
      ['clipboard-text', ['checklist', 'summary', 'report']],
      ['files', ['documents', 'archive', 'collection']],
      ['folder-notch', ['directory', 'project', 'group']],
      ['archive', ['box', 'storage', 'vault', 'old']],
      ['tray', ['inbox', 'triage', 'queue']],
      ['tag', ['label', 'category', 'topic']],
      ['push-pin', ['pin', 'important', 'sticky']],
      ['paperclip', ['attachment', 'file', 'clip']],
      ['link-simple', ['url', 'reference', 'bookmark', 'web']],
      ['quotes', ['quote', 'excerpt', 'citation']],
      ['list-checks', ['todo', 'tasks', 'checklist']],
      ['check-circle', ['done', 'complete', 'verified']],
      ['cards', ['flashcards', 'deck', 'index']]
    ]
  },
  {
    id: 'ideas',
    icons: [
      ['lightbulb', ['idea', 'insight', 'brainstorm', 'tip']],
      ['sparkle', ['ai', 'magic', 'new', 'featured', 'highlight']],
      ['rocket-launch', ['launch', 'startup', 'ship', 'release', 'project']],
      ['target', ['goal', 'okr', 'focus', 'milestone']],
      ['brain', ['thinking', 'mind', 'memory', 'second brain', 'ai']],
      ['compass', ['direction', 'strategy', 'explore', 'roadmap']],
      ['briefcase', ['work', 'job', 'business', 'career']],
      ['kanban', ['board', 'sprint', 'agile', 'workflow']],
      ['chart-line-up', ['metrics', 'growth', 'analytics', 'kpi']],
      ['chart-pie-slice', ['stats', 'breakdown', 'data']],
      ['presentation-chart', ['deck', 'slides', 'pitch', 'meeting']],
      ['chalkboard-teacher', ['class', 'lecture', 'teaching', 'workshop']],
      ['graduation-cap', ['learning', 'course', 'school', 'university']],
      ['trophy', ['win', 'achievement', 'award', 'best']],
      ['medal', ['prize', 'rank', 'honor']],
      ['flag-banner', ['milestone', 'checkpoint', 'goal']],
      ['megaphone', ['announcement', 'marketing', 'launch']],
      ['puzzle-piece', ['problem', 'integration', 'plugin', 'solution']],
      ['strategy', ['chess', 'plan', 'tactics']],
      ['lightning', ['fast', 'quick', 'energy', 'bolt']],
      ['magic-wand', ['automation', 'wizard', 'prompt']],
      ['crown', ['top', 'vip', 'leader', 'main']],
      ['diamond', ['gem', 'valuable', 'crystal', 'core']],
      ['fire', ['hot', 'urgent', 'streak', 'trending']]
    ]
  },
  {
    id: 'tech',
    icons: [
      ['code', ['dev', 'programming', 'snippet', 'software']],
      ['terminal-window', ['cli', 'shell', 'bash', 'console']],
      ['git-branch', ['git', 'version', 'pr', 'repo']],
      ['cpu', ['hardware', 'chip', 'system', 'performance']],
      ['database', ['sql', 'storage', 'schema', 'data']],
      ['cloud', ['infra', 'deploy', 'aws', 'sync']],
      ['bug', ['issue', 'debug', 'fix', 'qa']],
      ['robot', ['ai', 'agent', 'bot', 'automation']],
      ['brackets-curly', ['json', 'api', 'config', 'syntax']],
      ['binary', ['bits', 'algorithm', 'computer']],
      ['wrench', ['tools', 'maintenance', 'setup', 'fix']],
      ['gear-six', ['settings', 'config', 'preferences']],
      ['plug', ['mcp', 'api', 'integration', 'webhook']],
      ['wifi-high', ['network', 'internet', 'connection']],
      ['globe', ['web', 'world', 'browser', 'public']],
      ['desktop', ['computer', 'monitor', 'workstation']],
      ['laptop', ['mac', 'notebook', 'dev']],
      ['device-mobile', ['phone', 'ios', 'android', 'app']],
      ['keyboard', ['shortcuts', 'typing', 'hotkeys']],
      ['browsers', ['window', 'frontend', 'ui']],
      ['hard-drives', ['server', 'disk', 'backup']],
      ['shield-check', ['security', 'auth', 'safe', 'audit']],
      ['lock-key', ['private', 'secret', 'password', 'encrypted']],
      ['key', ['credentials', 'token', 'access']]
    ]
  },
  {
    id: 'planning',
    icons: [
      ['calendar-blank', ['date', 'schedule', 'daily', 'event']],
      ['clock', ['time', 'log', 'hours', 'routine']],
      ['hourglass-medium', ['deadline', 'wait', 'timer']],
      ['timer', ['pomodoro', 'sprint', 'stopwatch']],
      ['alarm', ['reminder', 'alert', 'wake']],
      ['bell-ringing', ['notification', 'ping', 'reminder']],
      ['sun-horizon', ['morning', 'daily', 'standup']],
      ['calendar-check', ['habit', 'review', 'weekly']],
      ['calendar-star', ['holiday', 'birthday', 'special']],
      ['list-bullets', ['outline', 'items', 'agenda']],
      ['check-square', ['task', 'checkbox', 'action']],
      ['path', ['journey', 'flow', 'route', 'steps']],
      ['map-trifold', ['travel', 'map', 'trip', 'itinerary']],
      ['map-pin', ['place', 'location', 'address']],
      ['signpost', ['decision', 'options', 'guide']],
      ['footprints', ['walk', 'trail', 'steps']],
      ['airplane-tilt', ['flight', 'travel', 'vacation']],
      ['compass-tool', ['architecture', 'design', 'blueprint']],
      ['ticket', ['event', 'concert', 'pass', 'booking']],
      ['suitcase', ['packing', 'trip', 'luggage']],
      ['train', ['commute', 'rail', 'transit']],
      ['bicycle', ['bike', 'cycling', 'commute']],
      ['car', ['drive', 'roadtrip', 'auto']],
      ['anchor', ['stable', 'harbor', 'reference']]
    ]
  },
  {
    id: 'nature',
    icons: [
      ['leaf', ['autumn', 'nature', 'plant', 'eco']],
      ['plant', ['garden', 'grow', 'seed', 'sprout']],
      ['tree', ['forest', 'outdoors', 'park']],
      ['flower-lotus', ['calm', 'mindfulness', 'zen', 'meditation']],
      ['clover', ['luck', 'green', 'spring']],
      ['acorn', ['autumn', 'fall', 'seed', 'oak']],
      ['cactus', ['desert', 'plant', 'succulent']],
      ['mountains', ['hike', 'adventure', 'peak', 'summit']],
      ['sun', ['day', 'bright', 'summer', 'weather']],
      ['moon-stars', ['night', 'sleep', 'dream', 'evening']],
      ['cloud-sun', ['weather', 'forecast', 'day']],
      ['rainbow', ['color', 'joy', 'pride']],
      ['snowflake', ['winter', 'cold', 'freeze']],
      ['drop', ['water', 'rain', 'hydration']],
      ['wind', ['air', 'breeze', 'weather']],
      ['flame', ['warm', 'cozy', 'passion']],
      ['campfire', ['camping', 'stories', 'outdoors']],
      ['planet', ['space', 'universe', 'astronomy']],
      ['shooting-star', ['wish', 'night', 'wonder']],
      ['feather', ['light', 'writing', 'bird']],
      ['paw-print', ['pet', 'animal', 'vet']],
      ['cat', ['pet', 'kitty', 'feline']],
      ['dog', ['pet', 'puppy', 'canine']],
      ['bird', ['fly', 'nature', 'song']],
      ['butterfly', ['change', 'transform', 'spring']],
      ['fish', ['ocean', 'sea', 'aquarium']],
      ['waves', ['ocean', 'beach', 'surf', 'water']],
      ['bug-beetle', ['insect', 'nature', 'garden']]
    ]
  },
  {
    id: 'creative',
    icons: [
      ['palette', ['art', 'design', 'colors', 'paint']],
      ['paint-brush', ['draw', 'illustration', 'style']],
      ['eyedropper', ['color', 'picker', 'theme']],
      ['camera', ['photo', 'photography', 'memories']],
      ['image', ['gallery', 'picture', 'visual']],
      ['film-strip', ['movie', 'cinema', 'watchlist']],
      ['video-camera', ['video', 'recording', 'call', 'youtube']],
      ['music-notes', ['music', 'playlist', 'song', 'audio']],
      ['headphones', ['podcast', 'listen', 'audio', 'focus']],
      ['microphone-stage', ['voice', 'recording', 'talk', 'podcast']],
      ['vinyl-record', ['album', 'music', 'retro']],
      ['guitar', ['instrument', 'band', 'chords']],
      ['piano-keys', ['music', 'compose', 'melody']],
      ['game-controller', ['gaming', 'play', 'hobby']],
      ['dice-five', ['random', 'boardgame', 'rpg', 'chance']],
      ['mask-happy', ['theater', 'drama', 'story']],
      ['scissors', ['craft', 'cut', 'edit']],
      ['ruler', ['measure', 'layout', 'grid']],
      ['cube', ['3d', 'model', 'block', 'module']],
      ['cube-transparent', ['wireframe', 'abstract', 'object']],
      ['shapes', ['geometry', 'diagram', 'components']],
      ['aperture', ['lens', 'focus', 'photo']],
      ['broadcast', ['live', 'stream', 'radio']],
      ['book-bookmark', ['novel', 'fiction', 'reading']]
    ]
  },
  {
    id: 'life',
    icons: [
      ['house', ['home', 'personal', 'family', 'living']],
      ['coffee', ['cafe', 'morning', 'break', 'drink']],
      ['bowl-food', ['recipe', 'meal', 'cooking', 'dinner']],
      ['fork-knife', ['restaurant', 'food', 'dining']],
      ['cooking-pot', ['recipes', 'kitchen', 'soup']],
      ['cake', ['birthday', 'dessert', 'celebration']],
      ['pizza', ['food', 'party', 'takeout']],
      ['wine', ['drinks', 'dinner', 'tasting']],
      ['champagne', ['celebrate', 'toast', 'milestone']],
      ['carrot', ['healthy', 'grocery', 'veggies']],
      ['bread', ['bakery', 'breakfast', 'baking']],
      ['ice-cream', ['treat', 'sweet', 'summer']],
      ['barbell', ['gym', 'workout', 'fitness', 'exercise']],
      ['heartbeat', ['health', 'cardio', 'wellness']],
      ['first-aid-kit', ['medical', 'doctor', 'emergency']],
      ['bed', ['sleep', 'rest', 'hotel']],
      ['shopping-bag', ['shopping', 'wishlist', 'buy']],
      ['storefront', ['shop', 'retail', 'market']],
      ['credit-card', ['payment', 'expenses', 'bills']],
      ['piggy-bank', ['savings', 'budget', 'money']],
      ['coins', ['finance', 'income', 'crypto']],
      ['receipt', ['invoice', 'taxes', 'expenses']],
      ['bank', ['finance', 'account', 'investment']],
      ['gift', ['present', 'ideas', 'holiday']]
    ]
  },
  {
    id: 'people',
    icons: [
      ['users-three', ['team', 'people', 'group', 'meeting']],
      ['user-circle', ['profile', 'person', 'bio', 'contact']],
      ['handshake', ['deal', 'partner', 'agreement', 'client']],
      ['chat-circle-dots', ['discussion', 'feedback', 'notes', '1on1']],
      ['envelope-simple', ['email', 'letter', 'inbox', 'contact']],
      ['heart', ['love', 'favorite', 'gratitude', 'care']],
      ['star', ['favorite', 'important', 'featured', 'best']],
      ['smiley', ['mood', 'happy', 'journal', 'vibe']],
      ['hand-waving', ['welcome', 'intro', 'hello', 'onboarding']],
      ['hands-clapping', ['kudos', 'praise', 'bravo']],
      ['atom', ['science', 'physics', 'react', 'research']],
      ['dna', ['biology', 'genetics', 'life']],
      ['flask', ['experiment', 'lab', 'prototype', 'test']],
      ['microscope', ['research', 'analysis', 'detail']],
      ['binoculars', ['explore', 'discover', 'observe']],
      ['calculator', ['math', 'budget', 'numbers']],
      ['infinity', ['loop', 'forever', 'philosophy']],
      ['scales', ['legal', 'balance', 'pros cons', 'compare']],
      ['gavel', ['law', 'policy', 'rules', 'decision']],
      ['eye', ['review', 'watch', 'vision', 'observe']],
      ['magnifying-glass', ['search', 'research', 'investigate']],
      ['question', ['faq', 'help', 'open questions']],
      ['info', ['about', 'reference', 'overview']],
      ['yin-yang', ['balance', 'harmony', 'mind']]
    ]
  }
];

function extractPaths(body, iconId) {
  const bg = [];
  const fg = [];
  const pathRe = /<path\b([^>]*)\/?>/g;
  let match;
  while ((match = pathRe.exec(body)) !== null) {
    const attrs = match[1];
    const dMatch = /\bd="([^"]+)"/.exec(attrs);
    if (!dMatch) {
      throw new Error(`Path without d attribute in ${iconId}`);
    }
    const isDuotoneBg = /\bopacity="(?:0?\.2|0\.20)"/.test(attrs);
    if (isDuotoneBg) {
      bg.push(dMatch[1]);
    } else {
      fg.push(dMatch[1]);
    }
  }
  if (fg.length === 0) {
    throw new Error(`No foreground path extracted for ${iconId}: ${body}`);
  }
  return { bg, fg };
}

const allIds = [];
const seen = new Set();
for (const category of CURATED_CATEGORIES) {
  for (const [id] of category.icons) {
    if (seen.has(id)) {
      throw new Error(`Duplicate icon in curated list: ${id}`);
    }
    seen.add(id);
    allIds.push(id);
  }
}

const fetched = new Map();
const BATCH_SIZE = 45;
for (let index = 0; index < allIds.length; index += BATCH_SIZE) {
  const slice = allIds.slice(index, index + BATCH_SIZE);
  const query = slice.map(id => `${id}-duotone`).join(',');
  const response = await fetch(
    `https://api.iconify.design/ph.json?icons=${query}`
  );
  if (!response.ok) {
    throw new Error(`Iconify returned ${response.status}`);
  }
  const data = await response.json();
  for (const id of slice) {
    const entry = data.icons?.[`${id}-duotone`];
    if (!entry?.body) {
      throw new Error(`Missing Phosphor Duotone icon: ${id}-duotone`);
    }
    fetched.set(id, extractPaths(entry.body, id));
  }
}

const categories = CURATED_CATEGORIES.map(category => ({
  id: category.id,
  icons: category.icons.map(([id, keywords]) => ({
    id,
    keywords,
    ...fetched.get(id)
  }))
}));

const payload = {
  license: 'MIT (Phosphor Icons, https://phosphoricons.com)',
  viewBox: '0 0 256 256',
  categories
};

await writeFile(OUTPUT, `${JSON.stringify(payload)}\n`, 'utf8');
console.log(
  `wrote ${OUTPUT}: ${allIds.length} Phosphor Duotone icons across ${categories.length} categories`
);
