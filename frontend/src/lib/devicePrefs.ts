const KDS_VOLUME_KEY = 'glaeze_kds_sound_volume';

export function getKdsSoundVolume(): number {
  if (typeof localStorage === 'undefined') return 70;
  const raw = Number(localStorage.getItem(KDS_VOLUME_KEY));
  if (!Number.isFinite(raw)) return 70;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export function setKdsSoundVolume(volume: number): void {
  if (typeof localStorage === 'undefined') return;
  const safe = Math.max(0, Math.min(100, Math.round(volume)));
  localStorage.setItem(KDS_VOLUME_KEY, String(safe));
}

export function playKdsChime(volumePercent?: number): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const vol = Math.max(0, Math.min(100, volumePercent ?? getKdsSoundVolume())) / 100;
    if (vol <= 0) return;

    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(660, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.35 * vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.36);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.38);
  } catch {
    // autoplay blocked or Web Audio unavailable
  }
}
