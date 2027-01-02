(function (local) {
  'use strict';

  local.planning = function (ui) {
    var node = ui.node;
    var append = ui.append;
    var button = ui.button;
    var tools = ui.toolset;
    var quiet = ui.quiet;
    var heading = ui.heading;
    var field = ui.field;
    var row = ui.row;
    var empty = ui.empty;
    var filters = ui.view;
    var environment = null;
    var telemetry = null;
    var loadingEnvironment = false;
    var checkingNetwork = false;
    var nextMeasurement = 0;
    var measureButton;
    var sampleKey = 'studydeck:lan';
    var tones = {};
    var playing;
    var hosted = window.location.protocol === 'https:';

    function badge(text) { return node('span', 'work-status', text); }
    function tabs(set, selected, onSelect) {
      var strip = node('div', 'work-tabs');
      set.forEach(function (pair) {
        var control = button(pair[1], function () { onSelect(pair[0]); }, selected === pair[0] ? 'is-selected' : '');
        control.setAttribute('aria-pressed', String(selected === pair[0]));
        strip.appendChild(control);
      });
      return strip;
    }
    function searchable(label, value, action) {
      var input = node('input', 'work-input');
      input.type = 'search';
      input.value = value;
      input.placeholder = label;
      input.setAttribute('aria-label', label);
      input.addEventListener('keydown', function (event) {
        if (event.keyCode === 13) { action(input.value); }
      }, false);
      return tools(input, button('Search', function () { action(input.value); }));
    }
    function sortTasks(a, b) {
      if (a.priority !== b.priority) { return a.priority - b.priority; }
      return (a.due || '9999').localeCompare(b.due || '9999') ||
        (a.time || '99').localeCompare(b.time || '99') || a.createdAt - b.createdAt;
    }
    function important(now, count) {
      return local.rows(ui.state(), 'tasks', false).filter(function (task) {
        return !task.parentId && !task.completed && (task.priority <= 2 || (task.due && task.due <= local.dateAt(now)));
      }).sort(sortTasks).slice(0, count);
    }
    function editTask(item, parent) {
      var current = item || {
        priority: 4, parentId: parent ? parent.id : '', subjectId: parent ? parent.subjectId : '',
        topicId: parent ? parent.topicId : '', repeat: 'none'
      };
      var fields = [field('name', parent ? 'Subtask title' : 'Task title', current.name),
        field('notes', 'Notes', current.notes, 'textarea'),
        field('priority', 'Priority', String(current.priority), 'select', [['1', 'P1 · Urgent'], ['2', 'P2 · High'],
          ['3', 'P3 · Medium'], ['4', 'P4 · Normal']]), field('due', 'Due date', current.due, 'date'),
        field('time', 'Due time', current.time, 'time')].concat(ui.links(current));
      if (!current.parentId) {
        fields.push(field('repeat', 'Repeat', current.repeat, 'select', [['none', 'Never'], ['daily', 'Daily'],
          ['weekly', 'Weekly'], ['monthly', 'Monthly']]));
      }
      ui.openEditor(item ? 'Edit task' : parent ? 'Add subtask' : 'Add task', fields, function (latest, data) {
        data.parentId = current.parentId;
        return local.save(latest, 'tasks', data, item && item.id);
      }, 'Save', function (saved) {
        if (!item && !parent) {
          filters.tasks = !saved.due ? 'inbox' : saved.due > local.dateAt(Date.now()) ? 'upcoming' : 'today';
          filters.taskSearch = filters.taskSubject = filters.taskPriority = '';
        }
      });
    }
    function taskRow(task, child) {
      var status = task.completed ? 'Reopen' : 'Complete';
      var visible = task.archived
        ? tools(button('Restore', function () { ui.archive('tasks', task, true); }))
        : tools(button(status, function () { ui.change(function (state) { return local.completeTask(state, task.id, Date.now()); }); }),
          button('Edit', function () { editTask(task); }), button('Archive', function () { ui.archive('tasks', task); }),
          !child && button('Subtask', function () { editTask(null, task); }),
          !task.completed && !child && button('Start Focus', function () { ui.launch('pomodoro', {
            subjectId: task.subjectId, topicId: task.topicId, taskId: task.id
          }); }),
          !task.completed && !child && button('Start Timer', function () { ui.launch('free', {
            subjectId: task.subjectId, topicId: task.topicId, taskId: task.id
          }); }));
      var linked = (task.subjectId ? ' · ' + ui.subjectName(task.subjectId) : '') +
        (task.completed ? ' · Completed ' + local.dateAt(task.completed) : '');
      var element = row(task.name, 'P' + task.priority + (task.due ? ' · ' + task.due + (task.time ? ' ' + task.time : '') : '') +
        linked + (task.repeat && task.repeat !== 'none' ? ' · ' + task.repeat : ''), visible);
      element.className += child ? ' task-child' : ' task-main';
      element.setAttribute('data-priority', task.priority);
      if (task.notes) { append(element.firstChild, quiet(task.notes)); }
      return element;
    }
    function tasks(target, now) {
      var taskTabs = [['today', 'Today'], ['upcoming', 'Upcoming'], ['inbox', 'Inbox'], ['done', 'Completed'],
        ['archived', 'Archived'], ['google', 'Google Tasks']];
      var cloud = filters.tasks === 'google';
      var today = local.dateAt(now);
      var archived = filters.tasks === 'archived';
      var state = ui.state();
      var all = local.rows(state, 'tasks', archived);
      var list = all.filter(function (task) {
        if (task.parentId && !archived) { return false; }
        if (filters.taskPriority && String(task.priority) !== filters.taskPriority) { return false; }
        if (filters.taskSubject && task.subjectId !== filters.taskSubject) { return false; }
        if (filters.taskSearch && (task.name + ' ' + task.notes).toLowerCase().indexOf(filters.taskSearch.toLowerCase()) < 0) { return false; }
        if (archived) { return true; }
        if (filters.tasks === 'done') { return !!task.completed; }
        if (task.completed) { return false; }
        if (filters.tasks === 'inbox') { return !task.due; }
        if (filters.tasks === 'upcoming') { return task.due > today; }
        return !!task.due && task.due <= today;
      }).sort(sortTasks);
      var priority = ui.select([['', 'All priorities'], ['1', 'P1'], ['2', 'P2'], ['3', 'P3'], ['4', 'P4']], filters.taskPriority, 'Task priority');
      var subject = ui.select([['', 'All subjects']].concat(local.rows(state, 'subjects', false).map(function (item) {
        return [item.id, item.name];
      })), filters.taskSubject, 'Task subject');
      priority.addEventListener('change', function () { filters.taskPriority = this.value; ui.redraw(); }, false);
      subject.addEventListener('change', function () { filters.taskSubject = this.value; ui.redraw(); }, false);
      append(target, append(node('div', 'work-band'), tabs(taskTabs, filters.tasks, function (value) {
        filters.tasks = value; ui.redraw();
      }), !cloud && button('Add task', function () { editTask(); }, 'primary-button')));
      if (cloud) {
        var status = node('div', 'work-band');
        var results = node('section', 'work-section');
        append(target, status, results);
        google('tasks', status, results);
        return;
      }
      append(target, tools(priority, subject, searchable('Search tasks', filters.taskSearch, function (value) {
        filters.taskSearch = value.trim(); ui.redraw();
      })));
      if (!list.length) { append(target, empty('No tasks in this view.')); }
      list.forEach(function (task) {
        append(target, taskRow(task, !!task.parentId));
        if (!archived) {
          all.filter(function (child) { return child.parentId === task.id; }).sort(sortTasks).forEach(function (child) {
            append(target, taskRow(child, true));
          });
        }
      });
    }

    function occurrences(start, end) {
      var list = [];
      local.rows(ui.state(), 'drafts', false).forEach(function (draft) {
        var step = draft.repeat === 'daily' ? local.day : draft.repeat === 'weekly' ? 7 * local.day : 0;
        var index = step ? Math.max(0, Math.floor((start - draft.end) / step) + 1) : 0;
        var nextStart = draft.start + index * step;
        var nextEnd = draft.end + index * step;
        while (nextStart < end) {
          if (nextEnd > start) { list.push({ start: nextStart, end: nextEnd, item: draft }); }
          if (!step || list.length >= 500) { break; }
          nextStart += step;
          nextEnd += step;
        }
      });
      return list.sort(function (a, b) { return a.start - b.start || a.item.name.localeCompare(b.item.name); });
    }
    function upcoming(now, count) {
      return occurrences(now, now + 8 * local.day).slice(0, count);
    }
    function editDraft(item, date) {
      var current = item || { start: local.calendarTime(date, '09:00'), end: local.calendarTime(date, '10:00'), repeat: 'none' };
      ui.edit('drafts', item ? 'Edit local draft' : 'New local draft', [
        field('name', 'Event title', current.name),
        field('startDate', 'Start date', local.dateAt(current.start), 'date'),
        field('startTime', 'Start time', local.timeAt(current.start), 'time'),
        field('endDate', 'End date', local.dateAt(current.end - (current.allDay ? local.day : 0)), 'date'),
        field('endTime', 'End time', local.timeAt(current.end), 'time'), field('allDay', 'All day', current.allDay, 'checkbox'),
        field('repeat', 'Repeat', current.repeat, 'select', [['none', 'Never'], ['daily', 'Daily'], ['weekly', 'Weekly']]),
        field('location', 'Location', current.location), field('notes', 'Notes', current.notes, 'textarea')
      ].concat(ui.links(current)), item);
    }
    function monthGrid(start, month, selected, items, today) {
      var grid = node('div', 'month-grid');
      var stamp;
      var date;
      var i;
      ['M', 'T', 'W', 'T', 'F', 'S', 'S'].forEach(function (name) { append(grid, node('span', 'deck-label', name)); });
      for (i = 0; i < 42; i += 1) {
        stamp = start + i * local.day;
        date = local.dateAt(stamp);
        append(grid, dayButton(date, selected, month, items, stamp, date === today));
      }
      return grid;
    }
    function dayButton(value, selected, month, items, stamp, today) {
      var present = items.some(function (entry) { return entry.start < stamp + local.day && entry.end > stamp; });
      var control = button(String(Number(value.slice(8))), function () { filters.calendarDate = value; ui.redraw(); },
        (value === selected ? 'is-selected ' : '') + (value.slice(0, 7) !== month ? 'muted-day ' : '') + (present ? 'has-draft' : ''));
      control.swipeTile = true;
      control.setAttribute('aria-label', value + (present ? ', draft scheduled' : ''));
      if (today) { control.setAttribute('aria-current', 'date'); }
      return control;
    }
    function calendar(target, now) {
      var selected = filters.calendarDate || local.dateAt(now);
      var stamp = local.calendarTime(selected);
      var studied = local.summary(ui.state(), stamp, Math.min(stamp + local.day, now + 1)).total;
      var monday = stamp - (((new Date(stamp + 19800000).getUTCDay() + 6) % 7) * local.day);
      var month = selected.slice(0, 7);
      var first = local.calendarTime(month + '-01');
      var gridStart = first - (((new Date(first + 19800000).getUTCDay() + 6) % 7) * local.day);
      var calendarMode = filters.calendar;
      var monthView = calendarMode === 'month';
      var from = calendarMode === 'week' ? monday : stamp;
      var to = from + (calendarMode === 'agenda' ? 8 : calendarMode === 'week' ? 7 : 1) * local.day;
      function move(delta) {
        if (monthView) {
          var bits = month.split('-');
          filters.calendarDate = local.dateAt(Date.UTC(Number(bits[0]), Number(bits[1]) - 1 + delta, 1));
        } else {
          filters.calendarDate = local.dateAt(stamp + (calendarMode === 'week' ? 7 : 1) * local.day * delta);
        }
        ui.redraw();
      }
      var cloud = node('div');
      var nav = tools(button(monthView ? 'Previous month' : 'Previous date', function () { move(-1); }),
        button('Today', function () { filters.calendarDate = ''; ui.redraw(); }),
        button(monthView ? 'Next month' : 'Next date', function () { move(1); }));
      append(target, append(node('div', 'work-band'), append(node('div'), heading(selected), cloud),
        node('strong', 'work-heading', 'Studied ' + local.studyTime(studied)),
        tools(button('New draft', function () { editDraft(null, selected); }, 'primary-button'))),
      append(node('div', 'work-band'), tabs([['agenda', 'Agenda'], ['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['archived', 'Archived']],
        calendarMode, function (mode) { filters.calendar = mode; ui.redraw(); }), !monthView && nav));
      var entries = calendarMode === 'archived' ? local.rows(ui.state(), 'drafts', true).map(function (item) {
        return { item: item, start: item.start, end: item.end };
      }) : occurrences(from, to);
      var list = node('section', 'work-section');
      entries.forEach(function (entry) {
        var dateText = local.dateAt(entry.start);
        var timeLabel = entry.item.allDay ? 'All day' : local.timeAt(entry.start) + ' – ' + local.timeAt(entry.end);
        if (entry.item.location) { timeLabel += ' · ' + entry.item.location; }
        append(list, row(entry.item.name, dateText + ' · ' + timeLabel + ' · Local draft',
          calendarMode === 'archived' ? tools(button('Restore', function () { ui.archive('drafts', entry.item, true); })) :
            tools(button('Edit', function () { editDraft(entry.item, selected); }),
              button('Archive', function () { ui.archive('drafts', entry.item); }))));
      });
      if (!entries.length) { append(list, empty('No local drafts in this view.')); }
      append(target, monthView ? ui.split(append(node('section', 'work-section'),
        append(node('div', 'work-band'), heading(month), nav),
        monthGrid(gridStart, month, selected, occurrences(gridStart, gridStart + 42 * local.day), local.dateAt(now))), list) : list);
      if (calendarMode !== 'archived') {
        google('calendar', cloud, list, monthView ? gridStart : from, to, monthView, selected);
      }
    }

    function resourceEditor(item) {
      var current = item || { kind: 'url' };
      ui.edit('resources', item ? 'Edit resource' : 'Add resource', [
        field('name', 'Resource title', current.name),
        field('kind', 'Type', current.kind, 'select', [['url', 'Link'], ['note', 'Note']]),
        field('url', 'Link URL', current.url), field('notes', 'Notes', current.notes, 'textarea')
      ].concat(ui.links(current)), item);
    }
    function backupExport() {
      var text = local.exportState(ui.state());
      var urls = window.URL || window.webkitURL;
      var anchor;
      var blob;
      if (urls && urls.createObjectURL && window.Blob) {
        anchor = node('a');
        if ('download' in anchor) {
          try {
            blob = urls.createObjectURL(new window.Blob([text], { type: 'application/json' }));
            anchor.href = blob;
            anchor.download = 'studydeck-' + local.dateAt(Date.now()) + '.json';
            document.body.appendChild(anchor);
            anchor.click();
            anchor.parentNode.removeChild(anchor);
            window.setTimeout(function () { urls.revokeObjectURL(blob); }, 1000);
            return;
          } catch (error) {
            if (anchor.parentNode) { anchor.parentNode.removeChild(anchor); }
          }
        }
      }
      ui.openEditor('Copy local backup', [], function () { return false; }, 'Close');
      var copy = node('textarea', 'work-input', text);
      copy.readOnly = true;
      copy.rows = 9;
      append(ui.editor, copy);
      copy.focus();
      copy.select();
    }
    function backupImport() {
      var records;
      ui.openEditor('Paste StudyDeck backup', [field('backup', 'Backup JSON', '', 'textarea')], function (latest, data) {
        records = local.readBackup(data.backup);
        return { report: local.mergeBackup(local.copy(latest), records, false, Date.now()) };
      }, 'Preview restore', function (preview) {
        ui.openEditor('Preview restore', [], function (latest) { return local.mergeBackup(latest, records, false, Date.now()); }, 'Merge new records');
        append(ui.editor, quiet(preview.report.added + ' new records to add. ' + preview.report.kept + ' existing records will be kept.'));
      });
    }
    function resourceRow(item, archived) {
      var open = item.kind === 'url' && !archived ? node('a', 'deck-button', 'Open link') : null;
      if (open) { open.href = item.url; open.target = '_blank'; open.rel = 'noopener noreferrer'; }
      return row(item.name, (item.kind === 'note' ? 'Note' : 'Link') +
        (item.subjectId ? ' · ' + ui.subjectName(item.subjectId) : '') + (item.notes ? ' · ' + item.notes : ''),
      archived ? tools(button('Restore', function () { ui.archive('resources', item, true); })) :
        tools(open, button('Edit', function () { resourceEditor(item); }), button('Archive', function () { ui.archive('resources', item); })));
    }
    function drive(target) {
      var resourceView = filters.resourceView;
      var items = local.rows(ui.state(), 'resources', resourceView === 'archived').filter(function (item) {
        return !filters.resourceSearch || (item.name + ' ' + item.notes).toLowerCase().indexOf(filters.resourceSearch.toLowerCase()) !== -1;
      }).sort(function (a, b) { return a.name.localeCompare(b.name); });
      var cloud = node('div');
      append(target, append(node('div', 'work-band'), cloud,
        tools(button('Add resource', function () { resourceEditor(); }, 'primary-button'))),
      append(node('div', 'work-band'), tabs([['all', 'All resources'], ['subjects', 'By subject'], ['backups', 'Backups'], ['archived', 'Archived']],
        resourceView, function (value) { filters.resourceView = value; ui.redraw(); }), resourceView !== 'backups' &&
        searchable('Search resources', filters.resourceSearch, function (value) { filters.resourceSearch = value.trim(); ui.redraw(); })));
      if (resourceView === 'all') { google('drive', cloud, target, filters.resourceSearch); }
      if (resourceView === 'backups') {
        append(target, append(node('section', 'work-section'), heading('Local backup'), quiet('Export a JSON copy or merge records missing from this tablet.'),
          tools(button('Export JSON', backupExport, 'primary-button'), button('Restore from JSON', backupImport))));
        return;
      }
      if (!items.length) { append(target, empty('No resources in this view.')); }
      if (resourceView === 'subjects') {
        var groups = {};
        items.forEach(function (item) {
          var group = item.subjectId || 'unassigned';
          if (!groups[group]) { groups[group] = []; }
          groups[group].push(item);
        });
        Object.keys(groups).forEach(function (group) {
          append(target, heading(ui.subjectName(group)));
          groups[group].forEach(function (item) { append(target, resourceRow(item, false)); });
        });
      } else {
        items.forEach(function (item) { append(target, resourceRow(item, resourceView === 'archived')); });
      }
    }

    function google(provider, status, list, from, to, month, selected) {
      load('google', function () {
        local.google(status, list, from, to, month, selected, get, row, button, local.dateAt, local.timeAt, provider);
      });
    }
    function get(path, binary, done) {
      var xhr = new XMLHttpRequest();
      var start = Date.now();
      var timeout;
      var finished = false;
      function finish(error, result) {
        if (finished) { return; }
        finished = true;
        window.clearTimeout(timeout);
        done(error, result, Math.max(1, Date.now() - start));
      }
      try {
        xhr.open('GET', path, true);
        if (binary) {
          xhr.responseType = 'arraybuffer';
          if (xhr.responseType !== 'arraybuffer') { finish('Binary transfer unavailable'); return; }
        }
        xhr.onreadystatechange = function () {
          var result;
          if (xhr.readyState !== 4 || finished) { return; }
          if (xhr.status !== 200) {
            if (binary && xhr.status === 429) {
              nextMeasurement = Date.now() + (Number(xhr.getResponseHeader('Retry-After')) || 30) * 1000;
            }
            finish(xhr.status === 401 || (xhr.status === 503 && path.indexOf('/api/google/') !== 0) ? 'Pair tablet first' :
              xhr.status === 429 ? 'Try again shortly' : 'Gateway unavailable');
            return;
          }
          try { result = binary ? xhr.response : JSON.parse(xhr.responseText); }
          catch (error) { finish('Invalid response'); return; }
          finish(null, result);
        };
        timeout = window.setTimeout(function () { finish('Gateway timed out'); xhr.abort(); }, path.indexOf('/api/google/') === 0 ? 32000 : 10000);
        xhr.send(null);
      } catch (error) { finish('Gateway unavailable'); }
    }
    function redrawDashboard() {
      if (dashboardTime && dashboardTime.element.offsetWidth) { ui.redraw(); }
    }
    function measure() {
      var samples = [];
      if (checkingNetwork || Date.now() < nextMeasurement) { return; }
      checkingNetwork = true;
      paintNetwork();
      function sample() {
        get('/api/health?measure=' + Date.now(), false, function (error, result, duration) {
          if (error || !result || !result.ok) {
            telemetry = { error: error || 'Gateway unavailable' };
            checkingNetwork = false;
            paintNetwork();
          } else if (samples.push(duration) < 3) { sample(); }
          else {
            telemetry = { rtt: samples.sort(function (a, b) { return a - b; })[1], at: Date.now() };
            nextMeasurement = Date.now() + 30000;
            get('/api/network/download?nonce=' + Date.now(), true, function (failure, bytes, ms) {
              if (!failure && bytes && bytes.byteLength === 524288) {
                telemetry.mbps = bytes.byteLength * 8 / (ms * 1000);
                try { window.sessionStorage.setItem(sampleKey, JSON.stringify(telemetry)); } catch (ignore) {}
              }
              else { telemetry.error = failure || 'Throughput unavailable'; }
              checkingNetwork = false;
              paintNetwork();
            });
          }
        });
      }
      sample();
    }
    function editTelemetry() {
      var current = local.preferences(ui.state());
      ui.edit('preferences', 'Environment & alerts', [
        field('location', 'Location label', current.location), field('latitude', 'Latitude', current.latitude),
        field('longitude', 'Longitude', current.longitude), field('sound', 'Play timer tone', current.sound !== false, 'checkbox')
      ], { id: 'local-settings' }, resetWeather);
    }
    var requestId = 0;
    var lastRefresh = 0;
    function source(prefs) {
      if (prefs.city) { return 'city=' + encodeURIComponent(prefs.city); }
      if (typeof prefs.latitude === 'number' && typeof prefs.longitude === 'number') {
        return 'lat=' + prefs.latitude + '&lon=' + prefs.longitude;
      }
      return '';
    }
    function chooseCity() {
      var city = this.value;
      ui.change(function (latest) {
        return local.save(latest, 'preferences', { location: city, sound: local.preferences(latest).sound !== false }, 'local-settings');
      }, resetWeather);
    }
    function resetWeather() {
      environment = null;
      lastRefresh = 0;
      loadingEnvironment = false;
      requestId += 1;
    }
    function refreshWeather() {
      var path = source(local.preferences(ui.state()));
      var token;
      if (!path || loadingEnvironment) { return; }
      token = ++requestId;
      loadingEnvironment = true;
      lastRefresh = Date.now();
      get('/api/environment?' + path, false, function (error, result) {
        if (token !== requestId) { return; }
        loadingEnvironment = false;
        if (path !== source(local.preferences(ui.state()))) { return; }
        environment = result || environment || {};
        environment.error = error;
        redrawDashboard();
      });
    }
    var dashboardTime;
    var dashboardDate;
    var speed;
    var connectivity;
    function paintNetwork() {
      // Preserve touch targets when a response arrives during a tap or swipe.
      var data = telemetry || {};
      speed.children[1].textContent = checkingNetwork ? 'Testing...' : data.mbps > 0 ? data.mbps.toFixed(1) + ' Mbps' : 'Unavailable';
      speed.children[2].textContent = checkingNetwork ? 'Downloading sample' : data.error || (hosted ? 'From StudyDeck server' : 'From local server');
      connectivity.children[1].textContent = checkingNetwork ? 'Checking' : data.rtt ? 'Reachable' : 'Unavailable';
      connectivity.children[2].textContent = data.at ? 'Checked ' + local.timeAt(data.at) : 'StudyDeck server';
      updateMeasureButton(Date.now());
    }
    function updateMeasureButton(now) {
      measureButton.disabled = checkingNetwork || now < nextMeasurement;
    }
    function tick(now, animate) {
      if (measureButton) { updateMeasureButton(now); }
      var time = local.timeAt(now);
      var date = new Date(now + 19800000).toUTCString().slice(0, 16) + ' / IST';
      if (dashboardTime && now - lastRefresh >= 900000 && local.preferences(ui.state()).city && !loadingEnvironment) {
        refreshWeather();
        ui.redraw();
      }
      if (dashboardTime) { window.StudyDeck.renderFlaps(dashboardTime, time, animate); }
      if (dashboardDate && dashboardDate.textContent !== date) { dashboardDate.textContent = date; }
    }
    function symbol(icon, label) {
      var image = node('img', 'weather-icon');
      image.src = '/tablet/sky/' + icon + '.svg';
      image.alt = label || '';
      return image;
    }
    var modules = {};
    function load(name, ready) {
      if (local[name]) { if (ready) { ready(); } return; }
      if (modules[name]) { modules[name].ready = ready; return; }
      var script = node('script');
      var pending = modules[name] = { ready: ready };
      script.src = '/tablet/' + name + '.js';
      script.onload = function () {
        modules[name] = null;
        if (pending.ready) { pending.ready(); }
      };
      script.onerror = function () {
        modules[name] = null;
        if (pending.ready && name !== 'google') { ui.shell.notice('Check Wi-Fi and try again.'); }
      };
      document.head.appendChild(script);
    }
    function startBreathing() {
      load('breathe', function () { local.breathe(ui.shell); });
    }
    function countdown(inputs, prior) {
      load('countdown', function () {
        if (ui.editor.contains(inputs.mode)) { local.countdown(inputs, prior, sound); }
      });
    }
    function dashboard(target, now) {
      if (!local.breathe && !modules.breathe) { load('breathe', null); }
      var today = local.summary(ui.state(), local.calendarTime(local.dateAt(now)), now + 1);
      var preferences = local.preferences(ui.state());
      var city = ui.select([['', 'Select city']].concat(studyCities.map(function (name) { return [name, name]; })),
        preferences.city || '', 'Weather city');
      var refresh = button('Refresh weather', function () { refreshWeather(); ui.redraw(); });
      city.addEventListener('change', chooseCity, false);
      if (preferences.city && !loadingEnvironment && now - lastRefresh >= 900000) { refreshWeather(); }
      refresh.disabled = loadingEnvironment;
      var weather = environment && environment.weather;
      var condition = node('div', 'sky-status');
      if (weather && weather.icon) {
        append(condition, symbol(weather.icon), node('span', '', weather.condition));
      }
      if (weather && typeof weather.wind === 'number') {
        append(condition, symbol('wind', 'Wind'), node('span', '', weather.wind + ' km/h'));
      }
      if (weather && typeof weather.humidity === 'number') {
        append(condition, symbol('drop', 'Humidity'), node('span', '', weather.humidity + '%'));
      }
      var air = environment && environment.air;
      speed = ui.metric(hosted ? 'Download speed' : 'LAN download', '', ' ');
      var breathe = button('', startBreathing);
      breathe.className = 'work-metric breath-tile';
      breathe.swipeTile = true;
      breathe.setAttribute('aria-label', 'Start breathing break with ambient music');
      append(breathe, node('span', 'deck-label', 'Breathing break'), node('strong', 'work-number', 'Start'), node('span', 'work-meta', '1 / 3 / 5 / 10 min'));
      connectivity = ui.metric('Connectivity', '', ' ');
      measureButton = button('Retry', measure, 'primary-button');
      if (!telemetry && !checkingNetwork) {
        try { telemetry = JSON.parse(window.sessionStorage.getItem(sampleKey)); } catch (ignore) {}
        if (telemetry && telemetry.mbps > 0 && now >= telemetry.at && now - telemetry.at < 30000) {
          nextMeasurement = telemetry.at + 30000;
        } else { telemetry = null; }
      }
      if (!telemetry && !checkingNetwork) { measure(); } else { paintNetwork(); }
      if (!preferences.city && preferences.location) { city.options[0].textContent = preferences.location; }
      var unavailable = loadingEnvironment ? 'Refreshing...' : environment ? 'Unavailable' : source(preferences) ? 'Refresh weather' : 'Select a city';
      var weatherCaption = loadingEnvironment ? 'Refreshing' : environment && environment.error ||
        (weather ? (weather.stale ? 'Stale · ' : '') + 'Open-Meteo / ' + weather.time.replace('T', ' ').slice(5) : unavailable);

      if (!dashboardTime) {
        var face = node('span', 'work-dashboard-clock compact-clock');
        face.setAttribute('role', 'timer');
        dashboardTime = window.StudyDeck.createFlaps(face);
      }
      dashboardDate = node('span', 'work-heading');
      tick(now);
      append(target, append(node('div', 'work-band dashboard-readout'), append(node('div', 'work-band'), dashboardTime.element, condition),
        append(node('div', 'dashboard-dateline'), dashboardDate, city)),
      append(node('div', 'work-metrics dashboard-metrics'),
        ui.metric('Temperature', weather && typeof weather.temperature === 'number' ? weather.temperature + ' °C' : '—', weatherCaption),
        ui.metric('US AQI · estimated', air && typeof air.aqi === 'number' ? String(air.aqi) : '—',
          environment && environment.error || (air ? (air.stale ? 'Stale · ' : '') + air.category + ' / ' + air.time.replace('T', ' ').slice(5) + ' / CAMS / Open-Meteo' : unavailable)),
        ui.metric('Humidity', weather && typeof weather.humidity === 'number' ? weather.humidity + '%' : '—', weatherCaption),
        ui.metric('Sunrise / sunset', weather && weather.sunrise && weather.sunset ? weather.sunrise.slice(11) + ' / ' + weather.sunset.slice(11) : '—', 'Local time / IST'),
        speed, breathe,
        ui.metric('Study today', local.studyTime(today.total), today.completed + ' Pomodoros completed'),
        connectivity),
      tools(button('Study Overview', function () { ui.show('study'); }, 'primary-button'),
        measureButton, button('Environment settings', editTelemetry),
        source(preferences) && refresh));
      var cards = target.querySelectorAll('.dashboard-metrics .work-metric');
      ['thermometer', 'air', 'drop', 'horizon', 'wifi', 'breath', 'study', 'signal'].forEach(function (icon, index) {
        var title = cards[index].firstChild;
        title.insertBefore(symbol(icon), title.firstChild);
      });
      if (loadingEnvironment) { refresh.textContent = 'Refreshing...'; }
    }
    function sound(preview, music) {
      if (preview === 'stop') {
        if (playing && playing.studyPreview) { playing.studyPreview = false; playing.pause(); }
        return;
      }
      var file = music ? '/tablet/finish.mp3' : '/tablet/complete.wav';
      var tone;
      var playback;
      var status = ui.shell.get(preview ? 'work-editor-error' : 'work-notice');
      function failed() {
        if (preview && (!tone || tone !== playing || !tone.studyPreview)) { return; }
        var message = 'Sound blocked. Check media volume and preview the alert.';
        if (preview) { status.textContent = message; }
        else { ui.shell.notice(message); }
      }
      try {
        tone = tones[file] || (tones[file] = new window.Audio(file));
        if (preview === 'load') { tone.preload = 'auto'; return; }
        if (playing) { playing.pause(); }
        playing = tone;
        tone.studyPreview = preview;
        tone.onerror = failed;
        tone.currentTime = 0;
        if (preview) { status.textContent = ''; }
        playback = tone.play();
        if (playback && playback['catch']) { playback['catch'](failed); }
      } catch (error) { failed(); }
    }
    return { tasks: tasks, calendar: calendar, drive: drive, dashboard: dashboard,
      upcoming: upcoming, important: important, tick: tick, sound: sound, countdown: countdown };
  };
}(window.StudyDeckLocal));
