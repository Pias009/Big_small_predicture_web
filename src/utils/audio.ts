// Web Audio API synthesized sound effects
let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let isMuted = false;

if (typeof localStorage !== 'undefined') {
  isMuted = localStorage.getItem('apex_muted') === '1';
}

/** Check if the current browser tab is active and visible (not backgrounded/minimized) */
export function isTabActive(): boolean {
  if (typeof document === 'undefined') return false;
  return !document.hidden && document.visibilityState === 'visible';
}

/** Check if sound is allowed to play right now */
export function canPlaySound(): boolean {
  if (isMuted) return false;
  return isTabActive();
}

function updateMasterGain() {
  if (!masterGain || !audioCtx) return;
  const targetGain = canPlaySound() ? 1 : 0;
  try {
    masterGain.gain.setValueAtTime(targetGain, audioCtx.currentTime);
  } catch {}
}

// Automatically manage audio lifecycle with tab visibility
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      // User switched to another tab or minimized window: instantly silence & suspend
      if (masterGain && audioCtx) {
        try {
          masterGain.gain.setValueAtTime(0, audioCtx.currentTime);
        } catch {}
      }
      if (audioCtx && audioCtx.state === 'running') {
        try {
          audioCtx.suspend().catch(() => {});
        } catch {}
      }
    } else {
      // User returned to this tab: restore gain & resume context if unmuted
      if (!isMuted && audioCtx) {
        if (masterGain) {
          try {
            masterGain.gain.setValueAtTime(1, audioCtx.currentTime);
          } catch {}
        }
        if (audioCtx.state === 'suspended') {
          try {
            audioCtx.resume().catch(() => {});
          } catch {}
        }
      }
    }
  });

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => {
      if (audioCtx && audioCtx.state === 'running') {
        try {
          audioCtx.suspend().catch(() => {});
        } catch {}
      }
    });
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  // NEVER play or initialize sounds when tab is in the background or sound is muted
  if (!canPlaySound()) return null;

  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
      masterGain = audioCtx.createGain();
      masterGain.gain.setValueAtTime(1, audioCtx.currentTime);
      masterGain.connect(audioCtx.destination);
    }
  }

  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }

  return audioCtx;
}

function getOutputNode(ctx: AudioContext): AudioNode {
  if (masterGain) return masterGain;
  return ctx.destination;
}

export const soundManager = {
  getMuted: () => isMuted,
  isTabActive,
  setMuted: (val: boolean) => {
    isMuted = val;
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('apex_muted', val ? '1' : '0');
    }
    updateMasterGain();
  },
  toggleMuted: () => {
    isMuted = !isMuted;
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('apex_muted', isMuted ? '1' : '0');
    }
    updateMasterGain();
    return isMuted;
  },
};

export const soundEffects = {
  click: () => {
    if (!canPlaySound()) return;
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(800, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(400, ctx.currentTime + 0.04);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.04);
      osc.connect(gain);
      gain.connect(getOutputNode(ctx));
      osc.start();
      osc.stop(ctx.currentTime + 0.05);
    } catch {}
  },

  chip: () => {
    if (!canPlaySound()) return;
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1200, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(800, ctx.currentTime + 0.06);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.06);
      osc.connect(gain);
      gain.connect(getOutputNode(ctx));
      osc.start();
      osc.stop(ctx.currentTime + 0.07);
    } catch {}
  },

  lockWarning: () => {
    if (!canPlaySound()) return;
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(440, ctx.currentTime);
      osc.frequency.setValueAtTime(554.37, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.05, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
      osc.connect(gain);
      gain.connect(getOutputNode(ctx));
      osc.start();
      osc.stop(ctx.currentTime + 0.2);
    } catch {}
  },

  tick: () => {
    if (!canPlaySound()) return;
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(950, ctx.currentTime);
      gain.gain.setValueAtTime(0.03, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.03);
      osc.connect(gain);
      gain.connect(getOutputNode(ctx));
      osc.start();
      osc.stop(ctx.currentTime + 0.035);
    } catch {}
  },

  win: () => {
    if (!canPlaySound()) return;
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.08);
        gain.gain.setValueAtTime(0.15, ctx.currentTime + idx * 0.08);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.08 + 0.25);
        osc.connect(gain);
        gain.connect(getOutputNode(ctx));
        osc.start(ctx.currentTime + idx * 0.08);
        osc.stop(ctx.currentTime + idx * 0.08 + 0.3);
      });
    } catch {}
  },

  loss: () => {
    if (!canPlaySound()) return;
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const notes = [392.0, 311.13, 261.63]; // G4, Eb4, C4
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.1);
        gain.gain.setValueAtTime(0.08, ctx.currentTime + idx * 0.1);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.1 + 0.2);
        osc.connect(gain);
        gain.connect(getOutputNode(ctx));
        osc.start(ctx.currentTime + idx * 0.1);
        osc.stop(ctx.currentTime + idx * 0.1 + 0.25);
      });
    } catch {}
  },
};
