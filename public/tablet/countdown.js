(function (local) {
  'use strict';

  var styles = document.createElement('link');
  styles.rel = 'stylesheet';
  styles.href = '/tablet/countdown.css';
  document.head.appendChild(styles);

  function make(tag, style, text) {
    var element = document.createElement(tag);
    element.className = style;
    if (text) { element.textContent = text; }
    return element;
  }

  function control(text, action) {
    var button = make('button', 'deck-button', text);
    button.type = 'button';
    button.addEventListener('click', action, false);
    return button;
  }

  function twoDigits(value) {
    return value < 10 ? '0' + value : String(value);
  }

  function wheel(input, unit, limit) {
    var column = make('div', 'time-wheel');
    var roll = make('div', 'wheel-strip');
    var before = control('', function () { step(-1); });
    var after = control('', function () { step(1); });
    var start;
    var offset;
    var dragged;
    var startValue;
    var caption = 'Countdown ' + unit;
    var stride = 36;

    function adjusted(value) {
      if (limit) { return ((value % 60) + 60) % 60; }
      return Math.max(0, value);
    }
    function current() {
      var value = Number(input.value);
      return isFinite(value) && value >= 0 ? Math.floor(value) : 0;
    }
    function paint() {
      var value = current();
      before.disabled = !limit && !value;
      before.textContent = before.disabled ? '–' : twoDigits(adjusted(value - 1));
      after.textContent = twoDigits(adjusted(value + 1));
    }
    function set(value) {
      input.value = twoDigits(adjusted(value));
      paint();
    }
    function step(delta) {
      set(current() + delta);
    }
    function begin(y) {
      start = y;
      startValue = current();
      offset = 0;
      dragged = false;
    }
    function move(y) {
      var distance = start - y;
      var steps = Math.round(distance / stride);
      if (Math.abs(distance) >= 9) { dragged = true; }
      if (steps !== offset) {
        set(startValue + steps);
        offset = steps;
      }
      if (dragged) {
        var shift = !limit && startValue - distance / stride < 0 ? 0 : steps * stride - distance;
        roll.style.webkitTransform = roll.style.transform = 'translateY(' + shift + 'px)';
      }
    }

    function settle() {
      start = null;
      roll.style.webkitTransform = roll.style.transform = '';
    }

    input.min = '0';
    if (limit) { input.max = '59'; }
    input.setAttribute('aria-label', caption);
    input.setAttribute('inputmode', 'numeric');
    input.addEventListener('input', paint, false);
    input.addEventListener('blur', function () {
      if (input.value && +input.value === adjusted(current())) { set(current()); }
    }, false);
    before.setAttribute('aria-label', 'Decrease ' + unit);
    after.setAttribute('aria-label', 'Increase ' + unit);
    column.appendChild(make('div', 'deck-label', unit));
    roll.appendChild(before);
    roll.appendChild(input);
    roll.appendChild(after);
    column.appendChild(roll);
    set(current());

    column.addEventListener('touchstart', function (event) {
      settle();
      if (event.touches.length === 1) { begin(event.touches[0].clientY); }
    }, false);
    column.addEventListener('touchmove', function (event) {
      if (start === null || event.touches.length !== 1) { return; }
      move(event.touches[0].clientY);
      if (dragged && event.cancelable) { event.preventDefault(); }
    }, false);
    column.addEventListener('touchend', function (event) {
      if (start !== null && event.changedTouches.length) { move(event.changedTouches[0].clientY); }
      if (start !== null && dragged && event.cancelable) { event.preventDefault(); }
      settle();
    }, false);
    column.addEventListener('touchcancel', settle, false);
    column.addEventListener('wheel', function (event) {
      if (!event.deltaY || event.ctrlKey) { return; }
      event.preventDefault();
      step(event.deltaY > 0 ? 1 : -1);
    }, false);
    return column;
  }

  local.countdown = function (inputs, prior, play) {
    var mode = inputs.mode;
    var form = mode.form;
    var editor = mode.parentNode.parentNode;
    var dialog = document.getElementById('work-editor');
    var wheels = make('div', 'time-wheels');
    var notes = make('div', 'finish-sound');
    var selector = make('select', 'work-select');
    var ring = inputs.sound;
    var options = make('div', 'timer-options');
    var track = inputs.track;
    var related = make('div', 'timer-links');
    var expand = control('Study details', function () {
      related.hidden = !related.hidden;
      expand.setAttribute('aria-expanded', String(!related.hidden));
    });
    var preview = control('Preview', function () {
      play(true, selector.value === 'music');
    });

    function prepare() {
      if (mode.value === 'countdown' && ring.checked) { play('load', selector.value === 'music'); }
    }

    function updateStudy() {
      related.hidden = !track.checked && !inputs.subjectId.value && !inputs.taskId.value;
      expand.setAttribute('aria-expanded', String(!related.hidden));
    }
    function update() {
      var countdown = mode.value === 'countdown';
      wheels.hidden = notes.hidden = ring.parentNode.hidden = !countdown;
      inputs.hours.disabled = inputs.minutes.disabled = inputs.seconds.disabled = !countdown;
      preview.disabled = selector.disabled = !ring.checked;
      if (!countdown || !ring.checked) { play('stop'); }
    }

    editor.insertBefore(wheels, inputs.hours.parentNode);
    ['hours', 'minutes', 'seconds'].forEach(function (unit) {
      var input = inputs[unit];
      editor.removeChild(input.parentNode);
      wheels.appendChild(wheel(input, unit, unit !== 'hours'));
    });
    selector.setAttribute('aria-label', 'Finish sound');
    [['music', 'Gentle music'], ['chime', 'Three chimes']].forEach(function (pair) {
      var option = make('option', '', pair[1]);
      option.value = pair[0];
      selector.appendChild(option);
    });
    selector.value = prior && prior.music === false && prior.mode === 'countdown' ? 'chime' : 'music';
    inputs.music = selector;
    notes.appendChild(make('span', 'deck-label', 'Finish sound'));
    notes.appendChild(selector);
    notes.appendChild(preview);
    editor.insertBefore(notes, ring.parentNode.nextSibling);
    editor.insertBefore(options, track.parentNode);
    options.appendChild(track.parentNode);
    options.appendChild(ring.parentNode);
    ['subjectId', 'topicId', 'taskId'].forEach(function (key) {
      related.appendChild(inputs[key].parentNode);
    });
    expand.className += ' study-details';
    options.appendChild(expand);
    editor.appendChild(related);
    track.addEventListener('change', updateStudy, false);
    updateStudy();
    mode.addEventListener('change', update, false);
    ring.addEventListener('change', update, false);
    selector.addEventListener('change', function () { play('stop'); }, false);
    form.addEventListener('submit', prepare, false);
    dialog.studyClose = function () {
      form.removeEventListener('submit', prepare, false);
      play('stop');
      dialog.studyClose = null;
    };
    update();
    if (!dialog.hidden) {
      document.getElementById('work-editor-cancel').focus();
      document.getElementById('deck-overlay').scrollTop = 0;
    }
  };
}(window.StudyDeckLocal));
