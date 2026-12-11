// Lesson video length shown in minutes: "02:36 min" (2 min 36 s), "75:05 min" (1 h 15 min 5 s).

const pad = (n) => String(n).padStart(2, '0');

/**
 * @param {number|string} hours
 * @param {number|string} minutes
 * @param {number|string} seconds
 * @returns {string} '' when there is no length
 */
export function formatVideoMinutes(hours, minutes, seconds) {
  const total = Math.round((Number(hours) || 0) * 3600 + (Number(minutes) || 0) * 60 + (Number(seconds) || 0));
  if (total <= 0) return '';
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)} min`;
}
