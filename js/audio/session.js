// The audio output lifecycle is separate from the instrument's synthesis.
// iOS Safari requires a genuine touch/click to unlock a Web Audio context.
let context = null;
let pendingResume = null;
let silentPrimed = false;
let lastPrime = -Infinity;

function playbackSession() {
  // Audio Session is optional (including newer iOS Safari). A music
  // instrument is playback, not a notification subject to the ringer switch.
  try {
    if (navigator.audioSession && navigator.audioSession.type !== 'playback') {
      navigator.audioSession.type = 'playback';
    }
  } catch {
    // Older browsers use their normal media audio session.
  }
}

function resume(ctx) {
  try {
    // Invoke resume immediately in the user-activation call stack.
    pendingResume = Promise.resolve(ctx.resume()).catch(() => {});
  } catch {
    pendingResume = null;
  }
}

function silentUnlock(ctx) {
  // WebKit can require a source scheduled in the same gesture as resume().
  // A single zero-valued sample starts no music and changes no volume.
  const now = performance.now();
  if (silentPrimed && ctx.state === 'running') return;
  if (now - lastPrime < 120) return;
  lastPrime = now;
  try {
    const source = ctx.createBufferSource();
    source.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
    source.connect(ctx.destination);
    source.onended = () => {
      silentPrimed = true;
      source.disconnect();
    };
    source.start(0);
  } catch {
    // resume() is still attempted if the optional silent source fails.
  }
}

export function unlockAudio() {
  playbackSession();
  if (!context || context.state === 'closed') {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) throw new Error('Этот браузер не поддерживает Web Audio');
    context = new Audio();
    silentPrimed = false;
    lastPrime = -Infinity;
    pendingResume = null;
  }

  silentUnlock(context);
  if (context.state !== 'running') resume(context);
  return context;
}

export function getAudioContext() {
  return context;
}

export function resumeExistingAudio() {
  if (context && context.state !== 'running' && context.state !== 'closed') {
    resume(context);
  }
}

// Safari's resume promise may remain pending until a subsequent genuine
// activation, especially following an interruption. Do not lock UI controls
// indefinitely while waiting for it.
export function waitForAudio(ctx, timeout = 1600) {
  if (ctx.state === 'running') return Promise.resolve(ctx);
  return new Promise((resolve, reject) => {
    let timer;
    function cleanup() {
      clearTimeout(timer);
      ctx.removeEventListener('statechange', check);
    }
    function check() {
      if (ctx.state === 'running') {
        cleanup();
        resolve(ctx);
      } else if (ctx.state === 'closed') {
        cleanup();
        reject(new Error('Audio context closed'));
      }
    }
    ctx.addEventListener('statechange', check);
    timer = setTimeout(() => {
      if (ctx.state === 'running') check();
      else {
        cleanup();
        reject(new Error('Audio activation requires another tap'));
      }
    }, timeout);
    pendingResume?.then(check);
    check();
  });
}
