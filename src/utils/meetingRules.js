/**
 * Filter members based on age group ('all', '18+', '11+').
 * If member.age is undefined or null, by default they are included (assuming adult).
 * Handles both raw member objects and wrapped objects containing { member }.
 *
 * @param {Array} items - Array of { member, ... } or raw member objects
 * @param {string} ageGroup - 'all' | '18+' | '11+'
 * @returns {Array}
 */
export function filterMembersByAge(items, ageGroup) {
  if (!Array.isArray(items) || !ageGroup || ageGroup === 'all') {
    return items || [];
  }

  return items.filter((item) => {
    const member = item?.member || item;
    if (!member) return false;

    let age = member.age;
    if (age == null && member.birthDate) {
      const birth = new Date(member.birthDate);
      if (!isNaN(birth.getTime())) {
        const today = new Date();
        age = today.getFullYear() - birth.getFullYear();
        const m = today.getMonth() - birth.getMonth();
        if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) {
          age--;
        }
      }
    }

    if (ageGroup === '18+') {
      // If age is unknown, keep (assume adult by default)
      if (age == null) return true;
      return age >= 18;
    }

    if (ageGroup === '11+') {
      // If age is unknown, keep (assume eligible by default)
      if (age == null) return true;
      return age >= 11;
    }

    if (ageGroup === '11-17') {
      // Youth filter: only members whose known age is between 11 and 17
      if (age == null) return false;
      return age >= 11 && age <= 17;
    }

    return true;
  });
}

/**
 * Checks if a given ISO date (YYYY-MM-DD) is the first Sunday of its month.
 * In any month, the 1st Sunday always occurs between day 1 and day 7.
 * @param {string} isoString - ISO date string (YYYY-MM-DD)
 * @returns {boolean}
 */
export function isFirstSundayOfMonth(isoString) {
  if (!isoString || typeof isoString !== 'string') return false;
  const [y, m, d] = isoString.split('-').map(Number);
  if (!y || !m || !d) return false;
  if (d < 1 || d > 7) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCDay() === 0;
}

/**
 * Returns the default meeting mode ('test' | 'disc') for a given ISO date.
 * By default in LDS units, the first Sunday of the month is Fast and Testimony
 * ("Jejum e Testemunhos", mode='test'), and all other Sundays have speakers
 * ("Com Discursantes", mode='disc').
 * @param {string} isoString - ISO date string (YYYY-MM-DD)
 * @returns {'test' | 'disc'}
 */
export function getDefaultMeetingMode(isoString) {
  return isFirstSundayOfMonth(isoString) ? 'test' : 'disc';
}
