// Célébrations discrètes : confettis, sons, vibration.
import { t } from './i18n.js';

let audio;
// Petites clochettes : attaque douce, longue résonance, un soupçon d'octave.
function notes(frequencies, volume) {
  try {
    audio ??= new AudioContext();
    audio.resume();
    frequencies.forEach((f, i) => {
      const start = audio.currentTime + i * 0.11;
      for (const [ratio, level] of [[1, 1], [2, 0.18]]) {
        const osc = audio.createOscillator(), gain = audio.createGain();
        osc.type = 'sine';
        osc.frequency.value = f * ratio;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(volume * level, start + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.7);
        osc.connect(gain).connect(audio.destination);
        osc.start(start);
        osc.stop(start + 0.75);
      }
    });
  } catch { /* pas de son : tant pis */ }
}

export const CHEERS = ['Bravo !', 'Une de moins !', 'Bien joué !', 'Ça avance !', 'Super !'];

export function celebrate() {
  notes([659.25, 830.61, 987.77], 0.09);
  navigator.vibrate?.([30, 40, 60]);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (let i = 0; i < 28; i++) {
      const bit = document.createElement('i');
      bit.className = 'confetti';
      bit.style.left = `${Math.random() * 100}vw`;
      bit.style.background = `hsl(${Math.random() * 360} 85% 60%)`;
      bit.style.animationDelay = `${Math.random() * 0.25}s`;
      document.body.append(bit);
      setTimeout(() => bit.remove(), 1800);
    }
  }
  return t(CHEERS[Math.floor(Math.random() * CHEERS.length)]);
}

export function softly() {
  notes([493.88, 369.99], 0.05);
}
