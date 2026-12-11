'use strict';

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.TimeDiff = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function addCalendarDays(year, month, day, delta) {
    const date = new Date(Date.UTC(year, month - 1, day + delta));
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
    };
  }

  function weekdayOf(year, month, day) {
    return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][
      new Date(Date.UTC(year, month - 1, day)).getUTCDay()
    ];
  }

  function getParts(ms, timeZone) {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone,
      hourCycle: 'h23',
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short',
    });
    const parts = {};
    for (const part of formatter.formatToParts(new Date(ms))) {
      if (part.type !== 'literal') parts[part.type] = part.value;
    }

    let year = Number(parts.year);
    let month = Number(parts.month);
    let day = Number(parts.day);
    let hour = Number(parts.hour);
    let weekday = parts.weekday;
    if (hour === 24) {
      hour = 0;
      const next = addCalendarDays(year, month, day, 1);
      year = next.year;
      month = next.month;
      day = next.day;
      weekday = weekdayOf(year, month, day);
    }

    return {
      year: year,
      month: month,
      day: day,
      hour: hour,
      minute: Number(parts.minute),
      second: Number(parts.second),
      weekday: weekday,
      timeZoneName: parts.timeZoneName || '',
    };
  }

  function offsetMinutes(ms, timeZone) {
    const parts = getParts(ms, timeZone);
    const asUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second
    );
    return Math.round((asUtc - ms) / 60000);
  }

  // Two passes correct the offset, including around daylight-saving changes.
  // A local time in a fall-back overlap resolves to one of the two instants.
  // A local time in a spring-forward gap resolves to the later offset.
  function zonedToUtc(year, month, day, hour, minute, timeZone) {
    const wall = Date.UTC(year, month - 1, day, hour, minute, 0);
    let utc = wall;
    for (let pass = 0; pass < 2; pass += 1) {
      utc = wall - offsetMinutes(utc, timeZone) * 60000;
    }
    return utc;
  }

  function formatOffset(minutes) {
    const sign = minutes < 0 ? '-' : '+';
    const abs = Math.abs(minutes);
    const hours = Math.floor(abs / 60);
    const mins = abs % 60;
    if (mins === 0) return 'UTC' + sign + hours;
    return 'UTC' + sign + hours + ':' + String(mins).padStart(2, '0');
  }

  function format24(hour, minute) {
    return String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0');
  }

  function format12(hour, minute) {
    const suffix = hour >= 12 ? 'PM' : 'AM';
    const hour12 = hour % 12 || 12;
    return hour12 + ':' + String(minute).padStart(2, '0') + ' ' + suffix;
  }

  function formatGap(deltaMinutes, referenceName) {
    if (deltaMinutes === 0) return 'Same time as ' + referenceName;
    const ahead = deltaMinutes > 0;
    const abs = Math.abs(deltaMinutes);
    const hours = Math.floor(abs / 60);
    const mins = abs % 60;
    const bits = [];
    if (hours) bits.push(hours + 'h');
    if (mins) bits.push(mins + 'm');
    const amount = bits.join(' ');
    return ahead
      ? amount + ' ahead of ' + referenceName
      : amount + ' behind ' + referenceName;
  }

  function dayDelta(fromParts, toParts) {
    const from = Date.UTC(fromParts.year, fromParts.month - 1, fromParts.day);
    const to = Date.UTC(toParts.year, toParts.month - 1, toParts.day);
    return Math.round((to - from) / 86400000);
  }

  function validClock(hour, minute) {
    if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
    return { hour: hour, minute: minute };
  }

  function parseTime(value) {
    const text = String(value)
      .trim()
      .toLowerCase()
      .replace(/\./g, '')
      .replace(/\s+/g, ' ');
    const compact = text.match(/^(\d{3,4})$/);
    if (compact) {
      const digits = compact[1].padStart(4, '0');
      return validClock(Number(digits.slice(0, 2)), Number(digits.slice(2)));
    }
    const match = text.match(/^(\d{1,2})(?::(\d{2}))?(?:\s*([ap]m))?$/);
    if (!match) return null;
    let hour = Number(match[1]);
    const minute = match[2] === undefined ? 0 : Number(match[2]);
    const suffix = match[3];
    if (suffix) {
      if (hour < 1 || hour > 12 || minute > 59) return null;
      if (suffix === 'am') hour = hour === 12 ? 0 : hour;
      else hour = hour === 12 ? 12 : hour + 12;
      return { hour: hour, minute: minute };
    }
    return validClock(hour, minute);
  }

  return {
    getParts: getParts,
    offsetMinutes: offsetMinutes,
    zonedToUtc: zonedToUtc,
    addCalendarDays: addCalendarDays,
    formatOffset: formatOffset,
    format24: format24,
    format12: format12,
    formatGap: formatGap,
    dayDelta: dayDelta,
    parseTime: parseTime,
  };
});
