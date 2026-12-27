(function () {
  'use strict';

  var weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  var style = document.documentElement.style;
  var motionSupported = ('transform' in style || 'webkitTransform' in style) &&
    ('animation' in style || 'webkitAnimation' in style);

  function canFlip() {
    return motionSupported && !(reducedMotion && reducedMotion.matches);
  }

  function pad(value) {
    return value < 10 ? '0' + value : String(value);
  }

  function parts(timestamp, preferences) {
    var ist = preferences.zone === 'ist';
    var date = new Date(timestamp + (ist ? 330 * 60000 : 0));
    var hours = ist ? date.getUTCHours() : date.getHours();
    var minutes = ist ? date.getUTCMinutes() : date.getMinutes();
    var seconds = ist ? date.getUTCSeconds() : date.getSeconds();
    var day = weekdays[ist ? date.getUTCDay() : date.getDay()];
    var month = months[ist ? date.getUTCMonth() : date.getMonth()];
    var dateOfMonth = ist ? date.getUTCDate() : date.getDate();
    return {
      hours: pad(preferences.format === '12' ? hours % 12 || 12 : hours),
      minutes: pad(minutes),
      seconds: pad(seconds),
      period: hours < 12 ? 'AM' : 'PM',
      label: day + ' · ' + dateOfMonth + ' ' + month,
      year: ist ? date.getUTCFullYear() : date.getFullYear(),
      timezone: ist ? 'IST' : 'Device time'
    };
  }

  function text(node, value) {
    if (node.textContent === value) {
      return false;
    }
    node.textContent = value;
    return true;
  }

  function half(card, edge, moving) {
    var face = document.createElement('span');
    var glyph = document.createElement('span');
    face.className = 'flap-half flap-' + edge + (moving ? ' flap-hinge' : '');
    face.appendChild(glyph);
    card.appendChild(face);
    return glyph;
  }

  function createTile(pair) {
    var card = document.createElement('span');
    var tile = {
      card: card,
      top: half(card, 'top', false),
      bottom: half(card, 'bottom', false),
      outgoing: half(card, 'top', true),
      incoming: half(card, 'bottom', true),
      value: ''
    };
    card.className = 'clock-flap';
    card.setAttribute('aria-hidden', 'true');
    pair.insertBefore(card, pair.firstChild);
    return tile;
  }

  function settle(tile) {
    window.clearTimeout(tile.timeout);
    tile.timeout = null;
    tile.bottom.textContent = tile.value;
    tile.card.className = 'clock-flap';
  }

  function digit(tile, value, animate) {
    var previous = tile.value;
    if (previous === value) {
      if (tile.timeout && !animate) {
        settle(tile);
      }
      return;
    }
    if (tile.timeout) {
      settle(tile);
    }
    tile.value = value;
    tile.top.textContent = value;
    if (animate && previous) {
      tile.outgoing.textContent = previous;
      tile.incoming.textContent = value;
      tile.card.className = 'clock-flap is-flipping';
      tile.timeout = window.setTimeout(function () { settle(tile); }, 330);
    } else {
      tile.bottom.textContent = value;
    }
  }

  function createFlaps(element) {
    element.textContent = '';
    return { element: element, tiles: [] };
  }

  function renderFlaps(group, value, animate) {
    var tiles = group.tiles;
    if (group.value === value && animate) { return; }
    if (group.value !== value) {
      group.element.setAttribute(group.element.getAttribute('role') === 'timer' ? 'aria-label' : 'data-value', value);
      group.value = value;
    }
    value = value.replace(':', '');
    while (tiles.length > value.length) {
      var removed = tiles.shift();
      settle(removed);
      group.element.removeChild(removed.card);
    }
    while (tiles.length < value.length) {
      tiles.unshift(createTile(group.element));
    }
    tiles.forEach(function (tile, index) { digit(tile, value.charAt(index), animate); });
  }

  function create(get) {
    var menuTime = createFlaps(get('menu-time'));
    var menuDate = get('menu-date');
    var menuZone = get('menu-zone');
    var face = get('clock-face');
    var hours = createFlaps(get('clock-hours'));
    var minutes = createFlaps(get('clock-minutes'));
    var seconds = createFlaps(get('clock-seconds'));
    var secondDivider = get('clock-second-divider');
    var period = get('clock-period');
    var date = get('clock-date');
    var format = get('toggle-format');
    var toggleSeconds = get('toggle-seconds');
    var toggleFlip = get('toggle-flip');
    var accessibleTime;

    function render(timestamp, preferences, panel, tick) {
      var time = parts(timestamp, preferences);
      var showPeriod = preferences.period && preferences.format === '12';
      var animate = tick && preferences.flip && canFlip();
      var label;
      if (panel === 'menu') {
        renderFlaps(menuTime, time.hours + ':' + time.minutes, animate);
        text(menuDate, time.label);
        text(menuZone, time.timezone + (preferences.format === '12' ? ' · ' + time.period : ''));
        return;
      }
      renderFlaps(hours, time.hours, animate);
      renderFlaps(minutes, time.minutes, animate);
      if (preferences.seconds) {
        renderFlaps(seconds, time.seconds, animate);
      } else if (seconds.value) {
        renderFlaps(seconds, seconds.value, false);
      }
      label = 'Clock ' + time.hours + ':' + time.minutes + (preferences.seconds ? ':' + time.seconds : '') +
        (showPeriod ? ' ' + time.period : '');
      if (label !== accessibleTime) {
        face.setAttribute('aria-label', label);
        accessibleTime = label;
      }
      text(period, time.period);
      text(date, time.label + ' ' + time.year + ' · ' + time.timezone);
      if (!tick) {
        seconds.element.hidden = !preferences.seconds;
        secondDivider.hidden = !preferences.seconds;
        face.className = preferences.seconds ? 'clock-face' : 'clock-face clock-face--minutes';
        period.hidden = !showPeriod;
        date.hidden = !preferences.date;
        text(format, preferences.format + 'H');
        text(toggleSeconds, preferences.seconds ? 'Seconds on' : 'Seconds off');
        toggleSeconds.setAttribute('aria-pressed', String(preferences.seconds));
        text(toggleFlip, preferences.flip ? 'Flip on' : 'Flip off');
        toggleFlip.setAttribute('aria-pressed', String(preferences.flip));
      }
    }

    return { render: render };
  }

  window.StudyDeck.createClock = create;
  window.StudyDeck.createFlaps = createFlaps;
  window.StudyDeck.renderFlaps = renderFlaps;
  window.StudyDeck.canFlip = canFlip;
}());
