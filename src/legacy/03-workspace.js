(function (local) {
  'use strict';

  function node(tag, className, value) {
    var element = document.createElement(tag);
    if (className) { element.className = className; }
    if (value !== undefined) { element.textContent = value; }
    return element;
  }
  function append(target) {
    var index;
    for (index = 1; index < arguments.length; index += 1) {
      if (arguments[index]) { target.appendChild(arguments[index]); }
    }
    return target;
  }
  function button(label, action, style) {
    var result = node('button', 'deck-button ' + (style || ''), label);
    result.type = 'button';
    result.addEventListener('click', action, false);
    return result;
  }
  function select(options, value, label) {
    var element = node('select', 'work-select');
    options.forEach(function (pair) {
      var option = node('option', '', pair[1]);
      option.value = pair[0];
      element.appendChild(option);
    });
    element.value = value === undefined ? options[0][0] : value;
    if (label) { element.setAttribute('aria-label', label); }
    return element;
  }
  function label(name, input) {
    return append(node('label', 'work-field'), node('span', '', name), input);
  }
  function field(name, title, value, type, options) {
    return { name: name, title: title, type: type || 'text', value: value, options: options };
  }
  function metric(title, reading, detail) {
    return append(node('div', 'work-metric'), node('span', 'deck-label', title),
      node('strong', 'work-number', reading), detail && node('span', 'work-meta', detail));
  }
  function heading(text, level) { return node(level || 'h2', 'work-heading', text); }
  function quiet(text) { return node('p', 'work-meta', text); }
  function empty(text) { return node('p', 'work-empty', text); }
  function tools() {
    var box = node('div', 'work-tools');
    Array.prototype.forEach.call(arguments, function (item) { if (item) { box.appendChild(item); } });
    return box;
  }
  function split(left, right) {
    left.className += ' work-column';
    right.className += ' work-column';
    return append(node('div', 'work-split'), left, right);
  }
  function bar(value, max, color) {
    var result = node('progress', 'work-progress');
    result.max = Math.max(max, 1);
    result.value = Math.max(value, 0);
    result.setAttribute('aria-label', 'Study progress');
    result.textContent = value + ' / ' + max;
    if (color) { result.style.color = color; }
    return result;
  }
  function row(title, detail, actionList) {
    return append(node('div', 'work-row'),
      append(node('div', 'work-row-text'), heading(title, 'h3'), detail && quiet(detail)), actionList);
  }

  local.createWorkspace = function (shell) {
    var state;
    var storage;
    var currentKey = 'menu';
    var errorText = '';
    var waitingExpiry = false;
    var renderers;
    var filters = {
      subjects: '', archivedSubjects: false, archivedTopics: false,
      studyPeriod: 'today', studyMode: '', studyRank: 'subjects', historyArchived: false,
      tasks: 'today', taskSearch: '', taskPriority: '', taskSubject: '', taskViewId: '',
      calendar: 'month', calendarDate: '', resourceView: 'all', resourceSearch: ''
    };
    var launchData = { pomodoro: {}, free: {} };
    var pendingSetup = '';
    var timerNodes;
    var historyMode = '';
    var timerTools = node('div', 'clock-controls');
    var footer = shell.get('deck-footer');
    timerTools.id = 'timer-tools';
    footer.insertBefore(timerTools, footer.firstChild);
    var editor = shell.get('work-editor-fields');
    var editorForm = shell.get('work-editor-form');
    var errorNode = shell.get('work-editor-error');
    var submit = shell.get('work-editor-save');
    var modalToken = 0;

    function subjectName(id) {
      var item = state && local.record(state, 'subjects', id);
      return item ? item.name : 'Unassigned';
    }
    function titleOf(table, id) {
      var item = id && state && local.record(state, table, id);
      return item ? item.name : '';
    }
    function show(next) { shell.navigate(next); }

    function homeStatus(now) {
      var pomodoro = state.timer_state.pomodoro;
      var free = state.timer_state.free;
      var active = [pomodoro, free].filter(function (timer) { return timer && timer.status !== 'ready'; });
      var today = local.summary(state, local.calendarTime(local.dateAt(now)), now + 1);
      shell.get('work-today').textContent = local.studyTime(today.total);
      shell.get('work-active').textContent = active.map(function (timer) {
        return (timer.kind === 'pomodoro' ? 'Pomodoro' : 'Free Timer') + ' · ' + (timer.status === 'paused' ? 'Paused' : 'Running');
      }).join(' / ') || 'No active session';
      shell.get('work-local-state').textContent = storage.mode + ' · ' + state.outbox.length + ' local changes';
      shell.get('work-local-state').setAttribute('title', 'Cloud synchronization is pending setup');
    }

    function render(name) {
      var target = shell.get('work-' + name);
      var scroll = shell.get('deck-view').scrollTop;
      timerTools.textContent = '';
      if (target && renderers[name]) {
        timerNodes = null;
        target.textContent = '';
        if (state) {
          renderers[name](target, Date.now());
        } else {
          target.appendChild(empty(errorText || 'Opening the local workspace…'));
        }
        shell.get('deck-view').scrollTop = scroll;
      }
      shell.fitFooter();
    }

    function change(action, onDone, onError) {
      if (!storage || !state) {
        (onError || shell.notice)('Local storage is not ready.');
        return;
      }
      storage.transaction(action, function (error, latest, result) {
        if (error) {
          (onError || shell.notice)(error);
          return;
        }
        state = latest;
        homeStatus(Date.now());
        if (onDone) { onDone(result); }
        render(currentKey);
      });
    }
    function enter(name) {
      if (name === 'study' && currentKey !== name) {
        filters.studyPeriod = 'today';
        filters.studyMode = historyMode;
        filters.studyRank = 'subjects';
        filters.heatSubject = '';
        filters.historyArchived = false;
        historyMode = '';
      }
      currentKey = name;
      render(name);
      if (pendingSetup && state && name === (pendingSetup === 'pomodoro' ? 'pomodoro' : 'timer')) {
        var kind = pendingSetup;
        var timer = state.timer_state[kind];
        pendingSetup = '';
        if (!timer || timer.status === 'ready') { timerSetup(kind, timer, launchData[kind]); }
      }
    }
    function redraw() { render(currentKey); }

    function readInputs(inputs) {
      var result = {};
      Object.keys(inputs).forEach(function (key) {
        var input = inputs[key];
        result[key] = input.type === 'checkbox' ? input.checked : input.value;
      });
      return result;
    }
    function makeInput(definition) {
      var type = definition.type;
      var value = definition.value;
      var input;
      var limits = { date: 'YYYY-MM-DD', time: 'HH:MM', number: '0' };
      if (type === 'select') {
        return select(definition.options, value, definition.title);
      }
      input = node(type === 'textarea' ? 'textarea' : 'input', 'work-input');
      if (type === 'textarea') { input.rows = 3; } else { input.type = type; }
      if (definition.name === 'date' || definition.name === 'startDate') { input.required = true; }
      if (limits[type] && input.type === 'text') { input.placeholder = limits[type]; }
      if (type === 'checkbox') { input.checked = !!value; }
      else { input.value = value === undefined || value === null ? '' : value; }
      return input;
    }

    function openEditor(title, fields, action, submitLabel, onDone) {
      var inputs = {};
      var token = ++modalToken;
      editor.textContent = '';
      errorNode.textContent = '';
      submit.textContent = submitLabel || 'Save';
      submit.disabled = false;
      shell.get('work-editor-title').textContent = title;
      fields.forEach(function (item) {
        var input = makeInput(item);
        inputs[item.name] = input;
        editor.appendChild(label(item.title, input));
      });
      if (inputs.subjectId && (inputs.topicId || inputs.taskId)) {
        inputs.subjectId.addEventListener('change', function () {
          ['topicId', 'taskId'].forEach(function (name) {
            var input = inputs[name];
            var options;
            var table;
            if (!input) { return; }
            table = name === 'topicId' ? 'topics' : 'tasks';
            options = choices(table, inputs.subjectId.value, '');
            input.textContent = '';
            options.forEach(function (option) {
              var entry = node('option', '', option[1]);
              entry.value = option[0];
              input.appendChild(entry);
            });
          });
        }, false);
      }
      editorForm.onsubmit = function (event) {
        var values = readInputs(inputs);
        event.preventDefault();
        if (submit.disabled) { return; }
        submit.disabled = true;
        change(function (latest) { return action(latest, values); }, function (result) {
          if (token === modalToken) { shell.close(); }
          if (onDone) { onDone(result); }
        }, function (text) {
          if (token === modalToken) {
            submit.disabled = false;
            errorNode.textContent = text;
          }
        });
      };
      shell.open('work-editor', 'work-editor-cancel');
      return inputs;
    }
    shell.get('work-editor-cancel').addEventListener('click', function () { modalToken += 1; shell.close(); }, false);

    function choices(table, subjectId, existing) {
      var rows = local.rows(state, table, false).filter(function (item) {
        if (table === 'topics') { return item.subjectId === subjectId; }
        if (table === 'tasks') { return !item.completed && (!item.subjectId || item.subjectId === subjectId); }
        return true;
      });
      var existingRecord = existing && local.record(state, table, existing);
      if (existingRecord && !rows.some(function (item) { return item.id === existing; })) { rows.push(existingRecord); }
      return [['', table === 'topics' ? 'General' : 'None']].concat(rows.map(function (item) {
        return [item.id, item.name];
      }));
    }

    function links(record, withTask) {
      record = record || {};
      return [
        field('subjectId', 'Subject', record.subjectId || '', 'select', choices('subjects', null, record.subjectId)),
        field('topicId', 'Topic', record.topicId || '', 'select', choices('topics', record.subjectId, record.topicId))
      ].concat(withTask ? [
        field('taskId', 'Linked task', record.taskId || '', 'select', choices('tasks', record.subjectId, record.taskId))
      ] : []);
    }

    function edit(table, title, fields, item, onDone) {
      openEditor(title, fields, function (latest, data) { return local.save(latest, table, data, item && item.id); }, 'Save', onDone);
    }

    function archive(table, item, restore) {
      var warning = table === 'tasks' && !item.parentId ? ' Its subtasks will also be archived.' : '';
      function apply(latest) { return local.archive(latest, table, item.id, !restore); }
      if (restore) { change(apply); }
      else { openEditor('Archive this record?' + warning, [], apply, 'Archive'); }
    }

    function launch(kind, related) {
      launchData[kind] = related || {};
      pendingSetup = kind;
      show(kind === 'pomodoro' ? 'pomodoro' : 'timer');
      if (currentKey === (kind === 'pomodoro' ? 'pomodoro' : 'timer')) { enter(currentKey); }
    }

    function timerSetup(kind, prior, lead) {
      var focus = kind === 'pomodoro';
      var config = prior && prior.config || { focus: 25, short: 5, long: 15, target: 4 };
      var fields;
      var inputs;
      var presets = local.rows(state, 'presets', false);
      var chosen = presets.filter(function (item) { return item.id === filters.preset; })[0];
      var source = chosen || config;
      fields = focus ? [
        field('phase', 'Phase', prior ? prior.phase : 'focus', 'select', [['focus', 'Focus'], ['short', 'Short break'], ['long', 'Long break']]),
        field('focus', 'Focus minutes', source.focus, 'number'), field('short', 'Short break minutes', source.short, 'number'),
        field('long', 'Long break minutes', source.long, 'number'), field('target', 'Sessions before long break', source.target, 'number')
      ] : [
        field('mode', 'Mode', filters.freeMode || 'stopwatch', 'select', [['stopwatch', 'Count up'], ['countdown', 'Countdown']]),
        field('hours', 'Countdown hours', 0, 'number'), field('minutes', 'Countdown minutes', 25, 'number'),
        field('seconds', 'Countdown seconds', 0, 'number'),
        field('track', 'Track as study', !!(lead.subjectId || !lead.taskId && prior && prior.track), 'checkbox')
      ];
      fields.push(field('sound', 'Ring on completion', prior && typeof prior.sound === 'boolean'
        ? prior.sound : local.preferences(state).sound !== false, 'checkbox'));
      fields = fields.concat(links(lead.subjectId || lead.taskId ? lead : prior, true));
      inputs = openEditor(focus ? 'Start Pomodoro' : 'Start Free Timer', fields, function (latest, data) {
        return local.startTimer(latest, kind, data, Date.now());
      }, 'Start');
      if (focus) { append(editor, button('Test chime', function () { planning.sound(true); })); }
      else {
        inputs.subjectId.addEventListener('change', function () { inputs.track.checked = !!inputs.subjectId.value; }, false);
        planning.countdown(inputs, prior);
      }
    }
    function presetEditor(item) {
      var current = item || { focus: 25, short: 5, long: 15, target: 4 };
      edit('presets', item ? 'Edit preset' : 'New preset', [
        field('name', 'Preset name', current.name), field('focus', 'Focus minutes', current.focus, 'number'),
        field('short', 'Short break minutes', current.short, 'number'), field('long', 'Long break minutes', current.long, 'number'),
        field('target', 'Sessions before long break', current.target, 'number')
      ], item);
    }
    function performTimer(kind, action, id) {
      function apply(latest) {
        var now = Date.now();
        var reconciled = local.reconcile(latest, now);
        if (reconciled && action !== 'skip') { return true; }
        return local.timerAction(latest, kind, action, now, id) || reconciled;
      }
      if (action === 'reset') { openEditor('Discard this timer?', [], apply, 'Reset'); }
      else { change(apply); }
    }
    function paintTimer(time, animate) {
      var count = timerNodes.digits.length;
      if (count === 2 && timerNodes.roundUp) { time = Math.ceil(time / 60000) * 60000; }
      var parts = local.duration(time, true).split(':').slice(0, count);
      var value = parts.join(':');
      if (timerNodes.value !== value) {
        timerNodes.value = value;
        timerNodes.frame.setAttribute('aria-label', value);
        timerNodes.frame.className = parts[0].length > 3 ? 'work-time work-time-wide' : 'work-time';
      }
      timerNodes.digits.forEach(function (group, index) {
        window.StudyDeck.renderFlaps(group, parts[index], animate);
      });
    }
    function renderTimer(kind, target) {
      var timer = state.timer_state[kind];
      var running = timer && timer.status === 'running';
      var active = timer && timer.status !== 'ready';
      var focus = kind === 'pomodoro';
      var showSeconds = shell.timerSeconds(kind);
      var lead = launchData[kind];
      var title = active && timer.track ? subjectName(timer.subjectId) + (timer.topicId ? ' · ' + titleOf('topics', timer.topicId) : '')
        : focus ? 'Focus cycles' : 'Independent timer';
      var presetItems = local.rows(state, 'presets', false);
      var presets = select([['', 'Default preset']].concat(presetItems.map(function (item) { return [item.id, item.name]; })), filters.preset, 'Pomodoro preset');
      var selected = local.record(state, 'presets', presets.value);
      var phase = timer && timer.phase || 'focus';
      var skip = focus && phase !== 'focus' && button('Skip break', function () { performTimer(kind, 'skip'); });
      var amount = active && timer.planned ? Math.max(0, Math.ceil((timer.planned - local.elapsed(timer, Date.now())) / 1000) * 1000)
        : active ? local.elapsed(timer, Date.now()) : focus ? ((selected || timer && timer.config || { focus: 25 })[phase] * 60000)
          : filters.freeMode === 'countdown' ? 1500000 : 0;
      var frame = node('div', 'work-time');
      var actions;
      var now = Date.now();
      var today = local.summary(state, local.calendarTime(local.dateAt(now)), now + 1, kind);
      var tabBar = focus ? tools(presets, button('New preset', function () { presetEditor(); }),
        selected && button('Edit preset', function () { presetEditor(selected); }),
        selected && button('Archive preset', function () { archive('presets', selected); })) :
        tools(button('Count up', function () { filters.freeMode = 'stopwatch'; redraw(); }, filters.freeMode !== 'countdown' ? 'is-selected' : ''),
          button('Countdown', function () { filters.freeMode = 'countdown'; redraw(); }, filters.freeMode === 'countdown' ? 'is-selected' : ''));
      if (active) { tabBar.hidden = true; }
      presets.addEventListener('change', function () { filters.preset = presets.value; redraw(); }, false);
      timerNodes = { kind: kind, frame: frame, digits: [], roundUp: !!(active && timer.planned) };
      for (var index = 0; index < (showSeconds ? 3 : 2); index += 1) {
        var group = node('span', 'work-flap');
        group.setAttribute('aria-hidden', 'true');
        frame.appendChild(group);
        timerNodes.digits.push(window.StudyDeck.createFlaps(group));
      }
      frame.setAttribute('role', 'timer');
      paintTimer(amount, false);
      target.className = 'work-screen work-timer';
      append(target, append(node('div', 'work-band'), heading(title),
        focus && metric('Completed today', String(today.completed), local.duration(today.total) + ' focus')), frame);
      if (active) {
        actions = tools(button(running ? 'Pause' : 'Resume', function () { performTimer(kind, running ? 'pause' : 'resume'); }, 'accent-button'),
          skip || button('Stop & Save', function () { performTimer(kind, 'stop'); }),
          button('Reset', function () { performTimer(kind, 'reset'); }),
          !focus && button('Lap', function () { performTimer(kind, 'lap'); }));
      } else {
        actions = tools(button('Start', function () { timerSetup(kind, timer, lead); }, 'primary-button'), skip);
      }
      append(actions, button('History', function () { historyMode = kind; show('study'); }),
        button(showSeconds ? 'Hide seconds' : 'Show seconds', function () {
          shell.timerSeconds(kind, true);
          redraw();
        }));
      append(timerTools, tabBar, actions);
      if (focus && !active) {
        local.rows(state, 'presets', true).forEach(function (item) {
          append(target, row(item.name, 'Archived preset', tools(button('Restore', function () { archive('presets', item, true); }))));
        });
      }
      if (timer) {
        append(target, quiet(focus ? (timer.phase === 'short' ? 'Short break' : timer.phase === 'long' ? 'Long break' : 'Focus') +
          ' · ' + (timer.status === 'ready' ? 'Ready' : timer.status) + (timer.cycle ? ' · Cycle ' + timer.cycle : '')
          : (timer.track ? 'Tracked study' : 'Utility timer') + ' · ' + timer.status));
        if (active && timer.laps.length) {
          timer.laps.forEach(function (lap, index) {
            append(target, row(lap.name || 'Lap ' + (index + 1), local.duration(lap.elapsed, true),
              tools(button('Remove', function () { performTimer(kind, 'remove-lap', lap.id); }))));
          });
        }
      }
    }

    function goalEditor(item, subjectId) {
      var current = item || { subjectId: subjectId || '', period: 'daily', minutes: 180 };
      edit('goals', item ? 'Edit study goal' : 'New study goal', [
        field('subjectId', 'Subject (None is overall)', current.subjectId, 'select', choices('subjects', null, current.subjectId)),
        field('period', 'Period', current.period, 'select', [['daily', 'Daily'], ['weekly', 'Weekly']]),
        field('minutes', 'Target minutes', current.minutes, 'number')
      ], item);
    }
    function subjectEditor(item) {
      var current = item || { color: '#7DD3FC' };
      edit('subjects', item ? 'Edit subject' : 'New subject', [
        field('name', 'Subject name', current.name), field('color', 'Color', current.color, 'color'),
        field('description', 'Description', current.description, 'textarea')
      ], item, function (saved) { filters.subjects = saved.id; });
    }
    function topicEditor(subjectId, item) {
      var current = item || { name: '', status: 'not_started' };
      openEditor(item ? 'Edit topic' : 'New topic', [
        field('name', 'Topic name', current.name), field('status', 'Learning status', current.status, 'select', [
          ['not_started', 'Not started'], ['in_progress', 'In progress'], ['completed', 'Completed'], ['revised', 'Revised']
        ]), field('notes', 'Notes', current.notes, 'textarea')
      ], function (latest, data) { data.subjectId = subjectId; return local.save(latest, 'topics', data, item && item.id); });
    }
    function renderSubjects(target, now) {
      var subjects = local.rows(state, 'subjects', filters.archivedSubjects);
      var selected = local.record(state, 'subjects', filters.subjects);
      var aggregate = local.summary(state, now - 7 * local.day, now);
      var list = node('div', 'subject-grid');
      var topics = node('section', 'work-section');
      var related;
      if (!selected || !!selected.archived !== filters.archivedSubjects) { selected = subjects[0]; }
      append(target, append(node('div', 'work-band'), heading('Subjects & Topics'),
        tools(button('Add subject', function () { subjectEditor(); }, 'primary-button'),
          button(filters.archivedSubjects ? 'Active' : 'Archived', function () { filters.archivedSubjects = !filters.archivedSubjects; redraw(); }))));
      subjects.forEach(function (subject) {
        var tile = button(subject.name, function () { filters.subjects = subject.id; filters.archivedTopics = false; redraw(); },
          'subject-tile' + (selected && selected.id === subject.id ? ' is-selected' : ''));
        var dot = node('span', 'subject-dot');
        dot.style.backgroundColor = subject.color;
        tile.insertBefore(dot, tile.firstChild);
        append(tile, node('strong', 'work-number', local.studyTime(aggregate.subjects[subject.id] || 0)),
          bar(aggregate.subjects[subject.id] || 0, Math.max(3600000, aggregate.total), subject.color));
        list.appendChild(tile);
      });
      if (!selected) { append(target, empty('No subjects in this view.')); return; }
      related = local.rows(state, 'topics', filters.archivedTopics).filter(function (item) { return item.subjectId === selected.id; });
      append(topics, append(node('div', 'work-band'), heading(selected.name + ' · Topics'),
        tools(selected.archived ? button('Restore subject', function () { archive('subjects', selected, true); }) :
          button('Add topic', function () { topicEditor(selected.id); }, 'primary-button'))),
      selected.description && quiet(selected.description));
      related.forEach(function (item) {
        append(topics, row(item.name, item.status.replace(/_/g, ' ') + ' · ' + local.duration(aggregate.topics[item.id] || 0),
          item.archived ? tools(button('Restore', function () { archive('topics', item, true); })) :
            tools(button('Edit', function () { topicEditor(selected.id, item); }), button('Archive', function () { archive('topics', item); }))));
      });
      if (!related.length) { append(topics, empty('No topics in this view.')); }
      if (!selected.archived) {
        append(topics, tools(button(filters.archivedTopics ? 'Active topics' : 'Archived topics', function () {
          filters.archivedTopics = !filters.archivedTopics; redraw();
        }), button('Edit subject', function () { subjectEditor(selected); }),
        button('Archive subject', function () { archive('subjects', selected); }), button('Add goal', function () { goalEditor(null, selected.id); }),
        button('Start Focus', function () { launch('pomodoro', { subjectId: selected.id }); }, 'primary-button'),
        button('Start Free Timer', function () { launch('free', { subjectId: selected.id }); })));
      }
      append(target, split(list, topics));
    }

    function heatmap(now, today) {
      var subjects = state.entities.subjects;
      var options = [['', 'All subjects']].concat(Object.keys(subjects).map(function (id) {
        return [id, subjects[id].name];
      }));
      var subject = select(options, filters.heatSubject, 'Heatmap subject');
      var cells = node('div', 'work-heatmap');
      var reading = node('p', 'work-number');
      reading.setAttribute('role', 'status');
      var scale = node('div', 'work-meta', '0 ');
      var greens = '14221c 11452e 126039 118047 16a155 37c66b 72e591 b0ffba'.split(' ');
      var minutes = [15, 30, 60, 120, 240, 360];
      function shade(element, level) {
        element.style.backgroundColor = '#' + greens[level];
        return element;
      }
      greens.forEach(function (_, level) { append(scale, shade(node('i'), level)); });
      append(scale, node('span', '', ' 6h+'));
      var first = today - 27 * local.day;
      var days = [];
      var index;
      var selected;
      function choose() {
        if (selected) { selected.setAttribute('aria-pressed', 'false'); }
        selected = this;
        selected.setAttribute('aria-pressed', 'true');
        filters.heatDate = selected.title.slice(0, 10);
        reading.textContent = selected.title + ' studied';
      }
      local.summary(state, first, now, filters.studyMode).sessions.forEach(function (entry) {
        if (subject.value && entry.subjectId !== subject.value) { return; }
        entry.segments.forEach(function (span) {
          var start = Math.max(span[0], first);
          var end = Math.min(span[1], now);
          while (start < end) {
            var day = Math.floor((start - first) / local.day);
            var next = Math.min(end, first + (day + 1) * local.day);
            days[day] = (days[day] || 0) + (next - start);
            start = next;
          }
        });
      });
      for (index = 0; index < 28; index += 1) {
        var total = days[index] || 0;
        var date = local.dateAt(first + index * local.day);
        var level = 0;
        while (level < minutes.length && total >= minutes[level] * 60000) { level += 1; }
        var cell = shade(button('', choose), total ? level + 1 : 0);
        cell.title = date + ' · ' + local.studyTime(total);
        cell.setAttribute('aria-label', cell.title);
        cell.setAttribute('aria-pressed', 'false');
        cells.appendChild(cell);
        if (date === filters.heatDate) { choose.call(cell); }
      }
      if (!selected) { choose.call(cells.lastChild); }
      subject.addEventListener('change', function () { filters.heatSubject = subject.value; redraw(); }, false);
      return append(node('section', 'heatmap-wrap'), append(node('div', 'work-band'), heading('Study heatmap · Last 28 days'), subject),
        append(node('div', 'work-band'), reading, scale), cells);
    }

    function sessionEditor(item) {
      var now = Date.now();
      var start = item ? item.segments[0][0] : now - 1800000;
      var end = item ? item.segments[item.segments.length - 1][1] : now;
      var fields = [
        field('name', 'Session title', item && item.name),
        field('kind', 'Timer', item ? item.kind : 'free', 'select', [['free', 'Free Timer'], ['pomodoro', 'Pomodoro']]),
        field('track', 'Track as study', item ? item.tracked : true, 'checkbox'),
        field('date', 'Start date', local.dateAt(start), 'date'), field('start', 'Start time', local.timeAt(start), 'time'),
        field('endDate', 'End date', local.dateAt(end), 'date'), field('end', 'End time', local.timeAt(end), 'time'),
        field('notes', 'Notes', item && item.notes, 'textarea')
      ].concat(links(item, true));
      if (item) { fields.push(field('keepIntervals', 'Keep original active intervals', true, 'checkbox')); }
      openEditor(item ? 'Edit session' : 'Add study session', fields, function (latest, data) {
        return local.manualSession(latest, data, item && item.id, Date.now());
      });
    }

    function studyWindow(now) {
      var today = local.calendarTime(local.dateAt(now));
      var period = filters.studyPeriod;
      var starts = { hour: now - 3600000, today: today, '24h': now - local.day, week: now - 7 * local.day,
        thisWeek: today - ((new Date(today + 19800000).getUTCDay() + 6) % 7) * local.day, month: now - 30 * local.day };
      return period === 'custom' && filters.studyLow !== undefined
        ? [filters.studyLow, Math.min(filters.studyHigh, now + 1)] : [starts[period] || today, now + 1];
    }
    function renderStudy(target, now) {
      var filtersBox = tools();
      var period = select([['hour', 'Last hour'], ['today', 'Today'], ['24h', 'Last 24 hours'],
        ['week', 'Last 7 days'], ['thisWeek', 'This week'], ['month', 'Last 30 days'], ['custom', 'Custom range']],
      filters.studyPeriod, 'Study timeframe');
      var mode = select([['', 'All study'], ['pomodoro', 'Pomodoro only'], ['free', 'Free Timer only']], filters.studyMode, 'Study mode');
      var rank = select([['subjects', 'Subjects'], ['topics', 'Topics']], filters.studyRank, 'Ranking');
      var range = studyWindow(now);
      var summary = local.summary(state, range[0], range[1], filters.studyMode);
      var today = local.calendarTime(local.dateAt(now));
      var week = local.summary(state, today - ((new Date(today + 19800000).getUTCDay() + 6) % 7) * local.day, now);
      var ranking = node('section', 'work-section');
      var side = node('section', 'work-section');
      var history = node('section', 'work-section work-history');
      var streak = 0;
      var daily = local.summary(state, today, now + 1);
      var dayIndex = daily.total ? 0 : 1;
      var ranks = Object.keys(summary[filters.studyRank]).map(function (id) {
        return { id: id, amount: summary[filters.studyRank][id], name: titleOf(filters.studyRank, id) || 'Archived' };
      }).sort(function (a, b) { return b.amount - a.amount || a.name.localeCompare(b.name) || a.id.localeCompare(b.id); }).slice(0, 5);
      while (dayIndex < 366 && local.summary(state, today - dayIndex * local.day, today - (dayIndex - 1) * local.day).total) {
        streak += 1;
        dayIndex += 1;
      }
      var newRange = function () {
        openEditor('Custom study range', [field('start', 'From date', local.dateAt(now), 'date'), field('end', 'Through date', local.dateAt(now), 'date')],
          function (latest, data) {
            var low = local.calendarTime(data.start);
            var high = local.calendarTime(data.end) + local.day;
            if (high <= low || high - low > 366 * local.day || low > now) { local.invalid('Choose up to 366 days ending on or before today.'); }
            filters.studyLow = low;
            filters.studyHigh = high;
            filters.studyPeriod = 'custom';
            return false;
          }, 'Apply');
      };
      period.addEventListener('change', function () {
        if (period.value === 'custom') { period.value = filters.studyPeriod; newRange(); }
        else { filters.studyPeriod = period.value; redraw(); }
      }, false);
      mode.addEventListener('change', function () { filters.studyMode = mode.value; redraw(); }, false);
      rank.addEventListener('change', function () { filters.studyRank = rank.value; redraw(); }, false);
      var selectedPeriod = filters.studyPeriod === 'custom' ? button('Change range', newRange) : null;
      append(filtersBox, period, selectedPeriod, mode, rank, button('Add study session', function () { sessionEditor(); }, 'primary-button'));
      append(target, filtersBox, append(node('div', 'work-metrics work-study-totals'),
        metric('Recorded study', local.studyTime(summary.total)), metric('Pomodoro', local.studyTime(summary.pomodoro), summary.completed + ' completed'),
        metric('Free Timer', local.studyTime(summary.free)), metric('This week', local.studyTime(week.total)), metric('Streak', streak + ' days')));
      append(ranking, heading('Top 5 ' + filters.studyRank));
      ranks.forEach(function (item) {
        append(ranking, row(item.name, local.studyTime(item.amount)), bar(item.amount, summary.total));
      });
      if (!ranks.length) { append(ranking, empty('No time for these ' + filters.studyRank + ' in this range.')); }
      append(side, append(node('div', 'work-band'), heading('Study goals'), button('Add goal', function () { goalEditor(); })));
      local.rows(state, 'goals', false).forEach(function (goal) {
        var progress = goal.period === 'weekly' ? week : daily;
        var amount = goal.subjectId ? progress.subjects[goal.subjectId] || 0 : progress.total;
        append(side, row((goal.subjectId ? subjectName(goal.subjectId) : 'Overall') + ' · ' + goal.period,
          local.duration(amount) + ' / ' + local.duration(goal.minutes * 60000),
          tools(button('Edit', function () { goalEditor(goal); }), button('Archive', function () { archive('goals', goal); }))),
        bar(amount, goal.minutes * 60000));
      });
      local.rows(state, 'goals', true).forEach(function (goal) {
        append(side, row('Archived ' + goal.period + ' goal', null, tools(button('Restore', function () { archive('goals', goal, true); }))));
      });
      append(side, heading('Upcoming', 'h3'));
      planning.upcoming(now, 1).forEach(function (entry) { append(side, row(entry.item.name, 'Calendar draft · ' + local.dateAt(entry.start))); });
      planning.important(now, 3).forEach(function (task) { append(side, row(task.name, 'P' + task.priority + ' · ' + (task.due || 'No date'))); });
      append(target, split(ranking, side), heatmap(now, today));
      append(history, append(node('div', 'work-band'), heading('Study history'),
        button(filters.historyArchived ? 'Active history' : 'Archived history', function () { filters.historyArchived = !filters.historyArchived; redraw(); })));
      var entries = local.rows(state, 'sessions', filters.historyArchived).filter(function (entry) {
        return (!filters.studyMode || filters.studyMode === entry.kind) && entry.segments.some(function (span) {
          return span[0] < range[1] && span[1] > range[0];
        });
      }).sort(function (a, b) { return b.segments[0][0] - a.segments[0][0]; });
      if (entries.some(function (entry) { return !entry.tracked; })) {
        append(history, quiet('Utility timers count as study after you edit them and choose Track as study.'));
      }
      entries.forEach(function (entry) {
        var duration = local.rangeTime(entry.segments, range[0], range[1]);
        append(history, row(entry.name || (entry.tracked ? subjectName(entry.subjectId) +
          (entry.topicId ? ' · ' + titleOf('topics', entry.topicId) : '') : 'Utility timer'),
          local.dateAt(entry.segments[0][0]) + ' · ' + local.duration(duration, true) +
          ' · ' + entry.provenance + (entry.laps.length ? ' · ' + entry.laps.length + ' laps' : ''),
        entry.archived ? tools(button('Restore', function () { archive('sessions', entry, true); })) :
          tools(button('Details', function () { sessionDetails(entry); }),
            button('Edit', function () { sessionEditor(entry); }), button('Archive', function () { archive('sessions', entry); }))));
      });
      if (!entries.length) { append(history, empty('No sessions in this view.')); }
      append(target, history);
    }
    function sessionDetails(entry) {
      openEditor('Session details', [], function () { return false; }, 'Close');
      entry.segments.forEach(function (span) {
        append(editor, quiet(local.dateAt(span[0]) + ' · ' + local.timeAt(span[0]) + ' – ' + local.timeAt(span[1]) +
          ' · ' + local.duration(span[1] - span[0], true)));
      });
      entry.laps.forEach(function (lap, index) {
        append(editor, row(lap.name || 'Lap ' + (index + 1), local.duration(lap.elapsed, true),
          tools(button('Edit lap', function () { editLap(entry, lap); }))));
      });
      if (entry.notes) { append(editor, quiet(entry.notes)); }
    }
    function editLap(entry, lap) {
      openEditor('Edit lap', [field('name', 'Lap label', lap.name), field('remove', 'Remove this lap', false, 'checkbox')],
        function (latest, data) { return local.updateLap(latest, entry.id, lap.id, data); });
    }
    function tick(now, panel, animate) {
      if (!state) { return; }
      animate = animate && window.StudyDeck.canFlip();
      var expired = ['pomodoro', 'free'].filter(function (kind) {
        var timer = state.timer_state[kind];
        return timer && timer.status === 'running' && timer.planned && local.elapsed(timer, now) >= timer.planned;
      });
      if (expired.length && !waitingExpiry) {
        waitingExpiry = true;
        change(function (latest) { return local.reconcile(latest, now); }, function (result) {
          waitingExpiry = false;
          if (result) {
            shell.notice(expired.map(function (kind) {
              var timer = state.timer_state[kind];
              return kind === 'free' ? 'Countdown' : timer.phase === 'focus' ? 'Break' : 'Pomodoro';
            }).join(' / ') + ' complete.');
            expired.some(function (kind) {
              var timer = state.timer_state[kind];
              if (typeof timer.sound === 'boolean' ? timer.sound : local.preferences(state).sound !== false) {
                planning.sound(false, timer.music);
                return true;
              }
            });
          }
        }, function (error) {
          window.setTimeout(function () { waitingExpiry = false; }, 15000);
          shell.notice(error);
        });
      }
      if (timerNodes) {
        var timer = state.timer_state[timerNodes.kind];
        if (timer && timer.status === 'running') {
          var amount = timer.planned ? Math.max(0, Math.ceil((timer.planned - local.elapsed(timer, now)) / 1000) * 1000) : local.elapsed(timer, now);
          paintTimer(amount, animate);
        }
      }
      if (panel === 'dashboard') { planning.tick(now, animate); }
    }

    var planning = local.planning({
      shell: shell, state: function () { return state; }, view: filters, change: change, redraw: redraw, launch: launch, show: show,
      openEditor: openEditor, editor: editor, edit: edit, archive: archive, subjectName: subjectName, links: links, choices: choices,
      node: node, append: append, button: button, toolset: tools, heading: heading, quiet: quiet, empty: empty, field: field,
      split: split, select: select, metric: metric, row: row
    });
    renderers = {
      dashboard: planning.dashboard, study: renderStudy, pomodoro: function (target) { renderTimer('pomodoro', target); },
      timer: function (target) { renderTimer('free', target); }, subjects: renderSubjects,
      tasks: planning.tasks, calendar: planning.calendar, drive: planning.drive
    };
    local.open(function (opened) {
      storage = opened;
      storage.transaction(function (latest) {
        var seeded = local.seed(latest);
        return local.reconcile(latest, Date.now()) || seeded;
      }, function (error, latest) {
        if (error) {
          errorText = error;
          shell.get('work-local-state').textContent = 'Local storage unavailable';
        } else {
          state = latest;
          homeStatus(Date.now());
        }
        enter(currentKey);
      });
    });
    shell.get('work-quick-pomo').addEventListener('click', function () { launch('pomodoro'); }, false);
    shell.get('work-quick-free').addEventListener('click', function () { launch('free'); }, false);
    shell.get('work-backups').addEventListener('click', function () {
      filters.resourceView = 'backups';
      shell.close();
      if (currentKey === 'drive') { redraw(); }
    }, false);
    return { enter: enter, tick: tick, running: function () {
      return !!state && ['pomodoro', 'free'].some(function (kind) {
        return state.timer_state[kind] && state.timer_state[kind].status === 'running';
      });
    } };
  };
}(window.StudyDeckLocal));
