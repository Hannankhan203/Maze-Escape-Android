/**
 * Formatting helpers for THE ABYSS cloud save metadata cards and error states.
 */

export function formatPlaytime(ms) {
  const totalSeconds = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

export function formatSaveScore(score) {
  const numeric = Math.max(0, Math.round(Number(score) || 0));
  try {
    return numeric.toLocaleString('en-US');
  } catch {
    return String(numeric);
  }
}

export function formatSaveTimestamp(isoOrMillis) {
  if (!isoOrMillis) return 'Unknown time';
  const date =
    typeof isoOrMillis === 'number'
      ? new Date(isoOrMillis)
      : new Date(String(isoOrMillis));

  if (Number.isNaN(date.getTime())) {
    return 'Unknown time';
  }

  try {
    return date.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}
